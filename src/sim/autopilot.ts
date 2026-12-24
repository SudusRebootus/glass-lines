// "Auto all": Dale runs the traffic board. Safe and heavy-handed, so a player who pays
// attention does better. Returns commands, exactly like a player would send.
import { CYCLE_S, DAY_S } from '../data/balance';
import { burstUsed, freeSamples } from './billing';
import type { Command, Game } from './types';

const STAGES = [
  { streaming: 'full', downloads: 'open' },
  { streaming: 'full', downloads: 'slow' },
  { streaming: 'hd', downloads: 'hold' },
  { streaming: 'sd', downloads: 'hold' },
] as const;

export function autopilot(g: Game): Command[] {
  const out: Command[] = [];
  const day = Math.floor((g.t % CYCLE_S) / DAY_S);
  const used = burstUsed(g.samples, g.commit);
  const hold = used >= (freeSamples() * (day + 1)) / 7 - 1;
  if (hold !== g.hold) out.push({ k: 'hold', on: hold });
  g.sectors.forEach((s, i) => {
    const u = Math.max(g.flow.uplink.u, g.flow.sectors[i].u, ...(g.flow.via[i] ?? []).map((k) => g.flow.links[k].u));
    if (u > 0.88) s.autoStage = Math.min(3, s.autoStage + 1);
    else if (u < 0.66) s.autoStage = Math.max(0, s.autoStage - 1);
    const st = STAGES[s.autoStage];
    if (s.streaming !== st.streaming) out.push({ k: 'stream', sector: s.id, v: st.streaming });
    if (s.downloads !== st.downloads) out.push({ k: 'downloads', sector: s.id, v: st.downloads });
  });
  return out;
}
