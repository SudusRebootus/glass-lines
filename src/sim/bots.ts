// Scripted players for balancing and tests. Called every 5 game minutes.
import { CYCLE_S, DAY_S } from '../data/balance';
import { burstLeftMin } from './billing';
import { apply, callDef, reputation, run } from './engine';
import { forecastTotal } from './traffic';
import type { Game } from './types';

export type Bot = (g: Game) => void;
const all = (g: Game, streaming: 'full' | 'hd' | 'sd', downloads: 'open' | 'slow' | 'hold') => {
  apply(g, { k: 'stream', sector: 'all', v: streaming });
  apply(g, { k: 'downloads', sector: 'all', v: downloads });
};
const hour = (g: Game) => (g.t % DAY_S) / 3600;

export const BOTS: Record<string, Bot> = {
  /** never touches anything */
  idle: () => {},
  /** hands the board to Dale on the first evening */
  dale: (g) => { apply(g, { k: 'auto', on: true }); },
  /** one good move, then nothing */
  spareOnly: (g) => { apply(g, { k: 'spare', to: 'east' }); },
  /** limits everything as hard as possible all evening, every evening */
  strangler: (g) => { const h = hour(g); all(g, h > 17 && h < 23 ? 'sd' : 'full', h > 17 && h < 23 ? 'hold' : 'open'); },
  /** buys every upgrade it can and otherwise does nothing */
  spender: (g) => { apply(g, { k: 'spare', to: 'east' }); for (const l of ['backhaul', 'east', 'north', 'south']) apply(g, { k: 'upgrade', link: l }); },
  /** holds every download from 17:00, lets go late, one sector at a time, and ignores everything else */
  setAndForget: (g) => {
    const h = hour(g);
    apply(g, { k: 'spare', to: 'east' });
    g.sectors.forEach((s, i) => {
      const letGo = (23 + i * 0.75) % 24;
      const held = h >= 17 || h < letGo - 23 ? !(h >= letGo && letGo >= 23) : false;
      apply(g, { k: 'downloads', sector: s.id, v: held ? 'hold' : 'open' });
    });
  },
  /** plays it properly: spare on East, fills the pipe without tipping it, bursts on event nights, answers the phone */
  sensible: (g) => {
    apply(g, { k: 'spare', to: 'east' });
    const day = Math.floor((g.t % CYCLE_S) / DAY_S), today = Math.floor(g.t / DAY_S);
    const left = burstLeftMin(g.samples, g.commit);
    const f = g.flow;
    const later = g.events.filter((e) => Math.floor(e.start / DAY_S) > today && e.def !== 'rain').length;
    const keep = g.mode === 'week' ? later * 95 + (day < 6 ? 40 : 0) : 0;
    const cap = f.backhaul.cap;
    // may we go above the commit right now? then fill the backhaul; if not, stay just under the commit
    const burst = left > keep + 10;
    apply(g, { k: 'hold', on: false });
    const room = burst ? cap * 0.9 : Math.min(cap * 0.9, g.commit * 0.955);
    if (g.events.some((e) => (e.def === 'final' || e.def === 'rain') && e.start - g.t < 2400 && g.t < e.start)) apply(g, { k: 'lease' });
    const soon = forecastTotal(g, g.t + 900, true) - forecastTotal(g, g.t, true);
    const total = f.backhaul.offered + Math.max(0, soon);
    // fairest first: tighten the fullest sector, loosen the one with the longest queue
    const worst = g.sectors.map((_, i) => i).sort((a, b) => f.sectors[b].offered - f.sectors[a].offered);
    if (total > room * 0.97) {
      const i = worst.find((x) => g.sectors[x].downloads !== 'hold') ?? -1;
      if (i >= 0) apply(g, { k: 'downloads', sector: g.sectors[i].id, v: g.sectors[i].downloads === 'open' ? 'slow' : 'hold' });
      else { const j = worst.find((x) => g.sectors[x].streaming === 'full') ?? (total > room * 1.02 ? worst.find((x) => g.sectors[x].streaming === 'hd') : undefined); if (j !== undefined) apply(g, { k: 'stream', sector: g.sectors[j].id, v: g.sectors[j].streaming === 'full' ? 'hd' : 'sd' }); }
    } else if (total < room * 0.86) {
      const sd = g.sectors.find((s) => s.streaming === 'sd'), hd = g.sectors.find((s) => s.streaming === 'hd');
      if (sd) apply(g, { k: 'stream', sector: sd.id, v: 'hd' });
      else {
        const gain = (i: number, v: number) => Math.min(g.sectors[i].backlog / 4500, 150) * v;
        const cand = g.sectors.map((s, i) => ({ s, i })).filter((x) => x.s.downloads !== 'open').sort((a, b) => b.s.backlog - a.s.backlog)
          .find((x) => { const add = gain(x.i, x.s.downloads === 'hold' ? 0.31 : 0.65) + 12; return total + add < room * 0.95 && f.sectors[x.i].offered + add < f.sectors[x.i].cap * 0.9; });
        if (cand) apply(g, { k: 'downloads', sector: cand.s.id, v: cand.s.downloads === 'hold' ? 'slow' : 'open' });
        else if (hd && total < room * 0.72) apply(g, { k: 'stream', sector: hd.id, v: 'full' });
      }
    }
    g.sectors.forEach((s, i) => { if (f.sectors[i].u > 0.92) apply(g, { k: 'downloads', sector: s.id, v: s.downloads === 'open' ? 'slow' : 'hold' }); });
    for (const c of [...g.calls]) {
      const o = callDef(c.def).options;
      const best = o.map((x, i) => ({ i, v: (x.goodwill ?? 0) + (x.promise ? x.promise.win * 0.4 : 0) + (x.cash ?? 0) / 60 })).sort((a, b) => b.v - a.v)[0];
      apply(g, { k: 'call', uid: c.uid, choice: best.i });
    }
  },
};

/** play until the report; returns the finished game */
export function playOut(g: Game, bot: Bot): Game {
  while (g.phase === 'run') { bot(g); run(g, 30); }
  return g;
}
export { forecastTotal, reputation };
