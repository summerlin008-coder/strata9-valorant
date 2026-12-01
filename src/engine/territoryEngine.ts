import { isWalkableNorm, type WalkabilityMask } from './losEngine';
import type { ActiveAbilityState, PlayerSample } from '../types/telemetry';

export interface TerritoryField {
  gridSize: number;
  /** 0 = wall/neutral, 1 = C9 control, -1 = OPP control, 2 = contested front */
  cells: Int8Array;
  c9Pct: number;
  oppPct: number;
  contestedPct: number;
  walkableCells: number;
}

/**
 * Computes real-time spatial Territory Control strictly inside walkable map corridors.
 * Influence decays with distance squared, gets a directional sightline forward bonus,
 * and incorporates active smokes/mollies/walls as temporary zone denial.
 */
export function computeTerritoryField(
  players: PlayerSample[],
  activeAbilities: ActiveAbilityState[],
  walkMask: WalkabilityMask | null,
  gridSize = 64
): TerritoryField {
  const cells = new Int8Array(gridSize * gridSize);
  const aliveC9 = players.filter((p) => p.alive && p.team === 'C9');
  const aliveOpp = players.filter((p) => p.alive && p.team === 'OPP');

  let walkableCount = 0;
  let c9Count = 0;
  let oppCount = 0;
  let contestedCount = 0;

  const inv = 1 / gridSize;

  for (let gy = 0; gy < gridSize; gy++) {
    const v = (gy + 0.5) * inv;
    for (let gx = 0; gx < gridSize; gx++) {
      const u = (gx + 0.5) * inv;
      if (walkMask && !isWalkableNorm(walkMask, u, v)) {
        continue;
      }
      walkableCount++;

      let c9Inf = 0;
      for (let i = 0; i < aliveC9.length; i++) {
        const p = aliveC9[i];
        const dx = u - p.x;
        const dy = v - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.14) continue;
        let w = 1 / (d2 + 0.0055);
        // Forward directional sightline ownership bonus
        if (d2 > 0.0004) {
          const dot = (dx * Math.cos(p.aimRad) + dy * Math.sin(p.aimRad)) / Math.sqrt(d2);
          if (dot > 0.35) w *= 1.32;
        }
        c9Inf += w;
      }

      let oppInf = 0;
      for (let i = 0; i < aliveOpp.length; i++) {
        const p = aliveOpp[i];
        const dx = u - p.x;
        const dy = v - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.14) continue;
        let w = 1 / (d2 + 0.0055);
        if (d2 > 0.0004) {
          const dot = (dx * Math.cos(p.aimRad) + dy * Math.sin(p.aimRad)) / Math.sqrt(d2);
          if (dot > 0.35) w *= 1.32;
        }
        oppInf += w;
      }

      // Active denial utility (molly/wall/recon/smoke) adds spatial control pressure
      for (let i = 0; i < activeAbilities.length; i++) {
        const ab = activeAbilities[i].event;
        const dx = u - ab.x;
        const dy = v - ab.y;
        const r = Math.max(0.04, ab.radius * 1.35);
        if (dx * dx + dy * dy <= r * r) {
          if (ab.team === 'C9') c9Inf += 28;
          else oppInf += 28;
        }
      }

      const maxInf = Math.max(c9Inf, oppInf);
      if (maxInf < 11) {
        cells[gy * gridSize + gx] = 0;
        continue;
      }

      const ratio = Math.min(c9Inf, oppInf) / maxInf;
      if (ratio >= 0.72 && Math.min(c9Inf, oppInf) >= 14) {
        cells[gy * gridSize + gx] = 2; // Contested frontline
        contestedCount++;
      } else if (c9Inf > oppInf) {
        cells[gy * gridSize + gx] = 1;
        c9Count++;
      } else {
        cells[gy * gridSize + gx] = -1;
        oppCount++;
      }
    }
  }

  const denom = Math.max(1, c9Count + oppCount + contestedCount);
  const c9Pct = Math.round((c9Count / denom) * 100);
  const oppPct = Math.round((oppCount / denom) * 100);
  const contestedPct = Math.max(0, 100 - c9Pct - oppPct);

  return {
    gridSize,
    cells,
    c9Pct,
    oppPct,
    contestedPct,
    walkableCells: walkableCount,
  };
}
