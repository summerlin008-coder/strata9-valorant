import { describe, expect, it } from 'vitest';
import {
  castLosCone,
  castSingleLosRay,
  castSingleLosRayDetailed,
  computeRotateEstimate,
  metersToNormalizedSpan,
  projectDirectAbilityLanding,
  type WalkabilityMask,
} from './losEngine';

function createBoxMask(size = 100, wallAtX = 60): WalkabilityMask {
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Solid vertical wall at x >= wallAtX
      data[y * size + x] = x < wallAtX ? 1 : 0;
    }
  }
  return { width: size, height: size, data };
}

describe('losEngine — Wall-Occluded LOS Raycasting & Rotate Physics', () => {
  it('stops a LOS ray cleanly before passing through a solid wall', () => {
    const mask = createBoxMask(100, 60);
    const hit = castSingleLosRay(mask, 0.3, 0.5, 0, 0.5);
    expect(hit.x).toBeGreaterThan(0.55);
    expect(hit.x).toBeLessThanOrEqual(0.61);
  });

  it('stops a LOS ray cleanly at an active smoke perimeter', () => {
    const mask = createBoxMask(100, 95);
    const hit = castSingleLosRay(mask, 0.2, 0.5, 0, 0.6, [
      { x: 0.45, y: 0.5, radius: 0.05 },
    ]);
    expect(hit.x).toBeGreaterThan(0.38);
    expect(hit.x).toBeLessThan(0.45);
  });

  it('produces a closed polygon of origin + N+1 ray endpoints for castLosCone', () => {
    const mask = createBoxMask(100, 70);
    const poly = castLosCone(mask, 0.3, 0.5, 0, 0.4, 0.45, [], 16);
    expect(poly).toHaveLength(18);
    expect(poly[0]).toEqual({ x: 0.3, y: 0.5 });
    for (let i = 1; i < poly.length; i++) {
      expect(poly[i].x).toBeLessThanOrEqual(0.71);
    }
  });

  it('computes accurate Ascent cross-site meters and realistic VALORANT rotate timings', () => {
    // Ascent A-Site (0.3501, 0.1425) to B-Site (0.2855, 0.7373)
    const est = computeRotateEstimate('ascent', 0.3501, 0.1425, 0.2855, 0.7373);
    expect(est.meters).toBeGreaterThan(75);
    expect(est.meters).toBeLessThan(100);
    expect(est.knifeSec).toBeLessThan(est.rifleSec);
    expect(est.rifleSec).toBeLessThan(est.walkSec);
    expect(est.fromZone).toContain('A');
    expect(est.toZone).toContain('B');

    const span20m = metersToNormalizedSpan('ascent', 20);
    expect(span20m).toBeCloseTo(0.14, 2);
  });

  it('clips direct-LOS ability projections cleanly at a solid wall and distinguishes clear floor vs edge', () => {
    const mask = createBoxMask(100, 50);
    const hit = projectDirectAbilityLanding(mask, 0.35, 0.5, 0, 0.35);
    expect(hit.clippedByWall).toBe(true);
    expect(hit.stopReason).toBe('wall');
    expect(hit.x).toBeGreaterThan(0.45);
    expect(hit.x).toBeLessThanOrEqual(0.51);

    // True first-step adjacent single-cell wall must stop at step 1
    const singleWallMask: WalkabilityMask = {
      width: 100,
      height: 100,
      data: new Uint8Array(10000).fill(1),
    };
    singleWallMask.data[50 * 100 + 50] = 0;

    const adjHit = castSingleLosRayDetailed(singleWallMask, 0.495, 0.505, 0, 0.25);
    expect(adjHit.stopReason).toBe('wall');
    expect(adjHit.x).toBeLessThanOrEqual(0.5);

    // Diagonal ray through corner toward 1-cell wall at (50, 50) must NOT tunnel past it
    const diagHit = castSingleLosRayDetailed(singleWallMask, 0.494, 0.494, Math.PI / 4, 0.1);
    expect(diagHit.stopReason).toBe('wall');
    expect(diagHit.x).toBeLessThanOrEqual(0.5);

    // Short cast <= 0.002 crossing a wall boundary must still check walls
    const shortWallHit = projectDirectAbilityLanding(singleWallMask, 0.499, 0.505, 0, 0.0018);
    expect(shortWallHit.clippedByWall).toBe(true);
    expect(shortWallHit.stopReason).toBe('wall');
    expect(shortWallHit.x).toBeLessThanOrEqual(0.5);

    // Starting on exact boundary u=0.5 moving left (-X) into solid column 49 must clip immediately
    const leftBoundaryMask: WalkabilityMask = {
      width: 100,
      height: 100,
      data: new Uint8Array(10000).fill(1),
    };
    leftBoundaryMask.data[50 * 100 + 49] = 0;
    const negEdgeHit = projectDirectAbilityLanding(leftBoundaryMask, 0.5, 0.505, Math.PI, 0.0018);
    expect(negEdgeHit.clippedByWall).toBe(true);
    expect(negEdgeHit.stopReason).toBe('wall');
    expect(negEdgeHit.x).toBeCloseTo(0.5, 4);

    const open = projectDirectAbilityLanding(mask, 0.1, 0.5, 0, 0.2);
    expect(open.clippedByWall).toBe(false);
    expect(open.stopReason).toBe('range');
    expect(open.x).toBeCloseTo(0.3, 2);

    const edge = castSingleLosRayDetailed(mask, 0.1, 0.5, Math.PI, 0.3);
    expect(edge.stopReason).toBe('edge');

    // Oblique no-mask projection hitting edge must follow true ray exit slope instead of independent axis clamp
    const obliqueNoMask = projectDirectAbilityLanding(null, 0.95, 0.2, -Math.PI / 6, 0.5);
    expect(obliqueNoMask.stopReason).toBe('edge');
    expect(obliqueNoMask.x).toBeCloseTo(1.0, 4);
    expect(obliqueNoMask.y).toBeCloseTo(0.2 - 0.05 / Math.sqrt(3), 4);

    // Adjacent sub-0.004 ray crossing a single thin wall on a 500x500 mask must still collide
    const fineWallMask: WalkabilityMask = {
      width: 500,
      height: 500,
      data: new Uint8Array(250000).fill(1),
    };
    fineWallMask.data[250 * 500 + 250] = 0;
    const fineHit = castSingleLosRayDetailed(fineWallMask, 0.499, 0.501, 0, 0.003);
    expect(fineHit.stopReason).toBe('wall');
    expect(fineHit.x).toBeLessThanOrEqual(0.5);
  });
});
