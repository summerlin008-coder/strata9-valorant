export type TeamId = 'C9' | 'OPP';

export type MapId =
  | 'ascent'
  | 'haven'
  | 'pearl'
  | 'lotus'
  | 'icebox'
  | 'sunset'
  | 'bind'
  | 'split'
  | 'abyss'
  | 'corrode'
  | 'fracture'
  | 'breeze';

export type EconomyType = 'pistol' | 'eco' | 'force' | 'full';

export type AgentRole = 'Duelist' | 'Initiator' | 'Controller' | 'Sentinel';

export type AbilityType = 'smoke' | 'flash' | 'recon' | 'molly' | 'wall';

/** Category 1 official priority taxonomy for Utility Placement analysis */
export type AbilityCategory =
  | 'placeable'
  | 'recon'
  | 'smoke'
  | 'stall'
  | 'flash'
  | 'movement'
  | 'ultimate';

export type SupplementQuality =
  | 'ok'
  | 'gap_exceeded'
  | 'missing_after'
  | 'missing_before'
  | 'missing_both'
  | 'grid_only';

export type StaminaMode = 'still' | 'walk' | 'run' | 'knife';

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
  /** Real Riot Unreal Units (100 UU = 1 meter) when parsed from GRID */
  worldX?: number;
  worldY?: number;
  /** Computed instantaneous speed in meters/sec */
  speedMps?: number;
  /** Movement noise / speed tier */
  staminaMode?: StaminaMode;
  money?: number;
  loadoutValue?: number;
  netWorth?: number;
  hasOperator?: boolean;
  hasOdin?: boolean;
  ultReady?: boolean;
  abilityCharges?: number;
}

export interface TelemetryTick {
  /** Timestamp in seconds from round barrier drop (round-ended-freezetime = 0.0) */
  t: number;
  players: PlayerSample[];
}

export interface AbilityEvent {
  id: string;
  /** Cast timestamp in seconds from round barrier drop */
  t: number;
  /** Active duration in seconds */
  duration: number;
  team: TeamId;
  agent: string;
  playerName: string;
  type: AbilityType;
  /** Normalized map X coordinate (inferred landing or cast) in [0, 1] */
  x: number;
  /** Normalized map Y coordinate (inferred landing or cast) in [0, 1] */
  y: number;
  /** Normalized radius in [0, 1] map space */
  radius: number;
  /** Optional end point for linear abilities like walls */
  endX?: number;
  endY?: number;
  /** Tactical callout zone name (e.g., "A-Main", "Mid Courtyard") */
  zone: string;
  /** Raw GRID ability identifier (e.g., "shear", "dark-cover", "recon-bolt") */
  abilityId?: string;
  /** Display name for the ability */
  abilityName?: string;
  slot?: 'ABILITY_1' | 'ABILITY_2' | 'GRENADE' | 'ULTIMATE';
  category?: AbilityCategory;
  /** Exact caster position in normalized [0, 1] from GRID Ability Supplement */
  castX?: number;
  castY?: number;
  /** 3D unit aim direction vector from GRID Ability Supplement */
  viewX?: number;
  viewY?: number;
  viewZ?: number;
  /** Caster movement speed in cm/s at cast moment */
  velocityCmS?: number;
  supplementQuality?: SupplementQuality;
  inferredLanding?: boolean;
  preRoundSetup?: boolean;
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
  distanceMeters?: number;
}

export interface SpikeEvent {
  type: 'planted' | 'defused' | 'detonated';
  t: number;
  site: 'A' | 'B' | 'C';
  x: number;
  y: number;
  playerName: string;
}

export interface OrbCaptureEvent {
  t: number;
  team: TeamId;
  playerName: string;
  x: number;
  y: number;
  zone: string;
}

export interface DefuseAttemptEvent {
  t: number;
  type: 'begin' | 'stop' | 'half' | 'complete';
  playerName: string;
  team: TeamId;
}

export interface DamageEvent {
  t: number;
  attacker: string;
  attackerTeam: TeamId;
  victim: string;
  victimTeam: TeamId;
  damage: number;
  weapon: string;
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
  orbCaptures?: OrbCaptureEvent[];
  defuseAttempts?: DefuseAttemptEvent[];
  damageEvents?: DamageEvent[];
  targetSite?: 'A' | 'B' | 'C';
  phases?: TacticalPhase[];
  playbookTagEn?: string;
  playbookTagZh?: string;
  sampleRateHz?: number;
  dataSource?: 'grid-real' | 'demo-preview';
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
  seriesId?: string;
  gameNumber?: number;
  patch?: string;
  stage?: string;
  dataSource?: 'grid-real' | 'demo-preview';
  hasAbilitySupplement?: boolean;
  sampleRateHz?: number;
}

export interface GridCatalogItem {
  seriesId: string;
  gameNumber: number;
  map: MapId;
  event: string;
  stage: string;
  date: string;
  patch: string;
  team1Name: string;
  team1Score: number;
  team2Name: string;
  team2Score: number;
  hasAbilitySupplement: boolean;
  isCloud9: boolean;
  isGameChangers: boolean;
  sampleRateHz: number;
}

export interface GridCatalogResponse {
  available: boolean;
  totalCatalogSeries: number;
  localMatches: GridCatalogItem[];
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

export type CoachBookmarkTag =
  | 'over-rotation'
  | 'crossfire'
  | 'lurk-value'
  | 'op-punish'
  | 'spacing'
  | 'post-plant';

export interface CoachBookmark {
  id: string;
  roundNumber: number;
  timeSec: number;
  tag: CoachBookmarkTag;
  note: string;
  scoreLabel: string;
  wpPct: number;
  snapshotDataUrl?: string;
}
