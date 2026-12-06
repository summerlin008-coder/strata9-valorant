import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Worker } from 'node:worker_threads';
import { build as esbuildBuild } from 'esbuild';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import {
  createAsyncSemaphore,
  dedupedSharedLoad,
  evictAndInsertCache,
  isWithinBaseDir,
  readContainedCsvRecordsAsync,
  settleBridgeWorker,
  writeSeriesJsonYielding,
  type SharedLoadEntry,
} from './scripts/gridBridgeHelpers';
import { mergeSeriesForScouting } from './src/engine/matchAggregator';
import { DEFAULT_MAX_DECODED_BYTES } from './src/engine/realGridParser';
import { normalizeMapId } from './src/maps/mapGeometry';
import type { GridCatalogItem, MatchSeries } from './src/types/telemetry';

const MAX_GRID_CACHE_ENTRIES = 16;
/** Bounded serialized JSON payload budget in LRU cache (companion parsed objects live alongside cached entries). */
const MAX_CACHE_SERIALIZED_BYTES = 192 * 1024 * 1024;
const MAX_GRID_FILE_BYTES = 100 * 1024 * 1024;
const MAX_AGGREGATE_ITEMS = 6;
const MAX_CONCURRENT_WORKERS = 2;
const MAX_QUEUED_WORKERS = 8;
const MAX_CONCURRENT_AGGREGATES = 2;
const MAX_QUEUED_AGGREGATES = 6;

function isLoopbackRemoteAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

async function resolveContainedFileAsync(
  canonicalBaseDir: string,
  candidatePath: string
): Promise<string | null> {
  try {
    const lst = await fs.promises.lstat(candidatePath);
    if (lst.isSymbolicLink() || !lst.isFile()) return null;
    const real = await fs.promises.realpath(candidatePath);
    if (!isWithinBaseDir(canonicalBaseDir, real)) return null;
    return real;
  } catch (err: any) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return null;
    }
    throw err;
  }
}

interface CatalogPaths {
  feedAbs: string;
  supAbs: string | null;
}

interface CachedMatchEntry {
  series: MatchSeries;
  jsonText: string;
  byteLength: number;
}

interface CatalogSnapshot {
  available: boolean;
  totalCatalogSeries: number;
  localMatches: GridCatalogItem[];
  byKey: Map<string, GridCatalogItem>;
  pathByKey: Map<string, CatalogPaths>;
  canonicalDataDir: string;
}

export function createGridBridgeMiddleware(dataDirOverride?: string) {
  const rawDataDir =
    dataDirOverride ??
    (process.env.STL_DATA_DIR
      ? process.env.STL_DATA_DIR
      : path.resolve(__dirname, '../stl-hackathon-2026-grid-starter'));

  const matchCache = new Map<string, CachedMatchEntry>();
  let cacheSerializedBytes = 0;
  const inFlightLoads = new Map<string, SharedLoadEntry<CachedMatchEntry | null>>();
  let catalogCache: CatalogSnapshot | null = null;
  let inFlightCatalog: Promise<CatalogSnapshot> | null = null;

  // Prebuild worker bundle asynchronously at bridge startup so first request never stalls
  const workerBundlePromise: Promise<string> = esbuildBuild({
    entryPoints: [path.resolve(__dirname, 'scripts/gridBridgeWorker.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    external: ['node:*'],
  }).then((out) => out.outputFiles[0].text);
  workerBundlePromise.catch(() => {
    // Surfaced on worker invocation if build fails
  });

  const workerSemaphore = createAsyncSemaphore(MAX_CONCURRENT_WORKERS, MAX_QUEUED_WORKERS);
  const aggregateSemaphore = createAsyncSemaphore(MAX_CONCURRENT_AGGREGATES, MAX_QUEUED_AGGREGATES);

  const parseInWorker = async (
    job: {
      canonicalDataDir: string;
      feedAbs: string;
      supAbs: string | null;
      gameNumber: number;
      tournament: string;
      stage?: string;
      date?: string;
      patch?: string;
    },
    signal?: AbortSignal
  ): Promise<CachedMatchEntry> => {
    await workerSemaphore.acquire({ signal });
    let w: Worker | null = null;
    let workerExited = false;
    let exitPromise: Promise<void> | null = null;
    try {
      const code = await workerBundlePromise;
      if (signal?.aborted) {
        const abortErr = new Error('Bridge worker aborted before start') as Error & {
          statusCode?: number;
        };
        abortErr.name = 'AbortError';
        abortErr.statusCode = 499;
        throw abortErr;
      }
      w = new Worker(code, {
        eval: true,
        workerData: {
          ...job,
          mapsDir: path.resolve(__dirname, 'public/maps'),
          maxFileBytes: MAX_GRID_FILE_BYTES,
          maxDecodedBytes: DEFAULT_MAX_DECODED_BYTES,
        },
      });
      const workerRef = w;
      const swallowWorkerError = () => {};
      workerRef.on('error', swallowWorkerError);
      exitPromise = new Promise<void>((resolveExit) => {
        workerRef.once('exit', () => {
          workerExited = true;
          workerRef.off('error', swallowWorkerError);
          resolveExit();
        });
      });
      return await settleBridgeWorker<
        { ok: boolean; series?: MatchSeries; jsonText?: string; error?: string },
        CachedMatchEntry
      >(
        w,
        (msg) => {
          if (!msg.series || !msg.jsonText) {
            throw new Error(msg.error || 'Worker returned empty GRID series payload');
          }
          return {
            series: msg.series,
            jsonText: msg.jsonText,
            byteLength: Buffer.byteLength(msg.jsonText, 'utf8'),
          };
        },
        90_000,
        signal
      );
    } finally {
      if (w && !workerExited && exitPromise) {
        await Promise.race([exitPromise, new Promise<void>((r) => setTimeout(r, 150))]);
        if (!workerExited) {
          await w.terminate().catch(() => {});
          await exitPromise;
        }
      }
      workerSemaphore.release();
    }
  };

  const getCatalogAsync = async (): Promise<CatalogSnapshot> => {
    if (catalogCache) return catalogCache;
    if (inFlightCatalog) return inFlightCatalog;

    inFlightCatalog = (async (): Promise<CatalogSnapshot> => {
      let canonicalDataDir: string;
      try {
        canonicalDataDir = await fs.promises.realpath(rawDataDir);
      } catch (err: any) {
        if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
          catalogCache = {
            available: false,
            totalCatalogSeries: 0,
            localMatches: [],
            byKey: new Map(),
            pathByKey: new Map(),
            canonicalDataDir: path.resolve(rawDataDir),
          };
          return catalogCache;
        }
        throw err;
      }

      const [seriesRows, gamesRows] = await Promise.all([
        readContainedCsvRecordsAsync(canonicalDataDir, path.join(canonicalDataDir, 'val/series.csv')),
        readContainedCsvRecordsAsync(canonicalDataDir, path.join(canonicalDataDir, 'meta/games.csv')),
      ]);
      if (!seriesRows || !gamesRows) {
        catalogCache = {
          available: false,
          totalCatalogSeries: 0,
          localMatches: [],
          byKey: new Map(),
          pathByKey: new Map(),
          canonicalDataDir,
        };
        return catalogCache;
      }
      const seriesById = new Map<string, Record<string, string>>();
      for (const s of seriesRows) {
        seriesById.set(s.series_id, s);
      }

      const localMatches: GridCatalogItem[] = [];
      const byKey = new Map<string, GridCatalogItem>();
      const pathByKey = new Map<string, CatalogPaths>();

      for (const g of gamesRows) {
        if (g.title !== 'val' || g.session_valid !== 'True' || g.finished !== 'True') continue;
        const s = seriesById.get(g.series_id);
        if (!s || !s.file) continue;

        const feedAbs = await resolveContainedFileAsync(
          canonicalDataDir,
          path.join(canonicalDataDir, s.file)
        );
        if (!feedAbs) continue;

        const supAbs = s.ability_supplement
          ? await resolveContainedFileAsync(
              canonicalDataDir,
              path.join(canonicalDataDir, s.ability_supplement)
            )
          : null;

        const hasAbilitySupplement = Boolean(supAbs);
        const isCloud9 =
          g.team1_name.toLowerCase().includes('cloud9') ||
          g.team2_name.toLowerCase().includes('cloud9');
        const isGameChangers = s.event.toLowerCase().includes('game changers');
        const itemDate = (s.scheduled_start || g.started_at || '').slice(0, 10);
        const isPreStage2Playoffs2025 =
          s.event.includes('VCT Americas') &&
          s.event.includes('2025') &&
          itemDate < '2025-08-20';

        const item: GridCatalogItem = {
          seriesId: g.series_id,
          gameNumber: Number(g.game_number) || 1,
          map: normalizeMapId(g.map),
          event: s.event,
          stage: s.stage,
          date: itemDate,
          patch: g.patch || '',
          team1Name: g.team1_name,
          team1Score: Number(g.team1_score) || 0,
          team2Name: g.team2_name,
          team2Score: Number(g.team2_score) || 0,
          hasAbilitySupplement,
          isCloud9,
          isGameChangers,
          sampleRateHz: isPreStage2Playoffs2025 ? 1 : 5,
        };
        const cacheKey = `${item.seriesId}:${item.gameNumber}`;
        localMatches.push(item);
        byKey.set(cacheKey, item);
        pathByKey.set(cacheKey, { feedAbs, supAbs });
      }

      localMatches.sort((a, b) => {
        if (a.isCloud9 !== b.isCloud9) return a.isCloud9 ? -1 : 1;
        if (a.seriesId === '2775984' && a.gameNumber === 1) return -1;
        if (b.seriesId === '2775984' && b.gameNumber === 1) return 1;
        return b.date.localeCompare(a.date) || a.gameNumber - b.gameNumber;
      });

      catalogCache = {
        available: localMatches.length > 0,
        totalCatalogSeries: seriesRows.length,
        localMatches,
        byKey,
        pathByKey,
        canonicalDataDir,
      };
      return catalogCache;
    })();

    try {
      return await inFlightCatalog;
    } finally {
      inFlightCatalog = null;
    }
  };

  // Warm catalog cache asynchronously without blocking server startup
  getCatalogAsync().catch(() => {});

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const urlStr = req.url || '';
    if (!urlStr.startsWith('/api/grid/')) {
      next();
      return;
    }

    if (
      process.env.STRATA9_ALLOW_REMOTE_GRID !== 'true' &&
      !isLoopbackRemoteAddress(req.socket?.remoteAddress)
    ) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Local GRID bridge restricted to loopback clients' }));
      return;
    }

    // Reject foreign Host headers and cross-site browser origins/fetch-metadata before catalog/worker dispatch
    if (process.env.STRATA9_ALLOW_REMOTE_GRID !== 'true') {
      const hostHdr = String(req.headers.host ?? '');
      const hostname = hostHdr.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
      if (hostHdr && hostname !== '127.0.0.1' && hostname !== 'localhost' && hostname !== '::1') {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Disallowed Host header for local GRID bridge' }));
        return;
      }
      const fetchSite = String(req.headers['sec-fetch-site'] ?? '').toLowerCase();
      if (fetchSite === 'cross-site') {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Cross-site requests to local GRID bridge rejected' }));
        return;
      }
      const originHdr = req.headers.origin;
      if (originHdr) {
        try {
          const origUrl = new URL(originHdr);
          const origHost = origUrl.hostname.replace(/^\[|\]$/g, '').toLowerCase();
          if (
            (origHost !== '127.0.0.1' && origHost !== 'localhost' && origHost !== '::1') ||
            (hostHdr && origUrl.host.toLowerCase() !== hostHdr.toLowerCase())
          ) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Disallowed browser Origin for local GRID bridge' }));
            return;
          }
        } catch {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Malformed browser Origin for local GRID bridge' }));
          return;
        }
      }
    }

    const url = new URL(urlStr, 'http://localhost');

    if (url.pathname === '/api/grid/catalog') {
      getCatalogAsync()
        .then(({ available, totalCatalogSeries, localMatches }) => {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ available, totalCatalogSeries, localMatches }));
        })
        .catch((err) => {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: String(err) }));
        });
      return;
    }

    const loadOneSeriesAsync = async (
      seriesId: string,
      gameNumber: number,
      signal?: AbortSignal
    ): Promise<CachedMatchEntry | null> => {
      const cacheKey = `${seriesId}:${gameNumber}`;
      const cached = matchCache.get(cacheKey);
      if (cached) {
        matchCache.delete(cacheKey);
        matchCache.set(cacheKey, cached);
        return cached;
      }

      // Register ref-counted shared load BEFORE awaiting catalog discovery to prevent duplicate workers
      // while ensuring an individual client disconnect cannot abort other waiting callers.
      return dedupedSharedLoad(
        inFlightLoads,
        cacheKey,
        async (sharedSignal) => {
          const cat = await getCatalogAsync();
          const meta = cat.byKey.get(cacheKey);
          const paths = cat.pathByKey.get(cacheKey);
          if (!meta || !paths) return null;

          const entry = await parseInWorker(
            {
              canonicalDataDir: cat.canonicalDataDir,
              feedAbs: paths.feedAbs,
              supAbs: paths.supAbs,
              gameNumber,
              tournament: meta.event || 'VCT Official GRID Telemetry',
              stage: meta.stage,
              date: meta.date,
              patch: meta.patch,
            },
            sharedSignal
          );
          cacheSerializedBytes = evictAndInsertCache(
            matchCache,
            cacheKey,
            entry,
            MAX_GRID_CACHE_ENTRIES,
            MAX_CACHE_SERIALIZED_BYTES,
            cacheSerializedBytes
          );
          return entry;
        },
        signal
      );
    };

    const createReqAbortSignal = () => {
      const ac = new AbortController();
      const onReqClose = () => {
        if (!req.complete || !res.writableEnded) {
          ac.abort();
        }
      };
      req.once('aborted', () => ac.abort());
      res.once('close', onReqClose);
      return ac.signal;
    };

    if (url.pathname === '/api/grid/match') {
      const seriesId = url.searchParams.get('seriesId') || '';
      const gameNumber = Number(url.searchParams.get('gameNumber') || '1');
      if (!/^\d+$/.test(seriesId) || !Number.isInteger(gameNumber) || gameNumber < 1 || gameNumber > 5) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Invalid seriesId or gameNumber' }));
        return;
      }

      const reqSignal = createReqAbortSignal();
      loadOneSeriesAsync(seriesId, gameNumber, reqSignal)
        .then((entry) => {
          if (reqSignal.aborted || res.destroyed) return;
          if (!entry) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: `Series ${seriesId}:${gameNumber} not found in cataloged local STL_DATA_DIR`,
              })
            );
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(entry.jsonText);
        })
        .catch((err) => {
          if (res.headersSent || (err as any)?.name === 'AbortError') {
            if (!res.destroyed) res.destroy();
            return;
          }
          res.statusCode = (err as any)?.statusCode === 503 ? 503 : 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: String(err) }));
        });
      return;
    }

    if (url.pathname === '/api/grid/aggregate') {
      const rawParam = url.searchParams.get('items') || '';
      if (!rawParam.trim()) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Provide items=seriesId:gameNumber,...' }));
        return;
      }
      const rawItems = rawParam.split(',').map((s) => s.trim());
      if (rawItems.length > MAX_AGGREGATE_ITEMS) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            error: `Too many aggregate items (${rawItems.length}); maximum is ${MAX_AGGREGATE_ITEMS}`,
          })
        );
        return;
      }

      const specs: Array<{ seriesId: string; gameNumber: number }> = [];
      for (const item of rawItems) {
        if (!/^\d+(?::\d+)?$/.test(item)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: `Malformed aggregate item: "${item}"` }));
          return;
        }
        const [sid, gStr] = item.split(':');
        const gNum = gStr !== undefined ? Number(gStr) : 1;
        if (!Number.isInteger(gNum) || gNum < 1 || gNum > 5) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: `Invalid gameNumber in aggregate item: ${item}` }));
          return;
        }
        specs.push({ seriesId: sid, gameNumber: gNum });
      }

      const reqSignal = createReqAbortSignal();
      (async () => {
        await aggregateSemaphore.acquire({ signal: reqSignal });
        const aggChildAc = new AbortController();
        const onReqAbort = () => aggChildAc.abort();
        if (reqSignal.aborted) {
          aggChildAc.abort();
        } else {
          reqSignal.addEventListener('abort', onReqAbort, { once: true });
        }
        try {
          const results = await Promise.all(
            specs.map(async (sp) => {
              const entry = await loadOneSeriesAsync(sp.seriesId, sp.gameNumber, aggChildAc.signal);
              if (!entry) {
                throw Object.assign(
                  new Error(`Cataloged local GRID game not found: ${sp.seriesId}:${sp.gameNumber}`),
                  { statusCode: 404 }
                );
              }
              return entry;
            })
          );
          if (reqSignal.aborted || res.destroyed) return;
          const loaded = results.map((entry) => entry.series);
          const merged = mergeSeriesForScouting(loaded);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          const ok = await writeSeriesJsonYielding(res, merged, 30_000);
          if (!ok && !res.destroyed) {
            res.destroy();
          }
        } finally {
          reqSignal.removeEventListener('abort', onReqAbort);
          aggChildAc.abort();
          aggregateSemaphore.release();
        }
      })().catch((err) => {
        if (res.headersSent || (err as any)?.name === 'AbortError') {
          if (!res.destroyed) res.destroy();
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        const isValidation =
          msg.includes('Mixed map') ||
          msg.includes('Incompatible focus') ||
          msg.includes('Duplicate game') ||
          msg.includes('Cannot aggregate');
        res.statusCode =
          (err as any)?.statusCode === 503
            ? 503
            : (err as any)?.statusCode === 404
              ? 404
              : isValidation
                ? 400
                : 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: msg }));
      });
      return;
    }

    next();
  };
}

function gridLocalDataPlugin(): Plugin {
  const middleware = createGridBridgeMiddleware();
  return {
    name: 'strata9-grid-local-bridge',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), gridLocalDataPlugin()],
});
