import type { DownloadPolicy, StreamPolicy } from '../data/balance';
import type { TicketCause } from '../data/dialogue';
import type { RngState } from './rng';

export type LinkId = string; // a sector id, or 'backhaul' | 'core' | 'uplink'
export type Mode = 'week' | 'patch';
export type Level = 'info' | 'warn' | 'crit' | 'good' | 'ticket';
export type Status = 'normal' | 'congested' | 'degraded' | 'outage';

export interface Sector {
  id: string;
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
export interface LinkFlow { id: LinkId; offered: number; cap: number; served: number; u: number; loss: number; ms: number }
export interface Flow {
  sectors: LinkFlow[];
  backhaul: LinkFlow; core: LinkFlow; uplink: LinkFlow;
  /** per sector, end to end */
  ms: number[]; loss: number[];
  /** carried to the internet, by traffic class */
  carried: number[];
  headline: number; headLoss: number;
  bottleneck: LinkId; status: Status;
}
export interface EventInst { def: string; start: number; end: number; shift: number; mag: number }
export interface Job { link: LinkId; start: number; end: number }
export interface Ticket { t: number; sector: string; who: string; text: string; cause: TicketCause }
export interface OpenCall { uid: number; def: string; sector: string; t: number; expires: number }
export interface PromiseDue { def: string; sector: string; due: number; win: number; lose: number }
export interface LogEntry { n: number; t: number; level: Level; text: string }
export interface DayStat { burstMin: number; redMin: number; worst: number }

export interface Report {
  mode: Mode; cycle: number;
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
  t: number;
  phase: 'run' | 'report';
  cycle: number;
  cash: number; cycleCash: number;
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
  | { k: 'next' };
