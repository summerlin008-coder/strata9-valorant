export type TeamId = 'C9' | 'OPP';

export type MapId = 'ascent' | 'haven';

export type EconomyType = 'pistol' | 'eco' | 'force' | 'full';

export type AgentRole = 'Duelist' | 'Initiator' | 'Controller' | 'Sentinel';

export type AbilityType = 'smoke' | 'flash' | 'recon' | 'molly' | 'wall';

export interface PlayerSample {
  id: string;
  name: string;
  team: TeamId;
  agent: string;
  role: AgentRole;
  /** Normalized map X coordinate in [0, 1] */
  x: number;
  /** Normalized map Y coordinate in [0, 1] */
  y: number;
  /** Facing angle in radians, [-PI, PI] */
  aimRad: number;
  hp: number;
  alive: boolean;
  weapon: string;
  hasSpike: boolean;
}

export interface TelemetryTick {
  /** Timestamp in seconds from round start */
  t: number;
  players: PlayerSample[];
}

export interface AbilityEvent {
  id: string;
  /** Cast timestamp in seconds from round start */
  t: number;
  /** Active duration in seconds */
  duration: number;
  team: TeamId;
  agent: string;
  playerName: string;
  type: AbilityType;
  /** Normalized map X coordinate in [0, 1] */
  x: number;
  /** Normalized map Y coordinate in [0, 1] */
  y: number;
  /** Normalized radius in [0, 1] map space */
  radius: number;
  /** Optional end point for linear abilities like walls */
  endX?: number;
  endY?: number;
  /** Tactical callout zone name (e.g., "A-Main", "Mid Courtyard") */
  zone: string;
}

export interface KillEvent {
  t: number;
  killer: string;
  killerTeam: TeamId;
  victim: string;
  victimTeam: TeamId;
  weapon: string;
  kx: number;
  ky: number;
  vx: number;
  vy: number;
  headshot: boolean;
  firstBlood: boolean;
}

export interface SpikeEvent {
  type: 'planted' | 'defused' | 'detonated';
  t: number;
  site: 'A' | 'B' | 'C';
  x: number;
  y: number;
  playerName: string;
}

export type TacticalPhaseCode = 'DEFAULT' | 'CONTROL' | 'EXECUTE' | 'POST_PLANT' | 'RETAKE';

export interface TacticalPhase {
  startSec: number;
  endSec: number;
  code: TacticalPhaseCode;
  labelEn: string;
  labelZh: string;
}

export interface RoundData {
  roundNumber: number;
  durationSec: number;
  c9Side: 'ATK' | 'DEF';
  winner: TeamId;
  winReason: 'elimination' | 'spike-detonated' | 'spike-defused' | 'time';
  c9ScoreAfter: number;
  oppScoreAfter: number;
  c9Economy: EconomyType;
  oppEconomy: EconomyType;
  c9LoadoutValue: number;
  oppLoadoutValue: number;
  ticks: TelemetryTick[];
  abilities: AbilityEvent[];
  kills: KillEvent[];
  spikeEvents: SpikeEvent[];
  targetSite?: 'A' | 'B' | 'C';
  phases?: TacticalPhase[];
  playbookTagEn?: string;
  playbookTagZh?: string;
}

export interface MatchSeries {
  id: string;
  title: string;
  map: MapId;
  c9TeamName: string;
  oppTeamName: string;
  tournament: string;
  date: string;
  rounds: RoundData[];
}

export interface ParseGridResult {
  series: MatchSeries;
  warnings: string[];
  parsedLines: number;
  skippedLines: number;
}

export interface ActiveAbilityState {
  event: AbilityEvent;
  /** Elapsed time since cast in seconds */
  elapsed: number;
  /** Remaining time in seconds */
  remaining: number;
  /** Normalized progress in [0, 1] */
  progress: number;
}
