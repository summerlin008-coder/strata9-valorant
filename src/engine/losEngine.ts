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
export type LosStopReason = 'wall' | 'smoke' | 'range' | 'edge';

export interface LosRayResult extends Point2D {
  stopReason: LosStopReason;
}

function earliestSmokeHitT(
  originU: number,
  originV: number,
  cos: number,
  sin: number,
  maxRangeNorm: number,
  smokes: SmokeOccluder[]
): number {
  let bestT = Infinity;
  for (let s = 0; s < smokes.length; s++) {
    const sm = smokes[s];
    const rEff = sm.radius * 0.92;
    if (rEff <= 0) continue;
    const dx = originU - sm.x;
    const dy = originV - sm.y;
    const c = dx * dx + dy * dy - rEff * rEff;
    if (c <= 0) {
      bestT = Math.min(bestT, Math.min(0.002, maxRangeNorm));
      continue;
    }
    const b = dx * cos + dy * sin;
    const disc = b * b - c;
    if (disc < 0) continue;
    const tHit = -b - Math.sqrt(disc);
    if (tHit > 0 && tHit <= maxRangeNorm && tHit < bestT) {
      bestT = tHit;
    }
  }
  return bestT;
}

function earliestEdgeExitT(
  originU: number,
  originV: number,
  cos: number,
  sin: number
): number {
  let edgeT = Infinity;
  if (cos > 1e-12) edgeT = Math.min(edgeT, (1 - originU) / cos);
  else if (cos < -1e-12) edgeT = Math.min(edgeT, (0 - originU) / cos);
  if (sin > 1e-12) edgeT = Math.min(edgeT, (1 - originV) / sin);
  else if (sin < -1e-12) edgeT = Math.min(edgeT, (0 - originV) / sin);
  return Math.max(0, edgeT);
}

export function castSingleLosRayDetailed(
  mask: WalkabilityMask | null,
  originU: number,
  originV: number,
  rad: number,
  maxRangeNorm: number,
  smokes: SmokeOccluder[] = []
): LosRayResult {
  if (originU <= 0 || originU >= 1 || originV <= 0 || originV >= 1) {
    return {
      x: Math.max(0, Math.min(1, originU)),
      y: Math.max(0, Math.min(1, originV)),
      stopReason: 'edge',
    };
  }
  if (maxRangeNorm <= 0) {
    return { x: originU, y: originV, stopReason: 'range' };
  }

  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const edgeT = earliestEdgeExitT(originU, originV, cos, sin);
  const smokeT = earliestSmokeHitT(originU, originV, cos, sin, Math.min(maxRangeNorm, edgeT), smokes);

  if (!mask) {
    if (smokeT <= maxRangeNorm && smokeT <= edgeT) {
      return { x: originU + cos * smokeT, y: originV + sin * smokeT, stopReason: 'smoke' };
    }
    if (edgeT <= maxRangeNorm) {
      return { x: originU + cos * edgeT, y: originV + sin * edgeT, stopReason: 'edge' };
    }
    return { x: originU + cos * maxRangeNorm, y: originV + sin * maxRangeNorm, stopReason: 'range' };
  }

  const W = mask.width;
  const H = mask.height;
  const maxCheckT = Math.min(maxRangeNorm, edgeT);

  // Amanatides-Woo 2D grid cell DDA so diagonal rays never tunnel past 1-cell corners
  const gx = originU * W;
  const gy = originV * H;
  let ix = Math.min(W - 1, Math.max(0, Math.floor(gx)));
  let iy = Math.min(H - 1, Math.max(0, Math.floor(gy)));

  const vx = cos * W;
  const vy = sin * H;
  const stepX = vx > 1e-12 ? 1 : vx < -1e-12 ? -1 : 0;
  const stepY = vy > 1e-12 ? 1 : vy < -1e-12 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? Math.abs(1 / vx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / vy) : Infinity;

  let tMaxX =
    stepX > 0 ? (ix + 1 - gx) / vx : stepX < 0 ? (gx - ix) / -vx : Infinity;
  let tMaxY =
    stepY > 0 ? (iy + 1 - gy) / vy : stepY < 0 ? (gy - iy) / -vy : Infinity;

  let hasEnteredFloor = mask.data[iy * W + ix] === 1;
  let cellSteps = 0;

  while (true) {
    const nextT = Math.min(tMaxX, tMaxY);
    if (smokeT <= nextT && smokeT <= maxCheckT) {
      return { x: originU + cos * smokeT, y: originV + sin * smokeT, stopReason: 'smoke' };
    }
    if (nextT > maxCheckT) break;

    const tie = Math.abs(tMaxX - tMaxY) <= 1e-9;
    const prevX = ix;
    const prevY = iy;
    const curT = nextT;

    if (tie) {
      ix += stepX;
      iy += stepY;
      tMaxX += tDeltaX;
      tMaxY += tDeltaY;
    } else if (tMaxX < tMaxY) {
      ix += stepX;
      tMaxX += tDeltaX;
    } else {
      iy += stepY;
      tMaxY += tDeltaY;
    }
    cellSteps++;

    if (ix < 0 || ix >= W || iy < 0 || iy >= H) {
      const safeEdge = Math.max(0, curT - 1e-5);
      return { x: originU + cos * safeEdge, y: originV + sin * safeEdge, stopReason: 'edge' };
    }

    // Check grazed orthogonal neighbors when crossing a grid vertex diagonally
    const sideBlocked =
      tie &&
      prevX >= 0 &&
      prevX < W &&
      prevY >= 0 &&
      prevY < H &&
      (ix < W && ix >= 0 ? mask.data[prevY * W + ix] === 0 : false) &&
      (iy < H && iy >= 0 ? mask.data[iy * W + prevX] === 0 : false);

    const cellWalkable = !sideBlocked && mask.data[iy * W + ix] === 1;
    if (cellWalkable) {
      hasEnteredFloor = true;
    } else {
      if (hasEnteredFloor || cellSteps > 3) {
        const safeWallT = Math.max(0, curT - 1e-4);
        return { x: originU + cos * safeWallT, y: originV + sin * safeWallT, stopReason: 'wall' };
      }
    }
  }

  if (smokeT <= maxCheckT) {
    return { x: originU + cos * smokeT, y: originV + sin * smokeT, stopReason: 'smoke' };
  }
  if (edgeT <= maxRangeNorm) {
    const safeEdge = Math.max(0, edgeT - 1e-5);
    return { x: originU + cos * safeEdge, y: originV + sin * safeEdge, stopReason: 'edge' };
  }
  return {
    x: originU + cos * maxRangeNorm,
    y: originV + sin * maxRangeNorm,
    stopReason: 'range',
  };
}

export function castSingleLosRay(
  mask: WalkabilityMask | null,
  originU: number,
  originV: number,
  rad: number,
  maxRangeNorm: number,
  smokes: SmokeOccluder[] = []
): Point2D {
  const hit = castSingleLosRayDetailed(mask, originU, originV, rad, maxRangeNorm, smokes);
  return { x: hit.x, y: hit.y };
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

/**
 * Projects a direct-line-of-sight ability (e.g. Trapwire, Shear, Turret, Spycam, Recon Bolt, Flash)
 * from (originU, originV) along `aimRad` up to `maxNormDist`, clipping cleanly at solid walls
 * when a WalkabilityMask is supplied.
 */
export function projectDirectAbilityLanding(
  mask: WalkabilityMask | null,
  originU: number,
  originV: number,
  aimRad: number,
  maxNormDist: number
): { x: number; y: number; clippedByWall: boolean; stopReason: LosStopReason } {
  if (maxNormDist <= 0) {
    return {
      x: Math.max(0, Math.min(1, originU)),
      y: Math.max(0, Math.min(1, originV)),
      clippedByWall: false,
      stopReason: 'range',
    };
  }
  const hit = castSingleLosRayDetailed(mask, originU, originV, aimRad, maxNormDist, []);
  return {
    x: hit.x,
    y: hit.y,
    clippedByWall: hit.stopReason === 'wall',
    stopReason: hit.stopReason,
  };
}
