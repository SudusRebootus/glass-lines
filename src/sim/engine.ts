// The simulation. No DOM, no clock, no Math.random: the same seed and the same commands at
// the same game times always give the same game, whatever speed it is played at.
import * as B from '../data/balance';
import { CALLS } from '../data/calls';
import { DALE, TICKETS, type TicketCause } from '../data/dialogue';
import { ZONES } from '../data/county';
import { EVENTS } from '../data/events';
import { FIRST_PLANS, MAX_RULES } from '../data/people';
import { INSPECT, KIND, LOGGING, NOTICE_GOALS } from '../data/cases';
import * as T from '../data/tech';
import { opened } from '../data/tour';
import { autopilot } from './autopilot';
import { burstLeftMin, burstUsed, freeSamples, uplinkBill } from './billing';
import { pathEdges, pathKm, route, signal, zoneIndex } from './county';
import { buildCost, buildProblem, canBorrow, interest, loanPayment, nodeAt, owed, ringForbidden, starts, usesRoute, validPath, wouldServe } from './expand';
import * as Cases from './cases';
import { onRing, routes } from './network';
import * as People from './people';
import { overflow, pathMs, queueMs, worstOff } from './latency';
import { buildReport } from './report';
import { gauss, next, pick, range } from './rng';
import { demand, eventDef, eventStrength, forecastLink, forecastSector, forecastTotal, weatherFactor } from './traffic';
import type { Command, EventInst, Flow, Game, Level, LinkFlow, Link, LinkId, Mode, Project, Sector, Status, Zone } from './types';

export const SAVE_VERSION = 4;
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
export const sectorIndex = (g: Pick<Game, 'sectors'>, id: string) => g.sectors.findIndex((s) => s.id === id);
const FIXED_NAMES: Record<string, string> = { backhaul: 'Backhaul', core: 'Core', uplink: 'Uplink', ...Object.fromEntries(B.SECTORS.map((s) => [s.id, s.name])) };
/** ids spell out what they are: 'quail:poles' a segment, 'line:quail' its line, 'ring:quail' its ring */
export function linkName(id: LinkId): string {
  if (FIXED_NAMES[id]) return FIXED_NAMES[id];
  const [a, b] = id.split(':');
  if (a === 'line' || a === 'ring') return `${ZONES[zoneIndex(b)]?.name ?? b} ${a}`;
  return `${ZONES[zoneIndex(a)]?.name ?? a}${b === 'radio' ? ' tower' : ''}`;
}
export const homesOf = (g: Pick<Game, 'sectors'>) => g.sectors.reduce((a, s) => a + s.homes, 0);
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

// ---------------------------------------------------------------------------
// new game
// ---------------------------------------------------------------------------
export function newGame(mode: Mode, seed: number, guided = false): Game {
  const g: Game = {
    v: SAVE_VERSION, mode, guided: guided && mode === 'week', seed, rng: { a: seed | 0 }, t: 0, phase: 'run', cycle: 1,
    cash: B.START_CASH, cycleCash: B.START_CASH, over: '',
    plans: FIRST_PLANS.map((p) => ({ ...p, on: [...p.on] })), rules: [], reviews: [], people: [], word: 0, sour: 0, left: 0, overage: 0, refer: [], busy: {},
    ...emptyDesk(),
    ...firstNetwork(seed),
    fees: 0, running: 0, installFees: 0, joined: 0, spentBuild: 0, cuts: 0, builds: 0, installsToday: 0,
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
  People.firstPeople(g, { a: (seed ^ 0xface) | 0 });
  refresh(g);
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
  if (mode === 'notice') {
    // the last person at this desk kept the letters in a drawer. The network itself was in good hands
    for (const s of g.sectors) s.upgraded = true; g.backhaulUpgraded = true; g.spare.at = 'east';
    g.legal = NOTICE_GOALS.start; g.legalStep = 1; g.dale.text = DALE.notice;
    const kinds = Object.entries(KIND).flatMap(([k, d]) => new Array<keyof typeof KIND>(Math.round((d.odds * NOTICE_GOALS.cases) / 100)).fill(k as keyof typeof KIND));
    for (let i = 0; i < NOTICE_GOALS.cases; i++) { const c = Cases.openCase(g, kinds[i % kinds.length], i === 0); if (c) { c.t -= (NOTICE_GOALS.cases - i) * 1800; c.due = g.t + 9 * B.DAY_S; } }
    g.caseCount = g.cases.length;
  }
  log(g, 'info', 'You have the board.');
  announce(g);
  return g;
}

export const emptyDesk = (): Pick<Game, 'cases' | 'caseCount' | 'caseWeek' | 'again' | 'legal' | 'legalStep' | 'suits' | 'fines' | 'logging' | 'inspect' | 'inspectKnown'> => ({
  cases: [], caseCount: 0, caseWeek: { right: 0, fair: 0, wrong: 0 }, again: [], legal: 0, legalStep: 0, suits: 0, fines: 0, logging: false, inspect: false, inspectKnown: false,
});
export const newSector = (id: string, name: string, area: string, tech: T.Tech, node: string): Sector => ({
  id, name, area, tech, node, homes: 0, w: [], wp: [], night: 0, fees: 0, ev: {},
  streaming: 'full', downloads: 'open', backlog: 0, noise: B.CLASSES.map(() => 0), goodwill: B.GOODWILL_START, upgraded: false, autoStage: 0,
});
/** one tower, three antennas, one dish pointed at the office, and a county full of other people's customers */
export function firstNetwork(seed: number): Pick<Game, 'zones' | 'nodes' | 'links' | 'sectors' | 'projects' | 'repair' | 'loans' | 'uid' | 'portUp' | 'coreUp'> {
  const rng = { a: (seed ^ 0x5eed) | 0 }; // its own dice, so the county does not depend on the traffic
  const zones = ZONES.map((d): Zone => ({ homes: d.households, subs: 0, seg: '', luck: range(rng, 0.72, 1.28), survey: 0, signal: 0, contract: false }));
  const g = {
    zones, uid: 0, portUp: false, coreUp: false, projects: [], repair: null, loans: [],
    nodes: [{ id: 'office', name: 'Office', at: 'office' }, { id: 'tower', name: 'First tower', at: 'tower' }],
    links: [{ id: 'backhaul', a: 'tower', b: 'office', kind: 'dish' as const, cap: B.BACKHAUL_CAP, path: [], ring: false, cut: false, by: '' }],
    sectors: B.SECTORS.map((s) => newSector(s.id, s.name, s.area, 'radio', 'tower')),
  };
  for (const s of B.SECTORS) {
    const z = zones[zoneIndex(s.id)];
    z.subs = s.homes; z.seg = s.id; z.survey = 1; z.signal = Math.max(0.5, signal('tower', s.id));
    z.luck = 1; z.luck = s.homes / interest({ zones, plans: FIRST_PLANS }, s.id, 'radio', B.GOODWILL_START, z.signal); // the town as it stands is in balance
  }
  return g;
}
/** recount every segment after anything about its zones changed */
export function refresh(g: Game) {
  People.sumUp(g);
  g.zones.forEach((z, i) => {
    const s = g.sectors[sectorIndex(g, z.seg)], d = ZONES[i]; if (!s) return;
    if (z.contract) { const k = B.CLASSES.indexOf('work'); s.w[k] += d.anchor!.mbps; s.wp[k] += d.anchor!.mbps; }
    for (const e of EVENTS) s.ev[e.id] = (s.ev[e.id] ?? 0) + z.subs * (e.sectors?.[d.id] ?? 1);
  });
}
const newDay = () => ({ burstMin: 0, redMin: 0, worst: 0 });

function dealEvents(g: Game) {
  const base = (g.cycle - 1) * B.CYCLE_S;
  const defs = g.mode === 'patch' ? EVENTS.filter((e) => e.id === 'patch') : g.mode === 'notice' ? [] : EVENTS.filter((e) => !e.lesson || (g.guided && g.cycle === 1));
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
/** any capacity upgrade that can still be ordered for a link, or null */
export function upgradeSpec(g: Game, id: LinkId): { cost: number; seconds: number; darkS: number; cap: number; name: string } | null {
  if (id === 'backhaul') return g.backhaulUpgraded ? null : { ...B.BACKHAUL_JOB, cap: B.BACKHAUL_CAP_NEW, name: 'Upgrade dish' };
  if (id === 'uplink') return g.portUp ? null : { ...T.PORT_JOB, darkS: 0, name: 'Bigger port' };
  if (id === 'core') return g.coreUp ? null : { ...T.CORE_JOB, darkS: 0, name: 'New router' };
  const s = g.sectors[sectorIndex(g, id)];
  if (!s || s.upgraded) return null;
  if (s.node === 'tower') return { ...B.RADIO_JOB, cap: B.SECTOR_CAP_NEW, name: 'New radio' };
  const t = T.TECH[s.tech];
  return { cost: t.upCost, seconds: T.NODE_JOB_S, darkS: B.RADIO_JOB.darkS, cap: t.capUp, name: t.upName };
}
const isDark = (g: Game, id: LinkId) => !!g.job && g.job.link === id && g.t >= g.job.end - g.job.dark;
export function sectorCap(g: Game, s: number): number {
  const sec = g.sectors[s], first = sec.node === 'tower', t = T.TECH[sec.tech];
  if (isDark(g, sec.id)) return 0;
  return (first ? (sec.upgraded ? B.SECTOR_CAP_NEW : B.SECTOR_CAP) : sec.upgraded ? t.capUp : t.cap) + (g.spare.at === sec.id && !g.spare.to ? B.SPARE_CAP : 0);
}
export const leaseLive = (g: Game) => !!g.lease && g.t >= g.lease.from && g.t < g.lease.until;
/** what a line can carry; radio hops lose some of it in the rain */
export function lineCap(g: Game, i: number, t = g.t, real = true): number {
  const l = g.links[i], wet = l.kind === 'dish' || l.kind === 'radio' ? weatherFactor(g, t, real) : 1;
  if (i) return l.cap * wet;
  const lease = g.lease && t >= g.lease.from && t < g.lease.until ? B.LEASE.cap : 0;
  return (g.backhaulUpgraded ? B.BACKHAUL_CAP_NEW : B.BACKHAUL_CAP) * wet + lease;
}
export const backhaulCap = (g: Game, t = g.t, real = true) => lineCap(g, 0, t, real);
export const portCap = (g: Game) => (g.portUp ? T.PORT_JOB.cap : B.PORT_CAP);
export const coreCap = (g: Game) => (g.coreUp ? T.CORE_JOB.cap : B.CORE_CAP);
export const uplinkCap = (g: Game) => (g.hold ? g.commit : portCap(g));
/** forecast capacity of any link by id */
export function capOf(g: Game, id: LinkId, t = g.t): number {
  if (id === 'core') return coreCap(g);
  if (id === 'uplink') return uplinkCap(g);
  const i = g.links.findIndex((l) => l.id === id);
  return i >= 0 ? lineCap(g, i, t, false) : sectorCap(g, sectorIndex(g, id));
}

function link(id: LinkId, offered: number, cap: number): LinkFlow {
  const loss = overflow(offered, cap);
  const u = cap > 0 ? offered / cap : offered > 0 ? 9 : 0;
  return { id, offered, cap, served: offered * (1 - loss), u, loss, ms: queueMs(u) };
}

/** push dt seconds of traffic through every stage; held or dropped downloads go back in the queue */
export function computeFlow(g: Game, dt: number): Flow {
  const n = g.sectors.length, total = homesOf(g);
  const asks: number[][] = [], raw: number[] = [];
  const sectors: LinkFlow[] = [];
  const downNow = isDark(g, 'backhaul');
  const way = routes(downNow ? { nodes: g.nodes, links: g.links.map((l, i) => (i ? l : { ...l, cut: true })) } : g);
  const via = g.sectors.map((s) => way[s.node]);
  for (let s = 0; s < n; s++) {
    const sec = g.sectors[s];
    const ask: number[] = [];
    for (let c = 0; c < CLASS_N; c++) ask.push(demand(g, s, c, g.t, true));
    ask[C_STREAM] *= B.STREAM_PASS[sec.streaming];
    raw[s] = ask[C_DOWN];
    const back = Math.min(sec.backlog / B.BACKLOG_DRAIN_S, sec.homes * B.BACKLOG_MAX_MBPS_PER_HOME);
    ask[C_DOWN] = (ask[C_DOWN] + back) * B.DOWNLOAD_PASS[sec.downloads];
    asks.push(ask);
    sectors.push(link(sec.id, ask.reduce((a, b) => a + b, 0), via[s] ? sectorCap(g, s) : 0));
  }
  // lines, furthest from the office first; every sector on a line shares its loss
  const pass = sectors.map((l) => 1 - l.loss), wait = sectors.map((l) => [l.u]);
  const depth = g.links.map(() => -1);
  for (const p of via) p?.forEach((i, k) => { depth[i] = p.length - k; });
  const links: LinkFlow[] = g.links.map((l) => link(l.id, 0, l.cap));
  for (const i of g.links.map((_, k) => k).sort((a, b) => depth[b] - depth[a])) {
    let sum = 0;
    if (depth[i] > 0) for (let s = 0; s < n; s++) if (via[s]?.includes(i)) sum += sectors[s].offered * pass[s];
    const cut = g.links[i].cut || (i === 0 && downNow);
    links[i] = cut ? { ...link(g.links[i].id, 0, 0) } : link(g.links[i].id, sum, lineCap(g, i));
    if (depth[i] > 0) for (let s = 0; s < n; s++) if (via[s]?.includes(i)) { pass[s] *= 1 - links[i].loss; wait[s].push(links[i].u); }
  }
  let sum = 0;
  for (let s = 0; s < n; s++) sum += sectors[s].offered * pass[s];
  const core = link('core', sum, coreCap(g));
  const uplink = link('uplink', core.served, uplinkCap(g));
  const shared = (1 - core.loss) * (1 - uplink.loss);

  const ms: number[] = [], loss: number[] = [];
  const carried = new Array<number>(CLASS_N).fill(0);
  let dark = 0;
  for (let s = 0; s < n; s++) {
    const through = pass[s] * shared;
    loss.push(1 - through);
    if (sectors[s].cap <= 0) dark += g.sectors[s].homes;
    ms.push(pathMs([...wait[s], core.u, uplink.u]));
    for (let c = 0; c < CLASS_N; c++) carried[c] += asks[s][c] * through;
    g.sectors[s].backlog = Math.max(0, g.sectors[s].backlog + (raw[s] - asks[s][C_DOWN] * through) * dt);
  }
  const groups = (v: number[], all: boolean) => v.map((x, s) => ({ v: x, n: all || sectors[s].cap > 0 ? g.sectors[s].homes : 0 }));
  const headline = worstOff(groups(ms, false), B.WORST_SHARE);
  const headLoss = worstOff(groups(loss, true), B.WORST_SHARE);
  const bottleneck = [...sectors, ...links, core, uplink].filter((l) => l.cap > 0).reduce((a, l) => (l.u > a.u ? l : a)).id; // something switched off is dark, not full
  const status: Status = dark > total / 2 ? 'outage'
    : headline > B.AMBER_MS || headLoss > B.LOSS_CRIT ? 'degraded'
      : headline > B.GREEN_MS || headLoss > B.LOSS_WARN ? 'congested' : 'normal';
  return { sectors, links, via, backhaul: links[0], core, uplink, ms, loss, carried, headline, headLoss, bottleneck, status };
}
export const linkOf = (f: Flow, id: LinkId): LinkFlow =>
  id === 'core' ? f.core : id === 'uplink' ? f.uplink : f.links.find((l) => l.id === id) ?? f.sectors.find((l) => l.id === id) ?? f.uplink;
/** the shared stages every customer behind this sector depends on, fullest first */
export const sharedU = (f: Flow, s: number) => Math.max(f.core.u, f.uplink.u, ...(f.via[s] ?? []).map((i) => f.links[i].u));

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
  if (g.t % 60 === 0 && Cases.desk(g, (l, text) => log(g, l, text))) refresh(g);
  if (g.t % 60 === 0) field(g); // before the flow: these can change the shape of the network
  if (g.t % H === 0) hourly(g);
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
    const j = g.job;
    if (j.dark && g.t === j.end - j.dark) log(g, 'warn', `${linkName(j.link)} is dark for ${j.dark / 60} minutes while the new gear is swapped in.`);
    if (g.t >= j.end) {
      if (j.link === 'backhaul') g.backhaulUpgraded = true;
      else if (j.link === 'uplink') g.portUp = true;
      else if (j.link === 'core') g.coreUp = true;
      else { const s = g.sectors[sectorIndex(g, j.link)]; if (s) s.upgraded = true; }
      g.job = null;
      log(g, 'good', `${linkName(j.link)} upgrade is finished and carrying traffic.`);
    }
  }
}

// ---------------------------------------------------------------------------
// the county: crews, cuts, repairs, surveys and people signing up
// ---------------------------------------------------------------------------
function field(g: Game) {
  for (const p of [...g.projects]) if (g.t >= p.end) { g.projects = g.projects.filter((x) => x !== p); finishBuild(g, p); }
  g.zones.forEach((z, i) => { if (z.survey === g.t) log(g, 'info', `Survey back from ${ZONES[i].name}. The forecast there is much tighter now.`); });
  if (g.repair && g.t >= g.repair.end) {
    const l = g.links.find((x) => x.id === g.repair!.link);
    if (l) { l.cut = false; l.by = ''; log(g, 'good', `${linkName(l.id)} is spliced and carrying traffic again.`); }
    g.repair = null;
  }
  if (!g.repair) { const l = g.links.find((x) => x.cut); if (l) sendRepair(g, l); }
}
/** where along a line its break is: the junction nearest the middle */
const midOf = (l: Link) => l.path[Math.floor(l.path.length / 2)];
function sendRepair(g: Game, l: Link) {
  const path = route('office', midOf(l)) ?? ['office'];
  const drive = Math.max(600, (pathKm(path) / T.REPAIR.kmh) * H);
  const arrive = g.t + Math.round(drive / 60) * 60;
  g.repair = { link: l.id, start: g.t, arrive, end: arrive + T.REPAIR.fixS, path };
  g.running += T.REPAIR.cost;
  log(g, 'info', `Truck on its way to the ${linkName(l.id)}. Fixed around ${eta(g, g.repair.end - g.t)}.`);
}
export function cutLine(g: Game, l: Link, by: string) {
  l.cut = true; l.by = by; g.cuts++;
  const before = g.sectors.filter((s) => routes(g)[s.node] === null).reduce((a, s) => a + s.homes, 0);
  log(g, before ? 'crit' : 'warn', `${linkName(l.id)} is cut: ${by}. ${before ? `${before} homes are offline.` : 'The ring took over and nobody noticed.'}`);
}

function finishBuild(g: Game, p: Project) {
  const def = ZONES[zoneIndex(p.zone)], t = T.TECH[p.tech];
  g.builds++;
  if (p.ring) {
    const a = nodeAt(g, p.zone)!;
    g.links.push({ id: `ring:${p.zone}`, a: a.id, b: p.from, kind: p.tech, cap: t.trunk, path: p.path, ring: true, cut: false, by: '' });
    log(g, 'good', `Ring closed at ${def.name}. One cut no longer takes it down.`);
    return;
  }
  let node = nodeAt(g, p.zone);
  if (!node) { node = { id: `site:${p.zone}`, name: def.name, at: p.zone }; g.nodes.push(node); }
  if (p.tech === 'dsl') node.dsl = true; else delete node.dsl;
  const line: Link = { id: `line:${p.zone}`, a: node.id, b: p.from, kind: p.tech, cap: t.trunk, path: p.path, ring: false, cut: false, by: '' };
  const at = g.links.findIndex((l) => l.id === line.id);
  if (at >= 0) g.links[at] = line; else g.links.push(line);
  if (g.repair?.link === line.id) g.repair = null;
  const seg = newSector(`${p.zone}:${p.tech}`, def.name, def.name, p.tech, node.id);
  const serves = wouldServe(g, p.zone, p.tech), old = g.zones[zoneIndex(p.zone)].seg;
  seg.goodwill = old ? Math.min(100, g.sectors[sectorIndex(g, old)].goodwill + 6) : Math.max(B.GOODWILL_START - 5, reputation(g));
  // a tower and a line can share a zone's name; the older tower then says which one it is
  const twin = g.sectors.find((s) => s.name === def.name && s.id !== old); if (twin) twin.name = linkName(twin.id);
  g.sectors.push(seg);
  for (const id of serves) { const z = g.zones[zoneIndex(id)]; z.seg = seg.id; z.signal = p.tech === 'radio' ? signal(p.zone, id) : 1; }
  if (old) retire(g, old, seg.id);
  People.rehome(g, zoneIndex(p.zone), p.tech);
  refresh(g);
  log(g, 'good', `${t.name} is live in ${def.name}${serves.length > 1 ? `, and reaches ${serves.length - 1} more ${serves.length === 2 ? 'zone' : 'zones'}` : ''}. ${old ? 'Everyone there has been moved over.' : 'Signups are open.'}`);
}
/** a segment nobody is left on is switched off, and everything pointing at it follows its customers */
function retire(g: Game, old: string, to: string) {
  if (g.zones.some((z) => z.seg === old)) return;
  g.sectors = g.sectors.filter((s) => s.id !== old);
  for (const x of [...g.calls, ...g.promises, ...g.tickets]) if (x.sector === old) x.sector = to;
  if (g.job?.link === old) g.job = null;
  const left = g.sectors.find((s) => s.node === 'tower');
  if (g.spare.to === old) g.spare.to = null;
  if (g.spare.at === old) g.spare = { at: left?.id ?? '', to: null, until: 0 };
}

/** fees and running costs for one hour, as things stand */
export function hourlyMoney(g: Game): { fees: number; running: number } {
  let fees = 0, running = 0;
  for (const s of g.sectors) { const t = T.TECH[s.tech]; fees += s.fees; if (s.node !== 'tower') running += t.rent + s.homes * t.perSub; }
  g.zones.forEach((z, i) => { if (z.contract) fees += ZONES[i].anchor!.fee; });
  return { fees: fees / 168, running: running / 168 };
}
function join(g: Game, zone: number, tech: T.Tech, n: number) {
  for (let k = 0; k < n; k++) g.people.push(People.makePerson(g, g.rng, zone, tech, g.t));
  g.zones[zone].subs += n; g.joined += n; g.installFees += n * T.INSTALL_FEE;
}
function hourly(g: Game) {
  const m = hourlyMoney(g);
  g.fees += m.fees; g.running += m.running;
  const tonight = Math.floor(g.t / B.DAY_S) * B.DAY_S + 20 * H;
  g.busy = Object.fromEntries(g.sectors.map((s, i) => [s.id, Math.round((100 * forecastSector(g, i, tonight)) / Math.max(1, sectorCap(g, i))) / 100]));
  const say = (l: Level, text: string) => log(g, l, text);
  const read = g.t % (6 * H) === 0 && People.readMeters(g, say);
  if (g.mode !== 'patch' && g.t > 16 * H) Cases.office(g, (l, text) => log(g, l, text));
  if (g.over) { finish(g); return; }
  if (g.mode !== 'week' || g.t <= 16 * H) return;
  const hour = Math.floor((g.t % B.DAY_S) / H);
  if (hour === 0) {
    g.installsToday = 0;
    const d = dayOf(g.t);
    ZONES.forEach((z, i) => { if (z.growing) g.zones[i].homes += Math.floor(((d + 1) * z.growing) / 7) - Math.floor((d * z.growing) / 7); });
  }
  let moved = People.feelings(g, say) || read;
  // neighbors who heard good things do not wait for the usual queue
  for (const i of g.refer) { const z = g.zones[i], s = g.sectors[sectorIndex(g, z.seg)]; if (s && z.subs < z.homes * 0.8) { join(g, i, s.tech, 1); moved = true; } }
  g.refer = [];
  const soft = hour >= 8 && hour < 20;
  const n = ZONES.length, first = Math.floor(g.t / H) % n;
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n, z = g.zones[i], s = g.sectors[sectorIndex(g, z.seg)];
    if (!s) continue;
    const want = interest(g, ZONES[i].id, s.tech, Math.max(0, s.goodwill + g.word), z.signal, false) * z.luck;
    if (soft && want > z.subs) {
      const x = (want - z.subs) * T.JOIN_PER_HOUR;
      const add = Math.min(T.INSTALLS_PER_DAY - g.installsToday, Math.floor(x) + (next(g.rng) < x % 1 ? 1 : 0));
      if (add > 0) { join(g, i, s.tech, add); g.installsToday += add; moved = true; }
    }
    const a = ZONES[i].anchor;
    if (a) {
      const node = s.node, ok = T.TECH[s.tech].appeal >= 0.9 && (!a.ring || onRing(g, node));
      if (ok && !z.contract && s.goodwill >= 60) { z.contract = true; moved = true; log(g, 'good', `${a.name} signs a contract: $${a.fee.toLocaleString('en-US')} a cycle.`); }
    }
  }
  // things that happen to cables
  const wet = 1 + 2 * (1 - weatherFactor(g, g.t, true)) / 0.34;
  for (const l of g.links) {
    if (l.cut || !l.path.length) continue;
    const t = T.TECH[l.kind as T.Tech];
    const p = (t.cuts * pathKm(l.path) * (l.kind === 'buried' ? 1 : wet)) / 168;
    if (next(g.rng) < p) cutLine(g, l, pick(g.rng, t.cutBy));
  }
  if (moved) refresh(g);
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
  if (g.mode === 'notice' && g.t >= 16 * H + NOTICE_GOALS.days * B.DAY_S) { finish(g); return; }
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
  if (g.phase === 'report') return;
  if (g.mode === 'week') { People.closeUsage(g); refresh(g); }
  if (g.mode === 'notice') Cases.closeDesk(g, (l, text) => log(g, l, text));
  if (g.mode === 'patch') {
    g.sectors.forEach((s) => {
      s.goodwill = clamp(s.goodwill - (s.backlog / 8000) * B.PATCH_LEFTOVER_PER_GB * (homesOf(g) / Math.max(1, s.homes)) / 3);
    });
  }
  g.report = buildReport(g, uplinkBill(g.samples, g.commit, B.COMMIT_PRICE, B.OVER_PRICE), last);
  if (g.mode === 'week') {
    g.cash += g.report.profit + g.report.calls + g.fines; // calls and fines were already paid as they happened
    for (const l of g.loans) { l.principal -= l.principal / l.left; l.left--; }
    g.loans = g.loans.filter((l) => l.left > 0);
    g.report.owed = owed(g);
    if (g.cash < 0 && !g.over) g.over = 'bankrupt';
    g.report.bankrupt = g.over === 'bankrupt';
  }
  g.report.lost = g.over;
  g.phase = 'report';
}

// ---------------------------------------------------------------------------
// once a minute: people
// ---------------------------------------------------------------------------
const clamp = (v: number) => Math.min(100, Math.max(0, v));
export const reputation = (g: Game) => clamp(g.sectors.reduce((a, s) => a + s.goodwill * s.homes, 0) / Math.max(1, homesOf(g)) + g.word - g.sour);

/** what is bothering a sector right now, in goodwill points a minute at full evening activity */
export function painOf(g: Game, s: number): Record<TicketCause, number> {
  const sec = g.sectors[s], f = g.flow;
  if (f.sectors[s].cap <= 0) return { latency: 0, loss: 0, sd: 0, hold: 0, dark: B.PAIN_DARK };
  const wait = sec.backlog / 8000 / Math.max(1, sec.homes);
  return {
    latency: Math.min(B.PAIN_LATENCY_MAX, (Math.max(0, f.ms[s] - B.GREEN_MS) / 40) * B.PAIN_LATENCY),
    loss: Math.min(B.PAIN_LOSS_MAX, f.loss[s] * B.PAIN_LOSS),
    sd: B.PAIN_STREAM[sec.streaming],
    hold: B.PAIN_DOWNLOAD[sec.downloads] + Math.min(B.PAIN_BACKLOG_MAX, wait * B.PAIN_BACKLOG),
    dark: 0,
  };
}
/** how many people are around to be annoyed */
export const activity = (g: Game) => Math.min(1, 0.08 + (forecastTotal(g, g.t) * 180) / 520 / Math.max(1, homesOf(g)));

function minute(g: Game) {
  const act = activity(g), grudge = 1 + (70 - reputation(g)) / 400; // a trusted company is forgiven more
  g.sectors.forEach((s, i) => {
    const p = painOf(g, i);
    const total = (p.latency + p.loss + p.sd + p.hold + p.dark) * act;
    s.goodwill = clamp(s.goodwill - total * grudge);
    if (total < 0.004) s.goodwill += B.GOODWILL_RECOVER * Math.max(-1, Math.min(1, (B.GOODWILL_REST - s.goodwill) / 12));
    if (s.homes && total > 0.012 && next(g.rng) < total * B.TICKETS_PER_PAIN * Math.min(1, s.homes / 40)) {
      const cause = (Object.keys(p) as TicketCause[]).reduce((a, k) => (p[k] > p[a] ? k : a));
      const recent = g.tickets.filter((x) => x.cause === cause).slice(-(TICKETS[cause].length >> 1)).map((x) => x.text);
      const text = People.ticketText(g.rng, cause, recent);
      const here = g.people.filter((c) => g.zones[c.z].seg === s.id), c = pick(g.rng, here), who = c.n;
      c.m = clamp(c.m - 3); People.remember(g, c, `Ticket: ${text}`);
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
      const off = f.sectors.reduce((s, l, i) => s + (l.cap <= 0 ? g.sectors[i].homes : 0), 0);
      log(g, 'crit', off ? `${f.status === 'outage' ? 'Outage' : 'Degraded'}: ${off} homes are offline.` : `${f.status === 'outage' ? 'Outage' : 'Degraded'}: ${f.headline.toFixed(0)} ms, ${(f.headLoss * 100).toFixed(1)}% loss. ${where} is asked for ${linkOf(f, f.bottleneck).offered.toFixed(0)} of ${linkOf(f, f.bottleneck).cap.toFixed(0)} Mbps.`);
    } else log(g, 'warn', `Congested: ${f.headline.toFixed(0)} ms. ${where} is at ${(linkOf(f, f.bottleneck).u * 100).toFixed(0)}%.`);
  } else if (a.down >= 6) {
    a.level = now; a.down = 0;
    if (now === 0) log(g, 'good', 'Latency is back in the green.');
  }
}

const sectorGreen = (g: Game, id: string) => {
  const i = sectorIndex(g, id);
  return g.flow.ms[i] <= B.GREEN_MS && g.flow.loss[i] <= B.LOSS_WARN;
};
export const callDef = (id: string) => CALLS.find((c) => c.id === id)!;
const nudge = (g: Game, sector: string, d: number) => { const s = g.sectors[sectorIndex(g, sector)]; if (s) s.goodwill = clamp(s.goodwill + d); };

function phone(g: Game, act: number) {
  for (const c of g.calls) if (g.t >= c.expires) {
    const d = callDef(c.def);
    nudge(g, c.sector, d.ignore);
    log(g, d.ignore < 0 ? 'warn' : 'info', d.ignored);
  }
  g.calls = g.calls.filter((c) => g.t < c.expires);
  if (!opened(g, 'queue')) return; // the phone is not plugged in yet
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
    const spots = d.sector ? [sectorIndex(g, g.zones[zoneIndex(d.sector)].seg)] : g.sectors.map((_, i) => i);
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
    if (fits.length) options.push({ def: d.id, sector: g.sectors[pick(g.rng, fits)].id });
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
  const cut = g.links.find((l) => l.cut);
  if (cut && say(`cut${cut.id}`, fill(DALE.cut, { line: linkName(cut.id), by: cut.by }), 20)) return;
  if (g.alarm.level === 2 && !cut) {
    // when does the forecast drop back under what the shared links can carry?
    let a = 0;
    const id = g.flow.bottleneck;
    while (a < 7 * H && forecastLink(g, id, g.t + a) > 0.8 * capOf(g, id, g.t + a)) a += 600;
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
  if (g.mode === 'week' && g.loans.length && dayOf(g.t) >= 4 && g.cash + projectedProfit(g) < 4000 && say('broke', DALE.broke, 20)) return;
  const done = g.projects.find((p) => p.end - g.t < 8 * H);
  if (done && say(`b${done.uid}`, fill(DALE.buildSoon, { zone: ZONES[zoneIndex(done.zone)].name }), 99)) return;
  if (g.legal > 32 && say('legal', DALE.legal, 40)) return;
  const late = g.cases.find((c) => !c.dec && c.due - g.t < 20 * H && g.mode === 'week');
  if (late && say(`late${late.id}`, fill(DALE.caseLate, { time: eta(g, late.due - g.t) }), 99)) return;
  if (g.caseCount === 1 && !g.cases[0]?.dec && say('case1', DALE.firstCase, 999)) return;
  const going = People.leaving(g).length;
  if (going > 2 && say('going', fill(DALE.leaving, { n: going }), 30)) return;
  if (g.sour > 7 && say('sour', DALE.sour, 60)) return;
  const night = People.waiting(g).find((c) => c.nx > 20);
  if (night && g.mode === 'week' && tod < 8 * H && say('night', fill(DALE.night, { zone: ZONES[night.z].name }), 200)) return;
  // look three hours ahead with the limits that are set now
  for (let a = 1200; a <= 3 * H; a += 600) {
    const t = g.t + a;
    for (let s = 0; s < g.sectors.length; s++) {
      if (g.flow.sectors[s].u < 0.9 && forecastSector(g, s, t, true) > 0.93 * sectorCap(g, s) && say(`s${s}`, fill(DALE.sectorSoon, { sector: g.sectors[s].name, time: fmtTime(t) }), 12)) return;
    }
    const total = forecastTotal(g, t, true);
    if (g.flow.backhaul.u < 0.88 && forecastLink(g, 'backhaul', t, true) > 0.92 * backhaulCap(g, t, false) && say('bh', fill(DALE.backhaulSoon, { time: fmtTime(t) }), 12)) return;
    if (!g.hold && g.flow.uplink.u < 0.88 && total > 0.92 * portCap(g) && say('port', fill(DALE.portSoon, { time: fmtTime(t) }), 20)) return;
    if (g.flow.uplink.served < g.commit && total > g.commit && !g.hold && say('commit', fill(DALE.commitSoon, { time: fmtTime(t) }), 30)) return;
  }
  const no = sectorIndex(g, 'north'), ea = sectorIndex(g, 'east');
  if (g.spare.at === 'north' && !g.spare.to && ea >= 0 && g.flow.sectors[ea].u > 0.85) {
    if (say('spare', fill(DALE.spareIdle, { pct: Math.round((100 * forecastSector(g, no, today * B.DAY_S + 20 * H)) / sectorCap(g, no)) }), 24)) return;
  }
  if (g.flow.status === 'normal' && g.t - g.dale.t > 3 * H) say('quiet', DALE.quiet[Math.floor(g.t / 600) % DALE.quiet.length], 5);
}

// ---------------------------------------------------------------------------
// commands: the only way the outside world changes the game
// ---------------------------------------------------------------------------
export const eta = (g: Game, s: number) => s > 6 * B.DAY_S ? `in ${Math.round(s / B.DAY_S)} days` : `${s >= B.DAY_S - (g.t % B.DAY_S) ? DAYS[dayOf(g.t + s)] + ' ' : ''}${fmtTime(g.t + s)}`;

export function apply(g: Game, c: Command): boolean {
  if (c.k === 'next') return nextCycle(g);
  if (g.phase !== 'run' && c.k !== 'commit') return false;
  switch (c.k) {
    case 'stream': return each(g, c.sector, (s) => { if (s.streaming === c.v) return false; s.streaming = c.v; return true; });
    case 'downloads': return each(g, c.sector, (s) => { if (s.downloads === c.v) return false; s.downloads = c.v; return true; });
    case 'spare':
      if (g.spare.to || c.to === g.spare.at || g.sectors[sectorIndex(g, c.to)]?.node !== 'tower') return false;
      log(g, 'info', `Spare channel leaves ${linkName(g.spare.at)}. On ${linkName(c.to)} at ${fmtTime(g.t + B.SPARE_MOVE_S)}.`);
      g.spare.to = c.to; g.spare.until = g.t + B.SPARE_MOVE_S;
      return true;
    case 'hold':
      if (g.hold === c.on) return false;
      g.hold = c.on;
      log(g, 'info', c.on ? `Uplink held at the ${g.commit} Mbps commit.` : `Uplink open to ${portCap(g)} Mbps. Anything above ${g.commit} spends burst.`);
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
      const spec = upgradeSpec(g, c.link);
      if (g.job || !spec || !pay(g, spec.cost)) return false;
      g.spentEquipment += spec.cost;
      const start = g.t - (g.t % 60);
      g.job = { link: c.link, start, end: start + spec.seconds, dark: spec.darkS };
      log(g, 'info', `Field tech is on the ${linkName(c.link)} upgrade. Done around ${eta(g, spec.seconds)}.`);
      return true;
    }
    case 'survey': {
      const z = g.zones[zoneIndex(c.zone)];
      if (!z || z.survey || g.mode !== 'week' || !pay(g, T.SURVEY.cost)) return false;
      g.spentBuild += T.SURVEY.cost;
      z.survey = g.t - (g.t % 60) + T.SURVEY.seconds;
      log(g, 'info', `Someone with a clipboard is on the way to ${ZONES[zoneIndex(c.zone)].name}. Back at ${fmtTime(z.survey)}.`);
      return true;
    }
    case 'build': {
      if (g.mode !== 'week' || zoneIndex(c.zone) < 0 || !T.TECH[c.tech] || buildProblem(g, c.zone, c.tech, c.ring)) return false;
      const from = starts(g, c.zone, c.tech, c.ring).find((n) => n.id === c.from);
      if (!from) return false;
      const path = usesRoute(c.tech) ? c.path : [];
      if (usesRoute(c.tech) && !validPath(path, from.at, c.zone)) return false;
      if (c.ring) { const ban = ringForbidden(g, nodeAt(g, c.zone)!.id); if (pathEdges(path).some((e) => ban.has(e.key))) return false; }
      const q = buildCost(g, c.zone, c.tech, path, c.ring);
      const down = c.loan ? Math.ceil(q.cost * T.LOAN.down) : q.cost, principal = q.cost - down;
      if (c.loan && !canBorrow(g, principal)) return false;
      if (!pay(g, down)) return false;
      if (principal) g.loans.push({ principal, payment: loanPayment(principal), left: T.LOAN.cycles });
      g.spentBuild += down;
      const start = g.t - (g.t % 60);
      g.projects.push({ uid: ++g.uid, ring: c.ring, zone: c.zone, tech: c.tech, from: c.from, path: [...path], start, end: start + Math.round(q.days * 1440) * 60, cost: q.cost });
      log(g, 'info', `Crew sent to ${ZONES[zoneIndex(c.zone)].name}: ${c.ring ? 'a ring' : T.TECH[c.tech].name.toLowerCase()}, $${q.cost.toLocaleString('en-US')}. Live ${eta(g, q.days * B.DAY_S)}.`);
      return true;
    }
    case 'commit':
      g.nextCommit = Math.min(portCap(g), Math.max(B.COMMIT_MIN, Math.round(c.v / B.COMMIT_STEP) * B.COMMIT_STEP));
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
    case 'cust': {
      const p = g.people.find((x) => x.i === c.id); if (!p) return false;
      const said = People.act(g, p, c.a); if (!said) return false;
      refresh(g); log(g, 'info', said); return true;
    }
    case 'plan': {
      const was = g.plans.find((p) => p.id === c.v.id);
      if (g.mode !== 'week' || !People.setPlan(g, c.v)) return false;
      refresh(g); log(g, 'info', was ? `${c.v.name} changed: $${c.v.price}, ${c.v.speed} Mbps, ${c.v.cap ? `${c.v.cap} GB` : 'no cap'}.` : `New plan: ${c.v.name}, $${c.v.price}.`); return true;
    }
    case 'drop':
      if (g.plans.length < 2 || g.people.some((p) => p.p === c.id) || !g.plans.some((p) => p.id === c.id)) return false;
      g.plans = g.plans.filter((p) => p.id !== c.id); return true;
    case 'rule': {
      const i = g.rules.findIndex((r) => r.id === c.v.id);
      if (g.mode !== 'week' || (i < 0 && g.rules.length >= MAX_RULES)) return false;
      if (i >= 0) g.rules[i] = { ...c.v }; else g.rules.push({ ...c.v, id: ++g.uid });
      log(g, 'info', 'A standing rule is on. It works through the list over the next day.'); return true;
    }
    case 'unrule': { const n = g.rules.length; g.rules = g.rules.filter((r) => r.id !== c.id); return g.rules.length < n; }
    case 'suspect': { const x = g.cases.find((q) => q.id === c.id); if (!x || x.dec || !Cases.hasLog(x) || x.sus === c.who || !x.leases.some((l) => l.who === c.who)) return false; x.sus = c.who; return true; }
    case 'card': { const x = g.cases.find((q) => q.id === c.id); return !!x && Cases.askCard(g, x, c.card); }
    case 'decide': {
      const x = g.cases.find((q) => q.id === c.id); if (!x || !Cases.decide(g, x, c.dec, (l, text) => log(g, l, text))) return false;
      refresh(g); return true;
    }
    case 'tool':
      if (c.tool === 'logging') { if (!c.on || g.logging || !pay(g, LOGGING.cost)) return false; g.logging = true; g.spentEquipment += LOGGING.cost; log(g, 'info', 'The address log records ports from now on. Older entries stay as they are.'); return true; }
      if (g.inspect === c.on || (c.on && !pay(g, INSPECT.cost))) return false;
      g.inspect = c.on; if (c.on) g.spentEquipment += INSPECT.cost; log(g, c.on ? 'warn' : 'info', c.on ? 'Deep inspection is on. Nobody outside this room knows.' : 'Deep inspection is off. The records are still in the building.'); return true;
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
  if (g.phase !== 'report' || g.mode !== 'week' || g.over) return false;
  g.cycle++; g.phase = 'run'; g.report = null;
  if (g.commit !== g.nextCommit) log(g, 'info', `New commit from tonight: ${g.nextCommit} Mbps.`);
  g.commit = g.nextCommit;
  g.samples = []; g.acc = { sum: 0, n: 0 }; g.days = [newDay()];
  g.today = { day: Math.floor(g.t / B.DAY_S), carried: B.CLASSES.map(() => []), worst: 0 };
  g.cycleCash = g.cash; g.spentCalls = 0; g.spentEquipment = 0; g.ticketCount = 0; g.budgetWarned = 0;
  g.fees = 0; g.running = 0; g.installFees = 0; g.joined = 0; g.spentBuild = 0; g.cuts = 0; g.builds = 0; g.left = 0; g.overage = 0; g.fines = 0; g.caseWeek = { right: 0, fair: 0, wrong: 0 };
  People.openUsage(g); refresh(g);
  dealEvents(g);
  log(g, 'info', `Week ${g.cycle}. The billing meter is back to zero.`);
  announce(g);
  return true;
}

export function log(g: Game, level: Level, text: string) {
  g.log.push({ n: ++g.logN, t: g.t, level, text });
  if (g.log.length > 160) g.log.shift();
}

/** profit for this cycle if the uplink bill and the customer count stayed where they are now */
export function projectedProfit(g: Game): number {
  const bill = uplinkBill(g.samples, g.commit, B.COMMIT_PRICE, B.OVER_PRICE), m = hourlyMoney(g);
  const left = 168 - Math.floor((g.t - (g.cycle - 1) * B.CYCLE_S) / H);
  return g.fees + g.overage + g.installFees - g.running + (m.fees - m.running) * left
    - B.FIXED_COSTS.reduce((a, c) => a + c.amount, 0) - g.loans.reduce((a, l) => a + l.payment, 0) - bill.total - g.spentCalls - g.fines;
}
export { burstUsed, eventStrength };
