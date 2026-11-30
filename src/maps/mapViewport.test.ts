import { describe, expect, it } from 'vitest';
import {
  clientToNormalized,
  computeMapViewport,
  normalizedToCanvas,
} from './mapViewport';

describe('mapViewport coordinate mapping', () => {
  const cases = [
    { name: 'wide (894x571)', cssW: 894, cssH: 571, left: 24, top: 96 },
    { name: 'square (600x600)', cssW: 600, cssH: 600, left: 0, top: 0 },
    { name: 'tall (500x700)', cssW: 500, cssH: 700, left: 16, top: 48 },
  ];

  const samplePoints = [
    { x: 0, y: 0 },
    { x: 0.5, y: 0.5 },
    { x: 0.19, y: 0.525 }, // Ascent A-Main
    { x: 0.375, y: 0.315 }, // Ascent Tree
    { x: 0.805, y: 0.345 }, // Ascent B-Site
    { x: 1, y: 1 },
  ];

  for (const c of cases) {
    it(`round-trips clientToNormalized -> normalizedToCanvas with < 0.001 error on ${c.name}`, () => {
      const vp = computeMapViewport(c.cssW, c.cssH);
      const rect = { left: c.left, top: c.top, width: c.cssW, height: c.cssH };

      expect(vp.ox).toBeCloseTo((c.cssW - vp.size) / 2, 6);
      expect(vp.oy).toBeCloseTo((c.cssH - vp.size) / 2, 6);

      for (const pt of samplePoints) {
        const expectedCanvasX = vp.ox + pt.x * vp.size;
        const expectedCanvasY = vp.oy + pt.y * vp.size;
        const clientX = c.left + expectedCanvasX;
        const clientY = c.top + expectedCanvasY;

        const norm = clientToNormalized(clientX, clientY, rect, vp);
        expect(Math.abs(norm.x - pt.x)).toBeLessThan(0.001);
        expect(Math.abs(norm.y - pt.y)).toBeLessThan(0.001);

        const roundTripCanvas = normalizedToCanvas(norm.x, norm.y, vp);
        expect(Math.abs(roundTripCanvas.x - expectedCanvasX)).toBeLessThan(0.001);
        expect(Math.abs(roundTripCanvas.y - expectedCanvasY)).toBeLessThan(0.001);
      }
    });
  }

  it('maps center of wide canvas (894x571) to exact normalized (0.5, 0.5) with zero X-axis offset', () => {
    const vp = computeMapViewport(894, 571);
    const rect = { left: 100, top: 50, width: 894, height: 571 };
    const norm = clientToNormalized(100 + 894 / 2, 50 + 571 / 2, rect, vp);
    expect(Math.abs(norm.x - 0.5)).toBeLessThan(0.001);
    expect(Math.abs(norm.y - 0.5)).toBeLessThan(0.001);
  });
});
