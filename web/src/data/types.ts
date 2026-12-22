/** Shapes of the files the pipeline writes (pipeline/headwind/bundle.py). */

/** What is on a team's tape, match by match, and what is normal. */
export interface Tally {
  hits: number;
  rounds: number;
  /** matches in which it happened at all, of how many */
  matches: number;
  of: number;
  normal: number;
}

/** Forecasts for a match a week, a month and three months after the team's latest one on file. */
type Ahead = [number, number, number];

interface TableCell {
  p: number;
  seconds: number;
  fights: number;
  /** rounds on file with one to five attackers together there at that time */
  crowd: number[];
}

export interface TableRow {
  zone: number;
  name: string;
  walk: number;
  cells: (TableCell | null)[];
}

interface SiteInfo {
  site: string;
  x: number;
  y: number;
  /** real walks on file that got here before the first fight */
  walks: number;
  /** when they usually arrive, in seconds */
  seconds: number;
  /** by second of arrival: the contact their ways add up to for one to five people, and how many walks that is */
  usual: { second: number; chance: number[]; walks: number }[];
}

export interface Station {
  /** the place it spans */
  name: string;
  line: [number, number, number, number];
  catches: number;
  /** median seconds between the wire going off and attackers on a site */
  lead: number | null;
  sites: Record<string, number>;
  /** real Trapwires strung within three metres */
  real: number;
}

export interface MapMeta {
  name: string;
  rounds: number;
  /** metres */
  width: number;
  height: number;
  tall: number;
  zones: string[];
  zoneAt: ([number, number] | null)[];
  sites: SiteInfo[];
  windows: number[];
  table: TableRow[];
  outline: { hole: boolean; points: [number, number][] }[];
  firstFight: number[];
  spawn: number[];
  stations: Station[];
  opacityScale: number;
  riskScale: [number, number];
  /** how one to five people together change the risk, for one and for ten half seconds (pipeline/headwind/contact.py) */
  company: { 1: [number, number][]; 10: [number, number][] };
  lineups: LineUps;
  /** what teams usually do with an agent here */
  usual: { dfn: UsualSetup[]; atk: UsualSetup[] };
}

/** All teams on this map: how often they bring each agent, and how much more often two go together than by chance. */
export interface LineUps {
  agents: string[];
  share: number[];
  pairs: number[][];
}

/** `trap` goes off, `eye` sees you, `stall` hurts or holds you. These three stay where they are put. The last three are never
 * planned for: ways to move, ultimates, and what players do for themselves. */
export type Kind = 'trap' | 'eye' | 'stall' | 'flash' | 'smoke' | 'wall' | 'recon' | 'strike' | 'move' | 'ult' | 'other';

export interface AgentPick extends Tally {
  agent: string;
  /** who played it last */
  player: string;
  /** the team that player has moved on to */
  now: string | null;
  ahead: Ahead;
}

/** A piece of utility in a place. */
export interface Placement {
  ability: string;
  label: string;
  agent: string;
  kind: Kind;
  /** where it stands or, if it is thrown or shot, where it comes from */
  zone: string;
  x: number;
  y: number;
  /** direction it is sent in */
  aim: [number, number] | null;
  /** places a wall runs across, the most important first */
  covers?: string[];
  /** rounds in which it was at this very spot */
  spot: number;
}

/** What other teams with the agent do. */
export interface UsualSetup extends Placement {
  /** share of their rounds */
  normal: number;
  rounds: number;
}

/** What this team repeats. */
export interface Setup extends Placement, Tally {
  player: string;
  /** the team that player has moved on to */
  now: string | null;
  /** chance per round if they bring the agent */
  given: Ahead;
  /** chance per round before the picks are known */
  ahead: Ahead;
  /** rounds on tape in which it was there */
  seen: number[];
}

export interface MatchInfo {
  date: string;
  event: string;
  patch: string | null;
  /** length of the map, first buy phase to last round */
  minutes: number;
  vs: string;
  /** name and agent, attackers first */
  players: [string, string][];
}

export interface RoundInfo {
  /** index into the matches */
  match: number;
  n: number;
  won: boolean;
  first: number | null;
  /** second, x, y */
  plant: [number, number, number] | null;
  /** player 0-9, half-second of death */
  deaths: [number, number][];
  /** ability, x, y, second, direction in degrees */
  gear: [string, number, number, number, number][];
}

/** What would have been said before their latest match here, and what they did. */
export interface Check {
  /** start of that match in milliseconds */
  start: number;
  rounds: number;
  agents: { agent: string; said: number; came: boolean }[];
  calls: (Tally & Pick<Placement, 'ability' | 'label' | 'agent' | 'kind' | 'zone'> & { said: number; came: number })[];
}

type Forecasted = Tally & { ahead: Ahead };

export interface OperatorReport extends Forecasted {
  holders: { name: string; rounds: number; now: string | null }[];
  posts: ({ zone: string } & Forecasted)[];
}

export interface Side {
  matches: MatchInfo[];
  rounds: RoundInfo[];
  setups: Setup[];
  check: Check | null;
}

interface DefenceReport extends Side {
  operator: OperatorReport | null;
}

export interface AttackReport extends Side {
  /** where somebody shows up in the first ten seconds, if that differs from normal */
  early: ({ zone: string } & Forecasted)[];
  sites: ({ site: string } & Forecasted)[];
  fast: Forecasted | null;
  arrive: [number, number, number] | null;
  arriveNormal: [number, number, number] | null;
}

export interface TeamMeta {
  team: string;
  name: string;
  map: string;
  /** start of their latest match on any map in milliseconds, and how many days before it they last played here */
  latest: number;
  age: number;
  agents: AgentPick[];
  dfn?: DefenceReport;
  atk?: AttackReport;
}

export interface TeamEntry {
  id: string;
  name: string;
  last: string;
  /** how many of the five in that match have been seen with another team since */
  moved: number;
  event: string;
  series: number;
  maps: Record<string, { dfn: number; atk: number }>;
}

/** `stays`: it stands where it was put. Of everything else the feed only says where the player was. */
export type Ability = [id: string, agent: string, label: string, kind: Kind, stays: boolean];

export interface Index {
  maps: { id: string; rounds: number }[];
  teams: TeamEntry[];
  us: Record<string, string>;
  /** every ability in the data. Casts name them by their place in this list. */
  abilities: Ability[];
  /** true for the made-up league that ships with the code */
  practice: boolean;
}

export interface Said {
  said: number;
  happened: number;
  n: number;
}

export interface Survival {
  survives: number;
  low: number;
  high: number;
  sheet: number;
  next: number;
  normal: number;
  claims: number;
}

/** How far off a number is in one match, on average. */
export interface Miss {
  forecast: number;
  /** the plain tape */
  sheet: number;
  /** the tape with a fifth off everything */
  rule: number;
  /** what would be left if all chances were exactly right, because a match is short and agents stay at home */
  luck: number;
}

export interface HabitRecord {
  n: number;
  matches: number;
  strength: number;
  halfLife: number;
  logLik: { sheet: number; normal: number; forecast: number };
  sheet: Said[];
  forecast: Said[];
  miss: Miss;
  survival: Survival | null;
}

/** What is left of a setup when the same player has the agent again, when somebody else does, and when a player takes the
 * agent to a new team. */
export interface ByHand {
  same: Survival | null;
  other: Survival | null;
  moved: Survival | null;
}

/** The number the app leads with, before any pick is known. */
export type Product = Pick<HabitRecord, 'n' | 'matches' | 'logLik' | 'sheet' | 'forecast' | 'miss'> & {
  habits: number;
  /** how old the tape was in days, at the median, and in which share of cases they brought the agent */
  age: number;
  came: number;
};

export interface RouteRecord {
  site: string;
  walks: number;
  usual: number;
  promised: number;
  kept: number;
  /** the calmest walk on the earlier tape, in later matches */
  copied: number | null;
  /** the same for five together */
  five: { usual: number; promised: number; kept: number };
}

/** Something counted against what was expected, with the 95% range of the ratio. */
interface Ratio {
  said: number;
  happened: number;
  range: [number, number];
}

export interface FirstKills {
  /** shot: the Operator itself opened the round. fell: its holder was the first to die */
  with: { rounds: number; first: number; won: number; shot: number; fell: number };
  without: { rounds: number; first: number; won: number };
  first: { more: number; low: number; high: number };
  won: { more: number; low: number; high: number };
}

export interface TrackRecord {
  data: { lastMatch: string; series: number; maps: number; rounds: number; positions: number; casts: number; hits: number };
  sight: Record<string, { fights: number; open: number; quietOpen: number; floorOnly: number; auc: number }>;
  contact: {
    maps: Record<
      string,
      { rounds: number; matches: number; skill: number; auc: number; aucPlace: number; aucKills: number; aucClock: number }
    >;
    /** how far off the forecast for rough places is on the map where it fits least, as a share of itself */
    worstMap: number;
    reliability: Said[];
    company: (Said & { size: number; low: number; high: number })[];
    duels: { from: number; to: number; n: number; won: number }[];
  };
  routes: Record<string, RouteRecord[]>;
  passersBy: { expected: number; found: number; low: number; high: number };
  /** what an Operator does to the start of a round when both teams can buy everything, over all teams, and how much of one
   * team's share of first kills is left in its next match */
  firstKill: Record<'dfn' | 'atk', FirstKills> & { left: Survival | null };
  wires: {
    lines: number;
    best: number;
    real: number;
    strung: number;
    gap: number;
    worstGap: number;
    r: number;
    teams: number;
    missOwn: number;
    missNormal: number;
    missForecast: number;
    missPerfect: number;
  };
  habits: Record<'operator' | 'post' | 'early' | 'site' | 'tempo', HabitRecord> &
    Record<'setup' | 'opening', HabitRecord & { byHand: ByHand }> & {
      agent: HabitRecord & {
        /** log loss with k agents known: the forecast from before, counting places only, and Headwind */
        update: { locked: { k: number; n: number; plain: number; seats: number; updated: number }[]; reliability: Said[] };
      };
      any: HabitRecord & {
        byAbility: Record<string, Survival>;
        byAge: (Survival & { from: number; to: number })[];
        product: Product;
        attack: Product;
      };
    };
  summary: {
    sight: { hits: number; open: number; floorOnly: number };
    contact: { rounds: number; matches: number; auc: number; aucPlace: number; aucKills: number; aucClock: number };
    routes: { sites: number; usual: number; promised: number; kept: number; copied: number } & Pick<RouteRecord, 'five'>;
  };
  otherLeague?: {
    matches: number;
    contact: Ratio;
    routes: Ratio;
    /** `more`: how much more often setups came than was said, and in how many classes of the forecast they did */
    setups: Product & { more: number; low: number; classes: number };
    /** the international events among them */
    masters: Product;
  };
  /** first fights behind doors that everybody hears: expected by the storm map and counted, in player half-seconds */
  doors?: Record<string, Ratio & { rounds: number }>;
}
