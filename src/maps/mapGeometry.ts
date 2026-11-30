import type { MapId } from '../types/telemetry';

export interface Point2D {
  x: number;
  y: number;
}

export interface MapPolygon {
  id: string;
  points: Point2D[];
  kind: 'floor' | 'site' | 'cover';
}

export interface SiteZone {
  site: 'A' | 'B' | 'C';
  label: string;
  points: Point2D[];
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
  floors: MapPolygon[];
  obstacles: MapPolygon[];
  sites: SiteZone[];
  callouts: CalloutLabel[];
}

function rect(x1: number, y1: number, x2: number, y2: number): Point2D[] {
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

export const ASCENT_BLUEPRINT: MapBlueprint = {
  id: 'ascent',
  name: 'Ascent',
  floors: [
    // Defender Spawn & Links
    { id: 'def-spawn', kind: 'floor', points: rect(0.35, 0.07, 0.66, 0.17) },
    { id: 'a-heaven', kind: 'floor', points: rect(0.16, 0.13, 0.35, 0.23) },
    { id: 'pizza-link', kind: 'floor', points: rect(0.55, 0.17, 0.66, 0.36) },
    { id: 'b-boathouse', kind: 'floor', points: rect(0.66, 0.13, 0.85, 0.24) },

    // A Site & Tree/Garden
    { id: 'a-site', kind: 'site', points: rect(0.11, 0.23, 0.32, 0.42) },
    { id: 'tree-garden', kind: 'floor', points: rect(0.32, 0.24, 0.43, 0.39) },
    { id: 'a-main', kind: 'floor', points: rect(0.13, 0.42, 0.25, 0.63) },
    { id: 'a-lobby', kind: 'floor', points: rect(0.17, 0.63, 0.36, 0.78) },

    // Mid
    { id: 'mid-catwalk', kind: 'floor', points: rect(0.36, 0.36, 0.56, 0.48) },
    { id: 'mid-courtyard', kind: 'floor', points: rect(0.42, 0.48, 0.60, 0.64) },
    { id: 'mid-bottom', kind: 'floor', points: rect(0.40, 0.64, 0.58, 0.78) },
    { id: 'market', kind: 'floor', points: rect(0.60, 0.36, 0.71, 0.49) },

    // B Site & B Main
    { id: 'b-site', kind: 'site', points: rect(0.71, 0.24, 0.90, 0.45) },
    { id: 'b-main', kind: 'floor', points: rect(0.74, 0.45, 0.87, 0.64) },
    { id: 'b-lobby', kind: 'floor', points: rect(0.62, 0.64, 0.82, 0.78) },

    // Attacker Spawn
    { id: 'atk-spawn', kind: 'floor', points: rect(0.29, 0.78, 0.69, 0.91) },
  ],
  obstacles: [
    // A Site Dice & Generator
    { id: 'a-gen', kind: 'cover', points: rect(0.17, 0.29, 0.21, 0.34) },
    { id: 'a-dice', kind: 'cover', points: rect(0.24, 0.33, 0.28, 0.37) },
    // Mid Link Box
    { id: 'mid-box', kind: 'cover', points: rect(0.49, 0.52, 0.53, 0.56) },
    // B Site Lane Box & Shed
    { id: 'b-shed', kind: 'cover', points: rect(0.77, 0.30, 0.83, 0.36) },
    { id: 'b-lane-box', kind: 'cover', points: rect(0.74, 0.39, 0.77, 0.42) },
  ],
  sites: [
    {
      site: 'A',
      label: 'A',
      points: rect(0.14, 0.26, 0.29, 0.39),
      center: { x: 0.215, y: 0.325 },
    },
    {
      site: 'B',
      label: 'B',
      points: rect(0.74, 0.27, 0.87, 0.42),
      center: { x: 0.805, y: 0.345 },
    },
  ],
  callouts: [
    { text: 'DEF SPAWN', x: 0.50, y: 0.115, emphasis: 'minor' },
    { text: 'CT / BOATHOUSE', x: 0.755, y: 0.185, emphasis: 'minor' },
    { text: 'A HEAVEN', x: 0.255, y: 0.18, emphasis: 'minor' },
    { text: 'A SITE', x: 0.215, y: 0.245, emphasis: 'site' },
    { text: 'TREE', x: 0.375, y: 0.315, emphasis: 'major' },
    { text: 'A MAIN', x: 0.19, y: 0.525, emphasis: 'major' },
    { text: 'A LOBBY', x: 0.265, y: 0.705, emphasis: 'minor' },
    { text: 'MID TOP', x: 0.50, y: 0.375, emphasis: 'minor' },
    { text: 'CATWALK', x: 0.415, y: 0.435, emphasis: 'major' },
    { text: 'MID COURTYARD', x: 0.51, y: 0.56, emphasis: 'major' },
    { text: 'TILES', x: 0.49, y: 0.71, emphasis: 'minor' },
    { text: 'MARKET', x: 0.655, y: 0.425, emphasis: 'major' },
    { text: 'PIZZA', x: 0.605, y: 0.265, emphasis: 'minor' },
    { text: 'B SITE', x: 0.805, y: 0.255, emphasis: 'site' },
    { text: 'B MAIN', x: 0.805, y: 0.545, emphasis: 'major' },
    { text: 'B LOBBY', x: 0.72, y: 0.705, emphasis: 'minor' },
    { text: 'ATK SPAWN', x: 0.49, y: 0.845, emphasis: 'minor' },
  ],
};

export const HAVEN_BLUEPRINT: MapBlueprint = {
  id: 'haven',
  name: 'Haven',
  floors: [
    // Defender Spawn
    { id: 'def-spawn', kind: 'floor', points: rect(0.33, 0.07, 0.67, 0.17) },
    { id: 'a-heaven', kind: 'floor', points: rect(0.24, 0.13, 0.34, 0.22) },
    { id: 'c-link', kind: 'floor', points: rect(0.66, 0.14, 0.84, 0.23) },

    // A Site, Short, Long
    { id: 'a-site', kind: 'site', points: rect(0.09, 0.20, 0.28, 0.38) },
    { id: 'a-short', kind: 'floor', points: rect(0.22, 0.38, 0.33, 0.58) },
    { id: 'a-long', kind: 'floor', points: rect(0.08, 0.38, 0.17, 0.66) },
    { id: 'a-lobby', kind: 'floor', points: rect(0.14, 0.66, 0.35, 0.79) },

    // Mid & B Site
    { id: 'b-site', kind: 'site', points: rect(0.41, 0.23, 0.59, 0.42) },
    { id: 'mid-courtyard', kind: 'floor', points: rect(0.41, 0.42, 0.59, 0.58) },
    { id: 'mid-window', kind: 'floor', points: rect(0.36, 0.58, 0.57, 0.75) },

    // Garage & C Site
    { id: 'garage', kind: 'floor', points: rect(0.61, 0.35, 0.72, 0.56) },
    { id: 'c-site', kind: 'site', points: rect(0.72, 0.23, 0.91, 0.43) },
    { id: 'c-long', kind: 'floor', points: rect(0.80, 0.43, 0.90, 0.70) },
    { id: 'c-lobby', kind: 'floor', points: rect(0.64, 0.64, 0.85, 0.79) },

    // Attacker Spawn
    { id: 'atk-spawn', kind: 'floor', points: rect(0.27, 0.79, 0.73, 0.92) },
  ],
  obstacles: [
    // A Site Boxes
    { id: 'a-box', kind: 'cover', points: rect(0.16, 0.27, 0.21, 0.32) },
    // B Site Pillar
    { id: 'b-pillar', kind: 'cover', points: rect(0.48, 0.29, 0.52, 0.34) },
    // C Site Plat Box
    { id: 'c-box', kind: 'cover', points: rect(0.79, 0.30, 0.84, 0.35) },
    // Mid Grass Box
    { id: 'mid-box', kind: 'cover', points: rect(0.46, 0.49, 0.50, 0.53) },
  ],
  sites: [
    {
      site: 'A',
      label: 'A',
      points: rect(0.12, 0.23, 0.25, 0.35),
      center: { x: 0.185, y: 0.29 },
    },
    {
      site: 'B',
      label: 'B',
      points: rect(0.43, 0.26, 0.57, 0.39),
      center: { x: 0.50, y: 0.325 },
    },
    {
      site: 'C',
      label: 'C',
      points: rect(0.74, 0.26, 0.88, 0.40),
      center: { x: 0.81, y: 0.33 },
    },
  ],
  callouts: [
    { text: 'CT SPAWN', x: 0.50, y: 0.115, emphasis: 'minor' },
    { text: 'A LINK', x: 0.29, y: 0.205, emphasis: 'minor' },
    { text: 'A HEAVEN', x: 0.29, y: 0.155, emphasis: 'minor' },
    { text: 'C LINK', x: 0.75, y: 0.185, emphasis: 'minor' },
    { text: 'A SITE', x: 0.185, y: 0.215, emphasis: 'site' },
    { text: 'A SHORT', x: 0.275, y: 0.48, emphasis: 'major' },
    { text: 'A LONG', x: 0.125, y: 0.52, emphasis: 'major' },
    { text: 'B SITE', x: 0.50, y: 0.245, emphasis: 'site' },
    { text: 'MID', x: 0.50, y: 0.50, emphasis: 'major' },
    { text: 'WINDOW', x: 0.465, y: 0.665, emphasis: 'minor' },
    { text: 'GARAGE', x: 0.665, y: 0.455, emphasis: 'major' },
    { text: 'C SITE', x: 0.81, y: 0.245, emphasis: 'site' },
    { text: 'C LONG', x: 0.85, y: 0.56, emphasis: 'major' },
    { text: 'ATK SPAWN', x: 0.50, y: 0.855, emphasis: 'minor' },
  ],
};

export const MAP_BLUEPRINTS: Record<MapId, MapBlueprint> = {
  ascent: ASCENT_BLUEPRINT,
  haven: HAVEN_BLUEPRINT,
};
