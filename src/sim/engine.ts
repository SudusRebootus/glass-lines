// The simulation. No DOM, no clock, no Math.random: the same seed and the same commands at
// the same game times always give the same game, whatever speed it is played at.
import * as B from '../data/balance';
import { CALLS } from '../data/calls';
import { DALE, INITIALS, LAST_NAMES, TICKETS, type TicketCause } from '../data/dialogue';
import { EVENTS } from '../data/events';
import { autopilot } from './autopilot';
import { burstLeftMin, burstUsed, freeSamples, uplinkBill } from './billing';
import { overflow, pathMs, queueMs, worstOff } from './latency';
import { buildReport } from './report';
import { gauss, next, pick, range } from './rng';
import { demand, eventDef, eventStrength, forecastSector, forecastTotal, weatherFactor } from './traffic';
import type { Command, EventInst, Flow, Game, Level, LinkFlow, LinkId, Mode, Status } from './types';

export const SAVE_VERSION = 1;
const H = 3600;
const C_STREAM = B.CLASSES.indexOf('streaming');
const C_DOWN = B.CLASSES.indexOf('downloads');
const CLASS_N = B.CLASSES.length;
const NOISE_KEEP = Math.exp(-B.STEP_S / B.NOISE_MEMORY_S);
const NOISE_KICK = Math.sqrt(1 - NOISE_KEEP * NOISE_KEEP);

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const dayOf = (t: number) => Math.floor(t / B.DAY_S) % 7;
export const fmtTime = (t: number) => {
  const m = Math.floor((t % B.DAY_S) / 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
export const sectorIndex = (id: string) => B.SECTORS.findIndex((s) => s.id === id);
export const linkName = (id: LinkId) => B.SECTORS.find((s) => s.id === id)?.name ?? { backhaul: 'Backhaul', core: 'Core', uplink: 'Uplink' }[id] ?? id;
export const homes = B.SECTORS.reduce((a, s) => a + s.homes, 0);
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

// ---------------------------------------------------------------------------
// new game
// ---------------------------------------------------------------------------
export function newGame(mode: Mode, seed: number): Game {
  const g: Game = {
    v: SAVE_VERSION, mode, seed, rng: { a: seed | 0 }, t: 0, phase: 'run', cycle: 1,
    cash: B.START_CASH, cycleCash: B.START_CASH,
    sectors: B.SECTORS.map((s) => ({
      id: s.id, streaming: 'full', downloads: 'open', backlog: 0, noise: B.CLASSES.map(() => 0),
      goodwill: B.GOODWILL_START, upgraded: false, autoStage: 0,
    })),
    spare: { at: B.SPARE_START, to: null, until: 0 },
    backhaulUpgraded: false, lease: null,
    commit: B.COMMIT_START, nextCommit: B.COMMIT_START, hold: false,
    samples: [], acc: { sum: 0, n: 0 },
    today: { day: 0, carried: B.CLASSES.map(() => []), worst: 0 }, trend: [],
    events: [], job: null,
    calls: [], callSeen: {}, lastCall: 0, promises: [], callUid: 0,
    tickets: [], ticketCount: 0, spentCalls: 0, spentEquipment: 0,
    days: [newDay()],
    alarm: { level: 0, up: 0, down: 0, serial: 0 }, budgetWarned: 0,
    auto: false, dale: { text: '', t: 0, seen: {} }, log: [], logN: 0,
    flow: null as unknown as Flow, report: null,
  };
  dealEvents(g);
  if (mode === 'patch') {
    // the day before was somebody else's shift, and it left 90 minutes of burst in the budget
    const spent = freeSamples() - B.PATCH_BURST_LEFT_MIN / 5;
    g.t = B.DAY_S;
    g.samples = Array.from({ length: B.SAMPLES_PER_DAY }, (_, i) => (i >= B.SAMPLES_PER_DAY - spent ? g.commit + 90 : 260));
    g.today.day = 1;
    g.days = [{ burstMin: spent * 5, redMin: 0, worst: 0 }, newDay()];
  }
  g.flow = computeFlow(g, 0);
  run(g, (16 * H) / B.STEP_S); // the day so far, so the charts are not empty
  for (const s of g.sectors) s.goodwill = B.GOODWILL_START;
  g.log = []; g.logN = 0; g.tickets = []; g.ticketCount = 0; g.calls = []; g.promises = []; g.lastCall = g.t; g.callSeen = {};
  g.dale = { text: DALE.welcome, t: g.t, seen: {} };
  log(g, 'info', 'You have the board.');
  announce(g);
  return g;
}
const newDay = () => ({ burstMin: 0, redMin: 0, worst: 0 });

function dealEvents(g: Game) {
  const base = (g.cycle - 1) * B.CYCLE_S;
  const defs = g.mode === 'patch' ? EVENTS.filter((e) => e.id === 'patch') : EVENTS;
  const free = [0, 1, 2, 3, 4, 5, 6];
  g.events = defs.map((d): EventInst => {
    const day = g.cycle === 1 ? d.firstDay : free.splice(Math.floor(next(g.rng) * free.length), 1)[0];
    const start = base + day * B.DAY_S + d.startH * H;
    return { def: d.id, start, end: start + d.hours * H, shift: range(g.rng, -15, 20) * 60, mag: range(g.rng, 0.9, 1.14) };
  }).sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------------------
// flow: customers -> sector -> backhaul -> core -> uplink
// ---------------------------------------------------------------------------
export function sectorCap(g: Game, s: number): number {
  const sec = g.sectors[s];
  if (isDark(g, sec.id) || isDark(g, 'backhaul')) return 0;
  return (sec.upgraded ? B.SECTOR_CAP_NEW : B.SECTOR_CAP) + (g.spare.at === sec.id && !g.spare.to ? B.SPARE_CAP : 0);
}
const isDark = (g: Game, id: LinkId) =>
  !!g.job && g.job.link === id && g.t >= g.job.end - (id === 'backhaul' ? B.BACKHAUL_JOB : B.RADIO_JOB).darkS;
export const leaseLive = (g: Game) => !!g.lease && g.t >= g.lease.from && g.t < g.lease.until;
export function backhaulCap(g: Game, t = g.t, real = true): number {
  const lease = g.lease && t >= g.lease.from && t < g.lease.until ? B.LEASE.cap : 0;
  return (g.backhaulUpgraded ? B.BACKHAUL_CAP_NEW : B.BACKHAUL_CAP) * weatherFactor(g, t, real) + lease;
}
export const uplinkCap = (g: Game) => (g.hold ? g.commit : B.PORT_CAP);

function link(id: LinkId, offered: number, cap: number): LinkFlow {
  const loss = overflow(offered, cap);
  const u = cap > 0 ? offered / cap : offered > 0 ? 9 : 0;
  return { id, offered, cap, served: offered * (1 - loss), u, loss, ms: queueMs(u) };
}

/** push dt seconds of traffic through every stage; held or dropped downloads go back in the queue */
function computeFlow(g: Game, dt: number): Flow {
  const n = g.sectors.length;
  const asks: number[][] = [], raw: number[] = [];
  const sectors: LinkFlow[] = [];
  for (let s = 0; s < n; s++) {
    const sec = g.sectors[s];
    const ask: number[] = [];
    for (let c = 0; c < CLASS_N; c++) ask.push(demand(g, s, c, g.t, true));
    ask[C_STREAM] *= B.STREAM_PASS[sec.streaming];
    raw[s] = ask[C_DOWN];
    const back = Math.min(sec.backlog / B.BACKLOG_DRAIN_S, B.SECTORS[s].homes * B.BACKLOG_MAX_MBPS_PER_HOME);
    ask[C_DOWN] = (ask[C_DOWN] + back) * B.DOWNLOAD_PASS[sec.downloads];
    asks.push(ask);
    sectors.push(link(sec.id, ask.reduce((a, b) => a + b, 0), sectorCap(g, s)));
  }
  const sum = sectors.reduce((a, l) => a + l.served, 0);
  const backhaul = link('backhaul', sum, backhaulCap(g));
  const core = link('core', backhaul.served, B.CORE_CAP);
  const uplink = link('uplink', core.served, uplinkCap(g));
  const shared = (1 - backhaul.loss) * (1 - core.loss) * (1 - uplink.loss);

  const ms: number[] = [], loss: number[] = [];
  const carried = new Array<number>(CLASS_N).fill(0);
  let dark = 0;
  for (let s = 0; s < n; s++) {
    const pass = (1 - sectors[s].loss) * shared;
    loss.push(1 - pass);
    if (sectors[s].cap <= 0) dark += B.SECTORS[s].homes;
    ms.push(pathMs([sectors[s].u, backhaul.u, core.u, uplink.u]));
    for (let c = 0; c < CLASS_N; c++) carried[c] += asks[s][c] * pass;
    g.sectors[s].backlog = Math.max(0, g.sectors[s].backlog + (raw[s] - asks[s][C_DOWN] * pass) * dt);
  }
  const groups = (v: number[], all: boolean) => v.map((x, s) => ({ v: x, n: all || sectors[s].cap > 0 ? B.SECTORS[s].homes : 0 }));
  const headline = worstOff(groups(ms, false), B.WORST_SHARE);
  const headLoss = worstOff(groups(loss, true), B.WORST_SHARE);
  const links = [...sectors, backhaul, core, uplink];
  const bottleneck = links.reduce((a, l) => (l.u > a.u ? l : a)).id;
  const status: Status = dark > homes / 2 ? 'outage'
    : headline > B.AMBER_MS || headLoss > B.LOSS_CRIT ? 'degraded'
      : headline > B.GREEN_MS || headLoss > B.LOSS_WARN ? 'congested' : 'normal';
  return { sectors, backhaul, core, uplink, ms, loss, carried, headline, headLoss, bottleneck, status };
}
export const linkOf = (f: Flow, id: LinkId): LinkFlow =>
  id === 'backhaul' ? f.backhaul : id === 'core' ? f.core : id === 'uplink' ? f.uplink : f.sectors[sectorIndex(id)];

// ---------------------------------------------------------------------------
// stepping
// ---------------------------------------------------------------------------
/** advance n fixed steps (stops early at the end of a cycle). Returns steps actually taken */
export function run(g: Game, n: number): number {
  let i = 0;
  for (; i < n && g.phase === 'run'; i++) step(g);
  return i;
}

function step(g: Game) {
  g.t += B.STEP_S;
  for (const s of g.sectors) {
    for (let c = 0; c < CLASS_N; c++) s.noise[c] = s.noise[c] * NOISE_KEEP + gauss(g.rng) * NOISE_KICK * B.NOISE_SIGMA[B.CLASSES[c]];
  }
  works(g);
  g.flow = computeFlow(g, B.STEP_S);
  g.acc.sum += g.flow.uplink.served; g.acc.n++;
  g.today.worst = Math.max(g.today.worst, g.flow.headline);
  if (g.t % 30 === 0) { g.trend.push(Math.round(g.flow.headline * 10) / 10); if (g.trend.length > 121) g.trend.shift(); }
  if (g.t % 60 === 0) minute(g);
  if (g.t % B.SAMPLE_S === 0) sample(g);
}

/** crews, channel moves and leased lines */
function works(g: Game) {
  if (g.spare.to && g.t >= g.spare.until) {
    g.spare.at = g.spare.to; g.spare.to = null;
    log(g, 'good', `Spare channel is live on ${linkName(g.spare.at)}: +${B.SPARE_CAP} Mbps.`);
  }
  if (g.lease && g.t === g.lease.from) log(g, 'good', `Leased line is up: +${B.LEASE.cap} Mbps on the backhaul until ${fmtTime(g.lease.until)}.`);
  if (g.lease && g.t >= g.lease.until) { g.lease = null; log(g, 'info', 'Leased line handed back.'); }
  if (g.job) {
    const spec = g.job.link === 'backhaul' ? B.BACKHAUL_JOB : B.RADIO_JOB;
    if (g.t === g.job.end - spec.darkS) log(g, 'warn', `${linkName(g.job.link)} is dark for ${spec.darkS / 60} minutes while the new gear is swapped in.`);
    if (g.t >= g.job.end) {
      const id = g.job.link;
      if (id === 'backhaul') g.backhaulUpgraded = true; else g.sectors[sectorIndex(id)].upgraded = true;
      g.job = null;
      log(g, 'good', `${linkName(id)} upgrade is finished and carrying traffic.`);
    }
  }
}

function sample(g: Game) {
  const v = g.acc.n ? g.acc.sum / g.acc.n : 0;
  g.acc = { sum: 0, n: 0 };
  const before = burstLeftMin(g.samples, g.commit);
  g.samples.push(v);
  const day = g.days[g.days.length - 1];
  if (v > g.commit) day.burstMin += 5;
  g.flow.carried.forEach((c, i) => g.today.carried[i].push(c));
  const left = burstLeftMin(g.samples, g.commit);
  if (g.budgetWarned < 1 && left < 120 && before >= 120) { g.budgetWarned = 1; log(g, 'warn', 'Under 2 hours of free burst left this cycle.'); }
  if (g.budgetWarned < 2 && left < 0) { g.budgetWarned = 2; log(g, 'crit', 'Burst budget is spent. The uplink bill is now climbing.'); }
  if (g.auto) for (const c of autopilot(g)) apply(g, c);
  if (g.mode === 'patch' && g.t >= 2 * B.DAY_S + 2 * H) { finish(g); return; }
  if (g.t % B.CYCLE_S === 0) { finish(g); return; }
  if (g.t % B.DAY_S === 0) {
    g.days.push(newDay());
    g.today = { day: Math.floor(g.t / B.DAY_S), carried: B.CLASSES.map(() => []), worst: 0 };
    log(g, 'info', `${DAYS[dayOf(g.t)]}.`);
    announce(g);
  }
}

function announce(g: Game) {
  for (const e of g.events) if (Math.floor(e.start / B.DAY_S) === Math.floor(g.t / B.DAY_S)) log(g, 'info', `Forecast: ${eventDef(e.def).notice}`);
}

function finish(g: Game) {
  const last = burstLeftMin(g.samples, g.commit);
  if (g.mode === 'patch') {
    g.sectors.forEach((s, i) => {
      s.goodwill = clamp(s.goodwill - (s.backlog / 8000) * B.PATCH_LEFTOVER_PER_GB * (homes / B.SECTORS[i].homes) / 3);
    });
  }
  g.report = buildReport(g, uplinkBill(g.samples, g.commit, B.COMMIT_PRICE, B.OVER_PRICE), last);
  if (g.mode === 'week') g.cash += g.report.profit + g.report.calls; // calls were already paid as they happened
  g.phase = 'report';
}

// ---------------------------------------------------------------------------
// once a minute: people
// ---------------------------------------------------------------------------
const clamp = (v: number) => Math.min(100, Math.max(0, v));
export const reputation = (g: Game) => g.sectors.reduce((a, s, i) => a + s.goodwill * B.SECTORS[i].homes, 0) / homes;

/** what is bothering a sector right now, in goodwill points a minute at full evening activity */
export function painOf(g: Game, s: number): Record<TicketCause, number> {
  const sec = g.sectors[s], f = g.flow;
  if (f.sectors[s].cap <= 0) return { latency: 0, loss: 0, sd: 0, hold: 0, dark: B.PAIN_DARK };
  const wait = sec.backlog / 8000 / B.SECTORS[s].homes;
  return {
    latency: Math.min(B.PAIN_LATENCY_MAX, (Math.max(0, f.ms[s] - B.GREEN_MS) / 40) * B.PAIN_LATENCY),
    loss: Math.min(B.PAIN_LOSS_MAX, f.loss[s] * B.PAIN_LOSS),
    sd: B.PAIN_STREAM[sec.streaming],
    hold: B.PAIN_DOWNLOAD[sec.downloads] + Math.min(B.PAIN_BACKLOG_MAX, wait * B.PAIN_BACKLOG),
    dark: 0,
  };
}
/** how many people are around to be annoyed */
export const activity = (g: Game) => Math.min(1, 0.08 + forecastTotal(g, g.t) / 520);

function minute(g: Game) {
  const act = activity(g);
  g.sectors.forEach((s, i) => {
    const p = painOf(g, i);
    const total = (p.latency + p.loss + p.sd + p.hold + p.dark) * act;
    s.goodwill = clamp(s.goodwill - total);
    if (total < 0.004) s.goodwill += B.GOODWILL_RECOVER * Math.max(-1, Math.min(1, (B.GOODWILL_REST - s.goodwill) / 12));
    if (total > 0.012 && next(g.rng) < total * B.TICKETS_PER_PAIN) {
      const cause = (Object.keys(p) as TicketCause[]).reduce((a, k) => (p[k] > p[a] ? k : a));
      const pool = TICKETS[cause];
      const recent = g.tickets.filter((x) => x.cause === cause).slice(-(pool.length >> 1)).map((x) => x.text);
      const text = pick(g.rng, pool.filter((x) => !recent.includes(x)));
      const who = `${INITIALS[Math.floor(next(g.rng) * INITIALS.length)]}. ${pick(g.rng, LAST_NAMES)}`;
      g.tickets.push({ t: g.t, sector: s.id, who, text, cause });
      g.ticketCount++;
      log(g, 'ticket', `${who}, ${linkName(s.id)}: ${text}`);
    }
  });
  g.tickets = g.tickets.filter((x) => g.t - x.t < B.TICKET_LIFE_S);

  const day = g.days[g.days.length - 1];
  day.worst = Math.max(day.worst, g.flow.headline);
  if (g.flow.status === 'degraded' || g.flow.status === 'outage') day.redMin++;
  alarms(g);
  phone(g, act);
  if (g.t % 600 === 0) dale(g);
}

function alarms(g: Game) {
  const f = g.flow, a = g.alarm;
  const now = f.status === 'normal' ? 0 : f.status === 'congested' ? 1 : 2;
  a.up = now > a.level ? a.up + 1 : 0;
  a.down = now < a.level ? a.down + 1 : 0;
  const where = linkName(f.bottleneck);
  if (a.up >= 2) {
    a.level = now; a.up = 0;
    if (now === 2) {
      a.serial++;
      log(g, 'crit', `${f.status === 'outage' ? 'Outage' : 'Degraded'}: ${f.headline.toFixed(0)} ms, ${(f.headLoss * 100).toFixed(1)}% loss. ${where} is asked for ${linkOf(f, f.bottleneck).offered.toFixed(0)} of ${linkOf(f, f.bottleneck).cap.toFixed(0)} Mbps.`);
    } else log(g, 'warn', `Congested: ${f.headline.toFixed(0)} ms. ${where} is at ${(linkOf(f, f.bottleneck).u * 100).toFixed(0)}%.`);
  } else if (a.down >= 6) {
    a.level = now; a.down = 0;
    if (now === 0) log(g, 'good', 'Latency is back in the green.');
  }
}

const sectorGreen = (g: Game, id: string) => {
  const i = sectorIndex(id);
  return g.flow.ms[i] <= B.GREEN_MS && g.flow.loss[i] <= B.LOSS_WARN;
};
export const callDef = (id: string) => CALLS.find((c) => c.id === id)!;
const nudge = (g: Game, sector: string, d: number) => { const s = g.sectors[sectorIndex(sector)]; s.goodwill = clamp(s.goodwill + d); };

function phone(g: Game, act: number) {
  for (const c of g.calls) if (g.t >= c.expires) {
    const d = callDef(c.def);
    nudge(g, c.sector, d.ignore);
    log(g, d.ignore < 0 ? 'warn' : 'info', d.ignored);
  }
  g.calls = g.calls.filter((c) => g.t < c.expires);
  for (const p of g.promises) if (g.t >= p.due) {
    const ok = sectorGreen(g, p.sector), who = callDef(p.def).who;
    nudge(g, p.sector, ok ? p.win : p.lose);
    log(g, ok ? 'good' : 'warn', ok ? `${who}: promise kept. ${linkName(p.sector)} goodwill +${p.win}.` : `${who}: promise broken. ${linkName(p.sector)} goodwill −${-p.lose}.`);
  }
  g.promises = g.promises.filter((p) => g.t < p.due);

  if (g.calls.length >= 2 || g.t - g.lastCall < B.CALL_GAP_S || act < 0.35 || next(g.rng) > 0.07) return;
  const f = g.flow;
  const near = (id: string) => g.events.some((e) => e.def === id && g.t > e.start - 2 * H && g.t < e.end - H);
  const options: { def: string; sector: string }[] = [];
  for (const d of CALLS) {
    if (g.t - (g.callSeen[d.id] ?? -1e9) < 3 * B.DAY_S) continue;
    const spots = d.sector ? [sectorIndex(d.sector)] : g.sectors.map((_, i) => i);
    const fits = spots.filter((i) => {
      switch (d.when) {
        case 'latency': return f.ms[i] > B.GREEN_MS;
        case 'loss': return f.loss[i] > 0.004;
        case 'sd': return g.sectors[i].streaming === 'sd' || (g.sectors[i].streaming === 'hd' && act > 0.8);
        case 'hold': return g.sectors[i].downloads !== 'open' && g.sectors[i].backlog > 8000 * 15;
        case 'patch': return near('patch');
        case 'final': return near('final');
        case 'burst': return f.uplink.served > g.commit;
        case 'calm': return f.status === 'normal' && act > 0.4;
      }
    });
    if (fits.length) options.push({ def: d.id, sector: B.SECTORS[pick(g.rng, fits)].id });
  }
  // trouble calls first; small talk only when nothing is wrong
  const urgent = options.filter((o) => callDef(o.def).when !== 'calm' && callDef(o.def).when !== 'burst');
  const pool = urgent.length ? urgent : options;
  if (!pool.length) return;
  const c = pick(g.rng, pool);
  g.calls.push({ uid: ++g.callUid, ...c, t: g.t, expires: g.t + B.CALL_LIFE_S });
  g.callSeen[c.def] = g.t; g.lastCall = g.t;
  log(g, 'info', `Call waiting: ${callDef(c.def).who}, "${callDef(c.def).about}"`);
}

// ---------------------------------------------------------------------------
// Dale: what is coming, in priority order, each line on its own cooldown
// ---------------------------------------------------------------------------
function dale(g: Game) {
  const say = (id: string, text: string, coolH: number): boolean => {
    if (g.t - (g.dale.seen[id] ?? -1e9) < coolH * H) return false;
    g.dale.seen[id] = g.t;
    g.dale.text = text; g.dale.t = g.t;
    return true;
  };
  if (g.alarm.level === 2) {
    // when does the forecast drop back under what the shared links can carry?
    let a = 0;
    while (a < 7 * H && forecastTotal(g, g.t + a) > 0.8 * Math.min(backhaulCap(g, g.t + a, false), uplinkCap(g))) a += 600;
    if (say('hot', fill(a > 1800 ? DALE.hot : DALE.hotLate, { link: linkName(g.flow.bottleneck), time: fmtTime(g.t + a) }), 1.5)) return;
  }
  if (g.t - g.dale.t < 40 * 60) return;
  const tod = g.t % B.DAY_S, today = Math.floor(g.t / B.DAY_S);
  const left = burstLeftMin(g.samples, g.commit);
  const daysLeft = 6 - dayOf(g.t);
  if (left < 0 && say('gone', DALE.budgetGone, 60)) return;
  if (left < 120 && left >= 0 && g.mode === 'week' && daysLeft > 0 && say('low', fill(DALE.budgetLow, { days: daysLeft === 1 ? 'a day' : `${daysLeft} days` }), 40)) return;
  for (const e of g.events) {
    const d = eventDef(e.def), day = Math.floor(e.start / B.DAY_S);
    if (g.t < e.start && e.start - g.t < 5 * H && say(`ev${e.start}`, fill(DALE.eventToday, { notice: d.notice }), 99)) return;
    if (day === today + 1 && tod > 21 * H && say(`tm${e.start}`, fill(DALE.eventTomorrow, { name: d.name, notice: d.notice }), 99)) return;
  }
  const gb = g.sectors.reduce((a, s) => a + s.backlog, 0) / 8000;
  const holding = g.sectors.some((s) => s.downloads !== 'open');
  if (holding && gb > 80 && say('backlog', fill(DALE.backlog, { gb: gb.toFixed(0) }), 9)) return;
  if (!holding && gb > 80 && say('second', DALE.secondPeak, 9)) return;
  // look three hours ahead with the limits that are set now
  for (let a = 1200; a <= 3 * H; a += 600) {
    const t = g.t + a;
    for (let s = 0; s < g.sectors.length; s++) {
      if (g.flow.sectors[s].u < 0.9 && forecastSector(g, s, t, true) > 0.93 * sectorCap(g, s) && say(`s${s}`, fill(DALE.sectorSoon, { sector: B.SECTORS[s].name, time: fmtTime(t) }), 12)) return;
    }
    const total = forecastTotal(g, t, true);
    if (g.flow.backhaul.u < 0.88 && total > 0.92 * backhaulCap(g, t, false) && say('bh', fill(DALE.backhaulSoon, { time: fmtTime(t) }), 12)) return;
    if (g.flow.uplink.served < g.commit && total > g.commit && !g.hold && say('commit', fill(DALE.commitSoon, { time: fmtTime(t) }), 30)) return;
  }
  if (g.spare.at === 'north' && !g.spare.to && g.flow.sectors[1].u > 0.85) {
    if (say('spare', fill(DALE.spareIdle, { pct: Math.round((100 * forecastSector(g, 0, today * B.DAY_S + 20 * H)) / sectorCap(g, 0)) }), 24)) return;
  }
  if (g.flow.status === 'normal' && g.t - g.dale.t > 3 * H) say('quiet', DALE.quiet[Math.floor(g.t / 600) % DALE.quiet.length], 5);
}

// ---------------------------------------------------------------------------
// commands: the only way the outside world changes the game
// ---------------------------------------------------------------------------
export const eta = (g: Game, s: number) => `${s >= B.DAY_S - (g.t % B.DAY_S) ? DAYS[dayOf(g.t + s)] + ' ' : ''}${fmtTime(g.t + s)}`;

export function apply(g: Game, c: Command): boolean {
  if (c.k === 'next') return nextCycle(g);
  if (g.phase !== 'run' && c.k !== 'commit') return false;
  switch (c.k) {
    case 'stream': return each(g, c.sector, (s) => { if (s.streaming === c.v) return false; s.streaming = c.v; return true; });
    case 'downloads': return each(g, c.sector, (s) => { if (s.downloads === c.v) return false; s.downloads = c.v; return true; });
    case 'spare':
      if (g.spare.to || c.to === g.spare.at || sectorIndex(c.to) < 0) return false;
      log(g, 'info', `Spare channel leaves ${linkName(g.spare.at)}. On ${linkName(c.to)} at ${fmtTime(g.t + B.SPARE_MOVE_S)}.`);
      g.spare.to = c.to; g.spare.until = g.t + B.SPARE_MOVE_S;
      return true;
    case 'hold':
      if (g.hold === c.on) return false;
      g.hold = c.on;
      log(g, 'info', c.on ? `Uplink held at the ${g.commit} Mbps commit.` : `Uplink open to ${B.PORT_CAP} Mbps. Anything above ${g.commit} spends burst.`);
      return true;
    case 'lease': {
      if (g.lease || !pay(g, B.LEASE.cost)) return false;
      g.spentEquipment += B.LEASE.cost;
      const from = g.t - (g.t % 60) + B.LEASE.leadS;
      g.lease = { from, until: from + B.LEASE.lengthS };
      log(g, 'info', `Leased line ordered. Up at ${fmtTime(from)} for ${B.LEASE.lengthS / H} hours.`);
      return true;
    }
    case 'upgrade': {
      if (g.job || (c.link !== 'backhaul' && sectorIndex(c.link) < 0)) return false;
      if (c.link === 'backhaul' ? g.backhaulUpgraded : g.sectors[sectorIndex(c.link)].upgraded) return false;
      const spec = c.link === 'backhaul' ? B.BACKHAUL_JOB : B.RADIO_JOB;
      if (!pay(g, spec.cost)) return false;
      g.spentEquipment += spec.cost;
      const start = g.t - (g.t % 60);
      g.job = { link: c.link, start, end: start + spec.seconds };
      log(g, 'info', `Field tech is on the ${linkName(c.link)} upgrade. Swap-over around ${eta(g, spec.seconds)}.`);
      return true;
    }
    case 'commit':
      g.nextCommit = Math.min(B.PORT_CAP, Math.max(B.COMMIT_MIN, Math.round(c.v / B.COMMIT_STEP) * B.COMMIT_STEP));
      return true;
    case 'call': {
      const call = g.calls.find((x) => x.uid === c.uid);
      const d = call && callDef(call.def), o = d?.options[c.choice];
      if (!call || !d || !o || (o.cash ?? 0) + g.cash < 0) return false;
      g.cash += o.cash ?? 0; g.spentCalls -= o.cash ?? 0;
      if (o.goodwill) nudge(g, call.sector, o.goodwill);
      if (o.promise) g.promises.push({ def: d.id, sector: call.sector, due: g.t + o.promise.minutes * 60, win: o.promise.win, lose: o.promise.lose });
      g.calls = g.calls.filter((x) => x !== call);
      log(g, 'info', `${d.who}: "${o.reply}"`);
      return true;
    }
    case 'auto':
      if (g.auto === c.on) return false;
      g.auto = c.on;
      g.sectors.forEach((s) => { s.autoStage = 0; });
      g.dale.text = c.on ? DALE.autoOn : DALE.autoOff; g.dale.t = g.t;
      log(g, 'info', c.on ? 'Dale has the traffic board.' : 'You have the traffic board.');
      return true;
  }
}
const pay = (g: Game, cost: number) => { if (g.cash < cost) return false; g.cash -= cost; return true; };
function each(g: Game, id: string, f: (s: Game['sectors'][number]) => boolean): boolean {
  let any = false;
  for (const s of g.sectors) if (id === 'all' || s.id === id) any = f(s) || any;
  return any;
}

function nextCycle(g: Game): boolean {
  if (g.phase !== 'report' || g.mode !== 'week') return false;
  g.cycle++; g.phase = 'run'; g.report = null;
  if (g.commit !== g.nextCommit) log(g, 'info', `New commit from tonight: ${g.nextCommit} Mbps.`);
  g.commit = g.nextCommit;
  g.samples = []; g.acc = { sum: 0, n: 0 }; g.days = [newDay()];
  g.today = { day: Math.floor(g.t / B.DAY_S), carried: B.CLASSES.map(() => []), worst: 0 };
  g.cycleCash = g.cash; g.spentCalls = 0; g.spentEquipment = 0; g.ticketCount = 0; g.budgetWarned = 0;
  dealEvents(g);
  log(g, 'info', `Week ${g.cycle}. The billing meter is back to zero.`);
  announce(g);
  return true;
}

export function log(g: Game, level: Level, text: string) {
  g.log.push({ n: ++g.logN, t: g.t, level, text });
  if (g.log.length > 160) g.log.shift();
}

/** profit for this cycle if the uplink bill stayed where it is now */
export function projectedProfit(g: Game): number {
  const bill = uplinkBill(g.samples, g.commit, B.COMMIT_PRICE, B.OVER_PRICE);
  return homes * B.PLAN_PRICE - B.FIXED_COSTS.reduce((a, c) => a + c.amount, 0) - bill.total - g.spentCalls;
}
export { burstUsed, eventStrength };
