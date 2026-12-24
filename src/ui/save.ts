// Browser saves, versioned, with export and import. A save is the whole Game as JSON.
import { SECTORS, SAMPLES_PER_CYCLE } from '../data/balance';
import { SAVE_VERSION } from '../sim/engine';
import type { Game } from '../sim/types';

const KEY = 'glass-lines-save';
const OPT = 'glass-lines-options';
const STARS = 'glass-lines-stars';
interface SaveFile { game: 'glass-lines'; version: number; savedAt: string; state: Game }

/** turns a version-n state into n+1. Add an entry whenever SAVE_VERSION goes up. */
const MIGRATIONS: Record<number, (s: any) => any> = {};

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
    && Array.isArray(s.sectors) && s.sectors.length === SECTORS.length && s.sectors.every((x: any, i: number) => x.id === SECTORS[i].id)
    && Array.isArray(s.samples) && s.samples.length <= SAMPLES_PER_CYCLE && Array.isArray(s.log) && Array.isArray(s.events) && Array.isArray(s.calls);
  if (!ok) throw new Error('That save is damaged.');
  return s as Game;
}
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };

export const autosave = (g: Game) => g.mode === 'week' && put(KEY, encode(g));
export function loadSave(): Game | null { const r = get(KEY); if (!r) return null; try { return decode(r); } catch { return null; } }

export interface Options { slowOnAlarm: boolean }
export const loadOptions = (): Options => { try { return { slowOnAlarm: true, ...JSON.parse(get(OPT) ?? '{}') }; } catch { return { slowOnAlarm: true }; } };
export const saveOptions = (o: Options) => put(OPT, JSON.stringify(o));
export const loadStars = (): Record<string, number> => { try { return JSON.parse(get(STARS) ?? '{}'); } catch { return {}; } };
export function saveStars(id: string, n: number) { const s = loadStars(); if ((s[id] ?? 0) < n) { s[id] = n; put(STARS, JSON.stringify(s)); } }
