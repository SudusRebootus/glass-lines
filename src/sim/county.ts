// Geometry of the county: the road graph, shortest routes, crossings and radio reach.
import { JUNCTIONS, KM_PER_UNIT, RAIL, RIVER, ROADS, ZONES } from '../data/county';
import { RADIO_REACH, SIGNAL_LOSS, SIGNAL_MIN } from '../data/tech';

export type Pt = [number, number];
export interface Edge { key: string; a: string; b: string; highway: boolean; pts: Pt[]; km: number; crossings: number }

export const VERTS: Record<string, Pt> = { ...JUNCTIONS, ...Object.fromEntries(ZONES.map((z) => [z.id, [z.x, z.y] as Pt])) };
export const edgeKey = (a: string, b: string) => (a < b ? `${a}-${b}` : `${b}-${a}`);
export const zoneIndex = (id: string) => ZONES.findIndex((z) => z.id === id);
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };

const cross = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
const hits = (a: Pt, b: Pt, c: Pt, d: Pt) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
function crossings(pts: Pt[]): number {
  let n = 0;
  for (const line of [RIVER, RAIL]) {
    let c = 0;
    for (let i = 1; i < pts.length; i++) for (let j = 1; j < line.length; j++) if (hits(pts[i - 1], pts[i], line[j - 1], line[j])) c++;
    n += c % 2; // clipping a bend and coming back does not count
  }
  return n;
}

/** country roads bend a little; the bend is fixed by the road's name */
export const EDGES: Edge[] = ROADS.map(([a, b, kind]) => {
  const p = VERTS[a], q = VERTS[b], key = edgeKey(a, b);
  const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
  const bend = (hash(key) - 0.5) * (kind === 'h' ? 0.1 : 0.24) * len;
  const m: Pt = [(p[0] + q[0]) / 2 - (dy / len) * bend, (p[1] + q[1]) / 2 + (dx / len) * bend];
  const pts: Pt[] = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10, u = 1 - t; pts.push([u * u * p[0] + 2 * u * t * m[0] + t * t * q[0], u * u * p[1] + 2 * u * t * m[1] + t * t * q[1]]); }
  let km = 0;
  for (let i = 1; i < pts.length; i++) km += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * KM_PER_UNIT;
  return { key, a, b, highway: kind === 'h', pts, km, crossings: crossings(pts) };
});
export const EDGE: Record<string, Edge> = Object.fromEntries(EDGES.map((e) => [e.key, e]));
const NEXT: Record<string, { to: string; e: Edge }[]> = {};
for (const e of EDGES) { (NEXT[e.a] ??= []).push({ to: e.b, e }); (NEXT[e.b] ??= []).push({ to: e.a, e }); }

/** cheapest road route; `weight` lets a caller prefer or forbid roads. Null when there is none */
export function route(from: string, to: string, weight: (e: Edge) => number = (e) => e.km + e.crossings * 1.2): string[] | null {
  const dist: Record<string, number> = { [from]: 0 }, prev: Record<string, string> = {}, open = new Set([from]);
  while (open.size) {
    let v = '';
    for (const x of open) if (!v || dist[x] < dist[v]) v = x;
    if (v === to) break;
    open.delete(v);
    for (const { to: n, e } of NEXT[v]) { const d = dist[v] + weight(e); if (d < (dist[n] ?? Infinity)) { dist[n] = d; prev[n] = v; open.add(n); } }
  }
  if (dist[to] === undefined || dist[to] === Infinity) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev[path[0]]);
  return path;
}
export const pathEdges = (path: readonly string[]): Edge[] => path.slice(1).map((v, i) => EDGE[edgeKey(path[i], v)]);
export const pathKm = (path: readonly string[]) => pathEdges(path).reduce((a, e) => a + e.km, 0);
/** the route as one line of points, in travel order */
export function pathPoints(path: readonly string[]): Pt[] {
  const out: Pt[] = [];
  pathEdges(path).forEach((e, i) => { const p = e.a === path[i] ? e.pts : [...e.pts].reverse(); out.push(...(i ? p.slice(1) : p)); });
  return out;
}
/** the point a share f of the way along */
export function along(pts: readonly Pt[], f: number): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  let left = Math.max(0, Math.min(1, f)) * total;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (left <= d && d > 0) return [pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * left) / d, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * left) / d];
    left -= d;
  }
  return pts[pts.length - 1];
}

/** radio signal in one zone from a tower in another, 0 to 1 */
export function signal(tower: string, zone: string): number {
  const a = VERTS[tower], z = ZONES[zoneIndex(zone)];
  const d = Math.hypot(a[0] - z.x, a[1] - z.y);
  const s = 1.12 - d / RADIO_REACH - (tower === zone ? 0 : SIGNAL_LOSS[z.terrain]);
  return Math.max(0, Math.min(1, s));
}
export const reached = (tower: string): string[] => ZONES.filter((z) => signal(tower, z.id) >= SIGNAL_MIN).map((z) => z.id);
