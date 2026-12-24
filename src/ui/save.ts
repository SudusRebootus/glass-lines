// Browser saves, versioned, with export and import. A save is the whole Game as JSON.
import { CYCLE_S, SAMPLES_PER_CYCLE } from '../data/balance';
import { FIRST_PLANS } from '../data/people';
import { firstPeople } from '../sim/people';
import { computeFlow, emptyDesk, firstNetwork, refresh, SAVE_VERSION } from '../sim/engine';
import type { Game } from '../sim/types';

const KEY = 'glass-lines-save';
const OPT = 'glass-lines-options';
const STARS = 'glass-lines-stars';
interface SaveFile { game: 'glass-lines'; version: number; savedAt: string; state: Game }

/** turns a version-n state into n+1. Add an entry whenever SAVE_VERSION goes up. */
const MIGRATIONS: Record<number, (s: any) => any> = {
  // phase 1 had three fixed sectors; now they are the first segments of a network that can grow
  1: (s) => {
    const first = firstNetwork(s.seed);
    if (!Array.isArray(s.sectors) || s.sectors.length !== first.sectors.length || !Array.isArray(s.events)) throw new Error('That save is damaged.');
    const g = {
      over: '', fees: (180 * 60 * (s.phase === 'report' ? CYCLE_S : s.t % CYCLE_S)) / CYCLE_S, running: 0, installFees: 0, joined: 0, spentBuild: 0, cuts: 0, builds: 0, installsToday: 0,
      ...s, ...first, v: 2, sectors: first.sectors.map((x, i) => ({ ...x, ...s.sectors[i] })),
    };
    if (g.job) g.job.dark = g.job.link === 'backhaul' ? 300 : 600;
    if (g.report) Object.assign(g.report, { subs: 180, joined: 0, coverage: 0, builds: 0, running: 0, loans: 0, owed: 0, installs: 0, build: 0, cuts: 0, bankrupt: false });
    return g;
  },
  // phase 2 counted customers per zone; phase 3 gives each of them a name
  // phase 4 opened the abuse desk
  3: (s) => { if (s.report) Object.assign(s.report, { lost: s.over, legal: 0, fines: 0, cases: { right: 0, fair: 0, wrong: 0 } }); return { ...s, ...emptyDesk(), guided: false, v: 4 }; },
  2: (s) => {
    const g = { ...s, v: 3, plans: FIRST_PLANS.map((p) => ({ ...p, on: [...p.on] })), rules: [], reviews: [], people: [], word: 0, sour: 0, left: 0, overage: 0, refer: [], busy: {} };
    for (const x of g.sectors) Object.assign(x, { wp: [], night: 0, fees: 0 });
    if (g.report) Object.assign(g.report, { left: 0, overage: 0 });
    const r = { a: (s.seed ^ 0xface) | 0 }, first = g.zones.map((z: any) => z.subs);
    firstPeople(g, r);
    // anybody signed up in the last few weeks has no regulars among them
    for (const c of g.people) if (!['north', 'east', 'south'].includes(g.zones[c.z].seg.split(':')[0])) c.t = Math.max(0, g.t - 86400 * 10);
    if (g.people.length !== first.reduce((a: number, b: number) => a + b, 0)) throw new Error('That save is damaged.');
    refresh(g); g.flow = computeFlow(g, 0);
    return g;
  },
};

export function encode(g: Game): string {
  const f: SaveFile = { game: 'glass-lines', version: SAVE_VERSION, savedAt: new Date().toISOString(), state: g };
  return JSON.stringify(f);
}
/** throws a readable message when the file is not usable */
export function decode(raw: string): Game {
  let f: SaveFile;
  try { f = JSON.parse(raw); } catch { throw new Error('That file is not a Glass Lines save.'); }
  if (!f || f.game !== 'glass-lines' || !f.state) throw new Error('That file is not a Glass Lines save.');
  if (f.version > SAVE_VERSION) throw new Error('That save comes from a newer version of the game.');
  let s: any = f.state;
  for (let v = f.version; v < SAVE_VERSION; v++) {
    if (!MIGRATIONS[v]) throw new Error('That save is too old to open.');
    s = MIGRATIONS[v](s);
  }
  const ok = Number.isFinite(s.t) && Number.isFinite(s.cash) && Number.isFinite(s.rng?.a) && s.flow && s.today && s.dale && s.spare
    && Array.isArray(s.sectors) && s.sectors.length > 0 && Array.isArray(s.zones) && Array.isArray(s.nodes) && Array.isArray(s.links) && Array.isArray(s.projects) && Array.isArray(s.people) && Array.isArray(s.plans) && Array.isArray(s.rules) && Array.isArray(s.cases)
    && s.sectors.every((x: any) => s.nodes.some((n: any) => n.id === x.node))
    && Array.isArray(s.samples) && s.samples.length <= SAMPLES_PER_CYCLE && Array.isArray(s.log) && Array.isArray(s.events) && Array.isArray(s.calls);
  if (!ok) throw new Error('That save is damaged.');
  return s as Game;
}
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };

export const autosave = (g: Game) => g.mode === 'week' && put(KEY, encode(g));
export function loadSave(): Game | null { const r = get(KEY); if (!r) return null; try { return decode(r); } catch { return null; } }

export interface Options { slowOnAlarm: boolean; toured?: boolean }
export const loadOptions = (): Options => { try { return { slowOnAlarm: true, ...JSON.parse(get(OPT) ?? '{}') }; } catch { return { slowOnAlarm: true }; } };
export const saveOptions = (o: Options) => put(OPT, JSON.stringify(o));
export const loadStars = (): Record<string, number> => { try { return JSON.parse(get(STARS) ?? '{}'); } catch { return {}; } };
export function saveStars(id: string, n: number) { const s = loadStars(); if ((s[id] ?? 0) < n) { s[id] = n; put(STARS, JSON.stringify(s)); } }
