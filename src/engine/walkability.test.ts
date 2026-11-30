import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ASCENT_SERIES, HAVEN_SERIES } from './sampleData';
import type { MatchSeries } from '../types/telemetry';

interface DecodedPng {
  width: number;
  height: number;
  bpp: number;
  data: Uint8Array;
}

function decodePngAlpha(filePath: string): DecodedPng {
  const buf = readFileSync(filePath);
  const chunks: Buffer[] = [];
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  while (pos < buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const chunk = buf.subarray(pos + 8, pos + 8 + length);
    pos += 12 + length;
    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      colorType = chunk[9];
    } else if (type === 'IDAT') {
      chunks.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const recon = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    const outStart = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[rowStart + i];
      const a = i >= bpp ? recon[outStart + i - bpp] : 0;
      const b = y > 0 ? recon[outStart - stride + i] : 0;
      const c = y > 0 && i >= bpp ? recon[outStart - stride + i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = (x + pr) & 0xff;
      }
      recon[outStart + i] = val;
    }
  }
  return { width, height, bpp, data: recon };
}

function isWalkable(png: DecodedPng, u: number, v: number): boolean {
  const px = Math.max(0, Math.min(png.width - 1, Math.round(u * (png.width - 1))));
  const py = Math.max(0, Math.min(png.height - 1, Math.round(v * (png.height - 1))));
  const alpha = png.data[(py * png.width + px) * png.bpp + (png.bpp - 1)];
  return alpha > 128;
}

function verifySeriesWalkable(series: MatchSeries, mapFile: string) {
  const png = decodePngAlpha(resolve(process.cwd(), 'public/maps', mapFile));
  let totalSamples = 0;
  let clippedSamples = 0;
  let clippedMidpoints = 0;

  for (const round of series.rounds) {
    // Verify spawn spacing (no stacked spawns)
    const spawnPlayers = round.ticks[0]?.players ?? [];
    for (let i = 0; i < spawnPlayers.length; i++) {
      for (let j = i + 1; j < spawnPlayers.length; j++) {
        if (spawnPlayers[i].team === spawnPlayers[j].team) {
          const dist = Math.hypot(spawnPlayers[i].x - spawnPlayers[j].x, spawnPlayers[i].y - spawnPlayers[j].y);
          expect(dist).toBeGreaterThanOrEqual(0.025);
        }
      }
    }

    const prevPos = new Map<string, { x: number; y: number }>();
    for (const tick of round.ticks) {
      for (const p of tick.players) {
        totalSamples++;
        if (!isWalkable(png, p.x, p.y)) {
          clippedSamples++;
        }
        const prev = prevPos.get(p.id);
        if (prev && p.alive) {
          if (!isWalkable(png, (prev.x + p.x) / 2, (prev.y + p.y) / 2)) {
            clippedMidpoints++;
          }
        }
        prevPos.set(p.id, { x: p.x, y: p.y });
      }
    }
  }

  expect(totalSamples).toBeGreaterThan(1000);
  expect(clippedSamples).toBe(0);
  expect(clippedMidpoints).toBe(0);
}

describe('Official Riot Map Walkability Verification', () => {
  it('keeps 100% of Ascent player ticks and segment midpoints strictly on walkable floor', () => {
    verifySeriesWalkable(ASCENT_SERIES, 'ascent.png');
  });

  it('keeps 100% of Haven player ticks and segment midpoints strictly on walkable floor', () => {
    verifySeriesWalkable(HAVEN_SERIES, 'haven.png');
  });
});
