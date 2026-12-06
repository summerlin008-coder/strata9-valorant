import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { Worker } from 'node:worker_threads';
import { describe, expect, it, vi } from 'vitest';
import {
  createAsyncSemaphore,
  dedupedInFlight,
  dedupedSharedLoad,
  evictAndInsertCache,
  isWithinBaseDir,
  readContainedCsvRecordsAsync,
  settleBridgeWorker,
  writeSeriesJsonYielding,
  type SharedLoadEntry,
} from '../../scripts/gridBridgeHelpers';
import { readContainedRegularFile } from '../../scripts/gridBridgeWorker';
import { createGridBridgeMiddleware } from '../../vite.config';
import { BUILTIN_SERIES } from './sampleData';

describe('gridBridgeHelpers & gridBridgeWorker — Containment, Limits, Dedupe & Backpressure', () => {
  it('enforces realpath + O_NOFOLLOW containment and rejects oversized files/CSVs distinctly', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'strata9-bridge-sec-'));
    try {
      const dataRoot = path.join(tmp, 'data-root');
      const outsideRoot = path.join(tmp, 'outside-secret');
      fs.mkdirSync(dataRoot, { recursive: true });
      fs.mkdirSync(outsideRoot, { recursive: true });

      const validFile = path.join(dataRoot, 'valid.jsonl');
      const secretFile = path.join(outsideRoot, 'secret.txt');
      const escapingSymlink = path.join(dataRoot, 'escape.jsonl');
      const internalSymlink = path.join(dataRoot, 'alias.jsonl');
      fs.writeFileSync(validFile, '{"ok":true}\n', 'utf8');
      fs.writeFileSync(secretFile, 'top-secret', 'utf8');
      fs.symlinkSync(secretFile, escapingSymlink);
      fs.symlinkSync(validFile, internalSymlink);

      const canonicalRoot = fs.realpathSync(dataRoot);

      // Valid regular file passes
      const bytes = readContainedRegularFile(canonicalRoot, validFile, 1024);
      expect(new TextDecoder().decode(bytes)).toContain('"ok":true');

      // Both escaping and in-root leaf symlinks rejected (O_NOFOLLOW + containment)
      expect(() => readContainedRegularFile(canonicalRoot, escapingSymlink, 1024)).toThrow(
        /outside STL_DATA_DIR/i
      );
      expect(() => readContainedRegularFile(canonicalRoot, internalSymlink, 1024)).toThrow(
        /symlink/i
      );

      // File size exceeding maxBytes limit rejected on open fd
      expect(() => readContainedRegularFile(canonicalRoot, validFile, 4)).toThrow(/limit/i);

      // CSV reader: missing returns null cleanly; oversized or over-row-limit throws explicitly
      expect(
        await readContainedCsvRecordsAsync(canonicalRoot, path.join(dataRoot, 'missing.csv'))
      ).toBeNull();

      const bigCsv = path.join(dataRoot, 'series.csv');
      fs.writeFileSync(bigCsv, 'series_id,map\n1,ascent\n2,haven\n3,bind\n', 'utf8');
      await expect(readContainedCsvRecordsAsync(canonicalRoot, bigCsv, 10, 50)).rejects.toThrow(
        /byte limit/i
      );
      await expect(readContainedCsvRecordsAsync(canonicalRoot, bigCsv, 4096, 2)).rejects.toThrow(
        /row limit/i
      );
      await expect(
        readContainedCsvRecordsAsync(canonicalRoot, bigCsv, 4096, 10, 8, 64)
      ).rejects.toThrow(/line exceeds/i);
      await expect(
        readContainedCsvRecordsAsync(canonicalRoot, bigCsv, 4096, 10, 4096, 1)
      ).rejects.toThrow(/column limit/i);

      // Symlinked CSV and non-regular directories rejected cleanly before open
      const csvSymlink = path.join(dataRoot, 'link.csv');
      fs.symlinkSync(bigCsv, csvSymlink);
      await expect(readContainedCsvRecordsAsync(canonicalRoot, csvSymlink)).rejects.toThrow(
        /symlink/i
      );
      const subDir = path.join(dataRoot, 'not-a-file');
      fs.mkdirSync(subDir);
      expect(() => readContainedRegularFile(canonicalRoot, subDir, 4096)).toThrow(
        /not a regular file/i
      );
      await expect(readContainedCsvRecordsAsync(canonicalRoot, subDir)).rejects.toThrow(
        /not a regular file/i
      );

      const validRows = await readContainedCsvRecordsAsync(canonicalRoot, bigCsv, 4096, 10);
      expect(validRows).toHaveLength(3);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('deduplicates simultaneous cold in-flight calls (including sync throw) and honors drain/finish/error without listener leaks', async () => {
    const inFlight = new Map<string, Promise<string>>();
    let workerStarts = 0;
    const run = () =>
      dedupedInFlight(inFlight, '2775984:1', async () => {
        workerStarts++;
        await new Promise((r) => setTimeout(r, 20));
        return 'parsed-series';
      });

    const [a, b, c] = await Promise.all([run(), run(), run()]);
    expect(a).toBe('parsed-series');
    expect(b).toBe('parsed-series');
    expect(c).toBe('parsed-series');
    expect(workerStarts).toBe(1);
    expect(inFlight.size).toBe(0);

    // Synchronous throw inside factory still shares single in-flight promise across sync callers and cleans map
    let syncThrows = 0;
    const runFail = () =>
      dedupedInFlight(inFlight, 'boom:1', () => {
        syncThrows++;
        throw new Error('sync factory boom');
      });
    const p1 = runFail();
    const p2 = runFail();
    expect(p1).toBe(p2);
    await expect(p1).rejects.toThrow(/sync factory boom/);
    expect(syncThrows).toBe(1);
    expect(inFlight.size).toBe(0);

    // Slow throttled consumer (highWaterMark=16, async final delay) waits for 'finish' and leaks zero listeners
    const chunks: string[] = [];
    let drainPauses = 0;
    let finishedObserved = false;
    const slowSink = new Writable({
      highWaterMark: 16,
      write(chunk, _enc, cb) {
        chunks.push(chunk.toString('utf8'));
        drainPauses++;
        setTimeout(cb, 2);
      },
      final(cb) {
        setTimeout(() => {
          finishedObserved = true;
          cb();
        }, 12);
      },
    });
    const ok = await writeSeriesJsonYielding(slowSink, BUILTIN_SERIES.ascent);
    expect(ok).toBe(true);
    expect(finishedObserved).toBe(true);
    expect(drainPauses).toBeGreaterThan(2);
    expect(slowSink.listenerCount('drain')).toBe(0);
    expect(slowSink.listenerCount('close')).toBe(0);
    expect(slowSink.listenerCount('error')).toBe(0);
    const decoded = JSON.parse(chunks.join(''));
    expect(decoded.rounds).toHaveLength(BUILTIN_SERIES.ascent.rounds.length);

    // Stream emitting an error during backpressure resolves false cleanly
    const errorSink = new Writable({
      highWaterMark: 16,
      write(_chunk, _enc, cb) {
        setTimeout(() => cb(new Error('disk full')), 2);
      },
    });
    const errOk = await writeSeriesJsonYielding(errorSink, BUILTIN_SERIES.ascent);
    expect(errOk).toBe(false);

    // Early client close aborts serialization cleanly
    let writesAfterClose = 0;
    const abortedSink = new Writable({
      highWaterMark: 16,
      write(_chunk, _enc, cb) {
        writesAfterClose++;
        if (writesAfterClose === 2) {
          setImmediate(() => abortedSink.destroy());
        }
        setTimeout(cb, 3);
      },
    });
    const abortedOk = await writeSeriesJsonYielding(abortedSink, BUILTIN_SERIES.ascent);
    expect(abortedOk).toBe(false);
    expect(writesAfterClose).toBeLessThan(BUILTIN_SERIES.ascent.rounds.length + 2);

    // Root '/' containment edge case, prefix collision guard, & filename '..ok.json' non-escape guard
    expect(isWithinBaseDir(path.sep, `${path.sep}var${path.sep}data.csv`)).toBe(true);
    expect(isWithinBaseDir('/srv/data', '/srv/data-evil/secret.csv')).toBe(false);
    expect(isWithinBaseDir('/srv/data', '/srv/data/ok.csv')).toBe(true);
    expect(isWithinBaseDir('/srv/data', '/srv/data')).toBe(false);
    expect(isWithinBaseDir('/srv/data', '/srv/data/..ok.json')).toBe(true);

    // CSV edge cases: CRLF split RIGHT across 65,536-byte chunk boundary + patterned >65,536-byte field + unterminated EOF
    const tmpCsvDir = fs.mkdtempSync(path.join(os.tmpdir(), 'strata9-csv-edge-'));
    try {
      const rootCsv = fs.realpathSync(tmpCsvDir);
      const patternA = 'wxyz'.repeat(16400); // 65,600 bytes non-uniform pattern
      const patternB = 'abcd0123'.repeat(8750); // 70,000 bytes non-uniform pattern
      const headerLine = 'id,pad\r\n';
      // Arrange row 1 so `\r` lands at exact byte 65,535 and `\n` lands at byte 65,536
      const row1Prefix = '1,';
      const fillToBoundary = 65535 - Buffer.byteLength(headerLine + row1Prefix, 'utf8');
      const boundaryField = 'p'.repeat(fillToBoundary);
      const crossChunkCsv = path.join(tmpCsvDir, 'cross.csv');
      fs.writeFileSync(
        crossChunkCsv,
        `${headerLine}${row1Prefix}${boundaryField}\r\n2,${patternA}\r\n3,${patternB}\r\n4,tail-without-nl`,
        'utf8'
      );
      const crossRows = await readContainedCsvRecordsAsync(rootCsv, crossChunkCsv, 1024 * 1024, 10, 128 * 1024);
      expect(crossRows).toHaveLength(4);
      expect(crossRows![0].pad).toBe(boundaryField);
      expect(crossRows![1].pad).toBe(patternA);
      expect(crossRows![2].pad).toBe(patternB);
      expect(crossRows![3].pad).toBe('tail-without-nl');

      const blankFloodCsv = path.join(tmpCsvDir, 'blanks.csv');
      fs.writeFileSync(blankFloodCsv, `a,b\n${'\n'.repeat(10020)}1,2\n`, 'utf8');
      await expect(readContainedCsvRecordsAsync(rootCsv, blankFloodCsv, 1024 * 1024, 5)).rejects.toThrow(
        /physical line limit/i
      );
    } finally {
      fs.rmSync(tmpCsvDir, { recursive: true, force: true });
    }

    // Synchronous throw in stream.end() leaves zero extra listeners relative to baseline
    const throwEndSink = new Writable({
      write(_chunk, _enc, cb) {
        cb();
      },
    });
    const baseClose = throwEndSink.listenerCount('close');
    const baseError = throwEndSink.listenerCount('error');
    const baseFinish = throwEndSink.listenerCount('finish');
    throwEndSink.end = (() => {
      throw new Error('sync end failure');
    }) as any;
    const throwEndOk = await writeSeriesJsonYielding(throwEndSink, BUILTIN_SERIES.ascent);
    expect(throwEndOk).toBe(false);
    expect(throwEndSink.listenerCount('close')).toBe(baseClose);
    expect(throwEndSink.listenerCount('error')).toBe(baseError);
    expect(throwEndSink.listenerCount('finish')).toBe(baseFinish);

    // Production settleBridgeWorker directly tested with real Node Worker: exit 0 before message, ok=false, & ok=true
    const exitZeroWorker = new Worker('process.exit(0)', { eval: true });
    await expect(settleBridgeWorker(exitZeroWorker, (m) => m)).rejects.toThrow(
      /exited prematurely with code 0/
    );

    const errWorker = new Worker(
      'const { parentPort } = require("worker_threads"); parentPort.postMessage({ ok: false, error: "bad feed" });',
      { eval: true }
    );
    await expect(settleBridgeWorker(errWorker, (m) => m)).rejects.toThrow(/bad feed/);

    const okWorker = new Worker(
      'const { parentPort } = require("worker_threads"); parentPort.postMessage({ ok: true, val: 42 });',
      { eval: true }
    );
    await expect(
      settleBridgeWorker<{ ok: boolean; error?: string; val?: number }, number>(
        okWorker,
        (m) => m.val ?? 0
      )
    ).resolves.toBe(42);

    // Production createAsyncSemaphore directly tested for cap=1, queue=1, 503 overflow, and AbortSignal cancellation
    const sem = createAsyncSemaphore(1, 1);
    await sem.acquire();
    const ac = new AbortController();
    const abortedWait = sem.acquire({ signal: ac.signal });
    const overflow = sem.acquire();
    await expect(overflow).rejects.toMatchObject({ statusCode: 503 });
    ac.abort();
    await expect(abortedWait).rejects.toMatchObject({ name: 'AbortError' });
    expect(sem.getState().queued).toBe(0);
    sem.release();
    expect(sem.getState().active).toBe(0);

    // Production evictAndInsertCache bounded by maxEntries and maxSerializedBytes
    const cache = new Map<string, { byteLength: number; v: string }>();
    let totalBytes = 0;
    totalBytes = evictAndInsertCache(cache, 'k1', { byteLength: 60, v: 'a' }, 2, 100, totalBytes);
    totalBytes = evictAndInsertCache(cache, 'k2', { byteLength: 50, v: 'b' }, 2, 100, totalBytes);
    expect(cache.has('k1')).toBe(false);
    expect(cache.has('k2')).toBe(true);
    expect(totalBytes).toBe(50);
    // Single entry exceeding maxSerializedBytes is not cached
    totalBytes = evictAndInsertCache(cache, 'huge', { byteLength: 200, v: 'big' }, 2, 100, totalBytes);
    expect(cache.has('huge')).toBe(false);
    expect(totalBytes).toBe(50);

    // Ref-counted dedupedSharedLoad: client A aborting never fails client B or aborts worker; last client aborting DOES abort worker & evicts key
    const sharedMap = new Map<string, SharedLoadEntry<string>>();
    let observedWorkerAbort = false;
    let resolveLeader!: (val: string) => void;
    const acA = new AbortController();
    const acB = new AbortController();

    const pA = dedupedSharedLoad(
      sharedMap,
      'shared:1',
      (sharedSignal) =>
        new Promise<string>((res) => {
          sharedSignal.addEventListener('abort', () => {
            observedWorkerAbort = true;
          });
          resolveLeader = res;
        }),
      acA.signal
    );
    const pB = dedupedSharedLoad(
      sharedMap,
      'shared:1',
      () => Promise.resolve('should-not-spawn-second'),
      acB.signal
    );

    await Promise.resolve();
    acA.abort();
    await expect(pA).rejects.toMatchObject({ name: 'AbortError' });
    expect(observedWorkerAbort).toBe(false);
    expect(sharedMap.has('shared:1')).toBe(true);
    resolveLeader('ok-for-b');
    await expect(pB).resolves.toBe('ok-for-b');
    expect(sharedMap.size).toBe(0);

    // Lone caller abort aborts sharedSignal and evicts key immediately
    let loneAborted = false;
    const loneAc = new AbortController();
    const pLone = dedupedSharedLoad(
      sharedMap,
      'lone:1',
      (sig) =>
        new Promise<string>((_res, rej) => {
          sig.addEventListener('abort', () => {
            loneAborted = true;
            rej(new Error('worker terminated'));
          });
        }),
      loneAc.signal
    );
    await Promise.resolve();
    loneAc.abort();
    await expect(pLone).rejects.toMatchObject({ name: 'AbortError' });
    expect(loneAborted).toBe(true);
    expect(sharedMap.has('lone:1')).toBe(false);

    // Worker AbortSignal termination awaits terminate() promise before rejecting
    let terminateFinished = false;
    const stalledWorker = new Worker(
      'setInterval(() => {}, 1000);',
      { eval: true }
    );
    const origTerminate = stalledWorker.terminate.bind(stalledWorker);
    stalledWorker.terminate = (async () => {
      const code = await origTerminate();
      terminateFinished = true;
      return code;
    }) as any;
    const abortSig = new AbortController();
    const settledAbort = settleBridgeWorker(stalledWorker, (m) => m, 10_000, abortSig.signal);
    setTimeout(() => abortSig.abort(), 20);
    await expect(settledAbort).rejects.toMatchObject({ name: 'AbortError' });
    expect(terminateFinished).toBe(true);

    // writeSeriesJsonYielding enforces streamDeadlineMs cleanly on backpressured non-draining sink
    const neverDrainSink = new Writable({
      highWaterMark: 16,
      write(_chunk, _enc, _cb) {
        // Deliberately never invoke callback -> backpressure stall
      },
    });
    const deadlineOk = await writeSeriesJsonYielding(neverDrainSink, BUILTIN_SERIES.ascent, 25);
    expect(deadlineOk).toBe(false);

    // writeSeriesJsonYielding enforces streamDeadlineMs even when writes drain but final(cb) stalls
    const stalledFinalSink = new Writable({
      highWaterMark: 1024 * 1024,
      write(_chunk, _enc, cb) {
        cb();
      },
      final(_cb) {
        // Deliberately never invoke final callback
      },
    });
    const finalDeadlineOk = await writeSeriesJsonYielding(stalledFinalSink, BUILTIN_SERIES.ascent, 25);
    expect(finalDeadlineOk).toBe(false);
    expect(stalledFinalSink.listenerCount('finish')).toBe(0);
    expect(stalledFinalSink.listenerCount('close')).toBe(0);

    // Post-result worker error emitted before exit is swallowed cleanly without crashing host process
    const postErrWorker = new Worker(
      'const { parentPort } = require("worker_threads"); parentPort.postMessage({ ok: true, val: 7 }); setTimeout(() => { throw new Error("post-result async boom"); }, 10);',
      { eval: true }
    );
    const postExitDone = new Promise<void>((res) => postErrWorker.once('exit', () => res()));
    await expect(
      settleBridgeWorker<{ ok: boolean; error?: string; val?: number }, number>(
        postErrWorker,
        (m) => m.val ?? 0
      )
    ).resolves.toBe(7);
    await postExitDone;

    // Real loopback HTTP middleware integration: 2-client concurrent disconnect dedupe + /api/grid/aggregate partial 404 cancel
    const bridgeTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'strata9-http-bridge-'));
    const server = http.createServer((req, res) => {
      middleware(req, res, () => {
        res.statusCode = 404;
        res.end('Not Found');
      });
    });
    const middleware = createGridBridgeMiddleware(bridgeTmp);
    try {
      fs.mkdirSync(path.join(bridgeTmp, 'val'), { recursive: true });
      fs.mkdirSync(path.join(bridgeTmp, 'meta'), { recursive: true });
      const baseGame = {
        id: 'g-http',
        sequenceNumber: 1,
        map: { name: 'ascent' },
        segments: [{ sequenceNumber: 1 }],
        teams: [
          { id: '79', name: 'Cloud9', side: 'defender', score: 0, players: [{ id: '101', name: 'OXY', character: { id: 'jett' }, alive: true, position: { x: 2000, y: -5000 }, currentHealth: 100 }] },
          { id: '1079', name: 'Sentinels', side: 'attacker', score: 0, players: [{ id: '201', name: 'zekken', character: { id: 'raze' }, alive: true, position: { x: -3500, y: 3500 }, currentHealth: 100 }] },
        ],
      };
      const feedLines = [
        JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '111', events: [{ id: 'e1', type: 'game-started-round', seriesState: { games: [baseGame] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '111', events: [{ id: 'e2', type: 'round-ended-freezetime', seriesState: { games: [baseGame] } }] }),
        JSON.stringify({ occurredAt: '2025-05-01T10:00:20.000Z', seriesId: '111', events: [{ id: 'e3', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ ...baseGame, finished: true, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
      ].join('\n');
      fs.writeFileSync(path.join(bridgeTmp, 'val', '111.jsonl'), feedLines, 'utf8');
      fs.writeFileSync(
        path.join(bridgeTmp, 'val', 'series.csv'),
        'series_id,event,stage,file,scheduled_start\n111,Test Event,Main,val/111.jsonl,2025-05-01\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(bridgeTmp, 'meta', 'games.csv'),
        'series_id,game_number,title,session_valid,finished,map,team1_name,team1_score,team2_name,team2_score,patch,started_at\n111,1,val,True,True,ascent,Cloud9,1,Sentinels,0,10.0,2025-05-01\n',
        'utf8'
      );

      await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 2-client concurrent /api/grid/match: client A aborts early while client B receives 200 JSON cleanly
      const abortCtrlA = new AbortController();
      const reqAPromise = fetch(`${baseUrl}/api/grid/match?seriesId=111&gameNumber=1`, {
        signal: abortCtrlA.signal,
      }).catch((e) => e);
      const reqBPromise = fetch(`${baseUrl}/api/grid/match?seriesId=111&gameNumber=1`);
      setTimeout(() => abortCtrlA.abort(), 5);
      const [resA, resB] = await Promise.all([reqAPromise, reqBPromise]);
      expect((resA as Error).name).toBe('AbortError');
      expect((resB as Response).status).toBe(200);
      const bodyB = (await (resB as Response).json()) as any;
      expect(bodyB.seriesId).toBe('111');
      expect(bodyB.rounds).toHaveLength(1);

      // /api/grid/aggregate partial 404 aborts sibling child cleanly & releases aggregate semaphore
      const badAggRes = await fetch(`${baseUrl}/api/grid/aggregate?items=111:1,999:1`);
      expect(badAggRes.status).toBe(404);

      // Host / Origin / Sec-Fetch-Site CSRF & DNS-rebinding guards return 403
      const badOriginRes = await fetch(`${baseUrl}/api/grid/catalog`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(badOriginRes.status).toBe(403);

      const crossSiteRes = await fetch(`${baseUrl}/api/grid/catalog`, {
        headers: { 'Sec-Fetch-Site': 'cross-site' },
      });
      expect(crossSiteRes.status).toBe(403);

      const evilHostRes = await new Promise<number>((res, rej) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port: addr.port,
            path: '/api/grid/catalog',
            headers: { Host: 'rebind.evil.com:4197' },
          },
          (r) => {
            r.resume();
            res(r.statusCode ?? 0);
          }
        );
        req.on('error', rej);
        req.end();
      });
      expect(evilHostRes).toBe(403);

      const catRes = await fetch(`${baseUrl}/api/grid/catalog`);
      expect(catRes.status).toBe(200);

      // CSV premature truncated EOF fails closed instead of returning partial rows
      const csvPath = path.join(bridgeTmp, 'val', 'series.csv');
      const realCsvStat = fs.lstatSync(csvPath);
      const openSpy = vi.spyOn(fs.promises, 'open').mockImplementation(async () => {
        let called = false;
        return {
          stat: async () => ({ ...realCsvStat, size: 120, isFile: () => true }),
          read: async (buf: Buffer) => {
            if (called) return { bytesRead: 0, buffer: buf };
            called = true;
            const n = buf.write('series_id,event\n111,Test\n', 0, 'utf8');
            return { bytesRead: n, buffer: buf };
          },
          close: async () => {},
        } as any;
      });
      try {
        await expect(readContainedCsvRecordsAsync(bridgeTmp, csvPath)).rejects.toThrow(
          /Unexpected EOF reading CSV/
        );
      } finally {
        openSpy.mockRestore();
      }
    } finally {
      await new Promise<void>((res) => server.close(() => res()));
      fs.rmSync(bridgeTmp, { recursive: true, force: true });
    }
  });
});
