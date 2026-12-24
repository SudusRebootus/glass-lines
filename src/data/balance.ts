// Every tunable number in the simulation. Change these, then run `npm run balance`.

// ---- time ------------------------------------------------------------------
export const STEP_S = 10;                    // fixed timestep, game seconds
export const GAME_S_PER_REAL_S = 240;        // 1x speed: 4 game minutes a second
export const SAMPLE_S = 300;                 // billing meter reads every 5 game minutes
export const DAY_S = 86400;
export const CYCLE_S = 7 * DAY_S;
export const SAMPLES_PER_DAY = DAY_S / SAMPLE_S;
export const SAMPLES_PER_CYCLE = CYCLE_S / SAMPLE_S;

// ---- latency ---------------------------------------------------------------
export const BASE_MS = 14;
export const QUEUE_MS = 2;                   // 2 x u / (1 - u)
export const U_CAP = 0.98;
export const WORST_SHARE = 0.05;             // the headline is what the worst-off 5% see
export const GREEN_MS = 40;
export const AMBER_MS = 80;
export const LOSS_WARN = 0.001;
export const LOSS_CRIT = 0.01;

// ---- traffic ---------------------------------------------------------------
export const CLASSES = ['streaming', 'gaming', 'downloads', 'work', 'other'] as const;
export type TrafficClass = (typeof CLASSES)[number];

/** Mbps one average home asks for at that class's own peak */
export const PER_HOME: Record<TrafficClass, number> = { streaming: 1.95, gaming: 0.16, downloads: 0.5, work: 0.14, other: 0.3 };

/** share of the class peak, hour by hour from 00:00 */
export const CURVES: Record<TrafficClass, number[]> = {
  streaming: [.30, .15, .08, .05, .04, .05, .09, .15, .18, .18, .19, .21, .25, .25, .26, .32, .42, .55, .74, .92, 1, .96, .82, .55],
  gaming:    [.35, .20, .10, .06, .04, .04, .06, .10, .12, .14, .18, .22, .28, .30, .36, .55, .72, .80, .88, .96, 1, .98, .84, .58],
  downloads: [.55, .50, .45, .40, .34, .28, .25, .28, .32, .34, .36, .38, .40, .42, .46, .56, .68, .78, .88, .96, 1, .98, .88, .70],
  work:      [.05, .04, .04, .04, .05, .08, .20, .50, .85, 1, .98, .92, .80, .95, .98, .90, .65, .40, .30, .28, .25, .20, .14, .08],
  other:     [.28, .18, .12, .10, .10, .14, .30, .48, .55, .58, .60, .64, .70, .66, .64, .70, .78, .86, .92, .98, 1, .94, .76, .48],
};
/** Monday first */
export const DAY_MUL = [0.97, 0.98, 0.98, 1.0, 1.02, 1.06, 1.05];
/** extra daytime use when nobody is at work (Sat, Sun), 08:00 to 17:00 */
export const WEEKEND_DAY_MUL = 1.45;

/** traffic wanders around its curve: strength and memory of the wander per class */
export const NOISE_SIGMA: Record<TrafficClass, number> = { streaming: 0.035, gaming: 0.06, downloads: 0.1, work: 0.06, other: 0.05 };
export const NOISE_MEMORY_S = 900;

// ---- shaping ---------------------------------------------------------------
export const STREAM_PASS = { full: 1, hd: 0.74, sd: 0.46 } as const;
export const DOWNLOAD_PASS = { open: 1, slow: 0.35, hold: 0.04 } as const;
export type StreamPolicy = keyof typeof STREAM_PASS;
export type DownloadPolicy = keyof typeof DOWNLOAD_PASS;
/** held downloads come back: the queue tries to empty itself over this long */
export const BACKLOG_DRAIN_S = 75 * 60;
export const BACKLOG_MAX_MBPS_PER_HOME = 2.6;

// ---- the network on day one ------------------------------------------------
export interface SectorDef { id: string; name: string; area: string; homes: number; mul: Record<TrafficClass, number> }
export const SECTORS: SectorDef[] = [
  { id: 'north', name: 'North', area: 'Orchard Hill', homes: 58, mul: { streaming: 1.0, gaming: 0.5, downloads: 0.6, work: 1.0, other: 1.0 } },
  { id: 'east', name: 'East', area: 'Fairlane Park', homes: 66, mul: { streaming: 1.02, gaming: 1.7, downloads: 1.5, work: 0.6, other: 1.1 } },
  { id: 'south', name: 'South', area: 'Downtown', homes: 56, mul: { streaming: 0.95, gaming: 0.8, downloads: 0.9, work: 2.2, other: 1.2 } },
];
export const SECTOR_CAP = 230;
export const SECTOR_CAP_NEW = 400;
export const SPARE_CAP = 80;                 // the one extra radio channel
export const SPARE_MOVE_S = 25 * 60;
export const SPARE_START = 'north';
export const BACKHAUL_CAP = 640;
export const BACKHAUL_CAP_NEW = 1200;
export const CORE_CAP = 2000;
export const PORT_CAP = 1000;
export const COMMIT_START = 500;
export const COMMIT_MIN = 300;
export const COMMIT_STEP = 50;
export const BURST_SHARE = 0.05;

// ---- money (per 7-day cycle, at familiar monthly amounts) --------------------
export const START_CASH = 150000;
export const PLAN_PRICE = 60;
export const COMMIT_PRICE = 5;               // per Mbps
export const OVER_PRICE = 14;                // per Mbps above the commit
export const FIXED_COSTS: { id: string; name: string; amount: number }[] = [
  { id: 'rent', name: 'Tower rent and power', amount: 1200 },
  { id: 'staff', name: 'Dale and one field tech', amount: 4300 },
  { id: 'loan', name: 'Co-op loan payment', amount: 1500 },
];

// ---- things to buy ---------------------------------------------------------
export const LEASE = { cap: 250, cost: 420, leadS: 30 * 60, lengthS: 6 * 3600 };
export const RADIO_JOB = { cost: 9000, seconds: 9 * 3600, darkS: 10 * 60 };
export const BACKHAUL_JOB = { cost: 26000, seconds: 30 * 3600, darkS: 5 * 60 };

// ---- goodwill, 0 to 100 (all rates are points per game minute) -------------------
export const GOODWILL_START = 70;
export const GOODWILL_REST = 80;             // where a well-served town settles
export const GOODWILL_RECOVER = 0.011;
export const PAIN_LATENCY = 0.055;           // per 40 ms over green
export const PAIN_LATENCY_MAX = 0.13;
export const PAIN_LOSS = 2.4;                // per unit of loss: 5% loss = 0.12
export const PAIN_LOSS_MAX = 0.16;
export const PAIN_DARK = 0.2;
export const PAIN_STREAM: Record<StreamPolicy, number> = { full: 0, hd: 0.014, sd: 0.075 };
export const PAIN_DOWNLOAD: Record<DownloadPolicy, number> = { open: 0, slow: 0.004, hold: 0.013 };
export const PAIN_BACKLOG = 0.014;          // per GB waiting per home
export const PAIN_BACKLOG_MAX = 0.08;
export const TICKETS_PER_PAIN = 0.55;
export const TICKET_LIFE_S = 5 * 3600;

// ---- calls that need a decision --------------------------------------------
export const CALL_LIFE_S = 80 * 60;
export const CALL_GAP_S = 50 * 60;

// ---- stars -----------------------------------------------------------------
export const WEEK_GOALS = { redMin: 60, goodwill: 66, cashDrop: 10000 };
export const PATCH_GOALS = { redMin: 15, goodwill: 60 };
export const PATCH_BURST_LEFT_MIN = 90;
export const PATCH_LEFTOVER_PER_GB = 0.012;  // goodwill lost per GB still waiting at the end
