import {
  mapSpanMeters,
  nearestCallout,
  worldDistanceMeters,
  type Point2D,
} from '../maps/mapGeometry';
import type { MapId } from '../types/telemetry';

export interface WalkabilityMask {
  width: number;
  height: number;
  /** 1 = walkable floor, 0 = solid wall / void */
  data: Uint8Array;
}

export interface SmokeOccluder {
  x: number;
  y: number;
  radius: number;
}

export interface RotateEstimate {
  meters: number;
  knifeSec: number;
  rifleSec: number;
  walkSec: number;
  fromZone: string;
  toZone: string;
}

/** Official VALORANT Unreal Engine movement constants (m/s) */
export const VAL_SPEED_KNIFE_MPS = 6.75;
export const VAL_SPEED_RIFLE_MPS = 5.4;
export const VAL_SPEED_WALK_MPS = 3.38;

/**
 * Extracts a compact binary walkability grid (default 256×256) from a loaded
 * Riot minimap HTMLImageElement by sampling its RGBA alpha channel.
 */
export function buildWalkabilityMaskFromImage(
  img: HTMLImageElement,
  gridSize = 256
): WalkabilityMask | null {
  if (!img.complete || img.naturalWidth === 0 || typeof document === 'undefined') {
    return null;
  }
  const off = document.createElement('canvas');
  off.width = gridSize;
  off.height = gridSize;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, gridSize, gridSize);
  ctx.drawImage(img, 0, 0, gridSize, gridSize);
  const rgba = ctx.getImageData(0, 0, gridSize, gridSize).data;
  const data = new Uint8Array(gridSize * gridSize);
  for (let i = 0; i < data.length; i++) {
    data[i] = rgba[i * 4 + 3] > 60 ? 1 : 0;
  }
  return { width: gridSize, height: gridSize, data };
}

/**
 * Generates an offscreen architectural wall-edge blueprint contour canvas
 * highlighting every corridor/wall boundary cleanly for broadcast clarity.
 */
export function buildWallContourCanvas(mask: WalkabilityMask): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const { width, height, data } = mask;
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const ctx = off.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(width, height);
  const out = img.data;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (data[idx] !== 1) continue;
      // Floor pixel directly bordering a wall pixel -> crisp blueprint edge
      if (
        data[idx - 1] === 0 ||
        data[idx + 1] === 0 ||
        data[idx - width] === 0 ||
        data[idx + width] === 0
      ) {
        const p = idx * 4;
        out[p] = 148;
        out[p + 1] = 210;
        out[p + 2] = 255;
        out[p + 3] = 135;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return off;
}

export function isWalkableNorm(mask: WalkabilityMask, u: number, v: number): boolean {
  if (u < 0 || u > 1 || v < 0 || v > 1) return false;
  const ix = Math.min(mask.width - 1, Math.max(0, Math.floor(u * mask.width)));
  const iy = Math.min(mask.height - 1, Math.max(0, Math.floor(v * mask.height)));
  return mask.data[iy * mask.width + ix] === 1;
}

/**
 * Casts a single 2D Line-of-Sight ray from (originU, originV) along angle `rad`,
 * stopping cleanly at the first solid wall pixel or active smoke perimeter.
 */
export function castSingleLosRay(
  mask: WalkabilityMask | null,
  originU: number,
  originV: number,
  rad: number,
  maxRangeNorm: number,
  smokes: SmokeOccluder[] = []
): Point2D {
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const step = mask ? 0.85 / mask.width : 0.006;
  const steps = Math.max(4, Math.ceil(maxRangeNorm / step));

  // If player's exact center pixel happens to sit 1px on a wall edge, allow a tiny 3-step grace
  // before wall occlusion kicks in so the cone never collapses to 0px.
  const startedWalkable = mask ? isWalkableNorm(mask, originU, originV) : true;
  let hasEnteredFloor = startedWalkable;

  let lastU = originU;
  let lastV = originV;

  for (let i = 1; i <= steps; i++) {
    const dist = Math.min(maxRangeNorm, i * step);
    const u = originU + cos * dist;
    const v = originV + sin * dist;

    if (u <= 0 || u >= 1 || v <= 0 || v >= 1) {
      return { x: lastU, y: lastV };
    }

    // Smoke occlusion
    for (let s = 0; s < smokes.length; s++) {
      const sm = smokes[s];
      const dx = u - sm.x;
      const dy = v - sm.y;
      const rEff = sm.radius * 0.92;
      if (dx * dx + dy * dy <= rEff * rEff) {
        return { x: u, y: v };
      }
    }

    // Wall occlusion via PNG alpha mask
    if (mask) {
      const walkable = isWalkableNorm(mask, u, v);
      if (walkable) {
        hasEnteredFloor = true;
      } else if (hasEnteredFloor && i >= 2) {
        return { x: lastU, y: lastV };
      }
    }

    lastU = u;
    lastV = v;
  }

  return { x: lastU, y: lastV };
}

/**
 * Computes a wall-and-smoke-occluded 2D Line-of-Sight vision cone polygon
 * in normalized [0, 1] map coordinates.
 */
export function castLosCone(
  mask: WalkabilityMask | null,
  originU: number,
  originV: number,
  aimRad: number,
  halfFovRad: number,
  maxRangeNorm: number,
  smokes: SmokeOccluder[] = [],
  rayCount = 22
): Point2D[] {
  const pts: Point2D[] = [{ x: originU, y: originV }];
  const n = Math.max(4, rayCount);
  for (let i = 0; i <= n; i++) {
    const frac = i / n;
    const angle = aimRad - halfFovRad + frac * (halfFovRad * 2);
    pts.push(castSingleLosRay(mask, originU, originV, angle, maxRangeNorm, smokes));
  }
  return pts;
}

/**
 * Calculates real-world distance in meters and authentic VALORANT rotate times
 * (Knife 6.75 m/s, Rifle 5.40 m/s, Shift-Walk 3.38 m/s) between two minimap points.
 */
export function computeRotateEstimate(
  mapId: MapId,
  u1: number,
  v1: number,
  u2: number,
  v2: number
): RotateEstimate {
  const meters = worldDistanceMeters(mapId, u1, v1, u2, v2);
  return {
    meters: +meters.toFixed(1),
    knifeSec: +(meters / VAL_SPEED_KNIFE_MPS).toFixed(1),
    rifleSec: +(meters / VAL_SPEED_RIFLE_MPS).toFixed(1),
    walkSec: +(meters / VAL_SPEED_WALK_MPS).toFixed(1),
    fromZone: nearestCallout(mapId, u1, v1),
    toZone: nearestCallout(mapId, u2, v2),
  };
}

/**
 * Returns the normalized minimap span corresponding to `meters` on `mapId`
 * (used to render an exact architectural scale bar, e.g., 20m).
 */
export function metersToNormalizedSpan(mapId: MapId, meters: number): number {
  const span = mapSpanMeters(mapId);
  if (span <= 0) return 0.1;
  return meters / span;
}
