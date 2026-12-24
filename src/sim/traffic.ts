// What the town asks for: smooth daily curves, plus events, plus a wandering noise term.
import {
  CLASSES, CURVES, CYCLE_S, DAY_MUL, DAY_S, DOWNLOAD_PASS, STREAM_PASS, WEEKEND_DAY_MUL,
  type TrafficClass,
} from '../data/balance';
import { EVENTS, type EventDef } from '../data/events';
import { NIGHT_CURVE } from '../data/people';
import type { EventInst, Game } from './types';

export const eventDef = (id: string): EventDef => EVENTS.find((e) => e.id === id)!;
const smooth = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

/** how strong an event is at time t. `real` includes the surprise the forecast does not know about */
export function eventStrength(e: EventInst, t: number, real: boolean): number {
  const d = eventDef(e.def);
  const x = (t - e.start - (real ? e.shift : 0)) / (e.end - e.start);
  if (x <= 0 || x >= 1) return 0;
  return smooth(x / d.ramp) * smooth((1 - x) / d.ramp) * (real ? e.mag : 1);
}
function spikeStrength(e: EventInst, d: EventDef, t: number, real: boolean): number {
  if (!d.spike) return 0;
  const h = (t - e.start - (real ? e.shift : 0)) / 3600 - d.spike.atH;
  if (h <= 0 || h >= d.spike.lenH) return 0;
  return smooth((h / d.spike.lenH) * 4) * smooth((1 - h / d.spike.lenH) * 4) * (real ? e.mag : 1);
}

export function curveAt(c: TrafficClass, t: number): number {
  const h = ((t % DAY_S) + DAY_S) % DAY_S / 3600;
  const i = Math.floor(h);
  const f = (1 - Math.cos(Math.PI * (h - i))) / 2;
  const base = CURVES[c][i] * (1 - f) + CURVES[c][(i + 1) % 24] * f;
  const day = Math.floor(t / DAY_S) % 7;
  let m = DAY_MUL[day];
  if (day >= 5 && c !== 'work') m *= 1 + (WEEKEND_DAY_MUL - 1) * smooth((h - 7.5) / 2) * smooth((18 - h) / 2);
  if (day >= 5 && c === 'work') m *= 0.35;
  return Math.min(1.12, base * m);
}

const lerp = (xs: readonly number[], h: number) => { const i = Math.floor(h) % 24, f = h - Math.floor(h); return xs[i] * (1 - f) + xs[(i + 1) % 24] * f; };
/** 1 while evening limits apply (18:00 to 23:00), easing in and out over half an hour */
const eveningAt = (h: number) => smooth((h - 17.75) * 2) * smooth((23.25 - h) * 2);
/** Mbps one segment asks for in one class, before any shaping. Weights are cached on the segment */
export function demand(g: Pick<Game, 'events' | 'sectors'>, s: number, c: number, t: number, real: boolean): number {
  const sec = g.sectors[s], cls = CLASSES[c];
  const h = (((t % DAY_S) + DAY_S) % DAY_S) / 3600, eve = eveningAt(h);
  let v = (sec.w[c] * (1 - eve) + sec.wp[c] * eve) * curveAt(cls, t);
  if (cls === 'downloads') v += sec.night * lerp(NIGHT_CURVE, h);
  if (real) v *= Math.max(0.5, 1 + sec.noise[c]);
  for (const e of g.events) {
    if (t < e.start - 7200 || t > e.end + 7200) continue;
    const d = eventDef(e.def), w = sec.ev[e.def] ?? 0;
    const a = d.add?.[cls];
    if (a) v += w * a * eventStrength(e, t, real);
    const b = d.spike?.add[cls];
    if (b) v += w * b * spikeStrength(e, d, t, real);
  }
  return v;
}

/** share of radio capacity the weather leaves standing */
export function weatherFactor(g: Pick<Game, 'events'>, t: number, real: boolean): number {
  let f = 1;
  for (const e of g.events) {
    const d = eventDef(e.def);
    if (d.backhaul !== undefined) f *= 1 - (1 - d.backhaul) * Math.min(1.1, eventStrength(e, t, real));
  }
  return f;
}

/** forecast for one sector. With `shaped`, the limits set right now are applied */
export function forecastSector(g: Game, s: number, t: number, shaped = false): number {
  let sum = 0;
  for (let c = 0; c < CLASSES.length; c++) {
    let v = demand(g, s, c, t, false);
    if (shaped && CLASSES[c] === 'streaming') v *= STREAM_PASS[g.sectors[s].streaming];
    if (shaped && CLASSES[c] === 'downloads') v *= DOWNLOAD_PASS[g.sectors[s].downloads];
    sum += v;
  }
  return sum;
}
export function forecastTotal(g: Game, t: number, shaped = false): number {
  let sum = 0;
  for (let s = 0; s < g.sectors.length; s++) sum += forecastSector(g, s, t, shaped);
  return sum;
}

/** forecast on any link, following the routes traffic takes right now */
export function forecastLink(g: Game, id: string, t: number, shaped = false): number {
  const i = g.links.findIndex((l) => l.id === id), s = g.sectors.findIndex((x) => x.id === id);
  if (s >= 0) return forecastSector(g, s, t, shaped);
  if (i < 0) return forecastTotal(g, t, shaped);
  return g.sectors.reduce((a, _, k) => a + (g.flow.via[k]?.includes(i) ? forecastSector(g, k, t, shaped) : 0), 0);
}

/** forecast minutes above the commit on each day of this cycle, as if nothing were limited */
export function burstOutlook(g: Game): number[] {
  const start = Math.floor(g.t / CYCLE_S) * CYCLE_S;
  return DAY_MUL.map((_, d) => {
    let min = 0;
    for (let q = 0; q < 96; q++) {
      const t = start + d * DAY_S + q * 900 + 450;
      if (t > g.t && forecastTotal(g, t) > g.commit) min += 15;
    }
    return min;
  });
}
