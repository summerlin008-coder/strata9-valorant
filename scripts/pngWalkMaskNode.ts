import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { WalkabilityMask } from '../engine/losEngine';
import type { MapId } from '../types/telemetry';

const nodeMaskCache = new Map<string, WalkabilityMask | null>();

/**
 * Node-side PNG alpha decoder for official Riot minimap walkability masks.
 * Used by the local Vite GRID bridge and Vitest suites without adding node:fs to client bundles.
 */
export function loadNodeWalkabilityMask(mapId: MapId, mapsDir = resolve(process.cwd(), 'public/maps')): WalkabilityMask | null {
  const cacheKey = `${mapsDir}:${mapId}`;
  if (nodeMaskCache.has(cacheKey)) {
    return nodeMaskCache.get(cacheKey) ?? null;
  }
  const filePath = resolve(mapsDir, `${mapId}.png`);
  if (!existsSync(filePath)) {
    nodeMaskCache.set(cacheKey, null);
    return null;
  }

  try {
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

    // Downsample to compact 256x256 grid matching browser buildWalkabilityMaskFromImage
    const gridSize = 256;
    const data = new Uint8Array(gridSize * gridSize);
    for (let gy = 0; gy < gridSize; gy++) {
      const sy = Math.min(height - 1, Math.floor((gy / gridSize) * height));
      for (let gx = 0; gx < gridSize; gx++) {
        const sx = Math.min(width - 1, Math.floor((gx / gridSize) * width));
        const alpha = bpp === 4 ? recon[(sy * width + sx) * 4 + 3] : 255;
        data[gy * gridSize + gx] = alpha > 60 ? 1 : 0;
      }
    }
    const mask: WalkabilityMask = { width: gridSize, height: gridSize, data };
    nodeMaskCache.set(cacheKey, mask);
    return mask;
  } catch {
    nodeMaskCache.set(cacheKey, null);
    return null;
  }
}
