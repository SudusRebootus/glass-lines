// Seeded randomness (mulberry32, as in Sixty Hertz) with its state kept in the save,
// so a loaded game continues exactly as the original would have.
export interface RngState { a: number }

export function next(r: RngState): number {
  r.a = (r.a + 0x6d2b79f5) | 0;
  let t = Math.imul(r.a ^ (r.a >>> 15), 1 | r.a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function gauss(r: RngState): number {
  let u = 0;
  while (u === 0) u = next(r);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next(r));
}

export const range = (r: RngState, lo: number, hi: number) => lo + (hi - lo) * next(r);
export const pick = <T>(r: RngState, xs: readonly T[]): T => xs[Math.floor(next(r) * xs.length)];
