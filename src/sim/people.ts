// Individual customers: who they are, what they use, how they feel, and what we do about it.
// Traffic is added up per segment; people themselves are looked at a few times a game day.
import { CLASSES, CURVES, DAY_S, PER_HOME, type TrafficClass } from '../data/balance';
import { TICKETS } from '../data/dialogue';
import { MIX, ZONES } from '../data/county';
import * as P from '../data/people';
import { TECH, type Tech } from '../data/tech';
import { opened } from '../data/tour';
import { next, pick, range, type RngState } from './rng';
import type { Customer, Game, Sector } from './types';

const DOWN = CLASSES.indexOf('downloads');
const ONE = 86400 / 8000; // Mbps over a day, in GB
const clamp = (v: number, a = 0, b = 100) => Math.min(b, Math.max(a, v));
export const lineOf = (t: Tech): P.Line => (t === 'dsl' ? 'copper' : t === 'radio' || t === 'cable' ? 'shared' : 'fiber');
export const planOf = (g: Pick<Game, 'plans'>, id: number): P.Plan => g.plans.find((p) => p.id === id) ?? g.plans[0];
export const sold = (g: Pick<Game, 'plans'>, t: Tech) => g.plans.filter((p) => p.on.includes(lineOf(t)));
/** a line cannot go faster than it goes, whatever the plan says */
export const speedOn = (p: P.Plan, t: Tech) => Math.min(p.speed, P.LINES.find((l) => l.id === lineOf(t))!.max);
const useOf = (speed: number) => P.SPEED_USE[P.SPEEDS.reduce((a, s) => (s <= speed ? s : a), P.SPEEDS[0])];

export const speedUse = (p: P.Plan, t: Tech) => useOf(speedOn(p, t));

/** average household per zone kind, so that a zone's total does not depend on who happens to live there */
const NORM = Object.fromEntries(Object.entries(P.TOWNSFOLK).map(([z, odds]) => {
  const sum = odds.reduce((a, b) => a + b, 0);
  return [z, Object.fromEntries(CLASSES.map((c) => [c, odds.reduce((a, o, i) => a + (o / sum) * P.KINDS[i].mul[c], 0)]))];
})) as Record<string, Record<TrafficClass, number>>;
const HOURLY = CLASSES.map((c) => CURVES[c].reduce((a, b) => a + b, 0) / 24);
const NIGHTLY = P.NIGHT_CURVE.reduce((a, b) => a + b, 0) / 24;
const PEAK_HOURS = [18, 19, 20, 21, 22];
const EVENING = CLASSES.map((c) => PEAK_HOURS.reduce((a, h) => a + CURVES[c][h], 0) / 24);

/** Mbps by class at that class's own peak, then the overnight extra; before any limit on the person */
export function weights(g: Game, c: Customer, tech: Tech): number[] {
  const kind = P.KINDS[c.k], z = ZONES[c.z].kind, use = useOf(speedOn(planOf(g, c.p), tech)) * c.s;
  const w = CLASSES.map((x) => (PER_HOME[x] * MIX[z][x] * kind.mul[x] * use) / NORM[z][x]);
  w[DOWN] += c.ev; w.push(c.nx);
  return w;
}
const slowed = (c: Customer) => c.lim === 2 || c.capped;
/** what is left of their traffic outside and inside the evening */
export const leftOf = (c: Customer): [number, number] => (slowed(c) ? [P.DAY_LIMIT, P.DAY_LIMIT] : c.lim === 1 ? [1, P.PEAK_LIMIT] : [1, 1]);

/** add everybody up, segment by segment */
export function sumUp(g: Game) {
  const by = new Map<string, Sector>();
  for (const s of g.sectors) { s.homes = 0; s.w = CLASSES.map(() => 0); s.wp = CLASSES.map(() => 0); s.night = 0; s.ev = {}; s.fees = 0; by.set(s.id, s); }
  for (const z of g.zones) z.subs = 0;
  let sour = 0;
  for (const c of g.people) {
    const z = g.zones[c.z], s = by.get(z.seg); z.subs++;
    if (!s) continue;
    if (c.sus) { s.homes++; continue; } // offline and not paying
    const w = weights(g, c, s.tech), [day, eve] = leftOf(c);
    sour += Math.max(-4, grievance(g, c, s.tech));
    s.homes++; s.fees += planOf(g, c.p).price; s.night += w[CLASSES.length] * day;
    for (let i = 0; i < CLASSES.length; i++) { s.w[i] += w[i] * day; s.wp[i] += w[i] * eve; }
  }
  g.sour = (sour / Math.max(1, g.people.length)) * P.SOUR;
}

/** traffic by hour and class for one person on an ordinary day */
export function dayShape(g: Game, c: Customer): number[][] {
  const s = g.sectors.find((x) => x.id === g.zones[c.z].seg); if (!s) return CLASSES.map(() => new Array(24).fill(0));
  const w = weights(g, c, s.tech), [day, eve] = leftOf(c);
  return CLASSES.map((cl, i) => CURVES[cl].map((v, h) => (v * w[i] + (i === DOWN ? P.NIGHT_CURVE[h] * w[CLASSES.length] : 0)) * (h >= 18 && h < 23 ? eve : day)));
}
/** GB on an ordinary day, and the part of it between 18:00 and 23:00 */
export function daily(g: Game, c: Customer, tech: Tech): { gb: number; eve: number; at20: number } {
  const w = weights(g, c, tech), [day, peak] = leftOf(c);
  let gb = 0, eve = 0, at20 = 0;
  for (let i = 0; i < CLASSES.length; i++) { eve += w[i] * EVENING[i] * peak * ONE; gb += w[i] * (HOURLY[i] - EVENING[i]) * day * ONE; at20 += w[i] * CURVES[CLASSES[i]][20] * peak; }
  gb += eve + w[CLASSES.length] * NIGHTLY * day * ONE;
  return { gb, eve, at20 };
}
/** what they use in a month, from the days we have seen */
export const monthly = (c: Customer) => (c.d.length ? (c.d.reduce((a, b) => a + b, 0) / c.d.length) * 7 * P.MONTH : 0);
export const techOf = (g: Game, c: Customer): Tech => g.sectors.find((s) => s.id === g.zones[c.z].seg)?.tech ?? 'radio';

// ---- choosing a plan --------------------------------------------------------------------
/** how attractive a plan is on a line, against the usual offer there */
export function planPull(p: P.Plan, tech: Tech, income: number): number {
  const ref = TECH[tech], price = Math.pow(ref.price / p.price, P.PRICE_PULL[income - 1]), speed = Math.pow(speedOn(p, tech) / ref.speed, P.SPEED_PULL);
  // few people measure what they use, but everyone notices a small number
  const cap = p.cap ? 1 - 0.55 * Math.exp(-p.cap / 620) * P.CAP_FEAR[p.at] : 1;
  return Math.min(1.5, price * speed * cap);
}
/** how the whole menu does on this line: the best plan, and a little for having a choice */
export function menuPull(g: Pick<Game, 'plans'>, tech: Tech, income: number): number {
  const all = sold(g, tech).map((p) => ({ p, v: planPull(p, tech, income) })).sort((a, b) => b.v - a.v);
  if (!all.length) return 0;
  const extra = all.slice(1).filter((x) => x.v > all[0].v * 0.75 && Math.abs(x.p.price - all[0].p.price) >= 10).length;
  return all[0].v * (1 + P.VARIETY * Math.min(2, extra));
}
/** the price most people here would pay */
export function likelyPlan(g: Pick<Game, 'plans'>, tech: Tech, income: number): P.Plan | null {
  return sold(g, tech).reduce<P.Plan | null>((a, p) => (!a || planPull(p, tech, income) > planPull(a, tech, income) ? p : a), null);
}
function choose(g: Pick<Game, 'plans'>, r: RngState, tech: Tech, income: number, heavy: boolean): number {
  const all = sold(g, tech); if (!all.length) return g.plans[0].id;
  // heavy users look at the cap first, and like speed
  const score = (p: P.Plan) => planPull(p, tech, income) * (heavy ? (p.cap ? 0.6 : 1.15) * Math.pow(p.speed, 0.12) : 1) * range(r, 0.86, 1.14);
  return all.map((p) => ({ p, v: score(p) })).sort((a, b) => b.v - a.v)[0].p.id;
}

// ---- making people --------------------------------------------------------------------------
export function makePerson(g: Game, r: RngState, z: number, tech: Tech, joined: number, share = -1): Customer {
  const zone = ZONES[z], odds = P.TOWNSFOLK[zone.kind];
  let x = (share < 0 ? next(r) : share) * odds.reduce((a, b) => a + b, 0), k = 0;
  while (k < odds.length - 1 && (x -= odds[k]) >= 0) k++;
  const kind = P.KINDS[k], roll = (o?: [number, number, number]) => (next(r) < (o?.[0] ?? 0) ? range(r, o![1], o![2]) : 0);
  const nx = roll(kind.night), ev = share < 0 ? roll(kind.evening) : 0;
  const c: Customer = {
    i: ++g.uid, n: `${pick(r, P.FIRST)} ${pick(r, P.LAST)}`, z, k, s: range(r, 0.62, 1.38), nx, ev,
    p: 0, t: joined, m: 72, pa: kind.patience + range(r, -7, 7) + zone.vastband * 5,
    d: [], c: 0, st: 0, lim: 0, capped: false, seen: false, asked: 0, out: 0, h: [],
  };
  c.p = choose(g, r, tech, zone.income, nx + ev > 0);
  return c;
}
/** the people already on the first tower: a typical mix, the regulars, and a total that matches the town's usual evening */
export function firstPeople(g: Game, r: RngState) {
  g.people = [];
  g.zones.forEach((z, i) => {
    const s = g.sectors.find((x) => x.id === z.seg); if (!s) return;
    const n = z.subs, known = P.REGULARS.filter((q) => q.zone === ZONES[i].id), here: Customer[] = [];
    for (let q = 0; q < n; q++) {
      const c = makePerson(g, r, i, s.tech, -Math.floor(range(r, 5, 420)) * DAY_S, (q + 0.5) / n);
      const v = known[q];
      if (v) Object.assign(c, { n: v.name, k: P.KINDS.findIndex((x) => x.id === v.kind), nx: v.night ?? 0, ev: v.evening ?? 0, pa: v.patience, s: 1 });
      here.push(c);
    }
    g.people.push(...here);
    const target = CLASSES.reduce((a, c) => a + n * PER_HOME[c] * MIX[ZONES[i].kind][c] * CURVES[c][20], 0);
    const extra = here.reduce((a, c) => a + c.ev, 0), now = here.reduce((a, c) => a + daily(g, c, s.tech).at20, 0);
    const k = (target - extra) / (now - extra);
    for (const c of here) { c.s *= k; const d = daily(g, c, s.tech).gb; c.d = Array.from({ length: 7 }, () => Math.round(d * range(r, 0.8, 1.2) * 10) / 10); }
  });
}
export const remember = (g: Game, c: Customer, text: string) => { c.h.push([g.t, text]); if (c.h.length > 7) c.h.shift(); };

// ---- flags -----------------------------------------------------------------------------------
export type Flag = 'heavy' | 'evening' | 'overnight' | 'over cap' | 'slowed' | 'unhappy' | 'leaving';
export function flagsOf(g: Game, c: Customer): Flag[] {
  const out: Flag[] = [], use = monthly(c), p = planOf(g, c.p);
  if (c.st >= 3) out.push('leaving'); else if (c.st > 0) out.push('unhappy');
  if (p.cap && c.c * P.MONTH > p.cap) out.push('over cap');
  if (slowed(c) || c.lim) out.push('slowed');
  if (use > P.HEAVY_GB) out.push('heavy');
  if (c.ev >= P.EVENING_MBPS && c.lim !== 1) out.push('evening'); else if (c.nx > 5) out.push('overnight');
  return out;
}
/** heavy users nobody has made a decision about yet, worst for the evening first */
export const waiting = (g: Game): Customer[] => g.people.filter((c) => !c.seen && !c.lim && c.d.length >= 3 && monthly(c) > P.HEAVY_GB).sort((a, b) => b.ev - a.ev || monthly(b) - monthly(a));
export const leaving = (g: Game): Customer[] => g.people.filter((c) => c.st >= 3 && c.out > g.t).sort((a, b) => a.out - b.out);

// ---- actions -----------------------------------------------------------------------------------
export function nextPlan(g: Game, c: Customer): P.Plan | null {
  const now = planOf(g, c.p), t = techOf(g, c);
  return sold(g, t).filter((p) => p.price > now.price && speedOn(p, t) >= speedOn(now, t) && (!p.cap || (now.cap && p.cap > now.cap))).sort((a, b) => a.price - b.price)[0] ?? null;
}
export const offerOdds = (g: Game, c: Customer) => { const p = nextPlan(g, c); return p ? clamp(0.12 + 0.13 * ZONES[c.z].income + (monthly(c) > P.HEAVY_GB ? 0.18 : 0) + (planOf(g, c.p).cap ? 0.12 : 0) - Math.max(0, p.price - planOf(g, c.p).price - 20) * 0.012, 0.03, 0.8) : 0; };
export const noticeOdds = (c: Customer) => clamp(0.95 - c.pa / 70 - c.asked * 0.3, 0.05, 0.85);
/** dollars an overage charge would bring, and whether their plan ever mentioned one */
export const feeFor = (g: Game, c: Customer) => { const p = planOf(g, c.p), over = Math.max(0, monthly(c) - (p.cap || P.HEAVY_GB)); return { sum: Math.ceil(over / 100) * P.OVERAGE, fair: p.cap > 0 }; };

export interface Said { level: 'info' | 'warn' | 'good'; text: string; stars?: number; word?: number }
export function review(g: Game, c: Customer, stars: number, text: string) {
  g.reviews.push({ t: g.t, who: c.n, zone: c.z, stars, text }); if (g.reviews.length > 40) g.reviews.shift();
  g.word = clamp(g.word + (stars <= 2 ? -P.WORD_REVIEW * (3 - stars) : P.WORD_GOOD) / Math.max(100, g.people.length), -25, 12);
}
export function remove(g: Game, c: Customer) { g.people.splice(g.people.indexOf(c), 1); g.left++; g.zones[c.z].subs--; }

/** do one thing to one customer. Returns what happened in words, or null if it cannot be done */
export function act(g: Game, c: Customer, a: P.Act, ruled = false): string | null {
  const use = monthly(c), eve = c.ev >= P.EVENING_MBPS;
  switch (a) {
    case 'leave': c.seen = true; return `${c.n} is left alone.`;
    case 'notice': {
      const yes = next(g.rng) < noticeOdds(c); c.asked++; c.seen = true;
      if (yes) { const moved = c.ev * 0.8; c.ev -= moved; c.nx += moved * 0.9; c.s *= 0.95; } else c.m -= 4;
      if (c.asked > 1) c.m -= 5;
      const said = pick(g.rng, yes ? P.NOTICE_YES : P.NOTICE_NO); remember(g, c, `Friendly notice: ${said}`); return `${c.n} ${said}.`;
    }
    case 'peak': if (c.lim === 1) return null; c.lim = 1; c.seen = true; c.m -= 3; remember(g, c, 'Slowed from 18:00 to 23:00'); return `${c.n} is slowed from 18:00 to 23:00.`;
    case 'day': if (c.lim === 2) return null; c.lim = 2; c.seen = true; c.m -= eve ? 8 : 14; remember(g, c, 'Slowed all day'); return `${c.n} is slowed all day.`;
    case 'free': if (!c.lim && !c.capped) return null; c.lim = 0; c.capped = false; c.seen = true; c.m += 5; remember(g, c, 'Limit lifted'); return `${c.n} is back to full speed.`;
    case 'fee': {
      const f = feeFor(g, c); if (!f.sum || c.fined === g.cycle) return null;
      c.fined = g.cycle; c.seen = true; g.overage += f.sum; c.m -= f.fair ? 9 : 24;
      if (!f.fair && next(g.rng) < 0.6) review(g, c, 1, pick(g.rng, P.REVIEWS_BAD.price));
      remember(g, c, `Charged $${f.sum} for excess use${f.fair ? '' : ', which the plan never mentioned'}`); return `${c.n} is charged $${f.sum}.`;
    }
    case 'offer': {
      const p = nextPlan(g, c); if (!p) return null;
      c.seen = true; const yes = next(g.rng) < offerOdds(g, c);
      if (yes) { c.p = p.id; c.capped = false; c.m += 2; remember(g, c, `Moved up to ${p.name}`); return `${c.n} takes ${p.name} at $${p.price}.`; }
      remember(g, c, `Turned down ${p.name}`); if (ruled) c.m -= 1; return `${c.n} says no thank you to ${p.name}.`;
    }
    case 'end': {
      const old = (g.t - c.t) / DAY_S > 200, harmless = !eve;
      review(g, c, 1, pick(g.rng, P.REVIEWS_ENDED)); g.word = clamp(g.word - (harmless ? 1.6 : 0.6) - (old ? 0.5 : 0) - (P.REGULARS.some((r) => r.name === c.n) ? 3 : 0), -25, 12);
      const s = g.sectors.find((x) => x.id === g.zones[c.z].seg); if (s) s.goodwill = clamp(s.goodwill - (harmless ? 1.5 : 0.5));
      remove(g, c); return `Service ended for ${c.n}.${use > 0 ? ` ${harmless ? 'Most of that traffic was at night.' : 'The evening just got lighter.'}` : ''}`;
    }
    case 'sorry': case 'credit': {
      if (!g.tickets.some((x) => x.who === c.n) || (a === 'credit' && g.cash < P.TICKET_CREDIT)) return null;
      g.tickets = g.tickets.filter((x) => x.who !== c.n);
      if (a === 'credit') { g.cash -= P.TICKET_CREDIT; g.spentCalls += P.TICKET_CREDIT; }
      c.m = clamp(c.m + (a === 'credit' ? 12 : 4)); remember(g, c, a === 'credit' ? `Ticket answered with a $${P.TICKET_CREDIT} credit` : 'Ticket answered with an apology'); return `${c.n}'s ticket is closed.`;
    }
    case 'keep': {
      if (c.st < 3 || g.cash < P.SAVE_CREDIT) return null;
      g.cash -= P.SAVE_CREDIT; g.spentCalls += P.SAVE_CREDIT; c.st = 1; c.out = 0; c.m = Math.min(100, Math.max(c.m, c.pa) + 14);
      remember(g, c, `Stayed for a $${P.SAVE_CREDIT} credit`); return `${c.n} will give it another go.`;
    }
  }
}

// ---- rules ---------------------------------------------------------------------------------------
export function matches(g: Game, c: Customer, r: P.Rule): boolean {
  if (c.d.length < 3 || monthly(c) < r.over) return false;
  if (r.when === 'any') return true;
  if (c.ev < P.EVENING_MBPS) return false;
  if (r.when === 'evening') return true;
  const s = g.sectors.findIndex((x) => x.id === g.zones[c.z].seg);
  return s >= 0 && g.busy[g.sectors[s].id] > 0.85;
}
/** a rule never does the same thing to the same person twice in a week */
const useful = (g: Game, c: Customer, a: P.Act) => (a === 'peak' ? c.lim === 0 : a === 'day' ? c.lim !== 2 : a === 'fee' ? c.fined !== g.cycle && feeFor(g, c).sum > 0 : c.ruled !== g.cycle && (a !== 'offer' || !!nextPlan(g, c)));
export interface RuleView { hits: Customer[]; harmless: number; mbps: number; money: number; upset: number }
/** everything a rule would do if it were switched on now */
export function preview(g: Game, r: P.Rule): RuleView {
  const hits = g.people.filter((c) => matches(g, c, r)); let mbps = 0, money = 0, upset = 0;
  for (const c of hits) {
    const at = daily(g, c, techOf(g, c)).at20, p = planOf(g, c.p);
    if (r.act === 'peak') { mbps += at * (1 - P.PEAK_LIMIT); if (c.m - P.MOOD_PEAK * bite(c) - 3 < c.pa + 6) upset++; }
    if (r.act === 'day') { mbps += at * (1 - P.DAY_LIMIT); if (c.m - P.MOOD_DAY - 8 < c.pa + 6) upset++; }
    if (r.act === 'notice') { mbps += c.ev * 0.8 * noticeOdds(c); if (c.asked) upset++; }
    if (r.act === 'fee') { const f = feeFor(g, c); money += f.sum; if (!f.fair) upset++; }
    if (r.act === 'offer') { const n = nextPlan(g, c); if (n) money += (n.price - p.price) * offerOdds(g, c); }
    if (r.act === 'end') { mbps += at; money -= p.price; upset++; }
  }
  return { hits, harmless: hits.filter((c) => c.ev < P.EVENING_MBPS).length, mbps, money, upset };
}
/** a peak limit only bothers those who use the evening */
const bite = (c: Customer) => (c.ev >= P.EVENING_MBPS ? 1 : c.nx > 5 ? 0.25 : 0.8);

// ---- time ---------------------------------------------------------------------------------------------
/** where a mood is heading */
/** mood lost to our own decisions about them: price and limits */
export function grievance(g: Game, c: Customer, tech: Tech): number {
  const over = planOf(g, c.p).price / TECH[tech].price - 1;
  return (over > 0 ? over * P.PRICE_MOOD[ZONES[c.z].income - 1] : over * 25) + (c.capped ? P.MOOD_CAPPED : 0) + (c.lim === 2 ? P.MOOD_DAY : c.lim === 1 ? P.MOOD_PEAK * bite(c) : 0);
}
export function moodTarget(g: Game, c: Customer): number {
  const s = g.sectors.find((x) => x.id === g.zones[c.z].seg); if (!s) return c.m;
  return clamp(s.goodwill - grievance(g, c, s.tech));
}
/** four times a day: the usage meters move, and caps do what the plan says */
export function readMeters(g: Game, say: (level: 'info' | 'warn' | 'good', text: string) => void): boolean {
  const q = (Math.floor(g.t / 21600) + 3) % 4, first = q === 0; // the quarter that just ended
  let moved = false; const hit: Record<string, number> = {};
  const tech = new Map(g.sectors.map((s) => [s.id, s.tech]));
  for (const c of g.people) {
    const t = tech.get(g.zones[c.z].seg); if (!t) continue;
    if (c.sus) { if (first) { c.d.push(0); if (c.d.length > 7) c.d.shift(); } continue; }
    const x = daily(g, c, t), night = c.nx * NIGHTLY * ONE * leftOf(c)[0], rest = x.gb - night;
    // rough shares of the day: night traffic is nearly all in the first quarter, ordinary traffic builds up
    const gb = (night * [0.86, 0.1, 0, 0.04][q] + rest * [0.09, 0.17, 0.27, 0.47][q]) * range(g.rng, 0.82, 1.18);
    if (first || !c.d.length) { c.d.push(0); if (c.d.length > 7) c.d.shift(); }
    c.d[c.d.length - 1] = Math.round((c.d[c.d.length - 1] + gb) * 10) / 10;
    c.c = Math.round((c.c + gb) * 10) / 10;
    const p = planOf(g, c.p);
    if (!p.cap || p.at === 'nothing' || c.c * P.MONTH < p.cap || c.hit === g.cycle) continue;
    if (p.at === 'fee') continue; // settled on Sunday, when the total is known
    c.hit = g.cycle; hit[p.at] = (hit[p.at] ?? 0) + 1; moved = true;
    if (p.at === 'warn') { c.m -= 2; c.s *= 0.93; c.ev *= 0.85; remember(g, c, `Warned at the ${p.cap} GB cap`); }
    if (p.at === 'slow') { c.capped = true; c.m -= 5; remember(g, c, `Slowed at the ${p.cap} GB cap`); }
    if (p.at === 'offer') act(g, c, 'offer');
  }
  for (const [a, n] of Object.entries(hit)) say('info', `${n} ${n === 1 ? 'customer' : 'customers'} reached the cap: ${a === 'warn' ? 'warned' : a === 'slow' ? 'slowed until Sunday' : 'offered an upgrade'}.`);
  return moved;
}
/** Sunday: overage is billed and every cap starts again */
export function closeUsage(g: Game) {
  for (const c of g.people) {
    const p = planOf(g, c.p), over = c.c * P.MONTH - p.cap;
    if (p.cap && p.at === 'fee' && over > 0) { const sum = Math.ceil(over / 100) * P.OVERAGE; g.overage += sum; c.m -= Math.min(16, 5 + sum / 12); remember(g, c, `Billed $${sum} over the ${p.cap} GB cap`); }
  }
}
export const openUsage = (g: Game) => { for (const c of g.people) { c.c = 0; c.capped = false; } };
/** each hour a twenty-fourth of the customers think about how they feel */
export function feelings(g: Game, say: (level: 'info' | 'warn' | 'good' | 'ticket', text: string) => void): boolean {
  const hour = Math.floor(g.t / 3600) % 24; let moved = false;
  for (const c of [...g.people]) {
    if (c.st >= 3 && g.t >= c.out) { say('warn', `${c.n} has left for ${ZONES[c.z].vastband > 0.3 ? 'Vastband' : 'a satellite dish and hope'}.`); remove(g, c); moved = true; continue; }
    if (c.i % 24 !== hour || c.sus) continue;
    const rule = g.rules.find((r) => matches(g, c, r) && useful(g, c, r.act));
    if (rule) { const what = act(g, c, rule.act, true); c.ruled = g.cycle; if (what) { say('info', `Rule: ${what}`); moved = true; } if (rule.act === 'end') continue; }
    c.m = clamp(c.m + (moodTarget(g, c) - c.m) * P.MOOD_PULL);
    if (c.m < c.pa) {
      if (next(g.rng) > 0.6 || (c.st >= 2 && !opened(g, 'people'))) continue; // nobody walks out before you can see who they are
      c.st++;
      const why = c.lim || c.capped ? 'limit' : planOf(g, c.p).price > TECH[techOf(g, c)].price * 1.15 ? 'price' : 'service';
      if (c.st === 1) { remember(g, c, `Complained about ${why === 'service' ? 'the service' : why === 'price' ? 'the price' : 'being slowed'}`); }
      else if (c.st === 2) { const text = pick(g.rng, P.REVIEWS_BAD[why]); review(g, c, c.m < c.pa - 10 ? 1 : 2, text); remember(g, c, 'Wrote a bad review'); say('ticket', `Review by ${c.n}: ${text}`); }
      else if (c.st === 3) { c.out = g.t + P.LEAVE_NOTICE_S; remember(g, c, 'Asked to cancel'); }
    } else if (c.m > c.pa + 10 && c.st) { c.st = c.st >= 3 ? 1 : c.st - 1; c.out = 0; }
    else if (c.m > 76 && c.d.length >= 7 && next(g.rng) < P.REFER) {
      g.refer.push(c.z); remember(g, c, 'Recommended you to a neighbor');
      if (next(g.rng) < 0.5) review(g, c, 5, pick(g.rng, P.REVIEWS_GOOD));
    }
  }
  if (hour === 0) g.word *= P.WORD_KEEP;
  return moved;
}
/** a zone changed technology: everyone there gets the plan that suits the new line */
export function rehome(g: Game, zone: number, tech: Tech) {
  for (const c of g.people) if (c.z === zone && !planOf(g, c.p).on.includes(lineOf(tech))) { c.p = choose(g, g.rng, tech, ZONES[zone].income, c.nx + c.ev > 0); remember(g, c, `Moved to ${TECH[tech].name.toLowerCase()}, on ${planOf(g, c.p).name}`); }
}

// ---- plans --------------------------------------------------------------------------------------------
export interface PlanView { subs: number; money: number; hit: number; share: number; lines: { line: P.Line; before: number; after: number }[]; upset: number }
/** what a change to the menu would do: to the people on it, and to those who might join */
export function planPreview(g: Game, p: P.Plan): PlanView {
  const old = g.plans.find((x) => x.id === p.id), mine = old ? g.people.filter((c) => c.p === old.id) : [], rest = g.plans.filter((x) => x.id !== p.id);
  const avg = (plans: P.Plan[], line: P.Line) => { const t: Tech = line === 'copper' ? 'dsl' : line === 'shared' ? 'radio' : 'poles'; return [1, 2, 3].reduce((a, i) => a + menuPull({ plans }, t, i), 0) / 3; };
  const over = p.cap ? mine.filter((c) => monthly(c) > p.cap) : [];
  const up = old ? p.price - old.price : 0;
  const fees = p.at === 'fee' ? over.reduce((a, c) => a + Math.ceil((monthly(c) - p.cap) / 100) * P.OVERAGE, 0) : 0;
  const hurt = mine.filter((c) => { const t = TECH[techOf(g, c)], inc = ZONES[c.z].income; return up > 0 && c.m >= c.pa + 4 && c.m - ((up / t.price) * P.PRICE_MOOD[inc - 1]) < c.pa + 4; }).length + (p.at === 'slow' ? over.length : 0);
  return { subs: mine.length, money: up * mine.length + fees, hit: over.length, share: mine.length ? over.length / mine.length : 0, upset: Math.min(mine.length, hurt), lines: P.LINES.map((l) => ({ line: l.id, before: avg(g.plans, l.id), after: avg([...rest, p], l.id) })) };
}
export const validPlan = (p: P.Plan) => typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 14 && p.price >= P.PRICE.min && p.price <= P.PRICE.max && P.SPEEDS.includes(p.speed) && P.CAPS.includes(p.cap) && p.at in P.AT_CAP && p.on.every((l) => P.LINES.some((x) => x.id === l));
export function setPlan(g: Game, p: P.Plan): boolean {
  if (!validPlan(p)) return false;
  const i = g.plans.findIndex((x) => x.id === p.id), clean: P.Plan = { id: i >= 0 ? p.id : Math.max(0, ...g.plans.map((x) => x.id)) + 1, name: p.name.trim(), price: p.price, speed: p.speed, cap: p.cap, at: p.cap ? p.at : 'nothing', on: [...p.on] };
  if (i < 0) { if (g.plans.length >= P.MAX_PLANS) return false; g.plans.push(clean); return true; }
  const old = g.plans[i]; g.plans[i] = clean;
  for (const c of g.people) if (c.p === clean.id) {
    if (clean.price > old.price) { c.m -= ((clean.price - old.price) / old.price) * 45; remember(g, c, `Price went from $${old.price} to $${clean.price}`); }
    if (clean.price < old.price) c.m += 4;
    if (clean.cap && (!old.cap || clean.cap < old.cap) && monthly(c) > clean.cap * 0.8) { c.m -= 4; remember(g, c, `Told about a ${clean.cap} GB cap`); }
  }
  return true;
}
export const ticketText = (r: RngState, cause: keyof typeof TICKETS, recent: string[]) => pick(r, TICKETS[cause].filter((x) => !recent.includes(x)));
