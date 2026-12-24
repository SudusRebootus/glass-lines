import { AMBER_MS, CLASSES, DAY_S, GREEN_MS, SAMPLE_S, type TrafficClass } from '../data/balance';
import { freeSamples } from '../sim/billing';
import { backhaulCap, portCap } from '../sim/engine';
import { eventDef, forecastTotal } from '../sim/traffic';
import type { Game, Status } from '../sim/types';

export interface Palette {
  bg: string; panel: string; panel2: string; line: string; ink: string; dim: string; faint: string;
  accent: string; ok: string; warn: string; crit: string; cls: Record<TrafficClass, string>; mono: string; display: string;
}
export function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    bg: v('--bg'), panel: v('--panel'), panel2: v('--panel-2'), line: v('--line'), ink: v('--ink'), dim: v('--ink-dim'), faint: v('--ink-faint'),
    accent: v('--accent'), ok: v('--ok'), warn: v('--warn'), crit: v('--crit'), mono: v('--f-mono'), display: v('--f-display'),
    cls: Object.fromEntries(CLASSES.map((c) => [c, v(`--c-${c}`)])) as Record<TrafficClass, string>,
  };
}
export function fit(c: HTMLCanvasElement) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}
export const msColor = (P: Palette, ms: number) => (ms <= GREEN_MS ? P.ok : ms <= AMBER_MS ? P.warn : P.crit);
export const utilColor = (P: Palette, u: number) => (u < 0.85 ? P.accent : u < 0.95 ? P.warn : P.crit);
export const statusTone: Record<Status, 'ok' | 'warn' | 'crit'> = { normal: 'ok', congested: 'warn', degraded: 'crit', outage: 'crit' };

const line = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };

// ---------------------------------------------------------------------------
// Latency: scale with a pointer, and the last hour
// ---------------------------------------------------------------------------
export function drawLatency(c: HTMLCanvasElement, g: Game, P: Palette) {
  const { ctx, w, h } = fit(c);
  if (w < 60) return;
  const hi = 160, ms = g.flow.headline;
  const x = (v: number) => 18 + (Math.min(hi, Math.max(0, v)) / hi) * (w - 36);
  const band = (a: number, b: number, col: string, alpha: number) => { ctx.globalAlpha = alpha; ctx.fillStyle = col; ctx.fillRect(x(a), 4, x(b) - x(a), 12); ctx.globalAlpha = 1; };
  band(0, GREEN_MS, P.ok, 0.5); band(GREEN_MS, AMBER_MS, P.warn, 0.32); band(AMBER_MS, hi, P.crit, 0.45);
  ctx.font = `10px ${P.mono}`; ctx.fillStyle = P.faint; ctx.textAlign = 'center';
  for (let t = 0; t <= hi; t += 20) { ctx.fillRect(x(t) - 0.5, 16, 1, 4); ctx.fillText(t === hi ? `${t}+` : String(t), x(t), 30); }
  const nx = x(ms);
  ctx.fillStyle = P.ink;
  ctx.beginPath(); ctx.moveTo(nx, 18); ctx.lineTo(nx - 6, 0); ctx.lineTo(nx + 6, 0); ctx.closePath(); ctx.fill();

  const top = 42, bot = h - 14, left = 40, right = w - 6, n = 121;
  const ymax = Math.max(60, Math.min(230, Math.max(...g.trend, 0) * 1.15));
  const y = (v: number) => bot - (Math.min(ymax, v) / ymax) * (bot - top);
  ctx.fillStyle = P.panel2; ctx.fillRect(left, top, right - left, bot - top);
  ctx.globalAlpha = 0.16; ctx.fillStyle = P.ok; ctx.fillRect(left, y(GREEN_MS), right - left, bot - y(GREEN_MS)); ctx.globalAlpha = 1;
  ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.textAlign = 'right'; ctx.fillStyle = P.faint;
  for (const v of ymax > 130 ? [0, 40, 80, 160] : [0, 20, 40, 80]) if (v <= ymax) { const yy = Math.round(y(v)) + 0.5; line(ctx, left, yy, right, yy); ctx.fillText(String(v), left - 5, yy + 3); }
  if (ymax > AMBER_MS) { ctx.setLineDash([4, 4]); ctx.strokeStyle = P.crit; const yy = Math.round(y(AMBER_MS)) + 0.5; line(ctx, left, yy, right, yy); ctx.setLineDash([]); }
  ctx.beginPath();
  g.trend.forEach((v, i) => { const xx = right - ((g.trend.length - 1 - i) / (n - 1)) * (right - left); if (i) ctx.lineTo(xx, y(v)); else ctx.moveTo(xx, y(v)); });
  ctx.strokeStyle = P.ink; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = msColor(P, ms); ctx.beginPath(); ctx.arc(right, y(ms), 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = P.faint; ctx.textAlign = 'left'; ctx.fillText('last 60 game min', left, h - 2);
  ctx.textAlign = 'right'; ctx.fillText('now', right, h - 2);
}

// ---------------------------------------------------------------------------
// Traffic over the day, stacked by type
// ---------------------------------------------------------------------------
export const STACK: TrafficClass[] = ['work', 'other', 'gaming', 'streaming', 'downloads'];

export function drawDay(c: HTMLCanvasElement, g: Game, P: Palette) {
  const { ctx, w, h } = fit(c);
  if (w < 80 || h < 60) return;
  const t0 = g.today.day * DAY_S;
  const left = 44, right = w - 6, top = 20, bot = h - 20;
  const ahead: number[] = []; for (let q = 0; q <= 144; q++) ahead.push(forecastTotal(g, t0 + q * 600 - (q === 144 ? 1 : 0)));
  // the scale grows with the town, in steps, so it does not breathe
  const need = Math.max(g.commit, ...ahead) * 1.12, ymax = need <= 1050 ? 1050 : Math.ceil(need / 500) * 500 + 50, tick = ymax <= 1050 ? 250 : ymax <= 2600 ? 500 : 1000, port = portCap(g);
  const x = (t: number) => left + ((t - t0) / DAY_S) * (right - left);
  const y = (v: number) => bot - (Math.min(v, ymax) / ymax) * (bot - top);
  ctx.font = `10px ${P.mono}`; ctx.lineWidth = 1; ctx.strokeStyle = P.line; ctx.fillStyle = P.faint; ctx.textAlign = 'right';
  const every = Math.max(1, Math.ceil(14 / (y(0) - y(tick)))); // fewer figures when the chart is short
  for (let v = 0; v <= ymax; v += tick * every) { const yy = Math.round(y(v)) + 0.5; line(ctx, left, yy, right, yy); ctx.fillText(num(v), left - 5, yy + 3); }
  for (let hr = 0; hr <= 24; hr += w < 460 ? 6 : 4) { ctx.textAlign = hr === 24 ? 'right' : hr === 0 ? 'left' : 'center'; ctx.fillText(`${String(hr % 24).padStart(2, '0')}:00`, x(t0 + hr * 3600), h - 5); }

  // known events: a labelled bracket along the top
  for (const e of g.events) {
    if (e.end < t0 || e.start > t0 + DAY_S) continue;
    const a = x(e.start), b = Math.min(right, x(e.end));
    ctx.globalAlpha = 0.5; ctx.fillStyle = P.panel2; ctx.fillRect(a, top, b - a, bot - top); ctx.globalAlpha = 1;
    ctx.strokeStyle = P.dim; ctx.beginPath(); ctx.moveTo(a + 0.5, top + 2); ctx.lineTo(a + 0.5, top - 4); ctx.lineTo(b - 0.5, top - 4); ctx.lineTo(b - 0.5, top + 2); ctx.stroke();
    ctx.font = `600 11px ${P.display}`; ctx.fillStyle = P.ink; ctx.textAlign = 'center'; ctx.fillText(eventDef(e.def).short, (a + b) / 2, top - 7); ctx.font = `10px ${P.mono}`;
  }

  const n = g.today.carried[0].length;
  const nowV = g.flow.carried;
  const at = (ci: number, i: number) => (i < n ? g.today.carried[ci][i] : nowV[ci]);
  const tx = (i: number) => (i < n ? x(t0 + (i + 1) * SAMPLE_S) : x(g.t));
  const base = new Float32Array(n + 1);
  for (const name of STACK) {
    const ci = CLASSES.indexOf(name);
    ctx.beginPath();
    ctx.moveTo(left, y(base[0]));
    for (let i = 0; i <= n; i++) ctx.lineTo(tx(i), y(base[i] + at(ci, i)));
    for (let i = n; i >= 0; i--) ctx.lineTo(tx(i), y(base[i]));
    ctx.closePath(); ctx.globalAlpha = 0.72; ctx.fillStyle = P.cls[name]; ctx.fill(); ctx.globalAlpha = 1;
    for (let i = 0; i <= n; i++) base[i] += at(ci, i);
  }
  // each 5-minute reading above the commit leaves a mark on the floor
  ctx.fillStyle = P.accent;
  for (let i = 0; i < n; i++) if ((g.samples[g.samples.length - n + i] ?? 0) > g.commit) ctx.fillRect(x(t0 + i * SAMPLE_S), bot - 3, Math.max(1, (right - left) / 288), 3);

  // forecast, whole day
  ctx.beginPath();
  for (let q = 0; q <= 144; q++) { const t = t0 + q * 600 - (q === 144 ? 1 : 0); const yy = y(ahead[q]); if (q) ctx.lineTo(x(t), yy); else ctx.moveTo(x(t), yy); }
  ctx.setLineDash([5, 4]); ctx.strokeStyle = P.ink; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;

  // limits: uplink port, backhaul (dips with the weather), commit
  let lx = left + 4; // side by side, because the three limits can sit close together
  const label = (s: string, yy: number, col: string) => {
    ctx.textAlign = 'left'; const tw = ctx.measureText(s).width;
    ctx.fillStyle = P.panel; ctx.globalAlpha = 0.85; ctx.fillRect(lx, yy - 13, tw + 6, 12); ctx.globalAlpha = 1; ctx.fillStyle = col; ctx.fillText(s, lx + 3, yy - 3); lx += tw + 16;
  };
  ctx.lineWidth = 1.5; ctx.strokeStyle = P.dim;
  if (port <= ymax) { line(ctx, left, y(port), right, y(port)); label(`uplink port ${num(port)}`, y(port) + 14, P.dim); }
  // the backhaul limits the total only while everyone is behind it
  if (g.flow.via.every((v) => v?.includes(0))) {
  ctx.beginPath();
  for (let q = 0; q <= 288; q++) { const t = t0 + q * 300; const yy = y(backhaulCap(g, t, t <= g.t)); if (q) ctx.lineTo(x(t), yy); else ctx.moveTo(x(t), yy); }
  ctx.stroke(); label(`backhaul ${num(backhaulCap(g, t0, false))}`, y(backhaulCap(g, t0, false)), P.dim);
  }
  ctx.strokeStyle = P.accent; line(ctx, left, y(g.commit), right, y(g.commit)); label(`commit ${num(g.commit)}`, y(g.commit), P.accent);
  const nx = Math.round(x(g.t)) + 0.5;
  ctx.lineWidth = 1; ctx.strokeStyle = P.ink; line(ctx, nx, top, nx, bot);
}
const num = (v: number) => Math.round(v).toLocaleString('en-US');

// ---------------------------------------------------------------------------
// The billing meter: every reading of the cycle, highest first
// ---------------------------------------------------------------------------
export function drawMeter(c: HTMLCanvasElement, samples: number[], commit: number, p95: number, P: Palette) {
  const { ctx, w, h } = fit(c);
  if (w < 80) return;
  const s = [...samples].sort((a, b) => b - a);
  while (s.length < 2016) s.push(0);
  const left = 44, right = w - 6, top = 14, bot = h - 18, ymax = Math.max(700, s[0] * 1.08);
  const x = (i: number) => left + (i / s.length) * (right - left), y = (v: number) => bot - (v / ymax) * (bot - top);
  const cut = freeSamples();
  ctx.font = `10px ${P.mono}`; ctx.textAlign = 'right'; ctx.fillStyle = P.faint; ctx.strokeStyle = P.line;
  for (let v = 0; v < ymax; v += 200) { const yy = Math.round(y(v)) + 0.5; line(ctx, left, yy, right, yy); ctx.fillText(String(v), left - 5, yy + 3); }
  const area = (a: number, b: number, col: string, alpha: number) => { ctx.beginPath(); ctx.moveTo(x(a), bot); for (let i = a; i < b; i++) ctx.lineTo(x(i), y(s[i])); ctx.lineTo(x(b), bot); ctx.closePath(); ctx.globalAlpha = alpha; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1; };
  area(0, cut, P.faint, 0.45); area(cut, s.length, P.cls.streaming, 0.6);
  ctx.strokeStyle = P.accent; ctx.lineWidth = 1.5; line(ctx, left, y(commit), right, y(commit));
  ctx.fillStyle = P.accent; ctx.textAlign = 'right'; ctx.fillText(`commit ${commit}`, right, y(commit) - 4);
  ctx.strokeStyle = P.ink; ctx.lineWidth = 1; line(ctx, x(cut), top, x(cut), bot);
  ctx.fillStyle = P.ink; ctx.beginPath(); ctx.arc(x(cut), y(p95), 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'left'; ctx.fillText(`billed reading ${Math.round(p95)}`, x(cut) + 7, Math.min(y(p95) - 7, bot - 6));
  ctx.fillStyle = P.faint; ctx.fillText('readings, highest first', x(cut) + 2, h - 4);
}
