// Growing the network: what a build costs, what it should earn, and who signs up.
import { COMMIT_PRICE, CLASSES, PER_HOME } from '../data/balance';
import { MIX, ZONES } from '../data/county';
import * as T from '../data/tech';
import { likelyPlan, menuPull, speedUse } from './people';
import { edgeKey, pathEdges, reached, route, signal, VERTS, zoneIndex, type Edge } from './county';
import type { Game, Link, NetNode } from './types';

const PEAK_HOME = CLASSES.reduce((a, c) => a + PER_HOME[c], 0);
export const usesRoute = (t: T.Tech) => T.TECH[t].perKm > 0;
export const nodeById = (g: Game, id: string): NetNode | undefined => g.nodes.find((n) => n.id === id);
/** roads that already carry one of our lines */
export function ownedEdges(g: Game): Set<string> {
  const s = new Set<string>();
  for (const l of g.links) for (const e of pathEdges(l.path)) s.add(e.key);
  return s;
}
export const validPath = (p: readonly string[], from: string, to: string) =>
  p.length > 1 && p[0] === from && p[p.length - 1] === to && pathEdges(p).every(Boolean) && new Set(p.slice(1).map((v, i) => edgeKey(p[i], v))).size === p.length - 1;

/** the line that ties a node to the network */
export const primaryLink = (g: Game, node: string): Link | undefined => g.links.find((l) => l.a === node && !l.ring);
/** a ring only helps if it does not share a road with the lines it is backing up */
export function ringForbidden(g: Game, node: string): Set<string> {
  const s = new Set<string>();
  for (let n: string | undefined = node; n && n !== 'office';) { const l = primaryLink(g, n); if (!l) break; for (const e of pathEdges(l.path)) s.add(e.key); n = l.b; }
  return s;
}
/** nodes at or behind this one: closing a ring to any of them would protect nothing */
export function behind(g: Game, node: string): Set<string> {
  const s = new Set([node]);
  for (let grew = true; grew;) { grew = false; for (const l of g.links) if (!l.ring && s.has(l.b) && !s.has(l.a)) { s.add(l.a); grew = true; } }
  return s;
}

/** our own site inside a zone, if there is one */
export const nodeAt = (g: Game, zone: string): NetNode | undefined => g.nodes.find((n) => n.at === zone);
const dist = (a: string, b: string) => Math.hypot(VERTS[a][0] - VERTS[b][0], VERTS[a][1] - VERTS[b][1]);
/** where a line of this kind may start, nearest first */
export function starts(g: Game, zone: string, tech: T.Tech, ring = false): NetNode[] {
  if (tech === 'dsl') return [g.nodes[0]];
  const own = nodeAt(g, zone); if (ring && !own) return [];
  const bad = own ? behind(g, own.id) : new Set<string>();
  return g.nodes.filter((n) => !bad.has(n.id) && !n.dsl && n.at !== zone && (tech !== 'radio' || dist(n.at, zone) <= T.DISH_REACH))
    .sort((a, b) => dist(a.at, zone) - dist(b.at, zone));
}
/** why this cannot be built here right now, or '' */
export function buildProblem(g: Game, zone: string, tech: T.Tech, ring = false): string {
  const z = g.zones[zoneIndex(zone)], own = nodeAt(g, zone);
  if (g.projects.some((p) => p.zone === zone)) return 'A crew is already working here';
  if (g.projects.length >= T.CREWS) return 'Both crews are busy';
  if (ring) {
    if (!usesRoute(tech)) return 'A ring has to be a cable in the ground or on poles';
    if (!own || own.dsl) return 'Only a site with its own line can have a ring';
    if (g.links.some((l) => l.ring && l.a === own.id)) return 'This site already has its ring';
  } else {
    if (z.seg === `${zone}:${tech}`) return 'Already built here';
    const now = g.sectors.find((s) => s.id === z.seg);
    if (now && T.TECH[tech].appeal <= T.TECH[now.tech].appeal && !(tech === now.tech && now.node === 'tower')) return 'No better than what is here now';
  }
  if (!ring && !menuPull(g, tech, 2)) return 'None of your plans is sold on this kind of line';
  if (!starts(g, zone, tech, ring).length) return tech === 'radio' ? 'No site of yours within dish range. Build one closer first' : 'Nothing to connect it to';
  return '';
}
const buildWeight = (own: Set<string>, ban?: Set<string>) => (e: Edge) => (ban?.has(e.key) ? Infinity : e.km * (own.has(e.key) ? T.SHARED_EDGE : 1) + e.crossings * 1.2);
/** the cheapest route from one node, or from the nearest one */
export function bestRoute(g: Game, zone: string, tech: T.Tech, ring = false, from?: string): { from: string; path: string[] } | null {
  const sites = starts(g, zone, tech, ring);
  if (!usesRoute(tech)) {
    // a hop straight to the office keeps traffic off the shared backhaul
    const n = sites.find((x) => x.id === from) ?? sites.find((x) => x.id === 'office') ?? sites[0];
    return n ? { from: n.id, path: [] } : null;
  }
  const own = ownedEdges(g), ban = ring ? ringForbidden(g, nodeAt(g, zone)?.id ?? '') : undefined, w = buildWeight(own, ban);
  let best: { from: string; path: string[]; d: number } | null = null;
  for (const n of sites) {
    if (from && n.id !== from) continue;
    const p = route(n.at, zone, w); if (!p) continue;
    const d = pathEdges(p).reduce((a, e) => a + w(e), 0);
    if (!best || d < best.d) best = { from: n.id, path: p, d };
  }
  return best && { from: best.from, path: best.path };
}

/** the player's own route: the cheapest way that also passes one chosen junction */
export function routeVia(g: Game, zone: string, tech: T.Tech, ring: boolean, from: string | undefined, via: string | undefined): { from: string; path: string[] } | null {
  const best = bestRoute(g, zone, tech, ring, from);
  if (!best || !via || !usesRoute(tech)) return best;
  const start = nodeById(g, best.from)!.at, own = ownedEdges(g);
  const w = buildWeight(own, ring ? ringForbidden(g, nodeAt(g, zone)?.id ?? '') : undefined);
  const a = route(start, via, w); if (!a) return best;
  const used = new Set(pathEdges(a).map((e) => e.key)), b = route(via, zone, (e) => (used.has(e.key) ? Infinity : w(e)));
  if (!b) return best;
  const path = [...a, ...b.slice(1)];
  return validPath(path, start, zone) ? { from: best.from, path } : best;
}

export function buildCost(g: Game, zone: string, tech: T.Tech, path: readonly string[], ring = false): { cost: number; days: number; km: number; crossings: number } {
  const t = T.TECH[tech], own = ownedEdges(g), z = g.zones[zoneIndex(zone)];
  let km = 0, eff = 0, x = 0;
  for (const e of usesRoute(tech) ? pathEdges(path) : []) { km += e.km; const mine = own.has(e.key); eff += e.km * (mine ? T.SHARED_EDGE : 1); if (!mine) x += e.crossings; }
  const cost = (ring ? 2500 : t.site + t.perHome * z.homes) + t.perKm * eff + x * T.CROSSING.cost;
  // the pole owners answer faster when the county likes you
  const slow = tech === 'poles' && g.sectors.reduce((a, s) => a + s.goodwill * s.homes, 0) / Math.max(1, g.people.length) + g.word < 45 ? 1.5 : 0;
  const days = slow + (ring ? 1 : t.days) + (t.kmPerDay ? eff / t.kmPerDay : 0) + x * T.CROSSING.days;
  return { cost: Math.round(cost / 50) * 50, days: Math.round(days * 2) / 2, km, crossings: x };
}

/** zones a new site would serve: its own, plus open neighbors in reach of a tower */
export function wouldServe(g: Game, zone: string, tech: T.Tech): string[] {
  return tech === 'radio' ? reached(zone).filter((z) => z === zone || !g.zones[zoneIndex(z)].seg) : [zone];
}
/** homes likely to sign up in the end, on this technology and with this goodwill */
export function interest(g: Pick<Game, 'zones' | 'plans'>, zone: string, tech: T.Tech, goodwill: number, sig: number, better = false): number {
  const i = zoneIndex(zone), d = ZONES[i], z = g.zones[i];
  const appeal = Math.min(1, T.TECH[tech].appeal * (better ? 1.2 : 1));
  return z.homes * T.TAKE_BASE * appeal * (1 - T.TAKE_VASTBAND * d.vastband) * T.TAKE_INCOME[tech][d.income - 1] * (0.6 + 0.4 * sig) * (0.5 + goodwill / 140) * menuPull(g, tech, d.income);
}
/** what one more customer leaves after running costs and the uplink they fill */
export const margin = (g: Game, zone: string, tech: T.Tech) => {
  const t = T.TECH[tech], m = MIX[ZONES[zoneIndex(zone)].kind];
  const peak = CLASSES.reduce((a, c) => a + PER_HOME[c] * m[c], 0) / PEAK_HOME;
  const p = likelyPlan(g, tech, ZONES[zoneIndex(zone)].income);
  return p ? p.price - t.perSub - PEAK_HOME * peak * speedUse(p, tech) * COMMIT_PRICE : 0;
};

export interface Outlook { serves: string[]; lo: number; hi: number; profitLo: number; profitHi: number; paybackLo: number; paybackHi: number; anchor: number }
export function outlook(g: Game, zone: string, tech: T.Tech, cost: number, goodwill: number): Outlook {
  const serves = wouldServe(g, zone, tech);
  let lo = 0, hi = 0, pLo = -T.TECH[tech].rent, pHi = pLo;
  for (const id of serves) {
    const zi = zoneIndex(id), z = g.zones[zi], known = z.survey > 0 && z.survey <= g.t;
    const mid = interest(g, id, tech, goodwill, tech === 'radio' ? signal(zone, id) : 1) * (known ? z.luck : 1), spread = known ? T.SURVEYED : T.UNSURVEYED;
    const has = z.seg ? z.subs : 0, old = g.sectors.find((s) => s.id === z.seg);
    const a = Math.max(0, mid * (1 - spread) - has), b = Math.max(0, mid * (1 + spread) - has), m = margin(g, id, tech);
    lo += a; hi += b; pLo += a * m; pHi += b * m;
    if (old) { const gain = has * (m - margin(g, id, old.tech)); pLo += gain; pHi += gain; }
  }
  const an = ZONES[zoneIndex(zone)].anchor;
  const anchor = an && !an.ring && !g.zones[zoneIndex(zone)].contract && T.TECH[tech].appeal >= 0.9 ? an.fee - an.mbps * 0.3 * COMMIT_PRICE : 0;
  pLo += anchor; pHi += anchor;
  const pay = (p: number) => (p > 0 ? cost / p : Infinity);
  return { serves, lo: Math.round(lo), hi: Math.round(hi), profitLo: pLo, profitHi: pHi, paybackLo: pay(pHi), paybackHi: pay(pLo), anchor };
}
export const owed = (g: Game) => g.loans.reduce((a, l) => a + l.principal, 0);
export const loanPayment = (principal: number) => Math.round(principal / T.LOAN.cycles + principal * T.LOAN.rate);
/** what these signups would add at the evening peak, and where the uplink would stand */
export const peakPerSub = (g: Game, zone: string, tech: T.Tech) => { const m = MIX[ZONES[zoneIndex(zone)].kind], p = likelyPlan(g, tech, ZONES[zoneIndex(zone)].income); return !p ? 0 : CLASSES.reduce((a, c) => a + PER_HOME[c] * m[c], 0) * speedUse(p, tech) * 0.96; };
export const coverage = (g: Game) => { let a = 0, b = 0; for (const z of g.zones) { b += z.homes; if (z.seg) a += z.homes; } return a / b; };
/** can we still borrow this much? */
export const canBorrow = (g: Game, principal: number) => owed(g) + principal <= T.LOAN.max;
