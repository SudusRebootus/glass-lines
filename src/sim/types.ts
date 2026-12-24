import type { DownloadPolicy, StreamPolicy } from '../data/balance';
import type { TicketCause } from '../data/dialogue';
import type { Card, CaseKind, Decision, Truth } from '../data/cases';
import type { Act, Plan, Rule } from '../data/people';
import type { Tech } from '../data/tech';
import type { RngState } from './rng';

export type LinkId = string; // a sector id, or 'backhaul' | 'core' | 'uplink'
export type Mode = 'week' | 'patch' | 'notice';
export type Level = 'info' | 'warn' | 'crit' | 'good' | 'ticket';
export type Status = 'normal' | 'congested' | 'degraded' | 'outage';

/** one access segment: everyone on it shares its capacity */
export interface Sector {
  id: string; name: string; area: string;
  tech: Tech; node: string;
  /** cached from its zones: homes, demand weight per class, homes weighted per event */
  homes: number; w: number[]; ev: Record<string, number>;
  /** the same weights inside the evening, when some people are limited; overnight extra; plan fees */
  wp: number[]; night: number; fees: number;
  streaming: StreamPolicy;
  downloads: DownloadPolicy;
  /** held downloads, megabits */
  backlog: number;
  noise: number[];
  goodwill: number;
  /** upgraded radio installed */
  upgraded: boolean;
  /** Dale's shaping stage while Auto is on */
  autoStage: number;
}
/** one paying home. Short names, because a save can hold thousands of them */
export interface Customer {
  i: number; n: string;
  /** zone and household kind, by index */
  z: number; k: number;
  /** size of their ordinary traffic; overnight and evening extra in Mbps */
  s: number; nx: number; ev: number;
  /** plan, joined, mood, and the mood below which they complain */
  p: number; t: number; m: number; pa: number;
  /** GB on each of the last seven days; GB this cycle */
  d: number[]; c: number;
  /** 0 fine, 1 complained, 2 reviewed, 3 asked to cancel */
  st: number;
  /** 0 none, 1 at peak, 2 all day */
  lim: number; capped: boolean;
  /** somebody has decided about their usage; friendly notices sent; when they leave */
  seen: boolean; asked: number; out: number;
  /** the cycle in which a cap, a charge or a rule last touched them */
  hit?: number; fined?: number; ruled?: number;
  /** formal warnings on file; offline until */
  strikes?: number; sus?: number;
  h: [number, string][];
}
/** one row of the address log. Ports are only there if somebody paid to write them down */
export interface Lease { who: number; n: string; from: number; to: number; ports: [number, number] | null }
export interface Case {
  id: number; kind: CaseKind;
  /** what really happened, and who was really behind it. Never shown before the result */
  truth: Truth; real: number;
  /** arrived, runs out, and the moment the notice describes */
  t: number; due: number; at: number;
  /** the sender's time zone, by index */
  tz: number;
  addr: string; port: number; from: string; mail: string;
  title: string; what: string; gb: number; moved: number; note: string;
  /** what gives a worthless notice away */
  tell: string;
  leases: Lease[]; shared: boolean;
  /** the customer the player has put on the case, 0 for nobody */
  sus: number;
  /** when each card's answer is ready, by card and person */
  cards: Record<string, number>;
  dec: Decision | 'ignored' | ''; decT: number; back: number; done: boolean;
  verdict: 'right' | 'fair' | 'wrong' | ''; result: string;
  effect?: { legal: number; mood: number; word: number; paper: boolean; again: boolean };
  gone?: string;
}
export interface Review { t: number; who: string; zone: number; stars: number; text: string }
export interface NetNode { id: string; name: string; at: string; dsl?: boolean }
/** a line from node a towards node b. Rings carry traffic only when a primary line is down */
export interface Link { id: string; a: string; b: string; kind: Tech | 'dish'; cap: number; path: string[]; ring: boolean; cut: boolean; by: string }
export interface Zone {
  homes: number; subs: number;
  /** segment serving it, or '' */
  seg: string;
  /** how the real interest differs from the forecast; a survey reveals it */
  luck: number;
  /** when the survey is done; 0 for none */
  survey: number;
  signal: number;
  contract: boolean;
}
export interface Project { uid: number; ring: boolean; zone: string; tech: Tech; from: string; path: string[]; start: number; end: number; cost: number }
export interface Repair { link: string; start: number; arrive: number; end: number; path: string[] }
export interface Loan { principal: number; payment: number; left: number }
export interface LinkFlow { id: LinkId; offered: number; cap: number; served: number; u: number; loss: number; ms: number }
export interface Flow {
  sectors: LinkFlow[];
  /** in the same order as Game.links; the first is the backhaul */
  links: LinkFlow[];
  backhaul: LinkFlow; core: LinkFlow; uplink: LinkFlow;
  /** per sector, end to end */
  ms: number[]; loss: number[];
  /** carried to the internet, by traffic class */
  carried: number[];
  headline: number; headLoss: number;
  /** per sector: indexes into links on its way to the office, null when cut off */
  via: (number[] | null)[];
  bottleneck: LinkId; status: Status;
}
export interface EventInst { def: string; start: number; end: number; shift: number; mag: number }
export interface Job { link: LinkId; start: number; end: number; /** seconds of darkness at the end */ dark: number }
export interface Ticket { t: number; sector: string; who: string; text: string; cause: TicketCause }
export interface OpenCall { uid: number; def: string; sector: string; t: number; expires: number }
export interface PromiseDue { def: string; sector: string; due: number; win: number; lose: number }
export interface LogEntry { n: number; t: number; level: Level; text: string }
export interface DayStat { burstMin: number; redMin: number; worst: number }

export interface Report {
  mode: Mode; cycle: number;
  subs: number; joined: number; coverage: number; builds: number; running: number; loans: number; owed: number; installs: number; left: number; overage: number; build: number; cuts: number; bankrupt: boolean; lost: Game['over']; legal: number; fines: number; cases: { right: number; fair: number; wrong: number };
  income: number; fixed: { name: string; amount: number }[];
  commit: number; p95: number; over: number; commitCost: number; overCost: number;
  profit: number; calls: number; equipment: number;
  burstMin: number; burstLeft: number; redMin: number; worst: number;
  goodwill: number; tickets: number; leftoverGb: number;
  days: DayStat[]; samples: number[];
  goals: { text: string; done: boolean }[];
  tips: string[];
}

/** The whole game: plain JSON, so it can be saved, exported and (one day) sent to a second player. */
export interface Game {
  v: number;
  mode: Mode; seed: number; rng: RngState;
  /** systems arrive one at a time over the first weeks */
  guided: boolean;
  t: number;
  phase: 'run' | 'report';
  cycle: number;
  cash: number; cycleCash: number;
  /** set when the game is lost */
  over: '' | 'bankrupt' | 'franchise';
  zones: Zone[]; nodes: NetNode[]; links: Link[];
  projects: Project[]; repair: Repair | null; loans: Loan[]; uid: number;
  /** this cycle so far */
  fees: number; running: number; installFees: number; joined: number; spentBuild: number; cuts: number; builds: number; installsToday: number;
  people: Customer[]; plans: Plan[]; rules: Rule[]; reviews: Review[];
  /** reputation from what people write, on top of how the service feels */
  word: number;
  /** reputation lost to prices and limits */
  sour: number;
  /** customers lost and overage billed this cycle; neighbors about to join, by zone; forecast fill at 20:00 by segment */
  left: number; overage: number; refer: number[]; busy: Record<string, number>;
  cases: Case[]; caseCount: number; caseWeek: { right: number; fair: number; wrong: number };
  /** people who will do it again, and when */
  again: { who: number; t: number; kind: CaseKind }[];
  /** legal exposure, 0 to 100 and a bit; which letter was sent; lawsuits so far; fines this cycle */
  legal: number; legalStep: number; suits: number; fines: number;
  /** better address logging, deep inspection, and whether the town knows about it */
  logging: boolean; inspect: boolean; inspectKnown: boolean;
  portUp: boolean; coreUp: boolean;
  sectors: Sector[];
  spare: { at: string; to: string | null; until: number };
  backhaulUpgraded: boolean;
  lease: { from: number; until: number } | null;
  commit: number; nextCommit: number; hold: boolean;
  samples: number[]; acc: { sum: number; n: number };
  /** today's chart: carried by class for each 5-minute sample */
  today: { day: number; carried: number[][]; worst: number };
  trend: number[];
  events: EventInst[];
  job: Job | null;
  calls: OpenCall[]; callSeen: Record<string, number>; lastCall: number; promises: PromiseDue[]; callUid: number;
  tickets: Ticket[]; ticketCount: number;
  spentCalls: number; spentEquipment: number;
  days: DayStat[];
  alarm: { level: number; up: number; down: number; serial: number };
  budgetWarned: number;
  auto: boolean;
  dale: { text: string; t: number; seen: Record<string, number> };
  log: LogEntry[]; logN: number;
  flow: Flow;
  report: Report | null;
}

export type Command =
  | { k: 'stream'; sector: string; v: StreamPolicy }
  | { k: 'downloads'; sector: string; v: DownloadPolicy }
  | { k: 'spare'; to: string }
  | { k: 'hold'; on: boolean }
  | { k: 'lease' }
  | { k: 'upgrade'; link: LinkId }
  | { k: 'commit'; v: number }
  | { k: 'call'; uid: number; choice: number }
  | { k: 'auto'; on: boolean }
  | { k: 'survey'; zone: string }
  | { k: 'build'; ring: boolean; zone: string; tech: Tech; from: string; path: string[]; loan: boolean }
  | { k: 'cust'; id: number; a: Act }
  | { k: 'plan'; v: Plan }
  | { k: 'drop'; id: number }
  | { k: 'rule'; v: Rule }
  | { k: 'unrule'; id: number }
  | { k: 'suspect'; id: number; who: number }
  | { k: 'card'; id: number; card: Exclude<Card, 'log'> }
  | { k: 'decide'; id: number; dec: Decision }
  | { k: 'tool'; tool: 'logging' | 'inspect'; on: boolean }
  | { k: 'next' };
