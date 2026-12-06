import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  derivePovFrameState,
  getPovScopedPlayerTrail,
  type PovFrameState,
  type PovMode,
} from '../engine/fogAndResources';
import {
  buildWalkabilityMaskFromImage,
  buildWallContourCanvas,
  castLosCone,
  castSingleLosRay,
  computeRotateEstimate,
  metersToNormalizedSpan,
  type SmokeOccluder,
  type WalkabilityMask,
} from '../engine/losEngine';
import type { HeatPoint } from '../engine/scouting';
import type { OperatorAngleCluster, OperatorAnglePoint } from '../engine/operatorProfiler';
import {
  analyzeTacticalFrame,
  annotateKillChains,
  type TacticalFrameAnalysis,
} from '../engine/tacticalStructure';
import { buildLiveStoryLine } from '../engine/storyNarration';
import { computeTerritoryField } from '../engine/territoryEngine';
import type { UtilityCastPoint, UtilityCluster } from '../engine/utilityIntel';
import { MAP_BLUEPRINTS, type Point2D } from '../maps/mapGeometry';
import {
  clientToNormalized,
  computeMapViewport,
  type MapViewport,
  normalizedToCanvas,
} from '../maps/mapViewport';
import type { MapId, PlayerSample, RoundData, TacticalPhaseCode } from '../types/telemetry';

export { clientToNormalized, computeMapViewport, normalizedToCanvas };

export type HeatmapLayer = 'duels' | 'default' | 'utility';
export type WhiteboardTool = 'arrow' | 'pen' | 'smoke' | 'zone';

export interface PinnedSnapshot {
  id: string;
  dataUrl: string;
  roundNumber: number;
  timeSec: number;
  mapId: MapId;
  caption: string;
}

export interface DrawShape {
  tool: WhiteboardTool;
  color: string;
  points: Point2D[];
}

export interface TacticalMapCanvasHandle {
  setHeatmaps: (next: Record<HeatmapLayer, boolean>) => void;
  setOverlays: (next: { territory?: boolean; tactics?: boolean }) => void;
  setWhiteboard: (on: boolean, shapes?: DrawShape[], opts?: { silent?: boolean }) => void;
  setPovMode: (mode: PovMode) => void;
  cyclePovMode: () => void;
  toggleTactics: () => void;
  toggleTerritory: () => void;
  toggleRuler: () => void;
  toggleWhiteboard: () => void;
  pinSnapshot: () => void;
  captureSnapshotDataUrl: () => string | null;
  getWalkMask: (mapId: MapId) => WalkabilityMask | null;
  ensureWalkMask: (mapId: MapId) => Promise<WalkabilityMask | null>;
}

interface CanvasRectObstacle {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TacticalMapCanvasProps {
  mapId: MapId;
  datasetKey?: string;
  round: RoundData;
  currentTime: number;
  lang?: 'en' | 'zh';
  povMode?: PovMode;
  onChangePovMode?: (mode: PovMode) => void;
  povFrame?: PovFrameState;
  onWalkMaskLoaded?: (mapId: MapId, mask: WalkabilityMask | null) => void;
  tourWhiteboardShapes?: DrawShape[] | null;
  heatmaps?: {
    openingDuels: HeatPoint[];
    defaultFootprint: HeatPoint[];
    utilityCasts: HeatPoint[];
  };
  /** When set (e.g. Util Intel tab active), renders Cast -> 3D Aim Ray -> Inferred Landing overlay */
  utilityOverlay?: {
    points: UtilityCastPoint[];
    clusters: UtilityCluster[];
    selectedClusterId: string | null;
  } | null;
  /** When set (Op Profiler tab active), renders wall-occluded Operator/Odin angle beams & clusters */
  operatorOverlay?: {
    points: OperatorAnglePoint[];
    clusters: OperatorAngleCluster[];
    selectedClusterId: string | null;
  } | null;
  highlightedZone?: string | null;
  focusedPlayerId?: string | null;
  c9Name?: string;
  oppName?: string;
  onSelectFocusPlayer?: (playerId: string | null) => void;
  onPauseForWhiteboard?: () => void;
  onPinSnapshot?: (snapshot: PinnedSnapshot) => void;
  onRequestBookmark?: () => void;
  tourStep?: number | null;
  tourCaption?: string;
  onSelectTourStep?: (step: number) => void;
  onAdvanceTourStep?: () => void;
  onStopTour?: () => void;
}

const TEAM_COLORS = {
  C9: '#00AEEF',
  OPP: '#FF4655',
};

const ROLE_VISUALS: Record<
  PlayerSample['role'],
  { color: string; glyph: string; shortEn: string; zh: string }
> = {
  Duelist: { color: '#F59E0B', glyph: '⚡', shortEn: 'DUEL', zh: '决斗' },
  Initiator: { color: '#38BDF8', glyph: '◎', shortEn: 'INIT', zh: '先锋' },
  Controller: { color: '#A855F7', glyph: '☁', shortEn: 'CTRL', zh: '控场' },
  Sentinel: { color: '#10B981', glyph: '⛨', shortEn: 'SENT', zh: '哨位' },
};

const WB_COLORS = [
  { hex: '#00AEEF', label: 'C9' },
  { hex: '#FF4655', label: 'Threat' },
  { hex: '#10B981', label: 'Counter' },
  { hex: '#F59E0B', label: 'Callout' },
];

function drawHeatPoints(
  ctx: CanvasRenderingContext2D,
  points: HeatPoint[],
  colorRgb: string,
  radiusPx: number,
  offsetX: number,
  offsetY: number,
  size: number
) {
  ctx.save();
  for (const pt of points) {
    const hx = offsetX + pt.x * size;
    const hy = offsetY + pt.y * size;
    const r = radiusPx * (0.75 + pt.weight * 0.45);
    const grad = ctx.createRadialGradient(hx, hy, 1, hx, hy, r);
    grad.addColorStop(0, `rgba(${colorRgb}, ${Math.min(0.45, pt.weight * 0.38)})`);
    grad.addColorStop(0.6, `rgba(${colorRgb}, ${Math.min(0.18, pt.weight * 0.16)})`);
    grad.addColorStop(1, `rgba(${colorRgb}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function computeAliveLabelOffsets(
  alivePlayers: PlayerSample[],
  offsetX: number,
  offsetY: number,
  size: number
): Map<string, { dx: number; dy: number }> {
  const offsets = new Map<string, { dx: number; dy: number }>();
  const coords = alivePlayers.map((p) => ({
    id: p.id,
    px: offsetX + p.x * size,
    py: offsetY + p.y * size,
  }));

  for (let i = 0; i < coords.length; i++) {
    offsets.set(coords[i].id, { dx: 0, dy: 0 });
  }

  for (let i = 0; i < coords.length; i++) {
    for (let j = i + 1; j < coords.length; j++) {
      const a = coords[i];
      const b = coords[j];
      const dist = Math.hypot(a.px - b.px, a.py - b.py);
      if (dist < 34) {
        const curA = offsets.get(a.id)!;
        const curB = offsets.get(b.id)!;
        const angle = Math.atan2(b.py - a.py, b.px - a.px);
        const pushX = Math.cos(angle) * 10;
        if (a.py <= b.py) {
          curA.dy = Math.min(curA.dy, -24);
          curA.dx -= pushX;
          curB.dy = Math.max(curB.dy, 10);
          curB.dx += pushX;
        } else {
          curB.dy = Math.min(curB.dy, -24);
          curB.dx += pushX;
          curA.dy = Math.max(curA.dy, 10);
          curA.dx -= pushX;
        }
      }
    }
  }

  return offsets;
}

function computeAliveTokenOffsets(
  alivePlayers: PlayerSample[],
  offsetX: number,
  offsetY: number,
  size: number
): Map<string, { dx: number; dy: number }> {
  const offsets = new Map<string, { dx: number; dy: number }>();
  for (const p of alivePlayers) {
    offsets.set(p.id, { dx: 0, dy: 0 });
  }
  const minDist = 18;
  const maxOffset = 7;
  const clampOffset = (o: { dx: number; dy: number }) => {
    const mag = Math.hypot(o.dx, o.dy);
    if (mag > maxOffset) {
      o.dx = (o.dx / mag) * maxOffset;
      o.dy = (o.dy / mag) * maxOffset;
    }
  };

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < alivePlayers.length; i++) {
      for (let j = i + 1; j < alivePlayers.length; j++) {
        const a = alivePlayers[i];
        const b = alivePlayers[j];
        const offA = offsets.get(a.id)!;
        const offB = offsets.get(b.id)!;
        const ax = offsetX + a.x * size + offA.dx;
        const ay = offsetY + a.y * size + offA.dy;
        const bx = offsetX + b.x * size + offB.dx;
        const by = offsetY + b.y * size + offB.dy;
        const dx = bx - ax;
        const dy = by - ay;
        const dist = Math.hypot(dx, dy);
        if (dist < minDist) {
          const push = (minDist - dist) * 0.5;
          const nx = dist < 0.001 ? 0 : dx / dist;
          const ny = dist < 0.001 ? 1 : dy / dist;
          offA.dx -= nx * push;
          offA.dy -= ny * push;
          offB.dx += nx * push;
          offB.dy += ny * push;
          clampOffset(offA);
          clampOffset(offB);
        }
      }
    }
  }
  return offsets;
}

function drawNonOverlappingAnnotationPill(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  anchorY: number,
  text: string,
  strokeCss: string,
  canvasWidth: number,
  canvasHeight: number,
  placedPills: CanvasRectObstacle[],
  obstacleRects: CanvasRectObstacle[]
): boolean {
  ctx.font = '700 9.5px Inter, system-ui, sans-serif';
  const maxWidth = Math.max(76, Math.min(280, canvasWidth - 20));
  let label = text.length > 46 ? `${text.slice(0, 45)}…` : text;
  while (label.length > 6 && ctx.measureText(label).width + 12 > maxWidth) {
    label = `${label.slice(0, -4)}…`;
  }
  const tw = ctx.measureText(label).width + 12;
  const th = 17;
  if (tw > canvasWidth - 16 || th > canvasHeight - 36) return false;

  const rectsOverlap = (ax: number, ay: number, aw: number, ah: number, b: CanvasRectObstacle, padX: number, padY: number) =>
    ax < b.x + b.w + padX && ax + aw + padX > b.x && ay < b.y + b.h + padY && ay + ah + padY > b.y;

  const candidates = [
    { dx: 0, dy: -28 },
    { dx: 0, dy: 24 },
    { dx: tw * 0.55 + 22, dy: -16 },
    { dx: -(tw * 0.55 + 22), dy: -16 },
    { dx: tw * 0.55 + 24, dy: 20 },
    { dx: -(tw * 0.55 + 24), dy: 20 },
    { dx: 135, dy: 0 },
    { dx: -135, dy: 0 },
    { dx: 155, dy: -28 },
    { dx: -155, dy: -28 },
    { dx: 0, dy: -52 },
    { dx: 0, dy: 48 },
  ];

  let bestBx: number | null = null;
  let bestBy: number | null = null;
  let bestScore = Infinity;

  for (const c of candidates) {
    const rawBx = anchorX + c.dx - tw / 2;
    const rawBy = anchorY + c.dy - th / 2;
    const bx = Math.max(8, Math.min(canvasWidth - tw - 8, rawBx));
    const by = Math.max(8, Math.min(canvasHeight - th - 28, rawBy));
    if (bx < 8 || bx + tw > canvasWidth - 8 || by < 8 || by + th > canvasHeight - 28) continue;

    // Strictly reject any overlap with another already-placed annotation pill
    if (placedPills.some((prev) => rectsOverlap(bx, by, tw, th, prev, 6, 5))) {
      continue;
    }

    let penalty = Math.hypot(c.dx, c.dy) * 0.12 + Math.hypot(bx - rawBx, by - rawBy) * 0.5;
    for (const obs of obstacleRects) {
      if (rectsOverlap(bx, by, tw, th, obs, 5, 4)) {
        penalty += 550;
      }
    }
    if (penalty < bestScore) {
      bestScore = penalty;
      bestBx = bx;
      bestBy = by;
    }
  }

  // Suppress if every candidate position collides with existing pills or sits unacceptably buried
  if (bestBx === null || bestBy === null || bestScore > 650) {
    return false;
  }

  placedPills.push({ x: bestBx, y: bestBy, w: tw, h: th });

  const pillCx = bestBx + tw / 2;
  const pillCy = bestBy + th / 2;
  if (Math.hypot(pillCx - anchorX, pillCy - anchorY) > 18) {
    ctx.save();
    ctx.strokeStyle = strokeCss;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(anchorX, anchorY);
    ctx.lineTo(pillCx, pillCy);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = 'rgba(7, 11, 19, 0.92)';
  ctx.strokeStyle = strokeCss;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(bestBx, bestBy, tw, th, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#F8FAFC';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, bestBx + 6, bestBy + th / 2);
  return true;
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  p: PlayerSample,
  round: RoundData,
  timeSec: number,
  offsetX: number,
  offsetY: number,
  size: number,
  labelOffset: { dx: number; dy: number },
  tokenOffset: { dx: number; dy: number } = { dx: 0, dy: 0 },
  walkMask: WalkabilityMask | null = null,
  activeSmokes: SmokeOccluder[] = [],
  focusState: 'none' | 'focused' | 'dimmed' = 'none',
  povMode: PovMode = 'ALL',
  inspectable = true
) {
  const px = offsetX + p.x * size + (p.alive ? tokenOffset.dx : 0);
  const py = offsetY + p.y * size + (p.alive ? tokenOffset.dy : 0);
  const color = p.team === 'C9' ? TEAM_COLORS.C9 : TEAM_COLORS.OPP;

  if (!p.alive) {
    const r = Math.max(4.5, size * 0.009);
    ctx.save();
    if (focusState === 'dimmed') ctx.globalAlpha = 0.28;
    ctx.strokeStyle = p.team === 'C9' ? 'rgba(0, 174, 239, 0.55)' : 'rgba(255, 70, 85, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px - r, py - r);
    ctx.lineTo(px + r, py + r);
    ctx.moveTo(px + r, py - r);
    ctx.lineTo(px - r, py + r);
    ctx.stroke();

    ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.font = '500 9px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.name, px, py + r + 10);
    ctx.restore();
    return;
  }

  ctx.save();
  if (focusState === 'dimmed') {
    ctx.globalAlpha = 0.34;
  }

  // Movement trail (segmented cleanly across Fog windows so hidden teleport legs never bridge walls)
  const trailSpan = focusState === 'focused' ? 15 : 2.5;
  const trailSegments = inspectable
    ? getPovScopedPlayerTrail(round, p, timeSec, trailSpan, povMode, walkMask, true)
    : [];
  const totalPts = trailSegments.reduce((acc, s) => acc + s.length, 0);
  if (totalPts > 1) {
    ctx.save();
    let seenPts = 0;
    for (const trail of trailSegments) {
      if (trail.length < 2) {
        seenPts += trail.length;
        continue;
      }
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1];
        const b = trail[i];
        const frac = (seenPts + i) / totalPts;
        const alpha = focusState === 'focused' ? 0.25 + frac * 0.65 : frac * 0.45;
        ctx.strokeStyle =
          focusState === 'focused'
            ? `rgba(250, 204, 21, ${alpha})`
            : p.team === 'C9'
              ? `rgba(0, 174, 239, ${alpha})`
              : `rgba(255, 70, 85, ${alpha})`;
        ctx.lineWidth = focusState === 'focused' ? 2.8 : 2;
        ctx.beginPath();
        ctx.moveTo(offsetX + a.x * size, offsetY + a.y * size);
        ctx.lineTo(offsetX + b.x * size, offsetY + b.y * size);
        ctx.stroke();
      }
      seenPts += trail.length;
    }
    ctx.restore();
  }

  // Wall- & smoke-occluded 2D Line-of-Sight (LOS) vision cone & center ray (only when directly inspectable)
  const isOp = inspectable && (p.hasOperator || p.weapon === 'Operator');
  if (inspectable) {
    const maxLosRange = isOp ? 0.34 : 0.155;
    const halfFov = isOp ? 0.15 : 0.4;
    const losPoly = castLosCone(
      walkMask,
      p.x,
      p.y,
      p.aimRad,
      halfFov,
      maxLosRange,
      activeSmokes,
      isOp ? 16 : 22
    );

    ctx.save();
    if (losPoly.length > 2) {
      const gradR = maxLosRange * size;
      const coneGrad = ctx.createRadialGradient(px, py, 2, px, py, gradR);
      if (isOp) {
        coneGrad.addColorStop(
          0,
          p.team === 'C9' ? 'rgba(56, 189, 248, 0.36)' : 'rgba(251, 191, 36, 0.34)'
        );
        coneGrad.addColorStop(
          1,
          p.team === 'C9' ? 'rgba(56, 189, 248, 0.02)' : 'rgba(251, 191, 36, 0.02)'
        );
      } else {
        coneGrad.addColorStop(
          0,
          p.team === 'C9' ? 'rgba(0, 174, 239, 0.30)' : 'rgba(255, 70, 85, 0.28)'
        );
        coneGrad.addColorStop(
          1,
          p.team === 'C9' ? 'rgba(0, 174, 239, 0.02)' : 'rgba(255, 70, 85, 0.02)'
        );
      }
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(px, py);
      for (let i = 1; i < losPoly.length; i++) {
        ctx.lineTo(
          offsetX + losPoly[i].x * size + tokenOffset.dx * 0.25,
          offsetY + losPoly[i].y * size + tokenOffset.dy * 0.25
        );
      }
      ctx.closePath();
      ctx.fill();
    }

    // Center sightline ray (stops cleanly at exact wall/smoke; crisp laser for Operator)
    const centerHit = castSingleLosRay(
      walkMask,
      p.x,
      p.y,
      p.aimRad,
      isOp ? maxLosRange : maxLosRange * 0.85,
      activeSmokes
    );
    ctx.strokeStyle = isOp
      ? p.team === 'C9'
        ? 'rgba(56, 189, 248, 0.85)'
        : 'rgba(251, 191, 36, 0.88)'
      : p.team === 'C9'
        ? 'rgba(0, 174, 239, 0.55)'
        : 'rgba(255, 70, 85, 0.55)';
    ctx.lineWidth = isOp ? 1.7 : 1.05;
    if (isOp) ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(offsetX + centerHit.x * size, offsetY + centerHit.y * size);
    ctx.stroke();
    ctx.restore();
  }

  // Audible footstep sound ring when sprinting / running (> 4.0 m/s)
  if (inspectable && (p.staminaMode === 'run' || p.staminaMode === 'knife') && (p.speedMps ?? 0) >= 4.0) {
    const soundR = Math.max(18, size * 0.044);
    ctx.save();
    ctx.strokeStyle =
      p.team === 'C9' ? 'rgba(56, 189, 248, 0.30)' : 'rgba(255, 70, 85, 0.28)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(px, py, soundR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const radius = Math.max(8, size * 0.0155);

  if (inspectable && p.hasSpike) {
    ctx.save();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 2.2;
    ctx.shadowColor = '#F59E0B';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(px, py, radius + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  if (inspectable) {
    const hpRatio = Math.max(0, Math.min(1, p.hp / 100));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, radius + 2.2, 0, Math.PI * 2);
    ctx.stroke();

    if (hpRatio > 0) {
      ctx.strokeStyle = hpRatio > 0.35 ? '#E2E8F0' : '#F59E0B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, radius + 2.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hpRatio);
      ctx.stroke();
    }
  } else {
    // Recon-revealed silhouette outline without fabricated HP, Spike, or aim angle
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.arc(px, py, radius + 2.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();

  // v3.0 Golden Spotlight Halo when player is focused
  if (focusState === 'focused') {
    ctx.save();
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2.4;
    ctx.shadowColor = '#FACC15';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(px, py, radius + 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.fillStyle = '#0B1120';
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(px, py, radius - 1.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#060A12';
  ctx.font = `700 ${Math.round(radius * 1.05)}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(p.agent.charAt(0).toUpperCase(), px, py + 0.5);

  // v3.0 Role Identity Micro-Badge at top-right of token (Duelist / Initiator / Controller / Sentinel)
  const roleVis = ROLE_VISUALS[p.role];
  if (roleVis) {
    const rbx = px + radius * 0.78;
    const rby = py - radius * 0.78;
    ctx.fillStyle = '#090D16';
    ctx.strokeStyle = roleVis.color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(rbx, rby, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = roleVis.color;
    ctx.font = '800 6.8px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(roleVis.glyph, rbx, rby + 0.4);
  }

  // v3.0 Heavy-weapon pip (OP / OD) cleanly anchored bottom-left, opposite top-right Role badge
  if (inspectable && (p.hasOperator || p.weapon === 'Operator' || p.hasOdin || p.weapon === 'Odin')) {
    const isOpTag = p.hasOperator || p.weapon === 'Operator';
    const wbx = px - radius * 1.15;
    const wby = py + radius * 0.45;
    ctx.fillStyle = isOpTag ? 'rgba(250, 204, 21, 0.95)' : 'rgba(249, 115, 22, 0.95)';
    ctx.beginPath();
    ctx.roundRect(wbx - 7, wby - 4.5, 14, 9, 3);
    ctx.fill();
    ctx.fillStyle = '#090D16';
    ctx.font = '800 6.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isOpTag ? 'OP' : 'OD', wbx, wby + 0.3);
  }

  const lx = px + labelOffset.dx;
  const ly = py + radius + 5 + labelOffset.dy;
  ctx.font = focusState === 'focused' ? '700 10.5px Inter, system-ui, sans-serif' : '600 10px Inter, system-ui, sans-serif';
  const textWidth = ctx.measureText(p.name).width;
  ctx.fillStyle = focusState === 'focused' ? 'rgba(250, 204, 21, 0.22)' : 'rgba(9, 13, 22, 0.72)';
  ctx.fillRect(lx - textWidth / 2 - 3, ly - 1, textWidth + 6, 12);
  ctx.fillStyle = focusState === 'focused' ? '#FEF08A' : '#E2E8F0';
  ctx.textBaseline = 'top';
  ctx.fillText(p.name, lx, ly);
  ctx.restore();
  ctx.restore();
}

function drawWhiteboardShape(
  ctx: CanvasRenderingContext2D,
  shape: DrawShape,
  viewport: MapViewport
) {
  if (shape.points.length === 0) return;
  const pts = shape.points.map((p) => normalizedToCanvas(p.x, p.y, viewport));

  ctx.save();
  ctx.strokeStyle = shape.color;
  ctx.fillStyle = shape.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (shape.tool === 'pen') {
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
  } else if (shape.tool === 'arrow' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const headLen = 12;

    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(
      end.x - headLen * Math.cos(angle - Math.PI / 6),
      end.y - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      end.x - headLen * Math.cos(angle + Math.PI / 6),
      end.y - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
  } else if (shape.tool === 'smoke') {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const r = Math.max(18, Math.hypot(end.x - start.x, end.y - start.y));
    ctx.globalAlpha = 0.24;
    ctx.beginPath();
    ctx.arc(start.x, start.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(start.x, start.y, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape.tool === 'zone' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    ctx.globalAlpha = 0.14;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(x, y, w, h);
  }
  ctx.restore();
}

export const TacticalMapCanvas = forwardRef<TacticalMapCanvasHandle, TacticalMapCanvasProps>(
  function TacticalMapCanvas(
    {
      mapId,
      datasetKey,
      round,
      currentTime,
      lang = 'en',
      povMode: povModeProp,
      onChangePovMode,
      povFrame: povFrameProp,
      onWalkMaskLoaded,
      tourWhiteboardShapes = null,
      heatmaps,
      utilityOverlay,
      operatorOverlay,
      highlightedZone,
      focusedPlayerId = null,
      c9Name = 'Cloud9',
      oppName = 'Opponent',
      onSelectFocusPlayer,
      onPauseForWhiteboard,
      onPinSnapshot,
      onRequestBookmark,
      tourStep = null,
      tourCaption,
      onSelectTourStep,
      onAdvanceTourStep,
      onStopTour,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const wbCanvasRef = useRef<HTMLCanvasElement | null>(null);

    const [activeHeatmaps, setActiveHeatmaps] = useState<Record<HeatmapLayer, boolean>>({
      duels: false,
      default: false,
      utility: false,
    });

    const [whiteboardOn, setWhiteboardOn] = useState(false);
    // v3.1 Clean-first commercial default: start clutter-free, enable Tactical/Layers on demand
    const [tacticsOn, setTacticsOn] = useState(false);
    const [territoryOn, setTerritoryOn] = useState(false);
    const [layersMenuOpen, setLayersMenuOpen] = useState(false);
    const layersMenuRef = useRef<HTMLDivElement | null>(null);
    const layersTriggerRef = useRef<HTMLButtonElement | null>(null);
    const layersMenuElRef = useRef<HTMLDivElement | null>(null);
    const [localPovMode, setLocalPovMode] = useState<PovMode>('ALL');
    const povMode = povModeProp ?? localPovMode;
    const setPovMode = useCallback(
      (next: PovMode | ((prev: PovMode) => PovMode)) => {
        if (onChangePovMode) {
          const resolved = typeof next === 'function' ? next(povMode) : next;
          onChangePovMode(resolved);
        } else {
          setLocalPovMode(next);
        }
      },
      [onChangePovMode, povMode]
    );
    const [rulerOn, setRulerOn] = useState(false);
    const territoryCanvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      if (!layersMenuOpen) return;
      const onDocClick = (e: MouseEvent) => {
        if (layersMenuRef.current && !layersMenuRef.current.contains(e.target as Node)) {
          setLayersMenuOpen(false);
        }
      };
      const onEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          const wasInMenu =
            layersMenuRef.current && layersMenuRef.current.contains(document.activeElement);
          setLayersMenuOpen(false);
          if (wasInMenu) {
            window.requestAnimationFrame(() => layersTriggerRef.current?.focus());
          }
        }
      };
      window.addEventListener('mousedown', onDocClick);
      window.addEventListener('keydown', onEsc);
      return () => {
        window.removeEventListener('mousedown', onDocClick);
        window.removeEventListener('keydown', onEsc);
      };
    }, [layersMenuOpen]);
    const [rulerLine, setRulerLine] = useState<{ start: Point2D; end: Point2D } | null>(null);
    const rulerDraggingRef = useRef(false);
    const activePointerIdRef = useRef<number | null>(null);
    const [wbTool, setWbTool] = useState<WhiteboardTool>('arrow');
    const [wbColor, setWbColor] = useState('#00AEEF');
    const [shapes, setShapes] = useState<DrawShape[]>([]);
    const effectiveShapes = tourWhiteboardShapes ?? shapes;
    const [pinFeedback, setPinFeedback] = useState(false);
    const [mapImageVersion, setMapImageVersion] = useState(0);
    const [canvasLayoutVersion, setCanvasLayoutVersion] = useState(0);
    const [hoverPointer, setHoverPointer] = useState<{ x: number; y: number } | null>(null);
    const activeShapeRef = useRef<DrawShape | null>(null);
    const mapImagesRef = useRef<Partial<Record<MapId, HTMLImageElement>>>({});
    const walkMasksRef = useRef<Partial<Record<MapId, WalkabilityMask>>>({});
    const wallContoursRef = useRef<Partial<Record<MapId, HTMLCanvasElement>>>({});
    const mapLoadPromisesRef = useRef<Partial<Record<MapId, Promise<WalkabilityMask | null>>>>({});
    const mapLoadAttemptRef = useRef<Partial<Record<MapId, number>>>({});
    const onWalkMaskLoadedRef = useRef(onWalkMaskLoaded);
    onWalkMaskLoadedRef.current = onWalkMaskLoaded;

    const isMountedRef = useRef(true);
    const pinTimeoutRef = useRef<number | null>(null);
    const pendingMapCancelsRef = useRef<Set<() => void>>(new Set());
    useEffect(() => {
      isMountedRef.current = true;
      return () => {
        isMountedRef.current = false;
        if (pinTimeoutRef.current !== null) {
          window.clearTimeout(pinTimeoutRef.current);
          pinTimeoutRef.current = null;
        }
        for (const cancel of Array.from(pendingMapCancelsRef.current)) {
          cancel();
        }
        pendingMapCancelsRef.current.clear();
      };
    }, []);

    const effectiveDatasetKey = datasetKey ?? `${mapId}:${round.roundNumber}`;
    useEffect(() => {
      const wbEl = wbCanvasRef.current;
      if (wbEl && activePointerIdRef.current !== null && wbEl.hasPointerCapture?.(activePointerIdRef.current)) {
        try {
          wbEl.releasePointerCapture(activePointerIdRef.current);
        } catch {
          // Ignore stale pointer release
        }
      }
      setShapes([]);
      setRulerLine(null);
      setHoverPointer(null);
      activeShapeRef.current = null;
      rulerDraggingRef.current = false;
      activePointerIdRef.current = null;
      wbDesiredSeqRef.current += 1;
      const wbCanvas = wbCanvasRef.current;
      const wbCtx = wbCanvas?.getContext('2d');
      if (wbCanvas && wbCtx) {
        wbCtx.clearRect(0, 0, wbCanvas.width, wbCanvas.height);
      }
      wbPaintedSeqRef.current = wbDesiredSeqRef.current;
    }, [effectiveDatasetKey]);

    const loadMapResources = useCallback((targetMapId: MapId): Promise<WalkabilityMask | null> => {
      const cachedMask = walkMasksRef.current[targetMapId];
      if (cachedMask) return Promise.resolve(cachedMask);
      const pending = mapLoadPromisesRef.current[targetMapId];
      if (pending) return pending;
      if (typeof Image === 'undefined') return Promise.resolve(null);

      const attemptId = (mapLoadAttemptRef.current[targetMapId] ?? 0) + 1;
      mapLoadAttemptRef.current[targetMapId] = attemptId;

      const pendingStart: Array<() => void> = [];
      const loader = new Promise<WalkabilityMask | null>((resolve) => {
        let settled = false;
        let timeoutId: number | null = null;
        let img: HTMLImageElement | null = null;

        const cancelPending = () => {
          if (settled) return;
          settled = true;
          if (img) {
            img.onload = null;
            img.onerror = null;
          }
          if (timeoutId !== null) window.clearTimeout(timeoutId);
          pendingMapCancelsRef.current.delete(cancelPending);
          if (mapLoadPromisesRef.current[targetMapId] === loader) {
            delete mapLoadPromisesRef.current[targetMapId];
          }
          resolve(null);
        };
        pendingMapCancelsRef.current.add(cancelPending);

        const finalize = (mask: WalkabilityMask | null, loadedImage?: HTMLImageElement) => {
          if (settled || mapLoadAttemptRef.current[targetMapId] !== attemptId) return;
          settled = true;
          if (img) {
            img.onload = null;
            img.onerror = null;
          }
          if (timeoutId !== null) window.clearTimeout(timeoutId);
          pendingMapCancelsRef.current.delete(cancelPending);
          if (mapLoadPromisesRef.current[targetMapId] === loader) {
            delete mapLoadPromisesRef.current[targetMapId];
          }
          if (!isMountedRef.current) {
            resolve(null);
            return;
          }
          if (mask) {
            walkMasksRef.current[targetMapId] = mask;
          }
          if (loadedImage) {
            mapImagesRef.current[targetMapId] = loadedImage;
          }
          // Settle promise BEFORE invoking callbacks so waiters resume first without throwing back into loader
          resolve(mask);
          try {
            onWalkMaskLoadedRef.current?.(targetMapId, mask);
          } catch {
            // Protect image/mask pipeline from downstream callback failures
          }
          setMapImageVersion((v) => v + 1);
        };

        pendingStart.push(() => {
          try {
            img = new Image();
          } catch {
            finalize(null);
            return;
          }

          const imgRef = img;
          imgRef.onload = () => {
            if (settled || mapLoadAttemptRef.current[targetMapId] !== attemptId) return;
            let mask: WalkabilityMask | null = null;
            try {
              mask = buildWalkabilityMaskFromImage(imgRef, 256);
            } catch {
              mask = null;
            }
            if (mask) {
              try {
                const contour = buildWallContourCanvas(mask);
                if (contour) wallContoursRef.current[targetMapId] = contour;
              } catch {
                // Missing decorative wall contour must never discard a valid walkability mask
              }
            }
            // Retain loaded map image even when mask extraction degrades
            finalize(mask, imgRef);
          };

          imgRef.onerror = () => finalize(null);
          timeoutId = window.setTimeout(() => finalize(null), 3000);
          try {
            imgRef.src = `${import.meta.env.BASE_URL}maps/${targetMapId}.png`;
          } catch {
            finalize(null);
          }
        });
      });

      mapLoadPromisesRef.current[targetMapId] = loader;
      pendingStart[0]?.();
      return loader;
    }, []);

    useEffect(() => {
      void loadMapResources(mapId);
    }, [mapId, loadMapResources]);

    const toggleHeatmap = (layer: HeatmapLayer) => {
      const willEnable = !activeHeatmaps[layer];
      setActiveHeatmaps((prev) => ({
        ...prev,
        [layer]: !prev[layer],
      }));
      if (willEnable && povMode !== 'ALL') {
        setPovMode('ALL');
      }
    };

    const activateToolMode = useCallback(
      (mode: 'whiteboard' | 'ruler' | 'none', opts?: { silent?: boolean }) => {
        const wbEl = wbCanvasRef.current;
        if (wbEl && activePointerIdRef.current !== null && wbEl.hasPointerCapture?.(activePointerIdRef.current)) {
          try {
            wbEl.releasePointerCapture(activePointerIdRef.current);
          } catch {
            // Ignore already-released pointer
          }
        }
        activePointerIdRef.current = null;
        activeShapeRef.current = null;
        rulerDraggingRef.current = false;
        setHoverPointer(null);
        renderWhiteboardRef.current?.(null);
        if (mode === 'whiteboard') {
          setRulerOn(false);
          setRulerLine(null);
          setWhiteboardOn(true);
          if (!opts?.silent) onPauseForWhiteboard?.();
        } else if (mode === 'ruler') {
          setWhiteboardOn(false);
          setRulerOn(true);
        } else {
          setWhiteboardOn(false);
          setRulerOn(false);
          setRulerLine(null);
        }
      },
      [onPauseForWhiteboard]
    );

    const handleToggleWhiteboard = () => {
      activateToolMode(whiteboardOn ? 'none' : 'whiteboard');
    };

    const handleToggleRuler = () => {
      activateToolMode(rulerOn ? 'none' : 'ruler');
    };

    const desiredRenderSeqRef = useRef(0);
    const paintedRenderSeqRef = useRef(-1);
    const wbDesiredSeqRef = useRef(0);
    const wbPaintedSeqRef = useRef(-1);
    const renderWhiteboard = useCallback(
      (previewShape?: DrawShape | null) => {
        const container = containerRef.current;
        const wbCanvas = wbCanvasRef.current;
        if (!container || !wbCanvas) return;

        const rect = container.getBoundingClientRect();
        const vp = computeMapViewport(rect.width, rect.height);
        const dpr = window.devicePixelRatio || 1;

        if (
          wbCanvas.width !== Math.round(vp.cssW * dpr) ||
          wbCanvas.height !== Math.round(vp.cssH * dpr)
        ) {
          wbCanvas.width = Math.round(vp.cssW * dpr);
          wbCanvas.height = Math.round(vp.cssH * dpr);
        }

        const ctx = wbCanvas.getContext('2d');
        if (!ctx) return;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, vp.cssW, vp.cssH);

        for (const s of effectiveShapes) {
          drawWhiteboardShape(ctx, s, vp);
        }
        if (previewShape) {
          drawWhiteboardShape(ctx, previewShape, vp);
        }
        ctx.restore();
        if (!previewShape) {
          wbPaintedSeqRef.current = wbDesiredSeqRef.current;
        }
      },
      [effectiveShapes]
    );

    const derivedPovFrame = useMemo(
      () =>
        povFrameProp && povFrameProp.pov === povMode
          ? povFrameProp
          : derivePovFrameState(round, currentTime, povMode, walkMasksRef.current[mapId] ?? null),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [povFrameProp, round, currentTime, povMode, mapId, mapImageVersion]
    );

    const annotatedKills = useMemo(() => annotateKillChains(round), [round]);
    const effectiveFocusedPlayerId =
      focusedPlayerId && derivedPovFrame.visiblePlayerIds.has(focusedPlayerId)
        ? focusedPlayerId
        : null;
    const frameWalkMask = walkMasksRef.current[mapId] ?? null;

    const liveTactics = useMemo<TacticalFrameAnalysis | null>(() => {
      if (!tacticsOn && !territoryOn) return null;
      return analyzeTacticalFrame(
        povMode === 'ALL' ? derivedPovFrame.players : derivedPovFrame.visibleAlivePlayers,
        round,
        mapId,
        frameWalkMask,
        derivedPovFrame.activeSmokes,
        povMode !== 'ALL'
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tacticsOn, territoryOn, povMode, derivedPovFrame, round, mapId, mapImageVersion]);

    const liveTerritory = useMemo(() => {
      if (!territoryOn || !frameWalkMask) return null;
      return computeTerritoryField(
        povMode === 'ALL' ? derivedPovFrame.players : derivedPovFrame.visibleAlivePlayers,
        derivedPovFrame.displayAbilities,
        frameWalkMask,
        64
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [territoryOn, povMode, derivedPovFrame, mapId, mapImageVersion]);

    const renderFrameCallback = useCallback(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;
      {
        const rect = container.getBoundingClientRect();
        const vp = computeMapViewport(rect.width, rect.height);
        const width = vp.cssW;
        const height = vp.cssH;
        const offsetX = vp.ox;
        const offsetY = vp.oy;
        const size = vp.size;
        const dpr = window.devicePixelRatio || 1;

        if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
          canvas.width = Math.round(width * dpr);
          canvas.height = Math.round(height * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.save();
        ctx.scale(dpr, dpr);

        ctx.fillStyle = '#090D16';
        ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
      ctx.lineWidth = 1;
      const gridStep = size / 12;
      for (let g = 0; g <= 12; g++) {
        const gx = offsetX + g * gridStep;
        const gy = offsetY + g * gridStep;
        ctx.beginPath();
        ctx.moveTo(gx, offsetY);
        ctx.lineTo(gx, offsetY + size);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(offsetX, gy);
        ctx.lineTo(offsetX + size, gy);
        ctx.stroke();
      }

      const blueprint = MAP_BLUEPRINTS[mapId];
      const mapImg = mapImagesRef.current[mapId];

      // Official Riot Games top-down minimap PNG inside centered square viewport
      if (mapImg && mapImg.complete && mapImg.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = 0.92;
        if ('filter' in ctx) {
          ctx.filter = 'brightness(0.76) contrast(1.2) saturate(0.8)';
        }
        ctx.drawImage(mapImg, offsetX, offsetY, size, size);
        ctx.restore();
      }

      // v2.3 Architectural Wall-Edge Blueprint Contour Glow
      const contourCanvas = wallContoursRef.current[mapId];
      if (contourCanvas) {
        ctx.save();
        ctx.globalAlpha = 0.72;
        ctx.drawImage(contourCanvas, offsetX, offsetY, size, size);
        ctx.restore();
      }

      const {
        displayAbilities,
        activeSmokes,
        povVis,
        visibleAlivePlayers,
        visibleDeadPlayers,
      } = derivedPovFrame;
      const walkMask = walkMasksRef.current[mapId] ?? null;

      // v2.2 Live Walkable-Corridor Territory Control Wash (reuses memoized 64x64 field from render scope)
      if (territoryOn && liveTerritory) {
        if (!territoryCanvasRef.current && typeof document !== 'undefined') {
          const c = document.createElement('canvas');
          c.width = 64;
          c.height = 64;
          territoryCanvasRef.current = c;
        }
        const tCanvas = territoryCanvasRef.current;
        const tCtx = tCanvas?.getContext('2d');
        if (tCanvas && tCtx) {
          const imgData = tCtx.createImageData(64, 64);
          const d = imgData.data;
          for (let i = 0; i < liveTerritory.cells.length; i++) {
            const v = liveTerritory.cells[i];
            const idx = i * 4;
            if (v === 1) {
              d[idx] = 0;
              d[idx + 1] = 174;
              d[idx + 2] = 239;
              d[idx + 3] = 54;
            } else if (v === -1) {
              d[idx] = 255;
              d[idx + 1] = 70;
              d[idx + 2] = 85;
              d[idx + 3] = 52;
            } else if (v === 2) {
              d[idx] = 251;
              d[idx + 1] = 191;
              d[idx + 2] = 36;
              d[idx + 3] = 58;
            }
          }
          tCtx.putImageData(imgData, 0, 0);
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(tCanvas, offsetX, offsetY, size, size);
          ctx.restore();
        }
      }

      // Subtle bright site-letter badges (A, B, C) + tactical plant zone perimeter rings
      for (const site of blueprint.sites) {
        const sx = offsetX + site.center.x * size;
        const sy = offsetY + site.center.y * size;
        const badgeR = Math.max(11, size * 0.022);
        const zoneR = Math.max(26, size * 0.056);

        ctx.save();
        // Dashed tactical plant perimeter circle
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.2)';
        ctx.fillStyle = 'rgba(248, 250, 252, 0.035)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(sx, sy, zoneR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = 'rgba(9, 13, 22, 0.78)';
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.52)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(sx, sy, badgeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
        ctx.font = `800 ${Math.round(badgeR * 1.1)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(site.label, sx, sy + 0.5);
        ctx.restore();
      }

      const normHighlight =
        povMode === 'ALL' ? highlightedZone?.toUpperCase().replace(/-/g, ' ') : undefined;
      for (const label of blueprint.callouts) {
        ctx.save();
        const lx = offsetX + label.x * size;
        const ly = offsetY + label.y * size;
        const isHighlighted =
          normHighlight &&
          (label.text === normHighlight ||
            label.text.includes(normHighlight) ||
            normHighlight.includes(label.text));

        if (isHighlighted) {
          ctx.strokeStyle = '#F59E0B';
          ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(lx, ly, Math.max(22, size * 0.048), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        // Offset site callout text slightly below the site badge so it never overlaps A/B/C
        const textY = label.emphasis === 'site' ? ly + Math.max(18, size * 0.036) : ly;

        ctx.shadowColor = 'rgba(6, 10, 18, 0.95)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 1;
        ctx.fillStyle = isHighlighted
          ? '#FBBF24'
          : label.emphasis === 'site'
            ? 'rgba(241, 245, 249, 0.88)'
            : label.emphasis === 'major'
              ? 'rgba(226, 232, 240, 0.78)'
              : 'rgba(148, 163, 184, 0.72)';
        ctx.font =
          label.emphasis === 'site'
            ? '700 10px Inter, system-ui, sans-serif'
            : '600 9px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label.text, lx, textY);
        ctx.restore();
      }

      if (heatmaps && povMode === 'ALL') {
        if (activeHeatmaps.default) {
          drawHeatPoints(ctx, heatmaps.defaultFootprint, '16, 185, 129', 22, offsetX, offsetY, size);
        }
        if (activeHeatmaps.utility) {
          drawHeatPoints(ctx, heatmaps.utilityCasts, '168, 85, 247', 26, offsetX, offsetY, size);
        }
        if (activeHeatmaps.duels) {
          drawHeatPoints(ctx, heatmaps.openingDuels, '255, 70, 85', 28, offsetX, offsetY, size);
        }
      }

      const labelOffsets = computeAliveLabelOffsets(visibleAlivePlayers, offsetX, offsetY, size);
      const tokenOffsets = computeAliveTokenOffsets(visibleAlivePlayers, offsetX, offsetY, size);
      const lkpStates =
        povMode !== 'ALL'
          ? Array.from(povVis.byPlayerId.values()).filter(
              (st) => st.status === 'lkp' && st.lkpX !== undefined && st.lkpY !== undefined
            )
          : [];

      let precomputedRuler: {
        p1: Point2D;
        p2: Point2D;
        line1: string;
        line2: string;
        box: CanvasRectObstacle;
      } | null = null;
      if (rulerLine) {
        const p1 = normalizedToCanvas(rulerLine.start.x, rulerLine.start.y, vp);
        const p2 = normalizedToCanvas(rulerLine.end.x, rulerLine.end.y, vp);
        const est = computeRotateEstimate(
          mapId,
          rulerLine.start.x,
          rulerLine.start.y,
          rulerLine.end.x,
          rulerLine.end.y
        );
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const line1 = `${est.fromZone} → ${est.toZone} · ${est.meters}m`;
        const line2 =
          lang === 'zh'
            ? `持刀 ${est.knifeSec}s · 步枪 ${est.rifleSec}s · 静步 ${est.walkSec}s`
            : `Knife ${est.knifeSec}s · Rifle ${est.rifleSec}s · Walk ${est.walkSec}s`;
        ctx.save();
        ctx.font = '700 10.5px Inter, system-ui, sans-serif';
        const w1 = ctx.measureText(line1).width;
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
        const w2 = ctx.measureText(line2).width;
        ctx.restore();
        const boxW = Math.max(w1, w2) + 18;
        const boxH = 36;
        const boxX = Math.max(8, Math.min(width - boxW - 8, midX - boxW / 2));
        const boxY = Math.max(8, Math.min(height - boxH - 8, midY - boxH - 10));
        precomputedRuler = { p1, p2, line1, line2, box: { x: boxX, y: boxY, w: boxW, h: boxH } };
      }

      ctx.save();
      ctx.font = '700 10.5px Inter, system-ui, sans-serif';
      const tokenObstacleRects: CanvasRectObstacle[] = [
        ...visibleAlivePlayers.flatMap((p) => {
          const tok = tokenOffsets.get(p.id) ?? { dx: 0, dy: 0 };
          const lbl = labelOffsets.get(p.id) ?? { dx: 0, dy: 0 };
          const px = offsetX + p.x * size + tok.dx;
          const py = offsetY + p.y * size + tok.dy;
          const lx = px + lbl.dx;
          const ly = py + Math.max(8, size * 0.0155) + 5 + lbl.dy;
          const nameW = Math.max(36, ctx.measureText(p.name).width + 10);
          const baseRadius = Math.max(8, size * 0.0155);
          const hasHeavy =
            p.hasOperator || p.weapon === 'Operator' || p.hasOdin || p.weapon === 'Odin';
          const focusPad =
            p.id === effectiveFocusedPlayerId ? Math.ceil(baseRadius + 9) : Math.ceil(baseRadius + 5);
          const heavyPad = hasHeavy ? Math.ceil(baseRadius * 1.15 + 8) : 0;
          const haloPad = Math.max(focusPad, heavyPad);
          return [
            { x: px - haloPad, y: py - haloPad, w: haloPad * 2, h: haloPad * 2 },
            { x: lx - nameW / 2, y: ly - 2, w: nameW, h: 14 },
          ];
        }),
        ...lkpStates.map((st) => ({
          x: offsetX + st.lkpX! * size - 11,
          y: offsetY + st.lkpY! * size - 11,
          w: 22,
          h: 22,
        })),
        ...povVis.soundRings.map((sr) => ({
          x: offsetX + sr.x * size - 14,
          y: offsetY + sr.y * size - 14,
          w: 28,
          h: 28,
        })),
        ...(precomputedRuler ? [precomputedRuler.box] : []),
        ...blueprint.sites.map((site) => {
          const badgeR = Math.max(11, size * 0.022);
          return {
            x: offsetX + site.center.x * size - badgeR - 2,
            y: offsetY + site.center.y * size - badgeR - 2,
            w: (badgeR + 2) * 2,
            h: (badgeR + 2) * 2,
          };
        }),
        {
          x: 10,
          y: Math.max(8, height - 38),
          w: Math.min(width * 0.48, Math.max(metersToNormalizedSpan(mapId, 20) * size + 20, 178)),
          h: 32,
        },
      ];
      ctx.restore();
      const placedPills: CanvasRectObstacle[] = [...tokenObstacleRects];

      // v1.7 Category 1 Utility Placement & 3D Aim Cast -> Inferred Landing Overlay (Broadcast ALL only)
      if (povMode === 'ALL' && utilityOverlay && utilityOverlay.points.length > 0) {
        const catRgb: Record<string, string> = {
          placeable: '16, 185, 129',
          recon: '56, 189, 248',
          smoke: '192, 132, 252',
          stall: '251, 146, 60',
          flash: '250, 204, 21',
          ultimate: '244, 63, 94',
          movement: '148, 163, 184',
          unknown: '148, 163, 184',
        };
        const selectedCluster = utilityOverlay.selectedClusterId
          ? utilityOverlay.clusters.find((c) => c.id === utilityOverlay.selectedClusterId) ?? null
          : null;
        const activePoints = selectedCluster
          ? selectedCluster.casts.slice(0, 120)
          : utilityOverlay.points.slice(0, 80);

        for (const pt of activePoints) {
          const rgb = catRgb[pt.category] ?? '16, 185, 129';
          const lx = offsetX + pt.landX * size;
          const ly = offsetY + pt.landY * size;
          const r = selectedCluster ? Math.max(18, size * 0.04) : Math.max(14, size * 0.03);
          const grad = ctx.createRadialGradient(lx, ly, 1, lx, ly, r);
          grad.addColorStop(0, `rgba(${rgb}, 0.42)`);
          grad.addColorStop(0.65, `rgba(${rgb}, 0.14)`);
          grad.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.fill();
        }

        const rayPoints = selectedCluster
          ? selectedCluster.casts.slice(0, 120)
          : activePoints.slice(0, 22);
        ctx.save();
        for (const pt of rayPoints) {
          const rgb = catRgb[pt.category] ?? '16, 185, 129';
          const cx = offsetX + pt.castX * size;
          const cy = offsetY + pt.castY * size;
          const lx = offsetX + pt.landX * size;
          const ly = offsetY + pt.landY * size;

          if (pt.inferredLanding && Math.hypot(lx - cx, ly - cy) > 4) {
            ctx.strokeStyle = `rgba(${rgb}, ${selectedCluster ? 0.88 : 0.48})`;
            ctx.lineWidth = selectedCluster ? 1.6 : 1.05;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(lx, ly);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.strokeStyle = `rgba(${rgb}, 0.9)`;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.fillStyle = `rgba(${rgb}, 0.95)`;
          ctx.beginPath();
          ctx.moveTo(lx, ly - 4);
          ctx.lineTo(lx + 4, ly);
          ctx.lineTo(lx, ly + 4);
          ctx.lineTo(lx - 4, ly);
          ctx.closePath();
          ctx.fill();
        }

        const labeledClusters = selectedCluster
          ? [selectedCluster]
          : utilityOverlay.clusters.slice(0, 3);
        for (const cl of labeledClusters) {
          const mx = offsetX + cl.meanLandX * size;
          const my = offsetY + cl.meanLandY * size;
          const tag = selectedCluster
            ? `${cl.playerName} · ${cl.abilityName} ${cl.roundsHit}/${cl.eligibleRounds} (${cl.roundRatePct}%)`
            : `${cl.abilityName} · ${cl.roundRatePct}%`;
          drawNonOverlappingAnnotationPill(
            ctx,
            mx,
            my,
            tag,
            `rgba(${catRgb[cl.category] ?? '16, 185, 129'}, 0.85)`,
            width,
            height,
            placedPills,
            tokenObstacleRects
          );
        }
        ctx.restore();
      }

      // v1.8 Category 1 Operator & Odin Tendency Angle Overlay (Broadcast ALL only)
      if (povMode === 'ALL' && operatorOverlay && operatorOverlay.points.length > 0) {
        const walkMaskOp = walkMasksRef.current[mapId] ?? null;
        const selectedOpCluster = operatorOverlay.selectedClusterId
          ? operatorOverlay.clusters.find((c) => c.id === operatorOverlay.selectedClusterId) ?? null
          : null;
        const opPts = selectedOpCluster
          ? selectedOpCluster.samples.slice(0, 120)
          : operatorOverlay.points.slice(0, 60);

        ctx.save();
        for (const pt of opPts) {
          const sx = offsetX + pt.x * size;
          const sy = offsetY + pt.y * size;
          const isAgg = pt.stance === 'aggressive';
          const rgb = isAgg ? '255, 70, 85' : '251, 191, 36';

          // Soft sniper presence glow
          const glowR = selectedOpCluster ? 20 : 14;
          const grad = ctx.createRadialGradient(sx, sy, 1, sx, sy, glowR);
          grad.addColorStop(0, `rgba(${rgb}, 0.36)`);
          grad.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
          ctx.fill();

          // Wall-occluded sniper sightline beam
          const hit = castSingleLosRay(walkMaskOp, pt.x, pt.y, pt.aimRad, 0.28, []);
          ctx.strokeStyle = `rgba(${rgb}, ${selectedOpCluster ? 0.72 : 0.38})`;
          ctx.lineWidth = selectedOpCluster ? 1.5 : 1.0;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(offsetX + hit.x * size, offsetY + hit.y * size);
          ctx.stroke();
          ctx.setLineDash([]);

          // Crosshair reticle at exact sniper position
          ctx.strokeStyle = `rgba(${rgb}, 0.95)`;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
          ctx.moveTo(sx - 6.5, sy);
          ctx.lineTo(sx + 6.5, sy);
          ctx.moveTo(sx, sy - 6.5);
          ctx.lineTo(sx, sy + 6.5);
          ctx.stroke();
        }

        const labeledOpClusters = selectedOpCluster
          ? [selectedOpCluster]
          : operatorOverlay.clusters.slice(0, 3);
        for (const cl of labeledOpClusters) {
          const mx = offsetX + cl.meanX * size;
          const my = offsetY + cl.meanY * size;
          const isAgg = cl.stance === 'aggressive';
          const tag = selectedOpCluster
            ? `${cl.playerName} · ${cl.weapon === 'Operator' ? 'OP' : 'ODIN'} · ${cl.zone} (0-20s: ${cl.earlyPct0to20}%)`
            : `${cl.playerName} ${cl.weapon === 'Operator' ? 'OP' : 'ODIN'} · ${cl.zone} ${cl.roundRatePct}%`;
          drawNonOverlappingAnnotationPill(
            ctx,
            mx,
            my,
            tag,
            isAgg ? 'rgba(255, 70, 85, 0.9)' : 'rgba(251, 191, 36, 0.9)',
            width,
            height,
            placedPills,
            tokenObstacleRects
          );
        }
        ctx.restore();
      }

      const smokeCenters: { x: number; y: number; dy: number }[] = [];

      for (const { event: ab, remaining, progress, onsetObserved } of displayAbilities) {
        if (ab.unlocated) continue;
        const ax = offsetX + ab.x * size;
        const ay = offsetY + ab.y * size;
        const r = Math.max(10, ab.radius * size);
        const teamColor = ab.team === 'C9' ? '#00AEEF' : '#FF4655';
        const blindAge = povMode !== 'ALL' && ab.team !== povMode && onsetObserved !== true;

        ctx.save();
        if (ab.type === 'smoke') {
          const scale = !blindAge && progress < 0.08 ? 0.5 + (progress / 0.08) * 0.5 : 1;
          const smokeR = r * scale;
          ctx.fillStyle =
            ab.team === 'C9' ? 'rgba(0, 174, 239, 0.16)' : 'rgba(168, 85, 247, 0.22)';
          ctx.beginPath();
          ctx.arc(ax, ay, smokeR, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = ab.team === 'C9' ? '#00AEEF' : '#C084FC';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(
            ax,
            ay,
            smokeR,
            -Math.PI / 2,
            blindAge ? -Math.PI / 2 + Math.PI * 2 : -Math.PI / 2 + Math.PI * 2 * (1 - progress)
          );
          ctx.stroke();

          if (smokeCenters.length < 24) {
            let badgeOffsetY = 0;
            for (const prev of smokeCenters) {
              if (Math.hypot(prev.x - ax, prev.y - ay) < 34) {
                badgeOffsetY = prev.dy <= 0 ? 11 : -11;
              }
            }
            smokeCenters.push({ x: ax, y: ay, dy: badgeOffsetY });

            ctx.fillStyle = '#E2E8F0';
            ctx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(blindAge ? 'SMOKE' : `${remaining.toFixed(1)}s`, ax, ay + badgeOffsetY);
          }
        } else if (ab.type === 'flash') {
          const pulse = blindAge ? 1 : 1 + progress * 0.65;
          const alpha = blindAge ? 0.72 : Math.max(0, 1 - progress);
          ctx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
          ctx.fillStyle = `rgba(250, 204, 21, ${alpha * 0.28})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ax, ay, r * 0.55 * pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (ab.type === 'recon') {
          const scanR = blindAge ? r * 0.65 : r * (0.35 + ((progress * 2) % 1) * 0.65);
          ctx.strokeStyle = teamColor;
          ctx.fillStyle =
            ab.team === 'C9' ? 'rgba(0, 174, 239, 0.08)' : 'rgba(255, 70, 85, 0.08)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(ax, ay, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.setLineDash([4, 4]);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(ax, ay, scanR, 0, Math.PI * 2);
          ctx.stroke();
        } else if (ab.type === 'molly') {
          ctx.fillStyle = 'rgba(249, 115, 22, 0.24)';
          ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(ax, ay, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (ab.type === 'wall') {
          if (ab.endX !== undefined && ab.endY !== undefined) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(offsetX + ab.endX * size, offsetY + ab.endY * size);
            ctx.stroke();
          } else {
            // Real feeds without wall endpoints still render an anchor barricade reticle
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
            ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(ax - 7, ay - 3, 14, 6, 2);
            ctx.fill();
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      const planted = round.spikeEvents.find((s) => s.type === 'planted' && s.t <= currentTime);
      const defused = round.spikeEvents.find((s) => s.type === 'defused' && s.t <= currentTime);
      const detonated = round.spikeEvents.find((s) => s.type === 'detonated' && s.t <= currentTime);
      if (planted) {
        const spikeSpotKnown = povMode === 'ALL' || derivedPovFrame.plantedPointKnown;
        const siteCenter =
          blueprint.sites.find((bs) => bs.site === planted.site)?.center ?? { x: 0.5, y: 0.5 };
        const dispNormX = spikeSpotKnown ? planted.x : siteCenter.x;
        const dispNormY = spikeSpotKnown ? planted.y : siteCenter.y;
        const sx = offsetX + dispNormX * size;
        const sy = offsetY + dispNormY * size;
        const settledSpike = Boolean(defused || detonated);
        const pulse = settledSpike ? 1 : 1 + Math.sin(currentTime * 6) * 0.22;

        ctx.save();
        if (spikeSpotKnown) {
          ctx.strokeStyle = defused ? '#10B981' : detonated ? '#EF4444' : '#F59E0B';
          ctx.fillStyle = defused
            ? 'rgba(16, 185, 129, 0.22)'
            : detonated
              ? 'rgba(239, 68, 68, 0.28)'
              : 'rgba(245, 158, 11, 0.22)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sx, sy, 10 * pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = defused ? '#10B981' : detonated ? '#FCA5A5' : '#FBBF24';
          ctx.font = '700 9px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          // Place below Spike ring near top of map (e.g. A-Site) so it never touches the phase banner
          const spikeLabelY = dispNormY < 0.24 ? sy + 20 : sy - 15;
          ctx.fillText(
            defused ? 'DEFUSED' : detonated ? 'DETONATED' : `SPIKE ${planted.site}`,
            sx,
            spikeLabelY
          );
        } else {
          // Exact Spike corner unspotted in Fog: highlight planted site perimeter without leaking sub-site coordinates
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.8)';
          ctx.lineWidth = 1.8;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(22, size * 0.044) * (1 + (pulse - 1) * 0.35), 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = '#FBBF24';
          ctx.font = '700 8.5px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          const spikeLabelY = dispNormY < 0.24 ? sy + 26 : sy - 24;
          ctx.fillText(
            defused
              ? `DEFUSED ${planted.site}`
              : detonated
                ? `DETONATED ${planted.site}`
                : `PLANTED ${planted.site}`,
            sx,
            spikeLabelY
          );
        }
        ctx.restore();
      }

      for (let akIdx = 0; akIdx < annotatedKills.length; akIdx++) {
        const ak = annotatedKills[akIdx];
        const kill = ak.kill;
        const dt = currentTime - kill.t;
        if (dt < 0 || dt > 4.5) continue;
        const killerKnown =
          povMode === 'ALL' || derivedPovFrame.observableKillIndices.has(akIdx);
        const victimKnown =
          povMode === 'ALL' || derivedPovFrame.observableVictimIndices.has(akIdx);
        if (!killerKnown && !victimKnown) continue;
        const alpha = Math.max(0, 1 - dt / 4.5);
        const kx = offsetX + kill.kx * size;
        const ky = offsetY + kill.ky * size;
        const vx = offsetX + kill.vx * size;
        const vy = offsetY + kill.vy * size;

        ctx.save();
        if (killerKnown && victimKnown) {
          ctx.strokeStyle =
            kill.killerTeam === 'C9'
              ? `rgba(0, 174, 239, ${alpha * 0.9})`
              : `rgba(255, 70, 85, ${alpha * 0.9})`;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(kx, ky);
          ctx.lineTo(vx, vy);
          ctx.stroke();
        }

        if (victimKnown) {
          ctx.setLineDash([]);
          ctx.fillStyle =
            kill.killerTeam === 'C9'
              ? `rgba(0, 174, 239, ${alpha})`
              : `rgba(255, 70, 85, ${alpha})`;
          ctx.beginPath();
          ctx.arc(vx, vy, 3.8, 0, Math.PI * 2);
          ctx.fill();
        } else if (killerKnown) {
          ctx.fillStyle =
            kill.killerTeam === 'C9'
              ? `rgba(0, 174, 239, ${alpha * 0.9})`
              : `rgba(255, 70, 85, ${alpha * 0.9})`;
          ctx.beginPath();
          ctx.arc(kx, ky, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }

        // v3.0 Broadcast Muzzle Tracer Bolt (when both endpoints are observed) + Victim Shockwave (when victim observed)
        if (dt <= 1.4) {
          const fxFade = Math.max(0, 1 - dt / 1.4);
          const isBigKill = kill.firstBlood || kill.headshot || kill.weapon === 'Operator';

          ctx.save();
          if (killerKnown && victimKnown) {
            const boltProg = Math.min(1, dt / 0.24);
            const bx = kx + (vx - kx) * boltProg;
            const by = ky + (vy - ky) * boltProg;
            ctx.strokeStyle = isBigKill
              ? `rgba(250, 204, 21, ${fxFade * 0.95})`
              : kill.killerTeam === 'C9'
                ? `rgba(56, 189, 248, ${fxFade * 0.95})`
                : `rgba(251, 113, 133, ${fxFade * 0.95})`;
            ctx.lineWidth = isBigKill ? 3.2 : 2.4;
            ctx.shadowColor = isBigKill ? '#FACC15' : kill.killerTeam === 'C9' ? '#00AEEF' : '#FF4655';
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.moveTo(kx, ky);
            ctx.lineTo(bx, by);
            ctx.stroke();

            ctx.strokeStyle = `rgba(255, 255, 255, ${fxFade * 0.9})`;
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(kx, ky);
            ctx.lineTo(bx, by);
            ctx.stroke();
          }

          if (victimKnown) {
            // Expanding elimination shockwave burst at victim
            const burstR = 6 + (dt / 1.4) * (isBigKill ? 30 : 22);
            ctx.strokeStyle = isBigKill
              ? `rgba(250, 204, 21, ${fxFade * 0.9})`
              : `rgba(255, 70, 85, ${fxFade * 0.85})`;
            ctx.lineWidth = isBigKill ? 2.2 : 1.6;
            ctx.beginPath();
            ctx.arc(vx, vy, burstR, 0, Math.PI * 2);
            ctx.stroke();

            if (isBigKill) {
              ctx.strokeStyle = `rgba(255, 255, 255, ${fxFade * 0.65})`;
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.arc(vx, vy, burstR * 0.55, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
          ctx.restore();
        }

        // Midpoint duel telemetry pill (only when both endpoints observed in current POV, without future trade leakage)
        if (tacticsOn && killerKnown && victimKnown && Math.hypot(vx - kx, vy - ky) > 18) {
          const mx = (kx + vx) / 2;
          const my = (ky + vy) / 2;
          const distStr = kill.distanceMeters ? `${kill.distanceMeters}m · ` : '';
          const tradeOccurredNow =
            ak.tradeStatus === 'traded' &&
            ak.refragTimeSec !== undefined &&
            currentTime >= ak.refragTimeSec;
          const tradeStr = tradeOccurredNow
            ? `TRADED +${ak.tradedInSec}s`
            : dt < 4.0
              ? 'ELIM'
              : 'UNTRADED';
          const pillText = `${distStr}${tradeStr}`;
          ctx.font = '700 8.5px ui-monospace, SFMono-Regular, monospace';
          const tw = ctx.measureText(pillText).width + 8;
          const box: CanvasRectObstacle = { x: mx - tw / 2, y: my - 7, w: tw, h: 14 };
          const overlaps = placedPills.some(
            (b) =>
              box.x < b.x + b.w + 3 &&
              box.x + box.w + 3 > b.x &&
              box.y < b.y + b.h + 2 &&
              box.y + box.h + 2 > b.y
          );
          if (!overlaps && box.x >= 6 && box.x + box.w <= width - 6 && box.y >= 6 && box.y + box.h <= height - 28) {
            placedPills.push(box);
            ctx.fillStyle = `rgba(9, 13, 22, ${alpha * 0.9})`;
            ctx.strokeStyle = tradeOccurredNow
              ? `rgba(16, 185, 129, ${alpha * 0.85})`
              : dt < 4.0
                ? `rgba(148, 163, 184, ${alpha * 0.85})`
                : `rgba(245, 158, 11, ${alpha * 0.85})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(box.x, box.y, box.w, box.h, 4);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = tradeOccurredNow
              ? `rgba(52, 211, 153, ${alpha})`
              : dt < 4.0
                ? `rgba(226, 232, 240, ${alpha})`
                : `rgba(251, 191, 36, ${alpha})`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(pillText, mx, my);
          }
        }
        ctx.restore();
      }

      // Subtle atmospheric Fog-of-War veil + acoustic ripples when inspecting a team's Fog POV
      if (povMode !== 'ALL') {
        ctx.save();
        ctx.fillStyle = 'rgba(4, 7, 15, 0.34)';
        ctx.fillRect(offsetX, offsetY, size, size);
        ctx.restore();

        // Sightline detection rays (ally -> spotted enemy)
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        for (const link of povVis.sightLinks) {
          ctx.beginPath();
          ctx.moveTo(offsetX + link.fromX * size, offsetY + link.fromY * size);
          ctx.lineTo(offsetX + link.toX * size, offsetY + link.toY * size);
          ctx.stroke();
        }
        ctx.restore();
      }

      // v2.0 Tactical Structure Layer: Crossfires, Trade Pairs & Lurker/Anchor Halos
      if (tacticsOn && liveTactics) {
        const tact = liveTactics;

        // 1. Subtle Trade-Pair spacing tether (<12.5m refrag duos)
        ctx.save();
        for (const tp of tact.tradePairs) {
          ctx.strokeStyle =
            tp.team === 'C9' ? 'rgba(56, 189, 248, 0.24)' : 'rgba(251, 113, 133, 0.22)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(offsetX + tp.ax * size, offsetY + tp.ay * size);
          ctx.lineTo(offsetX + tp.bx * size, offsetY + tp.by * size);
          ctx.stroke();
        }
        ctx.restore();

        // 2. Geometric Crossfire Killboxes (犄角交叉火力)
        ctx.save();
        for (const cf of tact.crossfires) {
          const ax = offsetX + cf.ax * size;
          const ay = offsetY + cf.ay * size;
          const bx = offsetX + cf.bx * size;
          const by = offsetY + cf.by * size;
          const fx = offsetX + cf.focalX * size;
          const fy = offsetY + cf.focalY * size;
          const rgb = cf.team === 'C9' ? '0, 174, 239' : '255, 70, 85';

          ctx.fillStyle = `rgba(${rgb}, 0.08)`;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(fx, fy);
          ctx.lineTo(bx, by);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = `rgba(${rgb}, 0.62)`;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(fx, fy);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.setLineDash([]);

          // Focal crossfire X marker + angle
          ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
          ctx.strokeStyle = `rgba(${rgb}, 0.9)`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(fx, fy, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#F8FAFC';
          ctx.font = '800 7.5px ui-monospace, SFMono-Regular, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${cf.angleDeg}°`, fx, fy + 0.5);
        }
        ctx.restore();

        // 3. Isolated Lurker / Solo Anchor Rings
        ctx.save();
        for (const u of tact.isolatedUnits) {
          const ux = offsetX + u.x * size;
          const uy = offsetY + u.y * size;
          const ringColor = u.roleKind === 'lurk' ? 'rgba(192, 132, 252, 0.78)' : 'rgba(251, 191, 36, 0.78)';
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.arc(ux, uy, Math.max(15, size * 0.03), 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          const badge =
            u.roleKind === 'lurk'
              ? lang === 'zh'
                ? '单挂牵制'
                : 'LURK'
              : lang === 'zh'
                ? '孤点钉守'
                : 'ANCHOR';
          ctx.font = '800 8px Inter, system-ui, sans-serif';
          const tw = ctx.measureText(badge).width + 8;
          const candOffsets = [
            { dx: 0, dy: -27 },
            { dx: 0, dy: 24 },
            { dx: tw / 2 + 16, dy: -6 },
            { dx: -(tw / 2 + 16), dy: -6 },
            { dx: 0, dy: -41 },
          ];
          let chosenBox: CanvasRectObstacle | null = null;
          for (const off of candOffsets) {
            const pillX = Math.max(6, Math.min(width - tw - 6, ux + off.dx - tw / 2));
            const pillY = Math.max(8, Math.min(height - 42, uy + off.dy));
            const box: CanvasRectObstacle = { x: pillX, y: pillY, w: tw, h: 13 };
            const overlaps = placedPills.some(
              (b) =>
                box.x < b.x + b.w + 3 &&
                box.x + box.w + 3 > b.x &&
                box.y < b.y + b.h + 2 &&
                box.y + box.h + 2 > b.y
            );
            if (!overlaps) {
              chosenBox = box;
              break;
            }
          }
          if (chosenBox) {
            placedPills.push(chosenBox);
            ctx.fillStyle = 'rgba(9, 13, 22, 0.92)';
            ctx.strokeStyle = ringColor;
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.roundRect(chosenBox.x, chosenBox.y, chosenBox.w, chosenBox.h, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = u.roleKind === 'lurk' ? '#E9D5FF' : '#FDE68A';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(badge, chosenBox.x + chosenBox.w / 2, chosenBox.y + 6.5);
          }
        }
        ctx.restore();
      }

      for (const p of visibleDeadPlayers) {
        const fState = !effectiveFocusedPlayerId
          ? 'none'
          : p.id === effectiveFocusedPlayerId
            ? 'focused'
            : 'dimmed';
        drawPlayer(
          ctx,
          p,
          round,
          currentTime,
          offsetX,
          offsetY,
          size,
          { dx: 0, dy: 0 },
          { dx: 0, dy: 0 },
          null,
          [],
          fState,
          povMode,
          true
        );
      }
      // Draw non-focused alive players first, then focused player on top
      const orderedAlive = effectiveFocusedPlayerId
        ? [
            ...visibleAlivePlayers.filter((p) => p.id !== effectiveFocusedPlayerId),
            ...visibleAlivePlayers.filter((p) => p.id === effectiveFocusedPlayerId),
          ]
        : visibleAlivePlayers;
      for (const p of orderedAlive) {
        const fState = !effectiveFocusedPlayerId
          ? 'none'
          : p.id === effectiveFocusedPlayerId
            ? 'focused'
            : 'dimmed';
        const isInspectable =
          povMode === 'ALL' ||
          p.team === povMode ||
          derivedPovFrame.inspectablePlayerIds.has(p.id);
        drawPlayer(
          ctx,
          p,
          round,
          currentTime,
          offsetX,
          offsetY,
          size,
          labelOffsets.get(p.id) ?? { dx: 0, dy: 0 },
          tokenOffsets.get(p.id) ?? { dx: 0, dy: 0 },
          walkMask,
          activeSmokes,
          fState,
          povMode,
          isInspectable
        );
      }

      // Draw anonymized quantized acoustic ripples for audible sprinting enemies hidden in Fog
      if (povMode !== 'ALL' && povVis.soundRings.length > 0) {
        ctx.save();
        for (const sr of povVis.soundRings) {
          const rx = offsetX + sr.x * size;
          const ry = offsetY + sr.y * size;
          const pulse = 1 + (Math.sin(currentTime * 8) * 0.14 + 0.14);
          ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(rx, ry, 10 * pulse, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(251, 146, 60, 0.36)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(rx, ry, 16 * pulse, 0, Math.PI * 2);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(251, 146, 60, 0.9)';
          ctx.beginPath();
          ctx.arc(rx, ry, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Draw ghostly Last-Known-Position (LKP ?) markers for enemies hidden in Fog of War
      if (povMode !== 'ALL' && lkpStates.length > 0) {
        ctx.save();
        for (const state of lkpStates) {
          const gx = offsetX + state.lkpX! * size;
          const gy = offsetY + state.lkpY! * size;
          const enemyColor = povMode === 'C9' ? 'rgba(255, 70, 85, 0.65)' : 'rgba(0, 174, 239, 0.65)';

          ctx.fillStyle = 'rgba(7, 11, 19, 0.8)';
          ctx.strokeStyle = enemyColor;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([3, 2]);
          ctx.beginPath();
          ctx.arc(gx, gy, 8.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = '#E2E8F0';
          ctx.font = '800 9px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('?', gx, gy + 0.5);

          ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
          const lh = 12;
          const offsetsY = [0, 14, -32, 28, -46, 42];
          let chosenBox: { label: string; lx: number; ly: number; lw: number } | null = null;
          for (const candidateTxt of [
            `${state.playerName} ${state.lkpAgeSec}s`,
            `${state.playerName.slice(0, 6)} ${state.lkpAgeSec}s`,
          ]) {
            const lw = ctx.measureText(candidateTxt).width + 6;
            if (lw > width - 16) continue;
            const lx = Math.max(lw / 2 + 6, Math.min(width - lw / 2 - 6, gx));
            for (const dy of offsetsY) {
              const candY = gy + 17 + dy;
              if (candY - lh / 2 < 6 || candY + lh / 2 > height - 28) continue;
              const box = { x: lx - lw / 2, y: candY - lh / 2, w: lw, h: lh };
              const collides = placedPills.some(
                (p) => box.x < p.x + p.w + 3 && box.x + box.w + 3 > p.x && box.y < p.y + p.h + 2 && box.y + box.h + 2 > p.y
              );
              if (!collides) {
                chosenBox = { label: candidateTxt, lx, ly: candY, lw };
                break;
              }
            }
            if (chosenBox) break;
          }
          if (chosenBox) {
            placedPills.push({
              x: chosenBox.lx - chosenBox.lw / 2,
              y: chosenBox.ly - lh / 2,
              w: chosenBox.lw,
              h: lh,
            });
            ctx.fillStyle = 'rgba(7, 11, 19, 0.82)';
            ctx.beginPath();
            ctx.roundRect(chosenBox.lx - chosenBox.lw / 2, chosenBox.ly - lh / 2, chosenBox.lw, lh, 3);
            ctx.fill();
            ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
            ctx.fillText(chosenBox.label, chosenBox.lx, chosenBox.ly + 0.5);
          }
        }
        ctx.restore();
      }

      // Foreground +1 ULT orb capture pings (POV-gated & collision-checked)
      (round.orbCaptures ?? []).forEach((orb, orbIdx) => {
        const dt = currentTime - orb.t;
        if (dt < 0 || dt > 4.5) return;
        const orbObservable =
          povMode === 'ALL' ||
          orb.team === povMode ||
          derivedPovFrame.observableOrbIndices.has(orbIdx);
        if (!orbObservable) return;
        const orbCasterKnown =
          povMode === 'ALL' ||
          orb.team === povMode ||
          derivedPovFrame.casterObservedOrbIndices.has(orbIdx);
        const alpha = Math.max(0.3, 1 - dt / 4.5);
        const ox = offsetX + orb.x * size;
        const oy = offsetY + orb.y * size;
        const txt = orbCasterKnown ? `◆ +1 ULT · ${orb.playerName}` : '◆ +1 ULT';
        ctx.save();
        ctx.font = '700 8.5px ui-monospace, SFMono-Regular, monospace';
        const tw = ctx.measureText(txt).width + 10;
        if (tw > width - 16) {
          ctx.restore();
          return;
        }
        const box: CanvasRectObstacle = {
          x: Math.max(8, Math.min(width - tw - 8, ox - tw / 2)),
          y: Math.max(10, Math.min(height - 43, oy - 26)),
          w: tw,
          h: 15,
        };
        const overlaps = placedPills.some(
          (b) => box.x < b.x + b.w + 3 && box.x + box.w + 3 > b.x && box.y < b.y + b.h + 2 && box.y + box.h + 2 > b.y
        );
        if (!overlaps) {
          placedPills.push(box);
          ctx.fillStyle = `rgba(9, 13, 22, ${alpha * 0.94})`;
          ctx.strokeStyle = `rgba(216, 180, 254, ${alpha * 0.9})`;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(box.x, box.y, box.w, box.h, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = `rgba(243, 232, 255, ${alpha})`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, box.x + box.w / 2, box.y + 7.5);
        }
        ctx.restore();
      });

      // Permanent architectural 20m Scale Bar (bottom-left of canvas)
      const barPx = metersToNormalizedSpan(mapId, 20) * size;
      if (barPx > 16 && barPx < width * 0.4) {
        const bx = 16;
        const by = height - 16;
        ctx.save();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bx, by - 4);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx + barPx, by);
        ctx.lineTo(bx + barPx, by - 4);
        ctx.stroke();

        ctx.fillStyle = 'rgba(203, 213, 225, 0.8)';
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(
          lang === 'zh'
            ? '20m · 持刀 3.0s · 步枪 3.7s'
            : '20m · Knife 3.0s · Rifle 3.7s',
          bx,
          by - 6
        );
        ctx.restore();
      }

      // Interactive Distance & Rotate-Time Ruler overlay (layout already reserved in placedPills)
      if (precomputedRuler) {
        const { p1, p2, line1, line2, box } = precomputedRuler;
        const { x: boxX, y: boxY, w: boxW, h: boxH } = box;

        ctx.save();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        for (const pt of [p1, p2]) {
          ctx.fillStyle = '#090D16';
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        ctx.fillStyle = 'rgba(9, 13, 22, 0.92)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 7);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#F8FAFC';
        ctx.font = '700 10.5px Inter, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(line1, boxX + 9, boxY + 6);

        ctx.fillStyle = '#38BDF8';
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(line2, boxX + 9, boxY + 20);
        ctx.restore();
      }

      ctx.restore();
      paintedRenderSeqRef.current = desiredRenderSeqRef.current;
      }
    }, [
      mapId,
      mapImageVersion,
      round,
      currentTime,
      derivedPovFrame,
      annotatedKills,
      liveTactics,
      liveTerritory,
      activeHeatmaps,
      heatmaps,
      utilityOverlay,
      operatorOverlay,
      highlightedZone,
      effectiveFocusedPlayerId,
      rulerLine,
      tacticsOn,
      territoryOn,
      povMode,
      lang,
    ]);

    const renderFrameRef = useRef(renderFrameCallback);
    renderFrameRef.current = renderFrameCallback;
    const renderWhiteboardRef = useRef(renderWhiteboard);
    renderWhiteboardRef.current = renderWhiteboard;

    const prevRenderFrameCbRef = useRef(renderFrameCallback);
    if (prevRenderFrameCbRef.current !== renderFrameCallback) {
      prevRenderFrameCbRef.current = renderFrameCallback;
      desiredRenderSeqRef.current += 1;
    }
    const prevRenderWbCbRef = useRef(renderWhiteboard);
    if (prevRenderWbCbRef.current !== renderWhiteboard) {
      prevRenderWbCbRef.current = renderWhiteboard;
      wbDesiredSeqRef.current += 1;
    }

    useEffect(() => {
      renderFrameRef.current();
    }, [renderFrameCallback]);

    useEffect(() => {
      renderWhiteboard();
    }, [renderWhiteboard]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        setCanvasLayoutVersion((v) => v + 1);
        renderFrameRef.current();
        renderWhiteboardRef.current();
      });
      observer.observe(container);
      return () => observer.disconnect();
    }, []);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const rect = e.currentTarget.getBoundingClientRect();
    const vp = computeMapViewport(rect.width, rect.height);
    return clientToNormalized(e.clientX, e.clientY, rect, vp);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
      return;
    }
    if (rulerOn) {
      activePointerIdRef.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getNormalizedPoint(e);
      rulerDraggingRef.current = true;
      setRulerLine({ start: pt, end: pt });
      return;
    }
    if (!whiteboardOn) return;
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e);
    activeShapeRef.current = {
      tool: wbTool,
      color: wbColor,
      points: [pt],
    };
    renderWhiteboard(activeShapeRef.current);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    if (rulerOn && rulerDraggingRef.current) {
      const pt = getNormalizedPoint(e);
      setRulerLine((prev) => (prev ? { ...prev, end: pt } : { start: pt, end: pt }));
      return;
    }
    if (!whiteboardOn || !activeShapeRef.current) return;
    const pt = getNormalizedPoint(e);
    const cur = activeShapeRef.current;

    if (cur.tool === 'pen') {
      const last = cur.points[cur.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.003) {
        cur.points.push(pt);
      }
    } else {
      cur.points = [cur.points[0], pt];
    }
    renderWhiteboard(cur);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    if (rulerOn && rulerDraggingRef.current) {
      rulerDraggingRef.current = false;
      return;
    }
    if (!whiteboardOn || !activeShapeRef.current) return;
    const finished = activeShapeRef.current;
    activeShapeRef.current = null;
    if (finished.points.length >= 1) {
      setShapes((prev) => [...prev, finished]);
    }
  };

  const handlePointerCancel = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e && activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
      return;
    }
    activePointerIdRef.current = null;
    rulerDraggingRef.current = false;
    if (activeShapeRef.current) {
      activeShapeRef.current = null;
      renderWhiteboard(null);
    }
  };

  const handleUndo = () => setShapes((prev) => prev.slice(0, -1));
  const handleClear = () => setShapes([]);

  const captureSnapshotDataUrl = useCallback((): string | null => {
    if (paintedRenderSeqRef.current !== desiredRenderSeqRef.current) {
      renderFrameRef.current();
    }
    if (wbPaintedSeqRef.current !== wbDesiredSeqRef.current) {
      renderWhiteboardRef.current(activeShapeRef.current);
    }
    if (
      paintedRenderSeqRef.current !== desiredRenderSeqRef.current ||
      wbPaintedSeqRef.current !== wbDesiredSeqRef.current
    ) {
      return null;
    }
    const base = canvasRef.current;
    const overlay = wbCanvasRef.current;
    if (!base || !overlay) return null;

    const merged = document.createElement('canvas');
    merged.width = base.width;
    merged.height = base.height;
    const mctx = merged.getContext('2d');
    if (!mctx) return null;

    try {
      mctx.drawImage(base, 0, 0);
      mctx.drawImage(overlay, 0, 0);
      return merged.toDataURL('image/png');
    } catch {
      return null;
    }
  }, []);

  const handlePinToBrief = useCallback(() => {
    if (!onPinSnapshot) return;
    const dataUrl = captureSnapshotDataUrl();
    if (!dataUrl) return;

    onPinSnapshot({
      id: `snap-${Date.now()}`,
      dataUrl,
      roundNumber: round.roundNumber,
      timeSec: currentTime,
      mapId,
      caption: `R${round.roundNumber} · ${currentTime.toFixed(1)}s`,
    });

    setPinFeedback(true);
    if (pinTimeoutRef.current !== null) window.clearTimeout(pinTimeoutRef.current);
    pinTimeoutRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setPinFeedback(false);
    }, 1600);
  }, [captureSnapshotDataUrl, currentTime, mapId, onPinSnapshot, round.roundNumber]);

  useImperativeHandle(
    ref,
    () => ({
      setHeatmaps: (next) => setActiveHeatmaps(next),
      setOverlays: (next) => {
        if (next.territory !== undefined) setTerritoryOn(next.territory);
        if (next.tactics !== undefined) setTacticsOn(next.tactics);
      },
      setWhiteboard: (on, nextShapes, opts) => {
        activateToolMode(on ? 'whiteboard' : 'none', opts);
        if (nextShapes !== undefined) {
          setShapes(nextShapes);
        }
      },
      setPovMode: (mode) => setPovMode(mode),
      cyclePovMode: () =>
        setPovMode((prev) => (prev === 'ALL' ? 'C9' : prev === 'C9' ? 'OPP' : 'ALL')),
      toggleTactics: () => setTacticsOn((prev) => !prev),
      toggleTerritory: () => setTerritoryOn((prev) => !prev),
      toggleRuler: () => handleToggleRuler(),
      toggleWhiteboard: () => handleToggleWhiteboard(),
      pinSnapshot: () => handlePinToBrief(),
      captureSnapshotDataUrl: () => captureSnapshotDataUrl(),
      getWalkMask: (mId) => walkMasksRef.current[mId] ?? null,
      ensureWalkMask: (mId) => loadMapResources(mId),
    }),
    [handlePinToBrief, captureSnapshotDataUrl, loadMapResources, setPovMode, activateToolMode, handleToggleRuler, handleToggleWhiteboard]
  );

  const labels = {
    duels: lang === 'zh' ? '首杀热力' : 'Duels',
    default: lang === 'zh' ? '30s 默认站位' : '30s Default',
    utility: lang === 'zh' ? '道具分布' : 'Utility',
    territory: lang === 'zh' ? '控图权' : 'Territory',
    tactics: lang === 'zh' ? '战术层' : 'Tactics',
    ruler: lang === 'zh' ? '测距标尺' : 'Ruler',
    whiteboard: lang === 'zh' ? '战术白板' : 'Whiteboard',
    arrow: lang === 'zh' ? '箭头' : 'Arrow',
    pen: lang === 'zh' ? '画笔' : 'Pen',
    smoke: lang === 'zh' ? '烟雾' : 'Smoke',
    zone: lang === 'zh' ? '区域' : 'Zone',
    undo: lang === 'zh' ? '撤销' : 'Undo',
    clear: lang === 'zh' ? '清空' : 'Clear',
    pin: pinFeedback
      ? lang === 'zh'
        ? '已钉选 ✓'
        : 'Pinned ✓'
      : lang === 'zh'
        ? '钉选到简报'
        : 'Pin to Brief',
  };

  // Resolve stationary pointer against current frame's displaced tokens + visibility cleanly
  const hoveredPlayer = useMemo(() => {
    if (!hoverPointer || whiteboardOn || rulerOn) return null;
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const vp = computeMapViewport(rect.width, rect.height);
    const tokenOffsets = computeAliveTokenOffsets(
      derivedPovFrame.visibleAlivePlayers,
      vp.ox,
      vp.oy,
      vp.size
    );

    let closest: { player: PlayerSample; x: number; y: number; dist: number } | null = null;
    for (const p of derivedPovFrame.visiblePlayers) {
      const tok = p.alive ? tokenOffsets.get(p.id) ?? { dx: 0, dy: 0 } : { dx: 0, dy: 0 };
      const px = vp.ox + p.x * vp.size + tok.dx;
      const py = vp.oy + p.y * vp.size + tok.dy;
      const dist = Math.hypot(px - hoverPointer.x, py - hoverPointer.y);
      if (dist <= 18 && (!closest || dist < closest.dist)) {
        closest = { player: p, x: px, y: py, dist };
      }
    }
    if (!closest) return null;
    return {
      player: closest.player,
      x: closest.x,
      y: closest.y,
      canvasWidth: rect.width,
      canvasHeight: rect.height,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoverPointer, whiteboardOn, rulerOn, derivedPovFrame, canvasLayoutVersion]);

  const handleCanvasMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (whiteboardOn || rulerOn) {
        if (hoverPointer !== null) setHoverPointer(null);
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      setHoverPointer({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    },
    [whiteboardOn, rulerOn, hoverPointer]
  );

  const handleCanvasMouseLeave = useCallback(() => {
    setHoverPointer(null);
  }, []);

  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (whiteboardOn || rulerOn || !onSelectFocusPlayer) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const viewport = computeMapViewport(rect.width, rect.height);
      const tokenOffsets = computeAliveTokenOffsets(
        derivedPovFrame.visibleAlivePlayers,
        viewport.ox,
        viewport.oy,
        viewport.size
      );

      let closest: { player: PlayerSample; dist: number } | null = null;
      for (const p of derivedPovFrame.visiblePlayers) {
        const tok = p.alive ? tokenOffsets.get(p.id) ?? { dx: 0, dy: 0 } : { dx: 0, dy: 0 };
        const px = viewport.ox + p.x * viewport.size + tok.dx;
        const py = viewport.oy + p.y * viewport.size + tok.dy;
        const dist = Math.hypot(px - clickX, py - clickY);
        if (dist <= 20 && (!closest || dist < closest.dist)) {
          closest = { player: p, dist };
        }
      }
      if (closest) {
        onSelectFocusPlayer(focusedPlayerId === closest.player.id ? null : closest.player.id);
      } else if (focusedPlayerId) {
        onSelectFocusPlayer(null);
      }
    },
    [whiteboardOn, rulerOn, onSelectFocusPlayer, derivedPovFrame, focusedPlayerId]
  );

  const activePhase =
    povMode === 'ALL'
      ? (round.phases?.find((p) => currentTime >= p.startSec && currentTime <= p.endSec) ?? null)
      : null;
  const plantedNow = round.spikeEvents.find((s) => s.type === 'planted' && s.t <= currentTime) ?? null;
  const defusedNow = round.spikeEvents.find((s) => s.type === 'defused' && s.t <= currentTime) ?? null;
  const detonatedNow = round.spikeEvents.find((s) => s.type === 'detonated' && s.t <= currentTime) ?? null;
  const roundSettledNow = derivedPovFrame.roundSettled;
  const liveScoreC9 = roundSettledNow
    ? round.c9ScoreAfter
    : round.winner === 'C9'
      ? Math.max(0, round.c9ScoreAfter - 1)
      : round.c9ScoreAfter;
  const liveScoreOpp = roundSettledNow
    ? round.oppScoreAfter
    : round.winner === 'OPP'
      ? Math.max(0, round.oppScoreAfter - 1)
      : round.oppScoreAfter;
  const playbookTag =
    povMode === 'ALL' && roundSettledNow
      ? lang === 'zh'
        ? round.playbookTagZh
        : round.playbookTagEn
      : null;
  const phaseLabel =
    povMode === 'ALL'
      ? activePhase
        ? lang === 'zh'
          ? activePhase.labelZh
          : activePhase.labelEn
        : null
      : defusedNow
        ? lang === 'zh'
          ? '爆能器已拆除 · LIVE 视角'
          : 'SPIKE DEFUSED · LIVE POV'
        : detonatedNow
          ? lang === 'zh'
            ? '爆能器已引爆 · LIVE 视角'
            : 'SPIKE DETONATED · LIVE POV'
          : plantedNow
            ? lang === 'zh'
              ? `${plantedNow.site} 点已下包 · LIVE 视角`
              : `SITE ${plantedNow.site} PLANTED · LIVE POV`
            : lang === 'zh'
              ? `LIVE ${povMode} 团队视野`
              : `LIVE ${povMode} TEAM POV`;
  const phaseBannerClass =
    povMode === 'ALL'
      ? activePhase
        ? ({
            DEFAULT: 'phase-default',
            CONTROL: 'phase-control',
            EXECUTE: 'phase-execute',
            POST_PLANT: 'phase-post-plant',
            RETAKE: 'phase-retake',
          } as Record<TacticalPhaseCode, string>)[activePhase.code]
        : 'phase-default'
      : defusedNow || detonatedNow
        ? 'phase-retake'
        : plantedNow
          ? 'phase-post-plant'
          : 'phase-default';
  const { visiblePlayers, povVis: livePovReport } = derivedPovFrame;
  const focusedPlayer = effectiveFocusedPlayerId
    ? visiblePlayers.find((p) => p.id === effectiveFocusedPlayerId) ?? null
    : null;
  const focusedInspectable = Boolean(
    focusedPlayer &&
      (povMode === 'ALL' ||
        focusedPlayer.team === povMode ||
        derivedPovFrame.inspectablePlayerIds.has(focusedPlayer.id))
  );
  const focusedPlayerKills = focusedPlayer
    ? round.kills.filter(
        (k) =>
          k.killerTeam === focusedPlayer.team &&
          k.killer === focusedPlayer.name &&
          k.t <= currentTime
      ).length
    : 0;
  const focusedPlayerUtils = focusedPlayer
    ? round.abilities.filter(
        (a) =>
          a.team === focusedPlayer.team &&
          a.playerName === focusedPlayer.name &&
          a.t <= currentTime &&
          (povMode === 'ALL' || a.team === povMode || derivedPovFrame.casterObservedAbilityIds.has(a.id))
      ).length
    : 0;
  // Most recent kill within 2.4s for top-center VCT Broadcast Kill Banner
  const recentKillBanner =
    [...round.kills]
      .reverse()
      .find((k) => currentTime >= k.t && currentTime - k.t <= 2.4) ?? null;
  const storyPlayers = povMode === 'ALL' ? derivedPovFrame.players : visiblePlayers;
  const liveStory = buildLiveStoryLine(
    round,
    storyPlayers,
    currentTime,
    c9Name,
    oppName,
    povMode,
    derivedPovFrame.observableAbilityIds,
    derivedPovFrame.casterObservedAbilityIds,
    derivedPovFrame.observableOrbIndices,
    derivedPovFrame.inspectablePlayerIds,
    derivedPovFrame.defusedActorObserved,
    derivedPovFrame.abilityFirstObservedAt,
    derivedPovFrame.onsetObservedAbilityIds
  );

  const activeLayersCount =
    Number(territoryOn) +
    Number(tacticsOn) +
    Number(activeHeatmaps.duels) +
    Number(activeHeatmaps.default) +
    Number(activeHeatmaps.utility);
  const isCleanPreset = activeLayersCount === 0;
  const isTacticalPreset = territoryOn && tacticsOn && !activeHeatmaps.duels && !activeHeatmaps.default && !activeHeatmaps.utility;

  const applyCleanPreset = () => {
    setTerritoryOn(false);
    setTacticsOn(false);
    setActiveHeatmaps({ duels: false, default: false, utility: false });
  };

  const applyTacticalPreset = () => {
    setTerritoryOn(true);
    setTacticsOn(true);
    setActiveHeatmaps({ duels: false, default: false, utility: false });
  };

  return (
    <div className="tactical-stage">
      {/* v3.1 Decluttered 3-Zone Commercial Stage Bar */}
      <div className="map-stage-bar">
        <div className="toolbar-group">
          {/* Zone 1: Fog-of-War POV Switch */}
          <div className="pov-segmented" role="group" aria-label="Fog of War POV">
            {(['ALL', 'C9', 'OPP'] as PovMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`pov-btn ${povMode === mode ? `active-${mode.toLowerCase()}` : ''}`}
                aria-pressed={povMode === mode}
                onClick={() => setPovMode(mode)}
                title={
                  mode === 'ALL'
                    ? lang === 'zh'
                      ? '全图上帝视角'
                      : 'Broadcast All-Vision'
                    : mode === 'C9'
                      ? lang === 'zh'
                        ? 'Cloud9 战争迷雾视角（隐藏未侦测到的敌方）'
                        : 'Cloud9 Fog-of-War POV (hides unspotted enemies)'
                      : lang === 'zh'
                        ? '对手战争迷雾视角（体验对手视野盲区）'
                        : 'Opponent Fog-of-War POV (see opponent info gaps)'
                }
              >
                {mode === 'ALL'
                  ? lang === 'zh'
                    ? '全图'
                    : 'ALL'
                  : mode === 'C9'
                    ? lang === 'zh'
                      ? 'C9 视角'
                      : 'C9 POV'
                    : lang === 'zh'
                      ? '对手视角'
                      : 'OPP POV'}
              </button>
            ))}
          </div>

          <div className="toolbar-divider" />

          {/* Zone 2: Clean / Tactical Quick Presets + Progressive Layers Dropdown */}
          <div className="pov-segmented" role="group" aria-label="View Preset">
            <button
              type="button"
              className={`pov-btn ${isCleanPreset ? 'active-all' : ''}`}
              aria-pressed={isCleanPreset}
              onClick={applyCleanPreset}
              title={
                lang === 'zh'
                  ? '清爽复盘视图：纯净地图、角色徽章与击杀特效'
                  : 'Clean Film View: uncluttered map, role badges & kill FX'
              }
            >
              {lang === 'zh' ? '清爽' : 'Clean'}
            </button>
            <button
              type="button"
              className={`pov-btn ${isTacticalPreset ? 'active-c9' : ''}`}
              aria-pressed={isTacticalPreset}
              onClick={applyTacticalPreset}
              title={
                lang === 'zh'
                  ? '战术解构视图：一键开启通道控图权与交叉火力/补枪/单挂层'
                  : 'Tactical View: 1-click Territory Control + Crossfires, Trade Pairs & Lurks'
              }
            >
              {lang === 'zh' ? '战术解构' : 'Tactical'}
            </button>
          </div>

          <div className="layers-popover-anchor" ref={layersMenuRef}>
            <button
              ref={layersTriggerRef}
              type="button"
              className={`stage-btn layers-trigger-btn ${activeLayersCount > 0 || layersMenuOpen ? 'active-c9' : ''}`}
              onClick={() => setLayersMenuOpen((o) => !o)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setLayersMenuOpen(true);
                  window.requestAnimationFrame(() => {
                    const first = layersMenuElRef.current?.querySelector<HTMLButtonElement>('[role^="menuitem"]');
                    first?.focus();
                  });
                }
              }}
              aria-haspopup="menu"
              aria-expanded={layersMenuOpen}
            >
              {lang === 'zh' ? '图层' : 'Layers'}
              {activeLayersCount > 0 && (
                <span className="layers-count-pill mono">{activeLayersCount}</span>
              )}
              <span className="layers-caret">▾</span>
            </button>

            {layersMenuOpen && (
              <div
                ref={layersMenuElRef}
                className="layers-dropdown-menu"
                role="menu"
                onKeyDown={(e) => {
                  const items = Array.from(
                    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')
                  );
                  if (items.length === 0) return;
                  const idx = items.indexOf(document.activeElement as HTMLButtonElement);
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    items[(idx + 1 + items.length) % items.length].focus();
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    items[(idx - 1 + items.length) % items.length].focus();
                  } else if (e.key === 'Home') {
                    e.preventDefault();
                    items[0].focus();
                  } else if (e.key === 'End') {
                    e.preventDefault();
                    items[items.length - 1].focus();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setLayersMenuOpen(false);
                    window.requestAnimationFrame(() => layersTriggerRef.current?.focus());
                  }
                }}
              >
                <div className="layers-group-label">
                  {lang === 'zh' ? '实时战情叠加层' : 'LIVE WAR-ROOM OVERLAYS'}
                </div>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={territoryOn}
                  className={`layer-menu-row ${territoryOn ? 'on' : ''}`}
                  onClick={() => setTerritoryOn((v) => !v)}
                >
                  <span className="layer-check">{territoryOn ? '✓' : ''}</span>
                  <span className="layer-name">{labels.territory}</span>
                  <kbd className="layer-kbd mono">G</kbd>
                </button>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={tacticsOn}
                  className={`layer-menu-row ${tacticsOn ? 'on' : ''}`}
                  onClick={() => setTacticsOn((v) => !v)}
                >
                  <span className="layer-check">{tacticsOn ? '✓' : ''}</span>
                  <span className="layer-name">{labels.tactics}</span>
                  <kbd className="layer-kbd mono">T</kbd>
                </button>

                <div className="layers-menu-sep" />
                <div className="layers-group-label">
                  {lang === 'zh' ? '全场空间热力图' : 'MATCH HEATMAPS'}
                </div>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={activeHeatmaps.duels}
                  className={`layer-menu-row ${activeHeatmaps.duels ? 'on' : ''}`}
                  onClick={() => toggleHeatmap('duels')}
                >
                  <span className="layer-check">{activeHeatmaps.duels ? '✓' : ''}</span>
                  <span className="layer-name">{labels.duels}</span>
                  <span className="layer-dot dot-coral" />
                </button>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={activeHeatmaps.default}
                  className={`layer-menu-row ${activeHeatmaps.default ? 'on' : ''}`}
                  onClick={() => toggleHeatmap('default')}
                >
                  <span className="layer-check">{activeHeatmaps.default ? '✓' : ''}</span>
                  <span className="layer-name">{labels.default}</span>
                  <span className="layer-dot dot-emerald" />
                </button>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={activeHeatmaps.utility}
                  className={`layer-menu-row ${activeHeatmaps.utility ? 'on' : ''}`}
                  onClick={() => toggleHeatmap('utility')}
                >
                  <span className="layer-check">{activeHeatmaps.utility ? '✓' : ''}</span>
                  <span className="layer-name">{labels.utility}</span>
                  <span className="layer-dot dot-purple" />
                </button>

                {activeLayersCount > 0 && (
                  <>
                    <div className="layers-menu-sep" />
                    <button
                      type="button"
                      role="menuitem"
                      className="layer-reset-btn"
                      onClick={() => {
                        applyCleanPreset();
                        setLayersMenuOpen(false);
                        window.requestAnimationFrame(() => layersTriggerRef.current?.focus());
                      }}
                    >
                      {lang === 'zh' ? '恢复清爽默认视图' : 'Reset to Clean View'}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="toolbar-divider" />

          {/* Zone 3: Focused Coach Film-Room Tools */}
          <button
            type="button"
            className={`stage-btn ${rulerOn ? 'active-c9' : ''}`}
            aria-pressed={rulerOn}
            onClick={handleToggleRuler}
            title={
              lang === 'zh'
                ? '拖拽两点测算真实米数与转点耗时（持刀/步枪/静步）'
                : 'Drag between two spots to measure meters & rotate time (Knife / Rifle / Walk)'
            }
          >
            {labels.ruler}
          </button>

          <button
            type="button"
            className={`stage-btn wb-toggle ${whiteboardOn ? 'active-c9' : ''}`}
            aria-pressed={whiteboardOn}
            onClick={handleToggleWhiteboard}
          >
            {labels.whiteboard}
          </button>

          {onRequestBookmark && (
            <button
              type="button"
              className="stage-btn bookmark-trigger-btn"
              onClick={onRequestBookmark}
              title={
                lang === 'zh'
                  ? '暂停并在当前毫秒添加主教练复盘打点（快捷键 B）'
                  : 'Interrupt playback and drop a timestamped Coach Bookmark (Hotkey B)'
              }
            >
              {lang === 'zh' ? '+ 复盘打点' : '+ Mark (B)'}
            </button>
          )}
        </div>

        {rulerOn && !whiteboardOn && (
          <div className="wb-inline-strip">
            <span className="ruler-hint">
              {lang === 'zh'
                ? '在地图上按住拖拽两点，实时测算真实距离与转点秒数'
                : 'Drag across the map to measure real meters & Knife/Rifle/Walk rotate times'}
            </span>
            {rulerLine && (
              <button
                type="button"
                className="stage-btn"
                onClick={() => setRulerLine(null)}
              >
                {labels.clear}
              </button>
            )}
          </div>
        )}

        {whiteboardOn && (
          <div className="wb-inline-strip">
            <div className="toolbar-group">
              {(['arrow', 'pen', 'smoke', 'zone'] as WhiteboardTool[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`stage-btn ${wbTool === t ? 'active-c9' : ''}`}
                  aria-pressed={wbTool === t}
                  onClick={() => setWbTool(t)}
                >
                  {labels[t]}
                </button>
              ))}
            </div>

            <div className="toolbar-divider" />
            <div className="wb-color-group">
              {WB_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.label}
                  className={`wb-color-dot ${wbColor === c.hex ? 'selected' : ''}`}
                  aria-pressed={wbColor === c.hex}
                  style={{ backgroundColor: c.hex }}
                  onClick={() => setWbColor(c.hex)}
                />
              ))}
            </div>

            <div className="toolbar-divider" />
            <div className="toolbar-group">
              <button
                type="button"
                className="stage-btn"
                onClick={handleUndo}
                disabled={shapes.length === 0}
              >
                {labels.undo}
              </button>
              <button
                type="button"
                className="stage-btn"
                onClick={handleClear}
                disabled={shapes.length === 0}
              >
                {labels.clear}
              </button>
              <button type="button" className="stage-btn pin-btn" onClick={handlePinToBrief}>
                {labels.pin}
              </button>
            </div>
          </div>
        )}
      </div>

      <div
        ref={containerRef}
        className={`tactical-canvas-wrap ${!whiteboardOn && !rulerOn && hoveredPlayer ? 'can-focus-player' : ''}`}
        onMouseMove={handleCanvasMouseMove}
        onMouseLeave={handleCanvasMouseLeave}
        onClick={handleCanvasClick}
      >
        <canvas ref={canvasRef} className="tactical-canvas" />
        <canvas
          ref={wbCanvasRef}
          className={`whiteboard-canvas ${whiteboardOn || rulerOn ? 'active' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handlePointerCancel}
        />

        <div className="canvas-top-left-stack">
          <div className="canvas-overlay-badge">
            <span className="badge-dot" />
            <span>
              R{round.roundNumber} · C9{' '}
              {lang === 'zh' ? (round.c9Side === 'DEF' ? '防守' : '进攻') : round.c9Side}
            </span>
            <span className="badge-sep">|</span>
            <span className="mono">
              {liveScoreC9} – {liveScoreOpp}
            </span>
          </div>

          {(playbookTag || phaseLabel) && (
            <div className="tactical-phase-banner">
              {playbookTag && <span className="playbook-tag">{playbookTag}</span>}
              {phaseLabel && (
                <span className={`phase-pill ${phaseBannerClass}`}>
                  <span className="phase-pill-dot" />
                  {phaseLabel}
                </span>
              )}
            </div>
          )}
        </div>

        {(povMode !== 'ALL' || recentKillBanner) && (
          <div className="canvas-top-right-stack">
            {povMode !== 'ALL' && (
              <div className={`pov-hud-badge pov-${povMode.toLowerCase()}`}>
                <span className="mono">
                  {povMode === 'C9'
                    ? lang === 'zh'
                      ? 'C9 视角'
                      : 'C9 POV'
                    : lang === 'zh'
                      ? '对手视角'
                      : 'OPP POV'}{' '}
                  · {livePovReport.enemiesSpotted}/{livePovReport.enemiesTotalAlive}{' '}
                  {lang === 'zh' ? '已侦测' : 'Spotted'} · {livePovReport.enemiesInFog}{' '}
                  {lang === 'zh' ? '迷雾未知' : 'In Fog'}
                </span>
                {livePovReport.wallMaskDegraded && (
                  <span className="pov-degraded-pill mono">
                    {lang === 'zh' ? '无墙体遮罩 · 仅邻近' : 'No wall mask · proximity only'}
                  </span>
                )}
              </div>
            )}

            {recentKillBanner && (
              <div
                className={`kill-broadcast-banner team-${recentKillBanner.killerTeam.toLowerCase()} ${recentKillBanner.firstBlood ? 'is-fb' : ''}`}
              >
                {recentKillBanner.firstBlood && (
                  <span className="kb-fb-pill">
                    {lang === 'zh' ? '首杀 FB' : 'FIRST BLOOD'}
                  </span>
                )}
                <span className={`kb-killer team-${recentKillBanner.killerTeam.toLowerCase()}`}>
                  {recentKillBanner.killer}
                </span>
                <span className="kb-weapon mono">
                  [{recentKillBanner.weapon}
                  {recentKillBanner.headshot ? ' · HS' : ''}]
                </span>
                <span className="kb-x">✕</span>
                <span className={`kb-victim team-${recentKillBanner.victimTeam.toLowerCase()}`}>
                  {recentKillBanner.victim}
                </span>
              </div>
            )}
          </div>
        )}

        {focusedPlayer && (
          <div
            className={`player-spotlight-hud team-${focusedPlayer.team.toLowerCase()}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ps-top">
              <span
                className="ps-role-pill"
                style={{
                  borderColor: ROLE_VISUALS[focusedPlayer.role].color,
                  color: ROLE_VISUALS[focusedPlayer.role].color,
                }}
              >
                {ROLE_VISUALS[focusedPlayer.role].glyph}{' '}
                {lang === 'zh'
                  ? ROLE_VISUALS[focusedPlayer.role].zh
                  : focusedPlayer.role}
              </span>
              <span className="ps-name">
                {focusedPlayer.name} · {focusedPlayer.agent}
              </span>
              {onSelectFocusPlayer && (
                <button
                  type="button"
                  className="ps-close-btn"
                  onClick={() => onSelectFocusPlayer(null)}
                  title={lang === 'zh' ? '取消聚焦' : 'Clear Spotlight'}
                >
                  ✕
                </button>
              )}
            </div>
            <div className="ps-stats mono">
              {focusedInspectable ? (
                <>
                  <span>
                    {focusedPlayer.alive
                      ? `${Math.round(focusedPlayer.hp)} HP`
                      : lang === 'zh'
                        ? '已阵亡'
                        : 'DEAD'}
                  </span>
                  <span>·</span>
                  <span>{focusedPlayer.weapon}</span>
                  <span>·</span>
                  <span>
                    {focusedPlayerKills}K / {focusedPlayerUtils}{' '}
                    {lang === 'zh' ? '技能' : 'Util'}
                  </span>
                </>
              ) : !focusedPlayer.alive ? (
                <span>
                  {lang === 'zh'
                    ? `已阵亡 · ${focusedPlayerKills} 击杀记录（武器迷雾遮蔽）`
                    : `DEAD · ${focusedPlayerKills}K (loadout hidden)`}
                </span>
              ) : (
                <span>
                  {lang === 'zh'
                    ? `侦测信号 · ${focusedPlayerKills} 击杀记录（血量/武器迷雾遮蔽）`
                    : `RECON SPOT · ${focusedPlayerKills}K (HP & loadout hidden)`}
                </span>
              )}
            </div>
          </div>
        )}

        {hoveredPlayer && !whiteboardOn && !rulerOn && (() => {
          const hoverInspectable =
            povMode === 'ALL' ||
            hoveredPlayer.player.team === povMode ||
            derivedPovFrame.inspectablePlayerIds.has(hoveredPlayer.player.id);
          return (
          <div
            className="player-hover-tooltip"
            style={{
              left:
                hoveredPlayer.x + 190 > hoveredPlayer.canvasWidth
                  ? Math.max(8, hoveredPlayer.x - 186)
                  : hoveredPlayer.x + 14,
              top:
                hoveredPlayer.y + 72 > hoveredPlayer.canvasHeight
                  ? Math.max(8, hoveredPlayer.y - 64)
                  : Math.max(8, hoveredPlayer.y - 12),
            }}
          >
            <div className="tooltip-header">
              <span
                className={`tooltip-team-dot ${hoveredPlayer.player.team === 'C9' ? 'c9' : 'opp'}`}
              />
              <span className="tooltip-title">
                {hoveredPlayer.player.name} · {hoveredPlayer.player.agent} ·{' '}
                {lang === 'zh'
                  ? hoveredPlayer.player.role === 'Duelist'
                    ? '决斗'
                    : hoveredPlayer.player.role === 'Initiator'
                      ? '先锋'
                      : hoveredPlayer.player.role === 'Controller'
                        ? '控场'
                        : '哨位'
                  : hoveredPlayer.player.role}
              </span>
            </div>
            <div className="tooltip-meta">
              {hoverInspectable ? (
                <>
                  <span className={`tooltip-hp ${hoveredPlayer.player.alive ? '' : 'dead'}`}>
                    {hoveredPlayer.player.alive
                      ? `${Math.round(hoveredPlayer.player.hp)} HP`
                      : lang === 'zh'
                        ? '已阵亡'
                        : 'DEAD'}
                  </span>
                  <span className="tooltip-sep">·</span>
                  <span className="tooltip-weapon">{hoveredPlayer.player.weapon}</span>
                  {hoveredPlayer.player.hasSpike && (
                    <span className="tooltip-spike-badge">
                      {lang === 'zh' ? '爆能器' : 'SPIKE'}
                    </span>
                  )}
                  {hoveredPlayer.player.alive && hoveredPlayer.player.speedMps !== undefined && (
                    <>
                      <span className="tooltip-sep">·</span>
                      <span className="mono" style={{ color: '#94a3b8' }}>
                        {hoveredPlayer.player.speedMps.toFixed(1)}m/s{' '}
                        {hoveredPlayer.player.staminaMode === 'walk'
                          ? lang === 'zh'
                            ? '静步'
                            : 'SILENT'
                          : hoveredPlayer.player.staminaMode === 'still'
                            ? lang === 'zh'
                              ? '架枪'
                              : 'HOLD'
                            : lang === 'zh'
                              ? '奔跑'
                              : 'RUN'}
                      </span>
                    </>
                  )}
                </>
              ) : !hoveredPlayer.player.alive ? (
                <span className="tooltip-hp dead">
                  {lang === 'zh'
                    ? '已阵亡 · 武器迷雾遮蔽'
                    : 'DEAD · loadout hidden'}
                </span>
              ) : (
                <span className="tooltip-hp">
                  {lang === 'zh'
                    ? '技能侦测定位 · 血量与武器未知'
                    : 'RECON SPOT · HP & weapon hidden'}
                </span>
              )}
            </div>
          </div>
          );
        })()}
      </div>

      {/* Tour Narrator Bar (docked outside map canvas so it never obscures players or scale bar) */}
      {tourStep !== null && tourCaption ? (
        <div className="tour-narrator-bar" role="status" aria-live="polite">
          <div className="tour-micro-dots" role="group" aria-label="Tour progress">
            {[1, 2, 3, 4, 5, 6].map((step) => (
              <button
                key={step}
                type="button"
                aria-pressed={step === tourStep}
                aria-current={step === tourStep ? 'step' : undefined}
                className={`tour-dot-pill ${
                  step === tourStep ? 'active' : step < tourStep ? 'done' : 'upcoming'
                }`}
                onClick={() => onSelectTourStep?.(step)}
                title={tourCaption}
                aria-label={`Step ${step}`}
              />
            ))}
          </div>
          <span className="tour-narrator-text">{tourCaption}</span>
          <button
            type="button"
            className="tour-step-btn"
            onClick={onAdvanceTourStep}
            title={lang === 'zh' ? '下一步演示' : 'Next Tour Beat'}
          >
            {tourStep < 6
              ? lang === 'zh'
                ? '下一步 ⏭'
                : 'Next ⏭'
              : lang === 'zh'
                ? '完成 ✓'
                : 'Finish ✓'}
          </button>
          <button
            type="button"
            className="tour-close-x"
            onClick={onStopTour}
            aria-label={lang === 'zh' ? '退出导览' : 'Exit Tour'}
          >
            ✕
          </button>
        </div>
      ) : (tacticsOn || territoryOn) && liveTactics ? (
        <div className="tactical-reasoning-bar">
          {liveTerritory && (
            <span className="tact-terr-pill mono">
              <span className="terr-c9">C9 {liveTerritory.c9Pct}%</span>
              <span className="terr-sep">/</span>
              <span className="terr-opp">
                {lang === 'zh' ? '对手' : 'OPP'} {liveTerritory.oppPct}%
              </span>
            </span>
          )}
          <span className="tact-form-pill mono">
            {lang === 'zh' ? '攻' : 'ATK'} {liveTactics.atkFormation} ·{' '}
            {lang === 'zh' ? '防' : 'DEF'} {liveTactics.defFormation}
          </span>
          {liveTactics.crossfires.length > 0 && (
            <span className="tact-xfire-pill mono">
              ✕ {liveTactics.crossfires.length}{' '}
              {lang === 'zh' ? '组犄角交叉' : 'Crossfire'}
            </span>
          )}
          <span className="tact-reasoning-text">
            {lang === 'zh' ? liveTactics.reasoningZh : liveTactics.reasoningEn}
          </span>
        </div>
      ) : (
        <div className={`tactical-reasoning-bar story-bar mood-${liveStory.mood}`}>
          <span className={`story-mood-pill mood-${liveStory.mood} mono`}>
            {lang === 'zh' ? liveStory.badgeZh : liveStory.badgeEn}
          </span>
          <span className="tact-reasoning-text">
            {lang === 'zh' ? liveStory.textZh : liveStory.textEn}
          </span>
        </div>
      )}

      {/* Compact Tactical Legend Strip (docked slim 24px row, never covering map) */}
      <div className="tactical-legend-strip">
        <span className="legend-item">
          <span className="legend-swatch swatch-c9" />
          <span>C9</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-opp" />
          <span>{lang === 'zh' ? '对手' : 'OPP'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-cone" />
          <span>{lang === 'zh' ? '视野' : 'Aim Cone'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-smoke" />
          <span>{lang === 'zh' ? '烟雾' : 'Smoke'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-flash" />
          <span>{lang === 'zh' ? '闪光' : 'Flash'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-recon" />
          <span>{lang === 'zh' ? '探测' : 'Recon'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-molly" />
          <span>{lang === 'zh' ? '燃烧' : 'Molly'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-contested" />
          <span>{lang === 'zh' ? '交锋前线' : 'Contested'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-orb" />
          <span>{lang === 'zh' ? '大招球' : 'Ult Orb'}</span>
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-spike" />
          <span>{lang === 'zh' ? '爆能器' : 'Spike'}</span>
        </span>
        <span className="legend-sep">|</span>
        <span className="legend-item legend-role" style={{ color: '#F59E0B' }}>
          <span>⚡{lang === 'zh' ? '决斗' : 'Duel'}</span>
        </span>
        <span className="legend-item legend-role" style={{ color: '#38BDF8' }}>
          <span>◎{lang === 'zh' ? '先锋' : 'Init'}</span>
        </span>
        <span className="legend-item legend-role" style={{ color: '#A855F7' }}>
          <span>☁{lang === 'zh' ? '控场' : 'Ctrl'}</span>
        </span>
        <span className="legend-item legend-role" style={{ color: '#10B981' }}>
          <span>⛨{lang === 'zh' ? '哨位' : 'Sent'}</span>
        </span>
      </div>
    </div>
  );
});
