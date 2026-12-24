// How a link behaves as it fills. Pure functions, covered by tests.
import { BASE_MS, QUEUE_MS, U_CAP } from '../data/balance';

/** extra delay one link adds at utilization u: climbs slowly, then suddenly */
export function queueMs(u: number): number {
  const x = Math.min(U_CAP, Math.max(0, u));
  return (QUEUE_MS * x) / (1 - x);
}

/** delay across a path: one base, plus the queue at every link on the way */
export function pathMs(us: readonly number[]): number {
  let ms = BASE_MS;
  for (const u of us) ms += queueMs(u);
  return ms;
}

/** share of traffic a link drops once it is asked for more than it has */
export function overflow(offered: number, cap: number): number {
  if (offered <= 0) return 0;
  return cap <= 0 ? 1 : Math.max(0, 1 - cap / offered);
}

/** the value the worst-off `share` of customers see: largest v with at least that many customers at or above it */
export function worstOff(groups: readonly { v: number; n: number }[], share: number): number {
  const total = groups.reduce((a, g) => a + g.n, 0);
  const sorted = [...groups].sort((a, b) => b.v - a.v);
  let seen = 0;
  for (const g of sorted) {
    seen += g.n;
    if (g.n > 0 && seen >= total * share) return g.v;
  }
  return 0;
}
