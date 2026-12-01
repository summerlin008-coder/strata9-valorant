import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { mergeSeriesForScouting } from './src/engine/matchAggregator';
import { parseRealGridSeries } from './src/engine/realGridParser';
import { normalizeMapId } from './src/maps/mapGeometry';
import type { GridCatalogItem, MatchSeries } from './src/types/telemetry';

function parseCsvLine(line: string): string[] {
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
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function readCsvRecords(filePath: string): Record<string, string>[] {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return [];
  const lines = raw.split(/\r?\n/);
  const headers = parseCsvLine(lines[0]);
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cols = parseCsvLine(lines[i]);
    const rec: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      rec[headers[j]] = cols[j] ?? '';
    }
    rows.push(rec);
  }
  return rows;
}

function createGridBridgeMiddleware() {
  const dataDir = process.env.STL_DATA_DIR
    ? path.resolve(process.env.STL_DATA_DIR)
    : path.resolve(__dirname, '../stl-hackathon-2026-grid-starter');

  const matchCache = new Map<string, MatchSeries>();

  const buildCatalog = () => {
    const seriesPath = path.join(dataDir, 'val/series.csv');
    const gamesPath = path.join(dataDir, 'meta/games.csv');
    if (!fs.existsSync(seriesPath) || !fs.existsSync(gamesPath)) {
      return { available: false, totalCatalogSeries: 0, localMatches: [] as GridCatalogItem[] };
    }

    const seriesRows = readCsvRecords(seriesPath);
    const seriesById = new Map<string, Record<string, string>>();
    for (const s of seriesRows) {
      seriesById.set(s.series_id, s);
    }

    const gamesRows = readCsvRecords(gamesPath);
    const localMatches: GridCatalogItem[] = [];

    for (const g of gamesRows) {
      if (g.title !== 'val' || g.session_valid !== 'True' || g.finished !== 'True') continue;
      const s = seriesById.get(g.series_id);
      if (!s) continue;
      const feedAbs = path.join(dataDir, s.file);
      if (!fs.existsSync(feedAbs)) continue;

      const supAbs = s.ability_supplement ? path.join(dataDir, s.ability_supplement) : '';
      const hasAbilitySupplement = Boolean(supAbs && fs.existsSync(supAbs));
      const isCloud9 =
        g.team1_name.toLowerCase().includes('cloud9') ||
        g.team2_name.toLowerCase().includes('cloud9');
      const isGameChangers = s.event.toLowerCase().includes('game changers');
      const isVctAmericas2025 = s.event.includes('VCT Americas') && s.event.includes('2025');

      localMatches.push({
        seriesId: g.series_id,
        gameNumber: Number(g.game_number) || 1,
        map: normalizeMapId(g.map),
        event: s.event,
        stage: s.stage,
        date: (s.scheduled_start || g.started_at || '').slice(0, 10),
        patch: g.patch || '',
        team1Name: g.team1_name,
        team1Score: Number(g.team1_score) || 0,
        team2Name: g.team2_name,
        team2Score: Number(g.team2_score) || 0,
        hasAbilitySupplement,
        isCloud9,
        isGameChangers,
        sampleRateHz: isVctAmericas2025 ? 1 : 5,
      });
    }

    localMatches.sort((a, b) => {
      if (a.isCloud9 !== b.isCloud9) return a.isCloud9 ? -1 : 1;
      // Prioritize Sentinels vs Cloud9 Ascent (2775984 g1) as flagship default
      if (a.seriesId === '2775984' && a.gameNumber === 1) return -1;
      if (b.seriesId === '2775984' && b.gameNumber === 1) return 1;
      return b.date.localeCompare(a.date) || a.gameNumber - b.gameNumber;
    });

    return {
      available: localMatches.length > 0,
      totalCatalogSeries: seriesRows.length,
      localMatches,
    };
  };

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const urlStr = req.url || '';
    if (!urlStr.startsWith('/api/grid/')) {
      next();
      return;
    }

    const url = new URL(urlStr, 'http://localhost');

    if (url.pathname === '/api/grid/catalog') {
      try {
        const payload = buildCatalog();
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(payload));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: String(err) }));
      }
      return;
    }

    const loadOneSeries = (seriesId: string, gameNumber: number): MatchSeries | null => {
      const cacheKey = `${seriesId}:${gameNumber}`;
      const cached = matchCache.get(cacheKey);
      if (cached) return cached;

      const feedPath = path.join(dataDir, `val/events_${seriesId}_grid.jsonl.zst`);
      if (!fs.existsSync(feedPath)) return null;

      const catalog = buildCatalog();
      const meta = catalog.localMatches.find(
        (m) => m.seriesId === seriesId && m.gameNumber === gameNumber
      );
      const supPath = path.join(dataDir, `val-ability-supplements/${seriesId}.jsonl.zst`);
      const feedBytes = new Uint8Array(fs.readFileSync(feedPath));
      const supBytes = fs.existsSync(supPath) ? new Uint8Array(fs.readFileSync(supPath)) : null;

      const parsed = parseRealGridSeries(feedBytes, {
        gameNumber,
        supplementInput: supBytes,
        tournament: meta?.event || 'VCT Official GRID Telemetry',
        stage: meta?.stage,
        date: meta?.date,
        patch: meta?.patch,
      });

      matchCache.set(cacheKey, parsed);
      return parsed;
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

      try {
        const parsed = loadOneSeries(seriesId, gameNumber);
        if (!parsed) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: `Series ${seriesId} not found in local STL_DATA_DIR` }));
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(parsed));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: String(err) }));
      }
      return;
    }

    if (url.pathname === '/api/grid/aggregate') {
      const rawItems = (url.searchParams.get('items') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);
      const specs: Array<{ seriesId: string; gameNumber: number }> = [];
      for (const item of rawItems) {
        const [sid, gStr] = item.split(':');
        const gNum = Number(gStr || '1');
        if (/^\d+$/.test(sid) && Number.isInteger(gNum) && gNum >= 1 && gNum <= 5) {
          specs.push({ seriesId: sid, gameNumber: gNum });
        }
      }
      if (specs.length === 0) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Provide items=seriesId:gameNumber,...' }));
        return;
      }
      try {
        const loaded: MatchSeries[] = [];
        for (const sp of specs) {
          const m = loadOneSeries(sp.seriesId, sp.gameNumber);
          if (m) loaded.push(m);
        }
        if (loaded.length === 0) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'No matching local GRID series found' }));
          return;
        }
        const merged = mergeSeriesForScouting(loaded);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(merged));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: String(err) }));
      }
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
