import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  computePovVisibility,
  type PovMode,
} from '../engine/fogAndResources';
import { getActiveAbilities, getPlayerTrail, interpolatePlayers } from '../engine/gridParser';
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
  setWhiteboard: (on: boolean, shapes?: DrawShape[]) => void;
  setPovMode: (mode: PovMode) => void;
  cyclePovMode: () => void;
  toggleTactics: () => void;
  toggleTerritory: () => void;
  toggleRuler: () => void;
  toggleWhiteboard: () => void;
  pinSnapshot: () => void;
  captureSnapshotDataUrl: () => string | null;
}

interface TacticalMapCanvasProps {
  mapId: MapId;
  round: RoundData;
  currentTime: number;
  lang?: 'en' | 'zh';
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
  focusState: 'none' | 'focused' | 'dimmed' = 'none'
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

  // Movement trail (last 2.5s normally, or full 15s golden breadcrumb trail when Spotlighted)
  const trailSpan = focusState === 'focused' ? 15 : 2.5;
  const trail = getPlayerTrail(round, p.id, timeSec, trailSpan);
  if (trail.length > 1) {
    ctx.save();
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      const frac = i / trail.length;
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
    ctx.restore();
  }

  // Wall- & smoke-occluded 2D Line-of-Sight (LOS) vision cone
  const isOp = p.hasOperator || p.weapon === 'Operator';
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

  // Audible footstep sound ring when sprinting / running (> 4.0 m/s)
  if ((p.staminaMode === 'run' || p.staminaMode === 'knife') && (p.speedMps ?? 0) >= 4.0) {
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

  if (p.hasSpike) {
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

  const hpRatio = Math.max(0, Math.min(1, p.hp / 100));
  ctx.save();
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
  if (p.hasOperator || p.weapon === 'Operator' || p.hasOdin || p.weapon === 'Odin') {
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
      round,
      currentTime,
      lang = 'en',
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
    const [povMode, setPovMode] = useState<PovMode>('ALL');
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
        if (e.key === 'Escape') setLayersMenuOpen(false);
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
    const [wbTool, setWbTool] = useState<WhiteboardTool>('arrow');
    const [wbColor, setWbColor] = useState('#00AEEF');
    const [shapes, setShapes] = useState<DrawShape[]>([]);
    const [pinFeedback, setPinFeedback] = useState(false);
    const [mapImageVersion, setMapImageVersion] = useState(0);
    const [hoveredPlayer, setHoveredPlayer] = useState<{
      player: PlayerSample;
      x: number;
      y: number;
      canvasWidth: number;
      canvasHeight: number;
    } | null>(null);
    const activeShapeRef = useRef<DrawShape | null>(null);
    const mapImagesRef = useRef<Partial<Record<MapId, HTMLImageElement>>>({});
    const walkMasksRef = useRef<Partial<Record<MapId, WalkabilityMask>>>({});
    const wallContoursRef = useRef<Partial<Record<MapId, HTMLCanvasElement>>>({});

    useEffect(() => {
      const existing = mapImagesRef.current[mapId];
      if (existing) {
        if (existing.complete && existing.naturalWidth > 0) {
          if (!walkMasksRef.current[mapId]) {
            const m = buildWalkabilityMaskFromImage(existing, 256);
            if (m) {
              walkMasksRef.current[mapId] = m;
              const contour = buildWallContourCanvas(m);
              if (contour) wallContoursRef.current[mapId] = contour;
            }
          }
          setMapImageVersion((v) => v + 1);
        }
        return;
      }
      const img = new Image();
      img.onload = () => {
        const m = buildWalkabilityMaskFromImage(img, 256);
        if (m) {
          walkMasksRef.current[mapId] = m;
          const contour = buildWallContourCanvas(m);
          if (contour) wallContoursRef.current[mapId] = contour;
        }
        setMapImageVersion((v) => v + 1);
      };
      img.src = `${import.meta.env.BASE_URL}maps/${mapId}.png`;
      mapImagesRef.current[mapId] = img;
    }, [mapId]);

    const toggleHeatmap = (layer: HeatmapLayer) => {
      setActiveHeatmaps((prev) => ({ ...prev, [layer]: !prev[layer] }));
    };

    const handleToggleWhiteboard = () => {
      setWhiteboardOn((prev) => {
        const next = !prev;
        if (next) {
          setRulerOn(false);
          if (onPauseForWhiteboard) onPauseForWhiteboard();
        }
        return next;
      });
    };

    const handleToggleRuler = () => {
      setRulerOn((prev) => {
        const next = !prev;
        if (next) {
          setWhiteboardOn(false);
        } else {
          setRulerLine(null);
        }
        return next;
      });
    };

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

        for (const s of shapes) {
          drawWhiteboardShape(ctx, s, vp);
        }
        if (previewShape) {
          drawWhiteboardShape(ctx, previewShape, vp);
        }
        ctx.restore();
      },
      [shapes]
    );

    useEffect(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      const renderFrame = () => {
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

      // v2.2 Live Walkable-Corridor Territory Control Wash (C9 Cyan vs OPP Coral vs Contested Amber)
      if (territoryOn && walkMasksRef.current[mapId]) {
        const playersForTerr = interpolatePlayers(round, currentTime);
        const abilsForTerr = getActiveAbilities(round, currentTime);
        const field = computeTerritoryField(
          playersForTerr,
          abilsForTerr,
          walkMasksRef.current[mapId]!,
          64
        );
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
          for (let i = 0; i < field.cells.length; i++) {
            const v = field.cells[i];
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

      // v2.3 Uncaptured Contested Ultimate Orb Resource Markers (under players)
      for (const orb of round.orbCaptures ?? []) {
        if (currentTime >= orb.t) continue;
        const ox = offsetX + orb.x * size;
        const oy = offsetY + orb.y * size;
        const pulse = 1 + Math.sin(currentTime * 4) * 0.16;
        ctx.save();
        ctx.fillStyle = 'rgba(192, 132, 252, 0.25)';
        ctx.strokeStyle = 'rgba(216, 180, 254, 0.9)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(ox, oy, 6.5 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#F3E8FF';
        ctx.font = '800 7.5px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('◆', ox, oy + 0.5);
        ctx.restore();
      }

      const normHighlight = highlightedZone?.toUpperCase().replace(/-/g, ' ');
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

      if (heatmaps) {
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

      // v1.7 Category 1 Utility Placement & 3D Aim Cast -> Inferred Landing Overlay
      if (utilityOverlay && utilityOverlay.points.length > 0) {
        const catRgb: Record<string, string> = {
          placeable: '16, 185, 129',
          recon: '56, 189, 248',
          smoke: '192, 132, 252',
          stall: '251, 146, 60',
          flash: '250, 204, 21',
          ultimate: '244, 63, 94',
          movement: '148, 163, 184',
        };
        const selectedCluster = utilityOverlay.selectedClusterId
          ? utilityOverlay.clusters.find((c) => c.id === utilityOverlay.selectedClusterId) ?? null
          : null;
        const activePoints = selectedCluster
          ? selectedCluster.casts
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

        const rayPoints = selectedCluster ? selectedCluster.casts : activePoints.slice(0, 22);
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
        const placedPills: Array<{ x: number; y: number; w: number; h: number }> = [];
        for (const cl of labeledClusters) {
          const mx = offsetX + cl.meanLandX * size;
          const my = offsetY + cl.meanLandY * size;
          const tag = `${cl.playerName} · ${cl.abilityName} ${cl.roundsHit}/${cl.eligibleRounds} (${cl.roundRatePct}%)`;
          ctx.font = '700 9.5px Inter, system-ui, sans-serif';
          const tw = ctx.measureText(tag).width + 12;
          const th = 17;
          const bx = Math.max(8, Math.min(width - tw - 8, mx - tw / 2));
          let by = Math.max(8, my - 22);
          for (const prev of placedPills) {
            const overlapX = bx < prev.x + prev.w + 4 && bx + tw + 4 > prev.x;
            const overlapY = Math.abs(by - prev.y) < th + 3;
            if (overlapX && overlapY) {
              by = Math.max(8, prev.y - th - 4);
            }
          }
          placedPills.push({ x: bx, y: by, w: tw, h: th });
          ctx.fillStyle = 'rgba(9, 13, 22, 0.92)';
          ctx.strokeStyle = `rgba(${catRgb[cl.category] ?? '16, 185, 129'}, 0.85)`;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(bx, by, tw, th, 5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#F8FAFC';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, bx + 6, by + th / 2);
        }
        ctx.restore();
      }

      // v1.8 Category 1 Operator & Odin Tendency Angle Overlay
      if (operatorOverlay && operatorOverlay.points.length > 0) {
        const walkMaskOp = walkMasksRef.current[mapId] ?? null;
        const selectedOpCluster = operatorOverlay.selectedClusterId
          ? operatorOverlay.clusters.find((c) => c.id === operatorOverlay.selectedClusterId) ?? null
          : null;
        const opPts = selectedOpCluster
          ? selectedOpCluster.samples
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
        const placedOpPills: Array<{ x: number; y: number; w: number; h: number }> = [];
        for (const cl of labeledOpClusters) {
          const mx = offsetX + cl.meanX * size;
          const my = offsetY + cl.meanY * size;
          const isAgg = cl.stance === 'aggressive';
          const tag = `${cl.playerName} · ${cl.weapon === 'Operator' ? 'OP' : 'ODIN'} · ${cl.zone} (0-20s: ${cl.earlyPct0to20}%)`;
          ctx.font = '700 9.5px Inter, system-ui, sans-serif';
          const tw = ctx.measureText(tag).width + 12;
          const th = 17;
          const bx = Math.max(8, Math.min(width - tw - 8, mx - tw / 2));
          let by = Math.max(8, my - 24);
          for (const prev of placedOpPills) {
            const overlapX = bx < prev.x + prev.w + 4 && bx + tw + 4 > prev.x;
            const overlapY = Math.abs(by - prev.y) < th + 3;
            if (overlapX && overlapY) {
              by = Math.max(8, prev.y - th - 4);
            }
          }
          placedOpPills.push({ x: bx, y: by, w: tw, h: th });
          ctx.fillStyle = 'rgba(9, 13, 22, 0.94)';
          ctx.strokeStyle = isAgg ? 'rgba(255, 70, 85, 0.9)' : 'rgba(251, 191, 36, 0.9)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(bx, by, tw, th, 5);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#F8FAFC';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, bx + 6, by + th / 2);
        }
        ctx.restore();
      }

      const activeAbilities = getActiveAbilities(round, currentTime);
      const smokeCenters: { x: number; y: number; dy: number }[] = [];

      for (const { event: ab, remaining, progress } of activeAbilities) {
        const ax = offsetX + ab.x * size;
        const ay = offsetY + ab.y * size;
        const r = Math.max(10, ab.radius * size);
        const teamColor = ab.team === 'C9' ? '#00AEEF' : '#FF4655';

        ctx.save();
        if (ab.type === 'smoke') {
          const scale = progress < 0.08 ? 0.5 + (progress / 0.08) * 0.5 : 1;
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
            -Math.PI / 2 + Math.PI * 2 * (1 - progress)
          );
          ctx.stroke();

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
          ctx.fillText(`${remaining.toFixed(1)}s`, ax, ay + badgeOffsetY);
        } else if (ab.type === 'flash') {
          const pulse = 1 + progress * 0.65;
          const alpha = Math.max(0, 1 - progress);
          ctx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
          ctx.fillStyle = `rgba(250, 204, 21, ${alpha * 0.28})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ax, ay, r * 0.55 * pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (ab.type === 'recon') {
          const scanR = r * (0.35 + ((progress * 2) % 1) * 0.65);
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
        } else if (ab.type === 'wall' && ab.endX !== undefined && ab.endY !== undefined) {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(offsetX + ab.endX * size, offsetY + ab.endY * size);
          ctx.stroke();
        }
        ctx.restore();
      }

      const planted = round.spikeEvents.find((s) => s.type === 'planted' && s.t <= currentTime);
      const defused = round.spikeEvents.find((s) => s.type === 'defused' && s.t <= currentTime);
      if (planted) {
        const sx = offsetX + planted.x * size;
        const sy = offsetY + planted.y * size;
        const pulse = 1 + Math.sin(currentTime * 6) * 0.22;

        ctx.save();
        ctx.strokeStyle = defused ? '#10B981' : '#F59E0B';
        ctx.fillStyle = defused ? 'rgba(16, 185, 129, 0.22)' : 'rgba(245, 158, 11, 0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 10 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = defused ? '#10B981' : '#FBBF24';
        ctx.font = '700 9px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        // Place below Spike ring near top of map (e.g. A-Site) so it never touches the phase banner
        const spikeLabelY = planted.y < 0.24 ? sy + 20 : sy - 15;
        ctx.fillText(defused ? 'DEFUSED' : `SPIKE ${planted.site}`, sx, spikeLabelY);
        ctx.restore();
      }

      const annotatedKills = annotateKillChains(round);
      for (const ak of annotatedKills) {
        const kill = ak.kill;
        const dt = currentTime - kill.t;
        if (dt < 0 || dt > 4.5) continue;
        const alpha = Math.max(0, 1 - dt / 4.5);
        const kx = offsetX + kill.kx * size;
        const ky = offsetY + kill.ky * size;
        const vx = offsetX + kill.vx * size;
        const vy = offsetY + kill.vy * size;

        ctx.save();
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

        ctx.setLineDash([]);
        ctx.fillStyle =
          kill.killerTeam === 'C9'
            ? `rgba(0, 174, 239, ${alpha})`
            : `rgba(255, 70, 85, ${alpha})`;
        ctx.beginPath();
        ctx.arc(vx, vy, 3.8, 0, Math.PI * 2);
        ctx.fill();

        // v3.0 Broadcast Muzzle Tracer Bolt + Elimination Shockwave Ring (0..1.4s)
        if (dt <= 1.4) {
          const fxFade = Math.max(0, 1 - dt / 1.4);
          const boltProg = Math.min(1, dt / 0.24);
          const bx = kx + (vx - kx) * boltProg;
          const by = ky + (vy - ky) * boltProg;
          const isBigKill = kill.firstBlood || kill.headshot || kill.weapon === 'Operator';

          // Bright white-cored muzzle tracer beam
          ctx.save();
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
          ctx.restore();
        }

        // Midpoint duel telemetry pill: distance in meters + TRADED / UNTRADED
        if (tacticsOn && Math.hypot(vx - kx, vy - ky) > 18) {
          const mx = (kx + vx) / 2;
          const my = (ky + vy) / 2;
          const distStr = kill.distanceMeters ? `${kill.distanceMeters}m · ` : '';
          const tradeStr =
            ak.tradeStatus === 'traded'
              ? `TRADED +${ak.tradedInSec}s`
              : 'UNTRADED';
          const pillText = `${distStr}${tradeStr}`;
          ctx.font = '700 8.5px ui-monospace, SFMono-Regular, monospace';
          const tw = ctx.measureText(pillText).width + 8;
          ctx.fillStyle = `rgba(9, 13, 22, ${alpha * 0.9})`;
          ctx.strokeStyle =
            ak.tradeStatus === 'traded'
              ? `rgba(16, 185, 129, ${alpha * 0.85})`
              : `rgba(245, 158, 11, ${alpha * 0.85})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(mx - tw / 2, my - 7, tw, 14, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle =
            ak.tradeStatus === 'traded'
              ? `rgba(52, 211, 153, ${alpha})`
              : `rgba(251, 191, 36, ${alpha})`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pillText, mx, my);
        }
        ctx.restore();
      }

      const players = interpolatePlayers(round, currentTime);
      const deadPlayers = players.filter((p) => !p.alive);
      const alivePlayers = players.filter((p) => p.alive);
      const walkMask = walkMasksRef.current[mapId] ?? null;
      const activeSmokes: SmokeOccluder[] = activeAbilities
        .filter((a) => a.event.type === 'smoke')
        .map((a) => ({ x: a.event.x, y: a.event.y, radius: a.event.radius }));

      // v2.1 Coach Fog-of-War POV visibility computation
      const povVis = computePovVisibility(
        players,
        round,
        currentTime,
        povMode,
        walkMask,
        activeSmokes
      );
      const visibleAlivePlayers =
        povMode === 'ALL'
          ? alivePlayers
          : alivePlayers.filter(
              (p) =>
                p.team === povMode || povVis.byPlayerId.get(p.id)?.status === 'spotted'
            );
      const labelOffsets = computeAliveLabelOffsets(visibleAlivePlayers, offsetX, offsetY, size);
      const tokenOffsets = computeAliveTokenOffsets(visibleAlivePlayers, offsetX, offsetY, size);

      // Subtle atmospheric Fog-of-War veil when inspecting a single team's real POV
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

      // v2.0 Tactical Structure Layer: Crossfires (犄角), Trade Pairs (补枪组) & Lurker/Anchor Halos
      // In Fog-of-War POV, strictly restrict tactical overlays to visibleAlivePlayers so Fog never leaks!
      if (tacticsOn) {
        const tact = analyzeTacticalFrame(
          povMode === 'ALL' ? players : visibleAlivePlayers,
          round,
          mapId,
          walkMask,
          activeSmokes
        );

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
          const pillY = Math.max(8, uy - 27);
          ctx.fillStyle = 'rgba(9, 13, 22, 0.92)';
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.roundRect(ux - tw / 2, pillY, tw, 13, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = u.roleKind === 'lurk' ? '#E9D5FF' : '#FDE68A';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge, ux, pillY + 6.5);
        }
        ctx.restore();
      }

      for (const p of deadPlayers) {
        const fState = !focusedPlayerId ? 'none' : p.id === focusedPlayerId ? 'focused' : 'dimmed';
        drawPlayer(ctx, p, round, currentTime, offsetX, offsetY, size, { dx: 0, dy: 0 }, { dx: 0, dy: 0 }, null, [], fState);
      }
      // Draw non-focused alive players first, then focused player on top
      const orderedAlive = focusedPlayerId
        ? [
            ...visibleAlivePlayers.filter((p) => p.id !== focusedPlayerId),
            ...visibleAlivePlayers.filter((p) => p.id === focusedPlayerId),
          ]
        : visibleAlivePlayers;
      for (const p of orderedAlive) {
        const fState = !focusedPlayerId ? 'none' : p.id === focusedPlayerId ? 'focused' : 'dimmed';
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
          fState
        );
      }

      // Draw ghostly Last-Known-Position (LKP ?) markers for enemies hidden in Fog of War
      if (povMode !== 'ALL') {
        ctx.save();
        for (const state of povVis.byPlayerId.values()) {
          if (state.status !== 'lkp' || state.lkpX === undefined || state.lkpY === undefined) {
            continue;
          }
          const gx = offsetX + state.lkpX * size;
          const gy = offsetY + state.lkpY * size;
          const enemyColor = povMode === 'C9' ? 'rgba(255, 70, 85, 0.6)' : 'rgba(0, 174, 239, 0.6)';

          ctx.fillStyle = 'rgba(9, 13, 22, 0.72)';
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

          ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
          ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
          ctx.fillText(`LKP ${state.playerName} (${state.lkpAgeSec}s)`, gx, gy + 15);
        }
        ctx.restore();
      }

      // Foreground +1 ULT orb capture pings (always above player tokens so never occluded)
      for (const orb of round.orbCaptures ?? []) {
        const dt = currentTime - orb.t;
        if (dt < 0 || dt > 4.5) continue;
        const alpha = Math.max(0.3, 1 - dt / 4.5);
        const ox = offsetX + orb.x * size;
        const oy = offsetY + orb.y * size;
        const txt = `◆ +1 ULT · ${orb.playerName}`;
        ctx.save();
        ctx.font = '700 8.5px ui-monospace, SFMono-Regular, monospace';
        const tw = ctx.measureText(txt).width + 10;
        const py = Math.max(10, oy - 26);
        ctx.fillStyle = `rgba(9, 13, 22, ${alpha * 0.94})`;
        ctx.strokeStyle = `rgba(216, 180, 254, ${alpha * 0.9})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(ox - tw / 2, py, tw, 15, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = `rgba(243, 232, 255, ${alpha})`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, ox, py + 7.5);
        ctx.restore();
      }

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

      // Interactive Distance & Rotate-Time Ruler overlay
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

        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const line1 = `${est.fromZone} → ${est.toZone} · ${est.meters}m`;
        const line2 =
          lang === 'zh'
            ? `持刀 ${est.knifeSec}s · 步枪 ${est.rifleSec}s · 静步 ${est.walkSec}s`
            : `Knife ${est.knifeSec}s · Rifle ${est.rifleSec}s · Walk ${est.walkSec}s`;

        ctx.font = '700 10.5px Inter, system-ui, sans-serif';
        const w1 = ctx.measureText(line1).width;
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
        const w2 = ctx.measureText(line2).width;
        const boxW = Math.max(w1, w2) + 18;
        const boxH = 36;
        const boxX = Math.max(8, Math.min(width - boxW - 8, midX - boxW / 2));
        const boxY = Math.max(8, Math.min(height - boxH - 8, midY - boxH - 10));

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
    };

    renderFrame();
    renderWhiteboard();

    const observer = new ResizeObserver(() => {
      renderFrame();
      renderWhiteboard();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [mapId, mapImageVersion, round, currentTime, activeHeatmaps, heatmaps, utilityOverlay, operatorOverlay, highlightedZone, focusedPlayerId, rulerLine, tacticsOn, territoryOn, povMode, lang, renderWhiteboard]);

  useEffect(() => {
    renderWhiteboard();
  }, [shapes, renderWhiteboard]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const rect = e.currentTarget.getBoundingClientRect();
    const vp = computeMapViewport(rect.width, rect.height);
    return clientToNormalized(e.clientX, e.clientY, rect, vp);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (rulerOn) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getNormalizedPoint(e);
      rulerDraggingRef.current = true;
      setRulerLine({ start: pt, end: pt });
      return;
    }
    if (!whiteboardOn) return;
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

  const handlePointerUp = () => {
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

  const handleUndo = () => setShapes((prev) => prev.slice(0, -1));
  const handleClear = () => setShapes([]);

  const captureSnapshotDataUrl = useCallback((): string | null => {
    const base = canvasRef.current;
    const overlay = wbCanvasRef.current;
    if (!base || !overlay) return null;

    const merged = document.createElement('canvas');
    merged.width = base.width;
    merged.height = base.height;
    const mctx = merged.getContext('2d');
    if (!mctx) return null;

    mctx.drawImage(base, 0, 0);
    mctx.drawImage(overlay, 0, 0);
    return merged.toDataURL('image/png');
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
    setTimeout(() => setPinFeedback(false), 1600);
  }, [captureSnapshotDataUrl, currentTime, mapId, onPinSnapshot, round.roundNumber]);

  useImperativeHandle(
    ref,
    () => ({
      setHeatmaps: (next) => setActiveHeatmaps(next),
      setOverlays: (next) => {
        if (next.territory !== undefined) setTerritoryOn(next.territory);
        if (next.tactics !== undefined) setTacticsOn(next.tactics);
      },
      setWhiteboard: (on, nextShapes) => {
        setWhiteboardOn(on);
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
    }),
    [handlePinToBrief, captureSnapshotDataUrl]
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

  const handleCanvasMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (whiteboardOn) {
        if (hoveredPlayer) setHoveredPlayer(null);
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const viewport = computeMapViewport(rect.width, rect.height);
      const players = interpolatePlayers(round, currentTime);

      let closest: { player: PlayerSample; x: number; y: number; dist: number } | null = null;
      for (const p of players) {
        const pt = normalizedToCanvas(p.x, p.y, viewport);
        const dist = Math.hypot(pt.x - mouseX, pt.y - mouseY);
        if (dist <= 18 && (!closest || dist < closest.dist)) {
          closest = { player: p, x: pt.x, y: pt.y, dist };
        }
      }

      if (closest) {
        setHoveredPlayer({
          player: closest.player,
          x: closest.x,
          y: closest.y,
          canvasWidth: rect.width,
          canvasHeight: rect.height,
        });
      } else if (hoveredPlayer) {
        setHoveredPlayer(null);
      }
    },
    [whiteboardOn, hoveredPlayer, mapId, round, currentTime]
  );

  const handleCanvasMouseLeave = useCallback(() => {
    setHoveredPlayer(null);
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
      const players = interpolatePlayers(round, currentTime);

      let closest: { player: PlayerSample; dist: number } | null = null;
      for (const p of players) {
        const pt = normalizedToCanvas(p.x, p.y, viewport);
        const dist = Math.hypot(pt.x - clickX, pt.y - clickY);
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
    [whiteboardOn, rulerOn, onSelectFocusPlayer, round, currentTime, focusedPlayerId]
  );

  const activePhase =
    round.phases?.find((p) => currentTime >= p.startSec && currentTime <= p.endSec) ??
    round.phases?.[round.phases.length - 1];
  const playbookTag = lang === 'zh' ? round.playbookTagZh : round.playbookTagEn;
  const phaseLabel = activePhase ? (lang === 'zh' ? activePhase.labelZh : activePhase.labelEn) : null;
  const livePlayersNow = interpolatePlayers(round, currentTime);
  const focusedPlayer = focusedPlayerId
    ? livePlayersNow.find((p) => p.id === focusedPlayerId) ?? null
    : null;
  const focusedPlayerKills = focusedPlayer
    ? round.kills.filter((k) => k.killer === focusedPlayer.name && k.t <= currentTime).length
    : 0;
  const focusedPlayerUtils = focusedPlayer
    ? round.abilities.filter((a) => a.playerName === focusedPlayer.name && a.t <= currentTime).length
    : 0;
  // Most recent kill within 2.4s for top-center VCT Broadcast Kill Banner
  const recentKillBanner =
    [...round.kills]
      .reverse()
      .find((k) => currentTime >= k.t && currentTime - k.t <= 2.4) ?? null;
  const liveStory = buildLiveStoryLine(round, livePlayersNow, currentTime, c9Name, oppName);
  const liveSmokesForTactics: SmokeOccluder[] = getActiveAbilities(round, currentTime)
    .filter((a) => a.event.type === 'smoke')
    .map((a) => ({ x: a.event.x, y: a.event.y, radius: a.event.radius }));
  const liveTactics: TacticalFrameAnalysis = analyzeTacticalFrame(
    interpolatePlayers(round, currentTime),
    round,
    mapId,
    walkMasksRef.current[mapId] ?? null,
    liveSmokesForTactics
  );
  const liveTerritory = territoryOn
    ? computeTerritoryField(
        interpolatePlayers(round, currentTime),
        getActiveAbilities(round, currentTime),
        walkMasksRef.current[mapId] ?? null,
        48
      )
    : null;
  const livePovReport = computePovVisibility(
    interpolatePlayers(round, currentTime),
    round,
    currentTime,
    povMode,
    walkMasksRef.current[mapId] ?? null,
    liveSmokesForTactics
  );
  const phaseCodeClass: Record<TacticalPhaseCode, string> = {
    DEFAULT: 'phase-default',
    CONTROL: 'phase-control',
    EXECUTE: 'phase-execute',
    POST_PLANT: 'phase-post-plant',
    RETAKE: 'phase-retake',
  };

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
              type="button"
              className={`stage-btn layers-trigger-btn ${activeLayersCount > 0 || layersMenuOpen ? 'active-c9' : ''}`}
              onClick={() => setLayersMenuOpen((o) => !o)}
              aria-expanded={layersMenuOpen}
            >
              {lang === 'zh' ? '图层' : 'Layers'}
              {activeLayersCount > 0 && (
                <span className="layers-count-pill mono">{activeLayersCount}</span>
              )}
              <span className="layers-caret">▾</span>
            </button>

            {layersMenuOpen && (
              <div className="layers-dropdown-menu" role="menu">
                <div className="layers-group-label">
                  {lang === 'zh' ? '实时战情叠加层' : 'LIVE WAR-ROOM OVERLAYS'}
                </div>
                <button
                  type="button"
                  className={`layer-menu-row ${territoryOn ? 'on' : ''}`}
                  onClick={() => setTerritoryOn((v) => !v)}
                >
                  <span className="layer-check">{territoryOn ? '✓' : ''}</span>
                  <span className="layer-name">{labels.territory}</span>
                  <kbd className="layer-kbd mono">G</kbd>
                </button>
                <button
                  type="button"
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
                  className={`layer-menu-row ${activeHeatmaps.duels ? 'on' : ''}`}
                  onClick={() => toggleHeatmap('duels')}
                >
                  <span className="layer-check">{activeHeatmaps.duels ? '✓' : ''}</span>
                  <span className="layer-name">{labels.duels}</span>
                  <span className="layer-dot dot-coral" />
                </button>
                <button
                  type="button"
                  className={`layer-menu-row ${activeHeatmaps.default ? 'on' : ''}`}
                  onClick={() => toggleHeatmap('default')}
                >
                  <span className="layer-check">{activeHeatmaps.default ? '✓' : ''}</span>
                  <span className="layer-name">{labels.default}</span>
                  <span className="layer-dot dot-emerald" />
                </button>
                <button
                  type="button"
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
                      className="layer-reset-btn"
                      onClick={() => {
                        applyCleanPreset();
                        setLayersMenuOpen(false);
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
              {round.c9ScoreAfter} – {round.oppScoreAfter}
            </span>
          </div>

          {(playbookTag || phaseLabel) && (
            <div className="tactical-phase-banner">
              {playbookTag && <span className="playbook-tag">{playbookTag}</span>}
              {activePhase && phaseLabel && (
                <span className={`phase-pill ${phaseCodeClass[activePhase.code]}`}>
                  <span className="phase-pill-dot" />
                  {phaseLabel}
                </span>
              )}
            </div>
          )}
        </div>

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
            </div>
          </div>
        )}

        {hoveredPlayer && !whiteboardOn && (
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
            </div>
          </div>
        )}
      </div>

      {/* v2.0 + v2.2 + v3.2 Live Reasoning Bar (Tactical mode) OR Plain-Language Story Bar (Clean mode — zero layout jump!) */}
      {tacticsOn || territoryOn ? (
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
