// The live strip: packets arriving at the busiest link. It is a real little queue: arrivals
// follow the link's load, the gate lets them out at a fixed rate, and what does not fit is dropped.
import { CLASSES } from '../data/balance';
import type { Flow } from '../sim/types';
import { fit, utilColor, type Palette } from './charts';

interface Pkt { x: number; lane: number; col: number; out: boolean }
const RATE = 24, V = 170, GAP = 9, LANES = 3;

export class PacketStrip {
  private pkts: Pkt[] = [];
  private drops: { y: number; age: number }[] = [];
  private spawnIn = 0;
  private gateIn = 0;
  private lane = 0;

  /** run a few seconds unseen, so a loaded game does not open on an empty pipe */
  prime(f: Flow, w: number) {
    if (w < 60) return;
    this.pkts = []; this.drops = [];
    const u = Math.min(1.6, Math.max(...[...f.sectors, f.backhaul, f.core, f.uplink].map((l) => l.u)));
    const gate = Math.round(w * 0.74), slots = Math.max(3, Math.floor((gate - 14) / GAP) * LANES);
    for (let i = 0; i < 600; i++) this.move(u, 0.03, gate, slots, w, f);
  }

  draw(c: HTMLCanvasElement, f: Flow, P: Palette, dt: number, still: boolean) {
    const { ctx, w, h } = fit(c);
    if (w < 60) return;
    const link = [...f.sectors, f.backhaul, f.core, f.uplink].find((l) => l.id === f.bottleneck)!;
    const u = Math.min(1.6, link.u);
    const gate = Math.round(w * 0.74), top = 8, bot = h - 16, lh = (bot - top) / LANES;
    const slots = Math.max(3, Math.floor((gate - 14) / GAP) * LANES);
    if (!still && dt > 0) this.move(u, dt, gate, slots, w, f);

    ctx.strokeStyle = P.line; ctx.lineWidth = 1;
    ctx.fillStyle = P.panel2; ctx.fillRect(0, top - 4, w, bot - top + 8);
    ctx.beginPath(); ctx.moveTo(0, top - 3.5); ctx.lineTo(w, top - 3.5); ctx.moveTo(0, bot + 3.5); ctx.lineTo(w, bot + 3.5); ctx.stroke();
    ctx.strokeStyle = utilColor(P, link.u); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(gate + 6, top - 4); ctx.lineTo(gate + 6, bot + 4); ctx.stroke();
    if (still) {
      // reduced motion: show the length of the queue instead of the packets
      const q = link.u >= 1 ? 1 : Math.min(1, ((link.u * link.u) / (2 * (1 - Math.min(0.99, link.u)))) * LANES / slots);
      ctx.fillStyle = P.cls.streaming; ctx.fillRect(gate - q * (gate - 10), top + 4, q * (gate - 10), bot - top - 8);
    }
    for (const p of this.pkts) { ctx.fillStyle = P.cls[CLASSES[p.col]]; ctx.fillRect(p.x - 3, top + lh * (p.lane + 0.5) - 3, 6, 6); }
    ctx.strokeStyle = P.crit; ctx.lineWidth = 1.5;
    for (const d of this.drops) { ctx.globalAlpha = 1 - d.age / 0.6; ctx.beginPath(); ctx.moveTo(4, d.y - 3); ctx.lineTo(10, d.y + 3); ctx.moveTo(10, d.y - 3); ctx.lineTo(4, d.y + 3); ctx.stroke(); ctx.globalAlpha = 1; }
    ctx.font = `10px ${P.mono}`; ctx.fillStyle = P.faint; ctx.textAlign = 'left';
    ctx.fillText(link.loss > 0.001 ? 'queue full, dropping' : link.u > 0.85 ? 'packets waiting' : 'passing freely', 0, h - 2);
  }

  private move(u: number, dt: number, gate: number, slots: number, w: number, f: Flow) {
    this.spawnIn -= dt;
    while (this.spawnIn <= 0) {
      this.spawnIn += -Math.log(1 - Math.random() * 0.999) / (RATE * Math.max(0.03, u));
      if (this.pkts.filter((p) => !p.out).length >= slots) { if (this.drops.length < 5) this.drops.push({ y: 12 + Math.random() * 24, age: 0 }); continue; }
      const total = f.carried.reduce((a, b) => a + b, 0) || 1;
      let r = Math.random() * total, col = 0;
      while (col < CLASSES.length - 1 && (r -= f.carried[col]) > 0) col++;
      this.pkts.push({ x: -4, lane: this.lane, col, out: false });
      this.lane = (this.lane + 1) % LANES;
    }
    // the gate opens at a steady rate for whoever is at the front
    this.gateIn -= dt;
    const front = this.pkts.find((p) => !p.out);
    if (this.gateIn <= 0) { if (front && front.x >= gate - 2) { front.out = true; this.gateIn = 1 / RATE; } else this.gateIn = 0; }
    let place = 0;
    for (const p of this.pkts) {
      if (p.out) { p.x += V * dt; continue; }
      const stop = gate - Math.floor(place / LANES) * GAP;
      p.x = Math.min(Math.max(p.x, Math.min(stop, p.x + V * dt)), Math.max(p.x, stop));
      place++;
    }
    this.pkts = this.pkts.filter((p) => p.x < w + 6);
    for (const d of this.drops) d.age += dt;
    this.drops = this.drops.filter((d) => d.age < 0.6);
  }
}
