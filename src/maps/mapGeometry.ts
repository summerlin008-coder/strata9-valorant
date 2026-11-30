import type { MapId } from '../types/telemetry';

export interface Point2D {
  x: number;
  y: number;
}

export interface RiotMapTransform {
  xMultiplier: number;
  yMultiplier: number;
  xScalarToAdd: number;
  yScalarToAdd: number;
}

export interface SiteMarker {
  site: 'A' | 'B' | 'C';
  label: string;
  center: Point2D;
}

export interface CalloutLabel {
  text: string;
  x: number;
  y: number;
  emphasis?: 'site' | 'major' | 'minor';
}

export interface MapBlueprint {
  id: MapId;
  name: string;
  transform: RiotMapTransform;
  sites: SiteMarker[];
  callouts: CalloutLabel[];
}

/**
 * Converts raw Riot/GRID world coordinates (worldX, worldY) into normalized
 * minimap coordinates (u, v) in [0, 1] using the official Riot Games formula:
 *   u = worldY * xMultiplier + xScalarToAdd
 *   v = worldX * yMultiplier + yScalarToAdd
 */
export function worldToMinimap(
  mapId: MapId,
  worldX: number,
  worldY: number
): Point2D {
  const { xMultiplier, yMultiplier, xScalarToAdd, yScalarToAdd } =
    MAP_BLUEPRINTS[mapId].transform;
  const u = worldY * xMultiplier + xScalarToAdd;
  const v = worldX * yMultiplier + yScalarToAdd;
  return {
    x: Number.isNaN(u) ? 0.5 : Math.max(0, Math.min(1, u)),
    y: Number.isNaN(v) ? 0.5 : Math.max(0, Math.min(1, v)),
  };
}

export const ASCENT_BLUEPRINT: MapBlueprint = {
  id: 'ascent',
  name: 'Ascent',
  // Official Riot Games maps_meta.json constants
  transform: {
    xMultiplier: 7e-5,
    yMultiplier: -7e-5,
    xScalarToAdd: 0.813895,
    yScalarToAdd: 0.573242,
  },
  // Official Riot orientation: DEF Spawn LEFT (u≈0.13), ATK Spawn RIGHT (u≈0.82), A TOP, B BOTTOM
  sites: [
    { site: 'A', label: 'A', center: { x: 0.3501, y: 0.1425 } },
    { site: 'B', label: 'B', center: { x: 0.2855, y: 0.7373 } },
  ],
  callouts: [
    { text: 'DEF SPAWN', x: 0.1318, y: 0.4336, emphasis: 'minor' },
    { text: 'ATK SPAWN', x: 0.8174, y: 0.569, emphasis: 'minor' },
    { text: 'A SITE', x: 0.3501, y: 0.1425, emphasis: 'site' },
    { text: 'A MAIN', x: 0.4842, y: 0.2007, emphasis: 'major' },
    { text: 'TREE', x: 0.3982, y: 0.2946, emphasis: 'major' },
    { text: 'GARDEN', x: 0.2853, y: 0.3091, emphasis: 'minor' },
    { text: 'A HEAVEN', x: 0.2392, y: 0.1441, emphasis: 'minor' },
    { text: 'MID TOP', x: 0.6648, y: 0.3805, emphasis: 'minor' },
    { text: 'COURTYARD', x: 0.4928, y: 0.4877, emphasis: 'major' },
    { text: 'CATWALK', x: 0.525, y: 0.4111, emphasis: 'major' },
    { text: 'MARKET', x: 0.2985, y: 0.497, emphasis: 'major' },
    { text: 'PIZZA', x: 0.3055, y: 0.4471, emphasis: 'minor' },
    { text: 'B MAIN', x: 0.405, y: 0.7121, emphasis: 'major' },
    { text: 'B SITE', x: 0.2855, y: 0.7373, emphasis: 'site' },
    { text: 'BOAT HOUSE', x: 0.2705, y: 0.8872, emphasis: 'minor' },
  ],
};

export const HAVEN_BLUEPRINT: MapBlueprint = {
  id: 'haven',
  name: 'Haven',
  // Official Riot Games maps_meta.json constants
  transform: {
    xMultiplier: 7.5e-5,
    yMultiplier: -7.5e-5,
    xScalarToAdd: 1.09345,
    yScalarToAdd: 0.642728,
  },
  // Official Riot orientation: DEF Spawn LEFT (u≈0.14), ATK Spawn RIGHT (u≈0.90), A TOP, B MID, C BOTTOM
  sites: [
    { site: 'A', label: 'A', center: { x: 0.4015, y: 0.1695 } },
    { site: 'B', label: 'B', center: { x: 0.4011, y: 0.5014 } },
    { site: 'C', label: 'C', center: { x: 0.4177, y: 0.8211 } },
  ],
  callouts: [
    { text: 'DEF SPAWN', x: 0.1398, y: 0.4218, emphasis: 'minor' },
    { text: 'ATK SPAWN', x: 0.8952, y: 0.5121, emphasis: 'minor' },
    { text: 'A SITE', x: 0.4015, y: 0.1695, emphasis: 'site' },
    { text: 'A LONG', x: 0.5759, y: 0.177, emphasis: 'major' },
    { text: 'A SEWER', x: 0.4998, y: 0.3838, emphasis: 'minor' },
    { text: 'A LINK', x: 0.2898, y: 0.3244, emphasis: 'minor' },
    { text: 'B SITE', x: 0.4011, y: 0.5014, emphasis: 'site' },
    { text: 'MID WINDOW', x: 0.6759, y: 0.4965, emphasis: 'major' },
    { text: 'GARAGE', x: 0.4935, y: 0.6292, emphasis: 'major' },
    { text: 'C SITE', x: 0.4177, y: 0.8211, emphasis: 'site' },
    { text: 'C LONG', x: 0.6441, y: 0.8945, emphasis: 'major' },
  ],
};

export const MAP_BLUEPRINTS: Record<MapId, MapBlueprint> = {
  ascent: ASCENT_BLUEPRINT,
  haven: HAVEN_BLUEPRINT,
};
