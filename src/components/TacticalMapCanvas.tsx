import React, { useEffect, useRef } from 'react';
import { getActiveAbilities, getPlayerTrail, interpolatePlayers } from '../engine/gridParser';
import { MAP_BLUEPRINTS, type Point2D } from '../maps/mapGeometry';
import type { MapId, PlayerSample, RoundData } from '../types/telemetry';

interface TacticalMapCanvasProps {
  mapId: MapId;
  round: RoundData;
  currentTime: number;
}

const TEAM_COLORS = {
  C9: '#00AEEF',
  C9_GLOW: 'rgba(0, 174, 239, 0.32)',
  OPP: '#FF4655',
  OPP_GLOW: 'rgba(255, 70, 85, 0.32)',
};

function tracePolygon(
  ctx: CanvasRenderingContext2D,
  points: Point2D[],
  offsetX: number,
  offsetY: number,
  size: number
) {
  if (points.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(offsetX + points[0].x * size, offsetY + points[0].y * size);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(offsetX + points[i].x * size, offsetY + points[i].y * size);
  }
  ctx.closePath();
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  p: PlayerSample,
  round: RoundData,
  timeSec: number,
  offsetX: number,
  offsetY: number,
  size: number
) {
  const px = offsetX + p.x * size;
  const py = offsetY + p.y * size;
  const color = p.team === 'C9' ? TEAM_COLORS.C9 : TEAM_COLORS.OPP;

  if (!p.alive) {
    // Eliminated X marker
    const r = Math.max(4.5, size * 0.009);
    ctx.save();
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

  // Movement trail (last 2.5s)
  const trail = getPlayerTrail(round, p.id, timeSec, 2.5);
  if (trail.length > 1) {
    ctx.save();
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      const alpha = (i / trail.length) * 0.45;
      ctx.strokeStyle =
        p.team === 'C9' ? `rgba(0, 174, 239, ${alpha})` : `rgba(255, 70, 85, ${alpha})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(offsetX + a.x * size, offsetY + a.y * size);
      ctx.lineTo(offsetX + b.x * size, offsetY + b.y * size);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Directional aim cone
  const coneLen = Math.max(22, size * 0.045);
  const coneSpread = 0.34;
  ctx.save();
  const grad = ctx.createRadialGradient(px, py, 4, px, py, coneLen);
  grad.addColorStop(
    0,
    p.team === 'C9' ? 'rgba(0, 174, 239, 0.36)' : 'rgba(255, 70, 85, 0.36)'
  );
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.arc(px, py, coneLen, p.aimRad - coneSpread, p.aimRad + coneSpread);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const radius = Math.max(8, size * 0.0155);

  // Spike carrier outer glow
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

  // HP arc ring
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

  // Main player token
  ctx.save();
  ctx.fillStyle = '#0B1120';
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(px, py, radius - 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Agent initial
  ctx.fillStyle = '#060A12';
  ctx.font = `700 ${Math.round(radius * 1.05)}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(p.agent.charAt(0).toUpperCase(), px, py + 0.5);

  // Player name label
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#E2E8F0';
  ctx.textBaseline = 'top';
  ctx.fillText(p.name, px, py + radius + 5);
  ctx.restore();
}

export const TacticalMapCanvas: React.FC<TacticalMapCanvasProps> = ({
  mapId,
  round,
  currentTime,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const renderFrame = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, rect.width);
      const height = Math.max(320, rect.height);
      const dpr = window.devicePixelRatio || 1;

      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Background
      ctx.fillStyle = '#090D16';
      ctx.fillRect(0, 0, width, height);

      // Square tactical viewport centered in container
      const padding = 18;
      const size = Math.min(width, height) - padding * 2;
      const offsetX = (width - size) / 2;
      const offsetY = (height - size) / 2;

      // Subtle architectural grid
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

      // 2. Map Floors & Site Regions
      for (const poly of blueprint.floors) {
        tracePolygon(ctx, poly.points, offsetX, offsetY, size);
        ctx.fillStyle = poly.kind === 'site' ? '#172236' : '#121A2A';
        ctx.fill();
        ctx.strokeStyle = '#2B3B58';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // 3. Bomb Site Plant Zones
      for (const site of blueprint.sites) {
        ctx.save();
        tracePolygon(ctx, site.points, offsetX, offsetY, size);
        ctx.fillStyle = 'rgba(0, 174, 239, 0.05)';
        ctx.fill();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Site watermark
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.14)';
        ctx.font = `800 ${Math.round(size * 0.055)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          site.label,
          offsetX + site.center.x * size,
          offsetY + site.center.y * size
        );
        ctx.restore();
      }

      // 4. Solid Cover Obstacles
      for (const obs of blueprint.obstacles) {
        tracePolygon(ctx, obs.points, offsetX, offsetY, size);
        ctx.fillStyle = '#090D16';
        ctx.fill();
        ctx.strokeStyle = '#334666';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // 5. Subtle Callout Labels
      for (const label of blueprint.callouts) {
        ctx.save();
        ctx.fillStyle =
          label.emphasis === 'site'
            ? 'rgba(226, 232, 240, 0.58)'
            : label.emphasis === 'major'
              ? 'rgba(148, 163, 184, 0.45)'
              : 'rgba(100, 116, 139, 0.42)';
        ctx.font =
          label.emphasis === 'site'
            ? '700 10px Inter, system-ui, sans-serif'
            : '600 9px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label.text, offsetX + label.x * size, offsetY + label.y * size);
        ctx.restore();
      }

      // 6. Active Abilities
      const activeAbilities = getActiveAbilities(round, currentTime);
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

          ctx.fillStyle = '#E2E8F0';
          ctx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${remaining.toFixed(1)}s`, ax, ay);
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

      // 7. Planted Spike Indicator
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
        ctx.fillText(defused ? 'DEFUSED' : `SPIKE ${planted.site}`, sx, sy - 15);
        ctx.restore();
      }

      // 8. Recent Kill Vectors (fade over 4s)
      for (const kill of round.kills) {
        const dt = currentTime - kill.t;
        if (dt < 0 || dt > 4.0) continue;
        const alpha = Math.max(0, 1 - dt / 4.0);
        const kx = offsetX + kill.kx * size;
        const ky = offsetY + kill.ky * size;
        const vx = offsetX + kill.vx * size;
        const vy = offsetY + kill.vy * size;

        ctx.save();
        ctx.strokeStyle =
          kill.killerTeam === 'C9'
            ? `rgba(0, 174, 239, ${alpha * 0.85})`
            : `rgba(255, 70, 85, ${alpha * 0.85})`;
        ctx.lineWidth = 1.6;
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
        ctx.arc(vx, vy, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 9. Interpolated Players (draw dead first, then alive on top)
      const players = interpolatePlayers(round, currentTime);
      const deadPlayers = players.filter((p) => !p.alive);
      const alivePlayers = players.filter((p) => p.alive);

      for (const p of deadPlayers) {
        drawPlayer(ctx, p, round, currentTime, offsetX, offsetY, size);
      }
      for (const p of alivePlayers) {
        drawPlayer(ctx, p, round, currentTime, offsetX, offsetY, size);
      }

      ctx.restore();
    };

    renderFrame();

    const observer = new ResizeObserver(() => renderFrame());
    observer.observe(container);
    return () => observer.disconnect();
  }, [mapId, round, currentTime]);

  return (
    <div ref={containerRef} className="tactical-canvas-wrap">
      <canvas ref={canvasRef} className="tactical-canvas" />
      <div className="canvas-overlay-badge">
        <span className="badge-dot" />
        <span>R{round.roundNumber} · C9 {round.c9Side}</span>
        <span className="badge-sep">|</span>
        <span className="mono">{round.c9ScoreAfter} – {round.oppScoreAfter}</span>
      </div>
    </div>
  );
};
