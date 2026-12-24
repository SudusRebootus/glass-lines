// 95th-percentile uplink billing. Traffic is sampled every 5 game minutes; at the end of
// the cycle the top 5% of samples are thrown away and the highest one left is billed.
import { SAMPLES_PER_CYCLE, BURST_SHARE, SAMPLE_S } from '../data/balance';

export const freeSamples = (n = SAMPLES_PER_CYCLE) => Math.floor(n * BURST_SHARE + 1e-9);

/** 95th percentile of a cycle. A cycle still in progress counts its missing samples as zero,
 *  so this doubles as "what the bill would be if the rest of the week stayed quiet". */
export function percentile95(samples: readonly number[], n = Math.max(samples.length, SAMPLES_PER_CYCLE)): number {
  const sorted = [...samples].sort((a, b) => b - a);
  return sorted[freeSamples(n)] ?? 0;
}

export function uplinkBill(samples: readonly number[], commit: number, commitPrice: number, overPrice: number) {
  const p95 = percentile95(samples);
  const over = Math.max(0, p95 - commit);
  return { p95, over, commitCost: commit * commitPrice, overCost: over * overPrice, total: commit * commitPrice + over * overPrice };
}

/** samples above the commit so far: each one spends 5 minutes of the burst budget */
export const burstUsed = (samples: readonly number[], commit: number) => samples.reduce((a, s) => a + (s > commit ? 1 : 0), 0);

/** minutes of free bursting left; negative once the bill has started to climb */
export const burstLeftMin = (samples: readonly number[], commit: number) =>
  ((freeSamples() - burstUsed(samples, commit)) * SAMPLE_S) / 60;
