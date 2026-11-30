import { describe, expect, it } from 'vitest';
import {
  castLosCone,
  castSingleLosRay,
  computeRotateEstimate,
  metersToNormalizedSpan,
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
});
