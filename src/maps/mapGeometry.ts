import type { MapId } from '../types/telemetry';
import { RIOT_MAPS_META, type RiotMapMeta } from './riotMapsMeta';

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

const VALID_MAP_IDS: ReadonlySet<string> = new Set([
  'ascent',
  'haven',
  'pearl',
  'lotus',
  'icebox',
  'sunset',
  'bind',
  'split',
  'abyss',
  'corrode',
  'fracture',
  'breeze',
]);

export function normalizeMapId(raw: string | undefined | null): MapId {
  const key = (raw ?? 'ascent').toLowerCase().trim();
  if (VALID_MAP_IDS.has(key)) return key as MapId;
  return 'ascent';
}

function buildBlueprintFromRiotMeta(id: MapId, meta: RiotMapMeta): MapBlueprint {
  const sites: SiteMarker[] = [];
  const callouts: CalloutLabel[] = [];
  const seenLabels = new Set<string>();

  for (const c of meta.callouts) {
    const region = c.regionName.trim();
    const superRegion = c.superRegionName.trim();
    const isSite = region.toLowerCase() === 'site' && (superRegion === 'A' || superRegion === 'B' || superRegion === 'C');
    if (isSite) {
      const siteCode = superRegion as 'A' | 'B' | 'C';
      if (!sites.some((s) => s.site === siteCode)) {
        sites.push({ site: siteCode, label: siteCode, center: { x: c.u, y: c.v } });
      }
      const label = `${siteCode} SITE`;
      if (!seenLabels.has(label)) {
        seenLabels.add(label);
        callouts.push({ text: label, x: c.u, y: c.v, emphasis: 'site' });
      }
      continue;
    }

    let text = region.toUpperCase();
    if (text === 'SPAWN') {
      text = superRegion.toLowerCase().includes('def') ? 'DEF SPAWN' : 'ATK SPAWN';
    } else if (
      (superRegion === 'A' || superRegion === 'B' || superRegion === 'C' || superRegion === 'Mid') &&
      !text.startsWith(superRegion.toUpperCase() + ' ') &&
      (text === 'MAIN' || text === 'LONG' || text === 'SHORT' || text === 'HEAVEN' || text === 'LINK' || text === 'LOBBY' || text === 'WINDOW' || text === 'TOP' || text === 'BOTTOM')
    ) {
      text = `${superRegion.toUpperCase()} ${text}`;
    }

    if (seenLabels.has(text)) continue;
    seenLabels.add(text);

    const isMajor =
      text.includes('MAIN') ||
      text.includes('LONG') ||
      text.includes('TREE') ||
      text.includes('MARKET') ||
      text.includes('COURTYARD') ||
      text.includes('CATWALK') ||
      text.includes('GARAGE') ||
      text.includes('MID WINDOW') ||
      text.includes('MID TOP');
    callouts.push({
      text,
      x: c.u,
      y: c.v,
      emphasis: isMajor ? 'major' : 'minor',
    });
  }

  sites.sort((a, b) => a.site.localeCompare(b.site));

  return {
    id,
    name: meta.displayName,
    transform: {
      xMultiplier: meta.xMultiplier,
      yMultiplier: meta.yMultiplier,
      xScalarToAdd: meta.xScalarToAdd,
      yScalarToAdd: meta.yScalarToAdd,
    },
    sites,
    callouts,
  };
}

export const ASCENT_BLUEPRINT: MapBlueprint = {
  id: 'ascent',
  name: 'Ascent',
  transform: {
    xMultiplier: 7e-5,
    yMultiplier: -7e-5,
    xScalarToAdd: 0.813895,
    yScalarToAdd: 0.573242,
  },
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
  transform: {
    xMultiplier: 7.5e-5,
    yMultiplier: -7.5e-5,
    xScalarToAdd: 1.09345,
    yScalarToAdd: 0.642728,
  },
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

function buildAllBlueprints(): Record<MapId, MapBlueprint> {
  const result = {} as Record<MapId, MapBlueprint>;
  for (const id of VALID_MAP_IDS as Set<MapId>) {
    if (id === 'ascent') {
      result[id] = ASCENT_BLUEPRINT;
    } else if (id === 'haven') {
      result[id] = HAVEN_BLUEPRINT;
    } else if (RIOT_MAPS_META[id]) {
      result[id] = buildBlueprintFromRiotMeta(id, RIOT_MAPS_META[id]);
    } else {
      result[id] = ASCENT_BLUEPRINT;
    }
  }
  return result;
}

export const MAP_BLUEPRINTS: Record<MapId, MapBlueprint> = buildAllBlueprints();

/**
 * Converts raw Riot/GRID world coordinates (worldX, worldY in Unreal Units / cm)
 * into normalized minimap coordinates (u, v) in [0, 1]:
 *   u = worldY * xMultiplier + xScalarToAdd
 *   v = worldX * yMultiplier + yScalarToAdd
 */
export function worldToMinimap(
  mapId: MapId,
  worldX: number,
  worldY: number
): Point2D {
  const bp = MAP_BLUEPRINTS[mapId] ?? ASCENT_BLUEPRINT;
  const { xMultiplier, yMultiplier, xScalarToAdd, yScalarToAdd } = bp.transform;
  const u = worldY * xMultiplier + xScalarToAdd;
  const v = worldX * yMultiplier + yScalarToAdd;
  return {
    x: Number.isNaN(u) ? 0.5 : Math.max(0, Math.min(1, u)),
    y: Number.isNaN(v) ? 0.5 : Math.max(0, Math.min(1, v)),
  };
}

/**
 * Inverse of worldToMinimap: converts normalized minimap (u, v) back to
 * Riot Unreal Units (worldX, worldY in cm).
 */
export function minimapToWorld(
  mapId: MapId,
  u: number,
  v: number
): { worldX: number; worldY: number } {
  const bp = MAP_BLUEPRINTS[mapId] ?? ASCENT_BLUEPRINT;
  const { xMultiplier, yMultiplier, xScalarToAdd, yScalarToAdd } = bp.transform;
  const worldY = (u - xScalarToAdd) / xMultiplier;
  const worldX = (v - yScalarToAdd) / yMultiplier;
  return { worldX, worldY };
}

/**
 * Converts a 2D world direction vector (viewX, viewY) into minimap screen angle (radians).
 * Since u tracks worldY * xMultiplier and v tracks worldX * yMultiplier:
 *   du = viewY * xMultiplier
 *   dv = viewX * yMultiplier
 */
export function worldViewToMinimapAngle(
  mapId: MapId,
  viewX: number,
  viewY: number
): number {
  const bp = MAP_BLUEPRINTS[mapId] ?? ASCENT_BLUEPRINT;
  const du = viewY * bp.transform.xMultiplier;
  const dv = viewX * bp.transform.yMultiplier;
  return Math.atan2(dv, du);
}

/**
 * Exact real-world distance in meters between two normalized minimap points.
 * VALORANT runs on Unreal Engine where 100 UU = 1.0 meter.
 */
export function worldDistanceMeters(
  mapId: MapId,
  u1: number,
  v1: number,
  u2: number,
  v2: number
): number {
  const w1 = minimapToWorld(mapId, u1, v1);
  const w2 = minimapToWorld(mapId, u2, v2);
  return Math.hypot(w2.worldX - w1.worldX, w2.worldY - w1.worldY) / 100;
}

/**
 * Meters per 1.0 normalized minimap span (used for scale bar & rotate calculations).
 */
export function mapSpanMeters(mapId: MapId): number {
  const bp = MAP_BLUEPRINTS[mapId] ?? ASCENT_BLUEPRINT;
  return 1 / (Math.abs(bp.transform.xMultiplier) * 100);
}

/**
 * Maps any normalized (u, v) point to the nearest official Riot callout name.
 */
export function nearestCallout(mapId: MapId, u: number, v: number): string {
  const riotMeta = RIOT_MAPS_META[mapId];
  if (riotMeta && riotMeta.callouts.length > 0) {
    let best = riotMeta.callouts[0];
    let bestD2 = Infinity;
    for (const c of riotMeta.callouts) {
      const dx = c.u - u;
      const dy = c.v - v;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = c;
      }
    }
    const r = best.regionName.trim();
    const s = best.superRegionName.trim();
    if (r.toLowerCase() === 'site') return `${s}-Site`;
    if (r.toLowerCase() === 'spawn') return s.includes('Def') ? 'DEF Spawn' : 'ATK Spawn';
    if (s === 'A' || s === 'B' || s === 'C' || s === 'Mid') {
      if (!r.toLowerCase().startsWith(s.toLowerCase())) return `${s}-${r}`;
    }
    return r;
  }

  const bp = MAP_BLUEPRINTS[mapId] ?? ASCENT_BLUEPRINT;
  let best = bp.callouts[0]?.text ?? 'Mid';
  let bestD2 = Infinity;
  for (const c of bp.callouts) {
    const d2 = (c.x - u) ** 2 + (c.y - v) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = c.text;
    }
  }
  return best;
}

/**
 * Determines the closest bombsite ('A' | 'B' | 'C') for a plant coordinate.
 */
export function nearestSite(mapId: MapId, u: number, v: number): 'A' | 'B' | 'C' {
  const bp = MAP_BLUEPRINTS[mapId] ?? ASCENT_BLUEPRINT;
  let best: 'A' | 'B' | 'C' = 'A';
  let bestD2 = Infinity;
  for (const s of bp.sites) {
    const d2 = (s.center.x - u) ** 2 + (s.center.y - v) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = s.site;
    }
  }
  return best;
}
