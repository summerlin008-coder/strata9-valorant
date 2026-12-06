import fs from 'node:fs';
import path from 'node:path';
import type { Writable } from 'node:stream';
import type { MatchSeries } from '../src/types/telemetry';

export const MAX_CATALOG_CSV_BYTES = 16 * 1024 * 1024;
export const MAX_CATALOG_CSV_ROWS = 50000;
export const MAX_CATALOG_CSV_LINE_BYTES = 64 * 1024;
export const MAX_CATALOG_CSV_COLS = 64;

export function parseCsvLine(line: string, maxCols = MAX_CATALOG_CSV_COLS): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      if (out.length + 1 >= maxCols) {
        throw new Error(`Catalog CSV exceeds ${maxCols} column limit`);
      }
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function isWithinBaseDir(canonicalBaseDir: string, realTarget: string): boolean {
  const rel = path.relative(canonicalBaseDir, realTarget);
  return (
    rel.length > 0 &&
    rel !== '..' &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

/**
 * Validates that `candidatePath` is a canonical non-symlink regular file residing within a
 * stationary trusted `canonicalBaseDir` (assumes directory tree is trusted and stationary;
 * does not claim atomic kernel-level TOCTOU immunity under hostile local root/parent renames).
 * Rejects non-regular files on `lstat`, opens the leaf with `O_NOFOLLOW | O_NONBLOCK`,
 * validates canonical `realpath` before and after opening, verifies `(dev, ino)` match between
 * `lstat` and `fstat`, and scans CSV lines synchronously in bounded chunks within explicit
 * byte, line, column, physical-line, and data-row limits.
 */
export async function readContainedCsvRecordsAsync(
  canonicalBaseDir: string,
  candidatePath: string,
  maxBytes = MAX_CATALOG_CSV_BYTES,
  maxRows = MAX_CATALOG_CSV_ROWS,
  maxLineBytes = MAX_CATALOG_CSV_LINE_BYTES,
  maxCols = MAX_CATALOG_CSV_COLS
): Promise<Record<string, string>[] | null> {
  const realRoot = await fs.promises.realpath(canonicalBaseDir);
  let realCandidate: string;
  let preLstat: fs.Stats;
  try {
    realCandidate = await fs.promises.realpath(candidatePath);
    if (!isWithinBaseDir(realRoot, realCandidate)) {
      throw new Error(`Security violation: CSV resolves outside STL_DATA_DIR (${candidatePath})`);
    }
    preLstat = await fs.promises.lstat(candidatePath);
  } catch (err: any) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return null;
    }
    throw err;
  }
  if (preLstat.isSymbolicLink()) {
    throw new Error(`Security violation: CSV symlink rejected (${candidatePath})`);
  }
  if (!preLstat.isFile()) {
    throw new Error(`Invalid catalog CSV (not a regular file): ${candidatePath}`);
  }

  const flags =
    fs.constants.O_RDONLY |
    (fs.constants.O_NOFOLLOW ?? 0) |
    (fs.constants.O_NONBLOCK ?? 0);
  let fh: fs.promises.FileHandle;
  try {
    fh = await fs.promises.open(realCandidate, flags);
  } catch (err: any) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return null;
    }
    throw err;
  }

  const rows: Record<string, string>[] = [];
  try {
    const st = await fh.stat();
    if (!st.isFile()) {
      throw new Error(`Invalid catalog CSV (not a regular file): ${candidatePath}`);
    }
    if (st.dev !== preLstat.dev || st.ino !== preLstat.ino) {
      throw new Error(`Security violation: catalog CSV mutated during open (${candidatePath})`);
    }
    if (st.size > maxBytes) {
      throw new Error(`Catalog CSV exceeds ${maxBytes} byte limit (${candidatePath})`);
    }
    const postReal = await fs.promises.realpath(candidatePath);
    if (!isWithinBaseDir(realRoot, postReal) || postReal !== realCandidate) {
      throw new Error(`Security violation: catalog CSV drifted during open (${candidatePath})`);
    }

    const chunkBuf = Buffer.allocUnsafe(64 * 1024);
    const lineBuf = Buffer.allocUnsafe(maxLineBytes + 1);
    let lineLen = 0;
    let totalRead = 0;
    let bytesSinceYield = 0;
    let physicalLines = 0;
    let physicalLinesSinceYield = 0;
    const maxPhysicalLines = maxRows + 10000;
    let headers: string[] | null = null;

    const processCompleteLineSync = (rawLen: number) => {
      physicalLines++;
      physicalLinesSinceYield++;
      if (physicalLines > maxPhysicalLines) {
        throw new Error(
          `Catalog CSV exceeds ${maxPhysicalLines} physical line limit (${candidatePath})`
        );
      }
      let trimmedLen = rawLen;
      if (trimmedLen > 0 && lineBuf[trimmedLen - 1] === 0x0d) {
        trimmedLen--;
      }
      if (trimmedLen === 0) return;
      const lineStr = lineBuf.subarray(0, trimmedLen).toString('utf8');
      if (!lineStr.trim()) return;

      if (!headers) {
        headers = parseCsvLine(lineStr, maxCols);
        return;
      }
      if (rows.length + 1 > maxRows) {
        throw new Error(`Catalog CSV exceeds ${maxRows} row limit (${candidatePath})`);
      }
      const cols = parseCsvLine(lineStr, maxCols);
      const rec: Record<string, string> = {};
      for (let j = 0; j < headers.length; j++) {
        rec[headers[j]] = cols[j] ?? '';
      }
      rows.push(rec);
    };

    while (true) {
      const { bytesRead } = await fh.read(chunkBuf, 0, chunkBuf.length, totalRead);
      if (bytesRead <= 0) break;
      totalRead += bytesRead;
      bytesSinceYield += bytesRead;
      if (totalRead > maxBytes) {
        throw new Error(`Catalog CSV exceeds ${maxBytes} byte limit (${candidatePath})`);
      }

      let cursor = 0;
      while (cursor < bytesRead) {
        const nlIdx = chunkBuf.indexOf(0x0a, cursor);
        const end = nlIdx !== -1 && nlIdx < bytesRead ? nlIdx : bytesRead;
        const segLen = end - cursor;
        if (lineLen + segLen > maxLineBytes) {
          throw new Error(
            `Catalog CSV line exceeds ${maxLineBytes} byte limit (${candidatePath})`
          );
        }
        if (segLen > 0) {
          chunkBuf.copy(lineBuf, lineLen, cursor, end);
          lineLen += segLen;
        }
        if (nlIdx !== -1 && nlIdx < bytesRead) {
          processCompleteLineSync(lineLen);
          lineLen = 0;
          cursor = nlIdx + 1;
          if (physicalLinesSinceYield >= 2000 || bytesSinceYield >= 512 * 1024) {
            physicalLinesSinceYield = 0;
            bytesSinceYield = 0;
            await new Promise<void>((r) => setImmediate(r));
          }
        } else {
          cursor = bytesRead;
        }
      }
      if (bytesSinceYield >= 512 * 1024) {
        physicalLinesSinceYield = 0;
        bytesSinceYield = 0;
        await new Promise<void>((r) => setImmediate(r));
      }
    }

    if (totalRead !== st.size) {
      throw new Error(
        `Unexpected EOF reading CSV (${candidatePath}): read ${totalRead} of ${st.size} bytes`
      );
    }
    if (lineLen > 0) {
      processCompleteLineSync(lineLen);
    }
  } finally {
    await fh.close();
  }

  return rows;
}

export function dedupedInFlight<T>(
  inFlightMap: Map<string, Promise<T>>,
  key: string,
  factory: () => Promise<T>
): Promise<T> {
  const existing = inFlightMap.get(key);
  if (existing) return existing;

  const promise = (async () => {
    await Promise.resolve();
    try {
      return await factory();
    } finally {
      if (inFlightMap.get(key) === promise) {
        inFlightMap.delete(key);
      }
    }
  })();

  inFlightMap.set(key, promise);
  return promise;
}

export interface SharedLoadEntry<T> {
  promise: Promise<T>;
  join: (signal?: AbortSignal) => Promise<T>;
}

/**
 * Ref-counted deduplicated async load sharing a single leader worker across concurrent callers.
 * Individual caller `AbortSignal`s never abort other active waiters; the shared underlying signal
 * aborts ONLY if every caller waiting on that key cancels before settlement.
 */
export function dedupedSharedLoad<T>(
  inFlightMap: Map<string, SharedLoadEntry<T>>,
  key: string,
  factory: (sharedSignal: AbortSignal) => Promise<T>,
  callerSignal?: AbortSignal
): Promise<T> {
  if (callerSignal?.aborted) {
    const abortErr = new Error('Bridge request aborted before enqueueing') as Error & {
      statusCode?: number;
    };
    abortErr.name = 'AbortError';
    abortErr.statusCode = 499;
    return Promise.reject(abortErr);
  }

  let entry = inFlightMap.get(key);
  if (!entry) {
    const sharedAc = new AbortController();
    let waiters = 0;
    let settled = false;

    const basePromise = (async () => {
      await Promise.resolve();
      try {
        return await factory(sharedAc.signal);
      } finally {
        settled = true;
        if (inFlightMap.get(key) === entry) {
          inFlightMap.delete(key);
        }
      }
    })();
    basePromise.catch(() => {
      // Handled per waiter
    });

    const join = (sig?: AbortSignal): Promise<T> => {
      if (sig?.aborted) {
        const abortErr = new Error('Bridge request aborted before joining shared load') as Error & {
          statusCode?: number;
        };
        abortErr.name = 'AbortError';
        abortErr.statusCode = 499;
        return Promise.reject(abortErr);
      }
      waiters++;
      let released = false;
      const releaseWaiter = () => {
        if (released) return;
        released = true;
        waiters = Math.max(0, waiters - 1);
        if (waiters === 0 && !settled) {
          if (inFlightMap.get(key) === entry) {
            inFlightMap.delete(key);
          }
          sharedAc.abort();
        }
      };

      return new Promise<T>((resolve, reject) => {
        let onSigAbort: (() => void) | null = null;
        if (sig) {
          onSigAbort = () => {
            releaseWaiter();
            const abortErr = new Error('Bridge caller request aborted') as Error & {
              statusCode?: number;
            };
            abortErr.name = 'AbortError';
            abortErr.statusCode = 499;
            reject(abortErr);
          };
          sig.addEventListener('abort', onSigAbort, { once: true });
        }

        basePromise.then(
          (val) => {
            if (sig && onSigAbort) sig.removeEventListener('abort', onSigAbort);
            if (!sig?.aborted) {
              released = true;
              resolve(val);
            }
          },
          (err) => {
            if (sig && onSigAbort) sig.removeEventListener('abort', onSigAbort);
            if (!sig?.aborted) {
              released = true;
              reject(err);
            }
          }
        );
      });
    };

    entry = { promise: basePromise, join };
    inFlightMap.set(key, entry);
  }

  return entry.join(callerSignal);
}

export async function writeSeriesJsonYielding(
  stream: Writable,
  series: MatchSeries,
  streamDeadlineMs = 30_000
): Promise<boolean> {
  let closed = false;
  let timedOut = false;
  const deadlineAt = streamDeadlineMs > 0 ? Date.now() + streamDeadlineMs : Number.POSITIVE_INFINITY;
  const onClose = () => {
    closed = true;
  };
  stream.once('close', onClose);
  stream.once('error', onClose);

  const isStreamUnavailable = () =>
    closed || timedOut || stream.destroyed || stream.writableEnded || Date.now() > deadlineAt;

  const waitForDrain = (): Promise<boolean> =>
    new Promise((resolve) => {
      if (isStreamUnavailable()) {
        resolve(false);
        return;
      }
      let timer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        stream.off('drain', onDrain);
        stream.off('close', onAbort);
        stream.off('error', onAbort);
      };
      const onDrain = () => {
        cleanup();
        resolve(!isStreamUnavailable());
      };
      const onAbort = () => {
        cleanup();
        resolve(false);
      };
      stream.once('drain', onDrain);
      stream.once('close', onAbort);
      stream.once('error', onAbort);
      if (Number.isFinite(deadlineAt)) {
        const rem = Math.max(1, deadlineAt - Date.now());
        timer = setTimeout(() => {
          timedOut = true;
          onAbort();
        }, rem);
      }
    });

  const waitForFinish = (): Promise<boolean> =>
    new Promise((resolve) => {
      if (closed || timedOut || stream.destroyed) {
        resolve(false);
        return;
      }
      if (stream.writableFinished) {
        resolve(true);
        return;
      }
      if (Date.now() > deadlineAt) {
        timedOut = true;
        resolve(false);
        return;
      }
      let timer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        stream.off('finish', onFinish);
        stream.off('close', onAbort);
        stream.off('error', onAbort);
      };
      const onFinish = () => {
        cleanup();
        resolve(!(closed || timedOut || Date.now() > deadlineAt));
      };
      const onAbort = () => {
        cleanup();
        resolve(false);
      };
      stream.once('finish', onFinish);
      stream.once('close', onAbort);
      stream.once('error', onAbort);
      if (Number.isFinite(deadlineAt)) {
        const rem = Math.max(1, deadlineAt - Date.now());
        timer = setTimeout(() => {
          timedOut = true;
          onAbort();
        }, rem);
      }
      try {
        stream.end();
      } catch {
        cleanup();
        resolve(false);
      }
    });

  const writeChunk = async (chunk: string): Promise<boolean> => {
    if (isStreamUnavailable()) return false;
    const canContinue = stream.write(chunk);
    if (!canContinue) {
      return await waitForDrain();
    }
    return true;
  };

  try {
    const { rounds, ...header } = series;
    const headerJson = JSON.stringify(header);
    if (!(await writeChunk(headerJson.slice(0, -1)))) return false;
    if (!(await writeChunk(',"rounds":['))) return false;
    for (let i = 0; i < rounds.length; i++) {
      if (isStreamUnavailable()) return false;
      if (i > 0 && !(await writeChunk(','))) return false;
      if (isStreamUnavailable()) return false;
      if (!(await writeChunk(JSON.stringify(rounds[i])))) return false;
      if ((i + 1) % 3 === 0) {
        await new Promise<void>((r) => setImmediate(r));
        if (isStreamUnavailable()) return false;
      }
    }
    if (!(await writeChunk(']}'))) return false;
    return await waitForFinish();
  } finally {
    stream.off('close', onClose);
    stream.off('error', onClose);
  }
}

export interface WorkerSettlementHandles<T> {
  once(event: 'message', cb: (msg: T) => void): unknown;
  once(event: 'error', cb: (err: unknown) => void): unknown;
  once(event: 'exit', cb: (code: number | null) => void): unknown;
  on?(event: string, cb: (...args: any[]) => void): unknown;
  off?(event: string, cb: (...args: any[]) => void): unknown;
  terminate?(): Promise<number> | unknown;
}

/**
 * Awaits a single worker result with explicit exit-0 premature shutdown, error,
 * abort, and timeout handling (awaiting worker termination/exit before settling on reject).
 */
export function settleBridgeWorker<Msg extends { ok: boolean; error?: string }, Out>(
  worker: WorkerSettlementHandles<Msg>,
  onSuccess: (msg: Msg) => Out,
  timeoutMs = 90_000,
  signal?: AbortSignal
): Promise<Out> {
  return new Promise<Out>((resolve, reject) => {
    let settled = false;
    let exited = false;
    let postSettleAttached = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const swallowPostSettleError = () => {
      // Prevents Node EventEmitter unhandled 'error' throws between settlement and worker exit.
    };

    const detachPostSettleListeners = () => {
      if (!postSettleAttached) return;
      postSettleAttached = false;
      worker.off?.('error', swallowPostSettleError);
      worker.off?.('exit', onPostSettleExit);
    };

    const onPostSettleExit = () => {
      exited = true;
      detachPostSettleListeners();
    };

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (signal) signal.removeEventListener('abort', onAbort);
      worker.off?.('message', onMessage);
      worker.off?.('error', onError);
      worker.off?.('exit', onExit);
      if (!exited && !postSettleAttached) {
        postSettleAttached = true;
        if (worker.on) {
          worker.on('error', swallowPostSettleError);
        } else {
          worker.once('error', swallowPostSettleError);
        }
        worker.once('exit', onPostSettleExit);
      }
    };

    const failAfterTerminate = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (exited || !worker.terminate) {
        reject(err);
        return;
      }
      let termRes: unknown;
      try {
        termRes = worker.terminate();
      } catch {
        reject(err);
        return;
      }
      if (termRes && typeof (termRes as Promise<unknown>).then === 'function') {
        (termRes as Promise<unknown>).then(
          () => reject(err),
          () => reject(err)
        );
      } else {
        reject(err);
      }
    };

    const failImmediate = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onMessage = (msg: Msg) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!msg?.ok) {
        reject(new Error(msg?.error || 'Worker failed to parse GRID series'));
        return;
      }
      try {
        resolve(onSuccess(msg));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    const onError = (err: unknown) => {
      failImmediate(err instanceof Error ? err : new Error(String(err)));
    };

    const onExit = (exitCode: number | null) => {
      exited = true;
      failImmediate(new Error(`GRID bridge worker exited prematurely with code ${exitCode ?? 'unknown'}`));
    };

    const onAbort = () => {
      const abortErr = new Error('GRID bridge worker aborted by caller') as Error & {
        statusCode?: number;
      };
      abortErr.name = 'AbortError';
      abortErr.statusCode = 499;
      failAfterTerminate(abortErr);
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }

    worker.once('message', onMessage);
    worker.once('error', onError);
    worker.once('exit', onExit);
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        failAfterTerminate(new Error(`GRID bridge worker timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    }
  });
}

export interface AsyncSemaphoreAcquireOptions {
  signal?: AbortSignal;
}

export interface AsyncSemaphore {
  acquire: (opts?: AsyncSemaphoreAcquireOptions) => Promise<void>;
  release: () => void;
  getState: () => { active: number; queued: number };
}

/**
 * Bounded FIFO concurrency semaphore with queue saturation (HTTP 503) and caller abort cleanup.
 */
export function createAsyncSemaphore(maxConcurrent: number, maxQueued: number): AsyncSemaphore {
  let active = 0;
  const waiters: Array<{
    resolve: () => void;
    reject: (err: Error) => void;
    cleanup?: () => void;
  }> = [];

  const acquire = (opts?: AsyncSemaphoreAcquireOptions): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (opts?.signal?.aborted) {
        const abortErr = new Error('Bridge request aborted before slot acquisition') as Error & {
          statusCode?: number;
        };
        abortErr.name = 'AbortError';
        abortErr.statusCode = 499;
        reject(abortErr);
        return;
      }

      if (active < maxConcurrent) {
        active++;
        resolve();
        return;
      }

      if (waiters.length >= maxQueued) {
        const busyErr = new Error('Bridge worker queue full; retry shortly') as Error & {
          statusCode?: number;
        };
        busyErr.statusCode = 503;
        reject(busyErr);
        return;
      }

      const waiter: {
        resolve: () => void;
        reject: (err: Error) => void;
        cleanup?: () => void;
      } = {
        resolve: () => {
          waiter.cleanup?.();
          resolve();
        },
        reject: (err: Error) => {
          waiter.cleanup?.();
          reject(err);
        },
      };

      if (opts?.signal) {
        const sig = opts.signal;
        const onAbort = () => {
          const idx = waiters.indexOf(waiter);
          if (idx !== -1) {
            waiters.splice(idx, 1);
            const abortErr = new Error('Bridge request aborted while queued') as Error & {
              statusCode?: number;
            };
            abortErr.name = 'AbortError';
            abortErr.statusCode = 499;
            waiter.reject(abortErr);
          }
        };
        sig.addEventListener('abort', onAbort, { once: true });
        waiter.cleanup = () => sig.removeEventListener('abort', onAbort);
      }

      waiters.push(waiter);
    });

  const release = () => {
    const next = waiters.shift();
    if (next) {
      next.resolve();
    } else {
      active = Math.max(0, active - 1);
    }
  };

  return {
    acquire,
    release,
    getState: () => ({ active, queued: waiters.length }),
  };
}

/**
 * Inserts an LRU cache entry bounded by maxEntries and tracked serialized UTF-8 byte budget.
 * Note: JavaScript objects referenced alongside `jsonText` are not measured by V8 heap size;
 * `maxSerializedBytes` bounds the known JSON string payload weight deterministically.
 */
export function evictAndInsertCache<V extends { byteLength: number }>(
  cache: Map<string, V>,
  key: string,
  entry: V,
  maxEntries: number,
  maxSerializedBytes: number,
  currentSerializedBytes: number
): number {
  const existing = cache.get(key);
  let nextBytes = currentSerializedBytes;
  if (existing) {
    nextBytes = Math.max(0, nextBytes - existing.byteLength);
    cache.delete(key);
  }
  if (entry.byteLength > maxSerializedBytes) {
    return nextBytes;
  }
  while (
    cache.size >= maxEntries ||
    (cache.size > 0 && nextBytes + entry.byteLength > maxSerializedBytes)
  ) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = cache.get(oldestKey);
    if (evicted) nextBytes = Math.max(0, nextBytes - evicted.byteLength);
    cache.delete(oldestKey);
  }
  cache.set(key, entry);
  return nextBytes + entry.byteLength;
}
