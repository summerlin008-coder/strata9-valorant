import type { Point2D } from './mapGeometry';

export interface MapViewport {
  cssW: number;
  cssH: number;
  ox: number;
  oy: number;
  size: number;
}

export interface ClientRectLike {
  left: number;
  top: number;
  width?: number;
  height?: number;
}

export function computeMapViewport(cssW: number, cssH: number, padding = 18): MapViewport {
  const width = Math.max(320, cssW);
  const height = Math.max(320, cssH);
  const size = Math.max(1, Math.min(width, height) - padding * 2);
  const ox = (width - size) / 2;
  const oy = (height - size) / 2;
  return { cssW: width, cssH: height, ox, oy, size };
}

export function clientToNormalized(
  clientX: number,
  clientY: number,
  rect: ClientRectLike,
  viewport: MapViewport
): Point2D {
  const scaleX = rect.width && rect.width > 0 ? viewport.cssW / rect.width : 1;
  const scaleY = rect.height && rect.height > 0 ? viewport.cssH / rect.height : 1;
  const localX = (clientX - rect.left) * scaleX;
  const localY = (clientY - rect.top) * scaleY;
  return {
    x: (localX - viewport.ox) / viewport.size,
    y: (localY - viewport.oy) / viewport.size,
  };
}

export function normalizedToCanvas(
  nx: number,
  ny: number,
  viewport: MapViewport
): Point2D {
  return {
    x: viewport.ox + nx * viewport.size,
    y: viewport.oy + ny * viewport.size,
  };
}
