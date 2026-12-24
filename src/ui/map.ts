// The coverage map of Millbrook County. The land is drawn once and kept; the network,
// the crews and the overlay go on top every frame.
import { HILLS, LAKE, RAIL, RIVER, WOODS, ZONES, type ZoneDef } from '../data/county';
import { SIGNAL_MIN, SURVEYED, UNSURVEYED } from '../data/tech';
import { along, EDGES, pathPoints, reached, VERTS, zoneIndex, type Pt } from '../sim/county';
import { interest } from '../sim/expand';
import { dayOf, fmtTime, DAYS, reputation, sectorIndex } from '../sim/engine';
import { weatherFactor } from '../sim/traffic';
import type { Game } from '../sim/types';
import { fit, utilColor, type Palette } from './charts';
import { h } from './dom';

export type Overlay = 'coverage' | 'congestion' | 'signal' | 'demand' | 'vastband' | 'outages';
export interface Drawing { zone: string; tech: string; ring: boolean; from: string; path: string[]; starts: string[] }
const VX0 = 26, VX1 = 966, VY0 = 36, VY1 = 692;
const EDGE_X0 = VX0 + 2, EDGE_X1 = VX1 - 2, EDGE_Y0 = VY0 + 2, EDGE_Y1 = VY1 - 2; // the county line
/** land colours: quiet tints of the panel, so that anything bright on the map means something */
const LAND = { ground: '#121a1f', cell: '#22303a', water: '#1b3440', shore: '#2c4d5b', wood: '#1d2f2a', tree: '#2c463d', contour: '#25323a', field: '#1a2529', road: '#33444f', highway: '#465a66', rail: '#3a4a54', roof: '#41525e', wall: '#2b3942' };

/** nearest-centre areas, so the whole county belongs to somebody */
const CELLS: Pt[][] = ZONES.map((z) => {
  let poly: Pt[] = [[EDGE_X0, EDGE_Y0], [EDGE_X1, EDGE_Y0], [EDGE_X1, EDGE_Y1], [EDGE_X0, EDGE_Y1]];
  for (const o of ZONES) {
    if (o === z) continue;
    const mx = (z.x + o.x) / 2, my = (z.y + o.y) / 2, nx = o.x - z.x, ny = o.y - z.y;
    const side = (p: Pt) => (p[0] - mx) * nx + (p[1] - my) * ny;
    const out: Pt[] = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length], a = side(p), b = side(q);
      if (a <= 0) out.push(p);
      if (a * b < 0) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    });
    poly = out;
  }
  return poly;
});
const rand = (seed: number) => { let a = seed; return () => { a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff; return a / 0x7fffffff; }; };

export class CountyMap {
  canvas = h('canvas', { class: 'map-canvas', role: 'img', 'aria-label': 'Map of Millbrook County with your network' });
  el: HTMLElement;
  private btns: HTMLButtonElement[];
  private land = document.createElement('canvas');
  private landKey = '';
  private sx = 1; private sy = 1; private ox = 0; private oy = 0;
  private hover = -1;
  private phase = 0;
  private drawing: Drawing | null = null;
  private dragging = false;

  constructor(private onZone: (id: string) => void, private onDrag: (vertex: string) => void) {
    this.btns = ZONES.map((z, i) => h('button', { class: 'map-hit', tabindex: i ? -1 : 0, onclick: () => onZone(z.id), onkeydown: ((e: KeyboardEvent) => this.move(e, i)) as EventListener }));
    this.el = h('div', { class: 'map' }, this.canvas, ...this.btns);
    this.canvas.addEventListener('pointermove', (e) => {
      const p = this.unproject(e.offsetX, e.offsetY);
      if (this.dragging) { const v = this.nearestVertex(p); if (v) this.onDrag(v); return; }
      this.hover = this.nearestZone(p);
      this.canvas.style.cursor = this.onRoute(e.offsetX, e.offsetY) ? 'grab' : 'pointer';
    });
    this.canvas.addEventListener('pointerleave', () => { this.hover = -1; });
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.onRoute(e.offsetX, e.offsetY)) { this.dragging = true; this.canvas.setPointerCapture(e.pointerId); this.canvas.style.cursor = 'grabbing'; e.preventDefault(); }
    });
    const drop = () => { if (this.dragging) window.setTimeout(() => { this.dragging = false; }, 0); };
    this.canvas.addEventListener('pointerup', drop); this.canvas.addEventListener('pointercancel', drop);
    this.canvas.addEventListener('click', (e) => { if (!this.dragging) onZone(ZONES[this.nearestZone(this.unproject(e.offsetX, e.offsetY))].id); });
  }
  focusZone(id: string) { this.btns[zoneIndex(id)]?.focus(); }

  private X = (x: number) => this.ox + (x - VX0) * this.sx;
  private Y = (y: number) => this.oy + (y - VY0) * this.sy;
  private unproject(px: number, py: number): Pt { return [(px - this.ox) / this.sx + VX0, (py - this.oy) / this.sy + VY0]; }
  private nearestZone(p: Pt) { let b = 0, d = 1e9; ZONES.forEach((z, i) => { const q = Math.hypot(z.x - p[0], z.y - p[1]); if (q < d) { d = q; b = i; } }); return b; }
  private nearestVertex(p: Pt) { let b = '', d = 60; for (const [k, v] of Object.entries(VERTS)) { const q = Math.hypot(v[0] - p[0], v[1] - p[1]); if (q < d) { d = q; b = k; } } return b; }
  private onRoute(px: number, py: number): boolean {
    const d = this.drawing; if (!d || d.path.length < 2) return false;
    if (d.starts.some((v) => Math.hypot(this.X(VERTS[v][0]) - px, this.Y(VERTS[v][1]) - py) < 14)) return true;
    const pts = pathPoints(d.path), end = VERTS[d.zone];
    if (Math.hypot(this.X(end[0]) - px, this.Y(end[1]) - py) < 20) return false; // the zone itself stays clickable
    return pts.some((q) => Math.hypot(this.X(q[0]) - px, this.Y(q[1]) - py) < 13);
  }
  /** arrow keys walk from zone to zone */
  private move(e: KeyboardEvent, i: number) {
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!dir) return;
    e.preventDefault(); e.stopPropagation();
    let best = -1, d = 1e9;
    ZONES.forEach((z, k) => {
      const dx = z.x - ZONES[i].x, dy = z.y - ZONES[i].y, fwd = dx * dir[0] + dy * dir[1], off = Math.abs(dx * dir[1]) + Math.abs(dy * dir[0]);
      if (k !== i && fwd > 0 && off < fwd * 1.6 && fwd + off * 1.4 < d) { d = fwd + off * 1.4; best = k; }
    });
    if (best >= 0) { this.btns[best].tabIndex = 0; this.btns[i].tabIndex = -1; this.btns[best].focus(); this.onZone(ZONES[best].id); }
  }

  draw(g: Game, P: Palette, selected: string | null, overlay: Overlay, plan: Drawing | null, dt: number, still: boolean) {
    const { ctx, w, h: H } = fit(this.canvas);
    if (w < 80 || H < 80) return;
    this.drawing = plan;
    const uw = VX1 - VX0, uh = VY1 - VY0;
    let sx = w / uw, sy = H / uh;
    if (sx > sy * 1.75) sx = sy * 1.75;
    if (sy > sx * 1.75) sy = sx * 1.75;
    this.sx = sx; this.sy = sy; this.ox = (w - uw * sx) / 2; this.oy = (H - uh * sy) / 2;
    const k = Math.min(1.25, Math.max(0.62, Math.min(sx, sy) * 1.3)); // symbol size
    this.drawLand(w, H, k);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(this.land, 0, 0); ctx.restore();
    if (!still) this.phase = (this.phase + dt) % 1000;

    const val = this.values(g, P, overlay);
    // overlay tint per area
    ZONES.forEach((_, i) => {
      const v = val[i];
      this.cell(ctx, i);
      if (v.fill) { ctx.globalAlpha = v.a; ctx.fillStyle = v.fill; ctx.fill(); ctx.globalAlpha = 1; }
      if (i === this.hover && ZONES[i].id !== selected) { ctx.fillStyle = P.ink; ctx.globalAlpha = 0.05; ctx.fill(); ctx.globalAlpha = 1; }
    });
    if (selected) { this.cell(ctx, zoneIndex(selected)); ctx.strokeStyle = P.accent; ctx.lineWidth = 1.5; ctx.stroke(); }
    // what a tower planned here would reach
    if (plan?.tech === 'radio') for (const id of reached(plan.zone)) if (id === plan.zone || !g.zones[zoneIndex(id)].seg) { this.cell(ctx, zoneIndex(id)); ctx.setLineDash([5, 5]); ctx.strokeStyle = P.accent; ctx.lineWidth = 1.25; ctx.stroke(); ctx.setLineDash([]); }

    this.homes(ctx, g, P, k);
    this.network(ctx, g, P, k, still);
    if (plan) this.route(ctx, plan, P, k);
    this.sites(ctx, g, P, k);
    this.crews(ctx, g, P, k);
    if (weatherFactor(g, g.t, true) < 0.98) this.rain(ctx, w, H, P, 1 - weatherFactor(g, g.t, true), still);
    this.labels(ctx, g, P, val, selected, w, H);
  }

  private cell(ctx: CanvasRenderingContext2D, i: number) {
    ctx.beginPath(); CELLS[i].forEach((p, k) => (k ? ctx.lineTo(this.X(p[0]), this.Y(p[1])) : ctx.moveTo(this.X(p[0]), this.Y(p[1])))); ctx.closePath();
  }
  private trace(ctx: CanvasRenderingContext2D, pts: readonly Pt[]) {
    ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(this.X(p[0]), this.Y(p[1])) : ctx.moveTo(this.X(p[0]), this.Y(p[1]))));
  }
  /** a smooth line through every point */
  private smooth(ctx: CanvasRenderingContext2D, pts: readonly Pt[], closed = false) {
    const n = pts.length, at = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
    ctx.beginPath(); ctx.moveTo(this.X(pts[0][0]), this.Y(pts[0][1]));
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      ctx.bezierCurveTo(this.X(b[0] + (c[0] - a[0]) / 6), this.Y(b[1] + (c[1] - a[1]) / 6), this.X(c[0] - (d[0] - b[0]) / 6), this.Y(c[1] - (d[1] - b[1]) / 6), this.X(c[0]), this.Y(c[1]));
    }
    if (closed) ctx.closePath();
  }

  // ---- the land, drawn once per size --------------------------------------------
  private drawLand(w: number, H: number, k: number) {
    const key = `${this.canvas.width}x${this.canvas.height}`;
    if (key === this.landKey) return;
    this.landKey = key;
    this.land.width = this.canvas.width; this.land.height = this.canvas.height;
    const c = this.land.getContext('2d')!; const dpr = this.canvas.width / w;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = LAND.ground; c.fillRect(0, 0, w, H);
    // ploughed fields around the farms
    ZONES.forEach((z, i) => {
      if (z.kind !== 'farm' || z.terrain !== 'open') return;
      const r = rand(i * 7919 + 3);
      for (let q = 0; q < 7; q++) {
        const fx = z.x + (r() - 0.5) * 120, fy = z.y + (r() - 0.5) * 84, fw = 26 + r() * 26, fh = 16 + r() * 16, up = r() > 0.5;
        const x = this.X(fx), y = this.Y(fy), ww = fw * this.sx, hh = fh * this.sy;
        c.fillStyle = LAND.field; c.fillRect(x, y, ww, hh); c.strokeStyle = LAND.cell; c.lineWidth = 0.75;
        c.beginPath(); for (let l = 4; l < (up ? ww : hh); l += 4) { if (up) { c.moveTo(x + l, y); c.lineTo(x + l, y + hh); } else { c.moveTo(x, y + l); c.lineTo(x + ww, y + l); } } c.stroke();
      }
    });
    // hills: contour rings
    c.strokeStyle = LAND.contour; c.lineWidth = 1;
    HILLS.forEach(([x, y, r, n], q) => { for (let i = 1; i <= n; i++) { const pts: Pt[] = []; for (let a = 0; a < 12; a++) { const t = (a / 12) * Math.PI * 2, rr = (r * i) / n * (1 + 0.13 * Math.sin(a * 2.3 + q) + 0.06 * Math.sin(a * 4.1 + i)); pts.push([x + Math.cos(t) * rr, y + Math.sin(t) * rr * 0.86]); } this.smooth(c, pts, true); c.stroke(); } });
    // woods: a soft floor and individual trees
    WOODS.forEach(([x, y, r], q) => {
      const pts: Pt[] = []; for (let a = 0; a < 10; a++) { const t = (a / 10) * Math.PI * 2, rr = r * (1 + 0.16 * Math.sin(a * 3.7 + q * 2)); pts.push([x + Math.cos(t) * rr, y + Math.sin(t) * rr * 0.85]); }
      this.smooth(c, pts, true); c.fillStyle = LAND.wood; c.fill();
      const rn = rand(q * 131 + 17), n = Math.round((r * r) / 95); c.fillStyle = LAND.tree;
      for (let i = 0; i < n; i++) { const t = rn() * 6.283, d = Math.sqrt(rn()) * r * 0.88, tx = this.X(x + Math.cos(t) * d), ty = this.Y(y + Math.sin(t) * d * 0.85), s = (2.2 + rn() * 1.6) * k; c.beginPath(); c.moveTo(tx, ty - s * 1.7); c.lineTo(tx + s, ty + s * 0.6); c.lineTo(tx - s, ty + s * 0.6); c.closePath(); c.fill(); }
    });
    // area borders
    c.strokeStyle = LAND.cell; c.lineWidth = 1; c.setLineDash([2, 4]); ZONES.forEach((_, i) => { this.cell(c, i); c.stroke(); }); c.setLineDash([]);
    c.strokeStyle = LAND.road; c.setLineDash([10, 4, 2, 4]); c.strokeRect(this.X(EDGE_X0), this.Y(EDGE_Y0), (EDGE_X1 - EDGE_X0) * this.sx, (EDGE_Y1 - EDGE_Y0) * this.sy); c.setLineDash([]);
    // water
    c.lineJoin = c.lineCap = 'round';
    this.smooth(c, RIVER); c.strokeStyle = LAND.shore; c.lineWidth = 11 * k; c.stroke(); c.strokeStyle = LAND.water; c.lineWidth = 9 * k; c.stroke();
    this.smooth(c, LAKE, true); c.fillStyle = LAND.water; c.fill(); c.strokeStyle = LAND.shore; c.lineWidth = 1.2; c.stroke();
    c.lineWidth = 1; for (const [x, y] of [[920, 92], [936, 124], [914, 140], [930, 162]]) { c.beginPath(); c.moveTo(this.X(x) - 7 * k, this.Y(y)); c.quadraticCurveTo(this.X(x) - 3 * k, this.Y(y) - 3 * k, this.X(x), this.Y(y)); c.quadraticCurveTo(this.X(x) + 3 * k, this.Y(y) + 3 * k, this.X(x) + 7 * k, this.Y(y)); c.stroke(); }
    // rail, with its sleepers
    this.smooth(c, RAIL); c.strokeStyle = LAND.rail; c.lineWidth = 1.5; c.stroke(); c.lineWidth = 6 * k; c.lineCap = 'butt'; c.setLineDash([1.5, 6]); c.stroke(); c.setLineDash([]); c.lineCap = 'round';
    // roads, with a dark edge so they bridge the river
    for (const pass of [0, 1]) for (const e of EDGES) { this.trace(c, e.pts); c.strokeStyle = pass ? (e.highway ? LAND.highway : LAND.road) : LAND.ground; c.lineWidth = ((e.highway ? 2.6 : 1.5) + (pass ? 0 : 2.4)) * k; c.stroke(); }
    ZONES.forEach((z, i) => this.town(c, z, i, k));
  }

  /** little buildings; positions are shared with the lit windows */
  private lots(z: ZoneDef, i: number): [number, number, number, number][] {
    const r = rand(i * 977 + 5), out: [number, number, number, number][] = [];
    const n = { town: 15, suburb: 14, trailer: 14, college: 7, hospital: 6, mill: 7, lake: 8, farm: 3, new: 9, village: 8 }[z.kind];
    for (let q = 0; q < n; q++) {
      if (z.kind === 'trailer' || z.kind === 'new') { out.push([-26 + (q % 5) * 12, -18 + Math.floor(q / 5) * 11, 9, z.kind === 'new' ? 7 : 4.5]); continue; }
      const t = q * 2.399 + r() * 0.5, d = 7 + Math.sqrt(q / n) * (z.kind === 'farm' ? 18 : 27);
      const big = z.kind === 'town' || z.kind === 'mill' || z.kind === 'college' || z.kind === 'hospital';
      out.push([Math.cos(t) * d * 1.15, Math.sin(t) * d * 0.7 - 3, (big ? 6 : 4.5) + r() * 3, (big ? 5 : 3.5) + r() * (z.kind === 'town' ? 6 : 2)]);
    }
    return out;
  }
  private town(c: CanvasRenderingContext2D, z: ZoneDef, i: number, k: number) {
    const x = this.X(z.x), y = this.Y(z.y);
    this.lots(z, i).forEach(([dx, dy, w, hh], q) => {
      const bx = x + dx * k, by = y + dy * k, bw = w * k, bh = hh * k;
      c.fillStyle = LAND.wall; c.strokeStyle = LAND.roof; c.lineWidth = 1;
      if (z.kind === 'new' && q > 4) { c.setLineDash([2, 2]); c.strokeRect(bx, by, bw, bh); c.setLineDash([]); return; }
      c.fillRect(bx, by, bw, bh);
      c.fillStyle = LAND.roof;
      if (z.kind === 'town' || z.kind === 'mill' || z.kind === 'hospital' || z.kind === 'college') c.fillRect(bx, by, bw, 1.6 * k);
      else { c.beginPath(); c.moveTo(bx - k, by); c.lineTo(bx + bw / 2, by - 2.6 * k); c.lineTo(bx + bw + k, by); c.closePath(); c.fill(); }
    });
    c.fillStyle = LAND.roof; c.strokeStyle = LAND.roof;
    if (z.kind === 'mill') for (const d of [-9, -3, 3]) c.fillRect(x + d * k, y - 27 * k, 2.6 * k, 15 * k);
    if (z.kind === 'farm') { c.beginPath(); c.arc(x + 14 * k, y - 8 * k, 4 * k, Math.PI, 0); c.fill(); c.fillRect(x + 10 * k, y - 8 * k, 8 * k, 9 * k); }
    if (z.kind === 'hospital') { c.fillRect(x - 2 * k, y - 23 * k, 4 * k, 11 * k); c.fillRect(x - 5.5 * k, y - 19.5 * k, 11 * k, 4 * k); }
    if (z.kind === 'college') { c.fillRect(x - 3 * k, y - 26 * k, 6 * k, 14 * k); c.beginPath(); c.moveTo(x - 4 * k, y - 26 * k); c.lineTo(x, y - 33 * k); c.lineTo(x + 4 * k, y - 26 * k); c.fill(); }
    if (z.kind === 'new') { c.lineWidth = 1.4; c.beginPath(); c.moveTo(x + 24 * k, y + 8 * k); c.lineTo(x + 24 * k, y - 24 * k); c.lineTo(x + 40 * k, y - 24 * k); c.moveTo(x + 18 * k, y - 24 * k); c.lineTo(x + 24 * k, y - 24 * k); c.moveTo(x + 36 * k, y - 24 * k); c.lineTo(x + 36 * k, y - 15 * k); c.stroke(); }
  }

  // ---- live layers ---------------------------------------------------------------
  /** one lit window per few online customers after dusk; they go out when the zone does */
  private homes(ctx: CanvasRenderingContext2D, g: Game, P: Palette, k: number) {
    const hr = (g.t % 86400) / 3600, night = hr >= 17.5 || hr < 6.5, late = hr >= 23.5 || hr < 6 ? 0.3 : 1;
    if (!night) return;
    ctx.fillStyle = P.ink;
    ZONES.forEach((z, i) => {
      const zn = g.zones[i], si = sectorIndex(g, zn.seg);
      if (si < 0 || g.flow.sectors[si].cap <= 0) return;
      const lots = this.lots(z, i), on = Math.ceil(lots.length * Math.min(1, (zn.subs / zn.homes) * 1.8) * late);
      for (let q = 0; q < on && zn.subs; q++) { const [dx, dy, w, hh] = lots[(q * 5) % lots.length]; ctx.globalAlpha = 0.85; ctx.fillRect(this.X(z.x) + (dx + w * 0.35) * k, this.Y(z.y) + (dy + hh * 0.4) * k, 1.9 * k, 1.9 * k); }
    });
    ctx.globalAlpha = 1;
  }

  private linePts(g: Game, i: number): Pt[] {
    const l = g.links[i];
    if (l.path.length > 1) return pathPoints(l.path);
    const at = (id: string) => VERTS[g.nodes.find((n) => n.id === id)!.at];
    return [at(l.a), at(l.b)];
  }
  private network(ctx: CanvasRenderingContext2D, g: Game, P: Palette, k: number, still: boolean) {
    ctx.lineCap = ctx.lineJoin = 'round';
    g.links.forEach((l, i) => {
      if (l.kind === 'dsl') return; // somebody else's copper: nothing of ours to draw
      const f = g.flow.links[i], pts = this.linePts(g, i), air = l.kind === 'dish' || l.kind === 'radio';
      const col = l.cut ? P.crit : f ? utilColor(P, f.u) : P.accent, wide = (l.kind === 'buried' ? 3.4 : l.kind === 'poles' ? 2.6 : 2) * Math.max(0.8, k);
      this.trace(ctx, pts);
      if (!air) { ctx.strokeStyle = LAND.ground; ctx.lineWidth = wide + 3; ctx.stroke(); }
      ctx.strokeStyle = col; ctx.lineWidth = air ? 1.5 : wide; ctx.globalAlpha = l.ring && !f?.offered ? 0.55 : air ? 0.75 : 0.95;
      ctx.setLineDash(air ? [2, 6] : l.ring ? [8, 5] : l.cut ? [4, 6] : []); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      if (l.kind === 'poles') { ctx.strokeStyle = col; ctx.lineWidth = 1.2; for (let q = 0.12; q < 0.95; q += 0.16) { const [x, y] = along(pts, q); ctx.beginPath(); ctx.moveTo(this.X(x), this.Y(y) - 4 * k); ctx.lineTo(this.X(x), this.Y(y) + 4 * k); ctx.stroke(); } }
      if (!l.cut && f && f.offered > 1 && !still) {
        ctx.fillStyle = P.ink; const n = Math.min(7, 1 + Math.round(f.u * 6)), sp = f.u >= 1 ? 0.03 : 0.16 * (1 - 0.8 * Math.pow(f.u, 6));
        for (let q = 0; q < n; q++) { const [x, y] = along(pts, 1 - ((this.phase * sp + q / n) % 1)); ctx.fillRect(this.X(x) - 1.3, this.Y(y) - 1.3, 2.6, 2.6); }
      }
      if (l.cut) { const [x, y] = along(pts, 0.5), X = this.X(x), Y = this.Y(y); ctx.fillStyle = LAND.ground; ctx.beginPath(); ctx.arc(X, Y, 9, 0, 7); ctx.fill(); ctx.strokeStyle = P.crit; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(X - 5, Y - 5); ctx.lineTo(X + 5, Y + 5); ctx.moveTo(X + 5, Y - 5); ctx.lineTo(X - 5, Y + 5); ctx.stroke(); this.tag(ctx, P, 'CUT', X, Y + 19, P.crit); }
    });
  }

  private route(ctx: CanvasRenderingContext2D, d: Drawing, P: Palette, k: number) {
    ctx.lineCap = ctx.lineJoin = 'round';
    if (d.path.length > 1) {
      this.trace(ctx, pathPoints(d.path)); ctx.strokeStyle = LAND.ground; ctx.lineWidth = 7; ctx.stroke(); ctx.strokeStyle = P.accent; ctx.lineWidth = 3; ctx.setLineDash([9, 6]); ctx.stroke(); ctx.setLineDash([]);
      for (const v of d.path.slice(1, -1)) this.dot(ctx, VERTS[v], 3, P.accent, LAND.ground);
    } else if (d.from && d.tech === 'radio') { const a = VERTS[d.from]; if (a) { this.trace(ctx, [a, VERTS[d.zone]]); ctx.strokeStyle = P.accent; ctx.lineWidth = 2; ctx.setLineDash([2, 6]); ctx.stroke(); ctx.setLineDash([]); } }
    if (d.tech !== 'dsl') for (const v of d.starts) this.dot(ctx, VERTS[v], v === d.from ? 7 * Math.max(0.8, k) : 5, v === d.from ? P.accent : LAND.ground, P.accent);
  }
  private dot(ctx: CanvasRenderingContext2D, p: Pt, r: number, fill: string, stroke: string) { ctx.beginPath(); ctx.arc(this.X(p[0]), this.Y(p[1]), r, 0, 7); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }

  private crews(ctx: CanvasRenderingContext2D, g: Game, P: Palette, k: number) {
    for (const p of g.projects) {
      const f = Math.min(1, (g.t - p.start) / (p.end - p.start)), days = (p.end - g.t) / 86400, left = days >= 1 ? `${days.toFixed(1)} DAYS` : `${Math.max(1, Math.round(days * 24))} H`;
      let at: Pt = VERTS[p.zone];
      if (p.path.length > 1) {
        const pts = pathPoints(p.path), n = 40, done: Pt[] = []; at = along(pts, f);
        this.trace(ctx, pts); ctx.strokeStyle = P.dim; ctx.lineWidth = 2; ctx.setLineDash([2, 6]); ctx.stroke(); ctx.setLineDash([]);
        for (let q = 0; q <= n * f; q++) done.push(along(pts, q / n)); done.push(at);
        this.trace(ctx, done); ctx.strokeStyle = LAND.ground; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = P.ink; ctx.lineWidth = 2.6; ctx.stroke();
      } else { ctx.strokeStyle = P.line; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(this.X(at[0]), this.Y(at[1]) - 3, 17 * k, 0, 7); ctx.stroke(); ctx.strokeStyle = P.ink; ctx.beginPath(); ctx.arc(this.X(at[0]), this.Y(at[1]) - 3, 17 * k, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke(); }
      this.truck(ctx, at, P.ink, k); this.tag(ctx, P, `CREW ${left}`, this.X(at[0]), this.Y(at[1]) - 13 * k - 5, P.ink);
    }
    const r = g.repair;
    if (r && r.path.length > 1) { const f = Math.min(1, (g.t - r.start) / (r.arrive - r.start)), at = along(pathPoints(r.path), f); this.truck(ctx, at, P.warn, k); this.tag(ctx, P, f < 1 ? 'REPAIR' : `SPLICING TO ${fmtTime(r.end)}`, this.X(at[0]), this.Y(at[1]) - 13 * k - 5, P.warn); }
  }
  private truck(ctx: CanvasRenderingContext2D, p: Pt, col: string, k: number) {
    const x = this.X(p[0]), y = this.Y(p[1]), s = Math.max(0.85, k);
    ctx.fillStyle = LAND.ground; ctx.fillRect(x - 9 * s, y - 7 * s, 18 * s, 13 * s); ctx.fillStyle = col; ctx.fillRect(x - 7 * s, y - 5 * s, 9 * s, 7 * s); ctx.fillRect(x + 3 * s, y - 2.5 * s, 4.5 * s, 4.5 * s);
    ctx.beginPath(); ctx.arc(x - 4 * s, y + 3 * s, 1.8 * s, 0, 7); ctx.arc(x + 4 * s, y + 3 * s, 1.8 * s, 0, 7); ctx.fill();
  }
  private tag(ctx: CanvasRenderingContext2D, P: Palette, s: string, x: number, y: number, col: string) {
    ctx.font = `700 11px ${P.display}`; ctx.textAlign = 'center'; const w = ctx.measureText(s).width;
    x = Math.max(w / 2 + 6, Math.min(this.canvas.clientWidth - w / 2 - 6, x)); y = Math.max(13, y);
    ctx.fillStyle = LAND.ground; ctx.fillRect(x - w / 2 - 4, y - 10, w + 8, 14); ctx.fillStyle = col; ctx.fillText(s, x, y + 1);
    this.taken.push([x - w / 2 - 4, y - 10, x + w / 2 + 4, y + 4]);
  }

  private sites(ctx: CanvasRenderingContext2D, g: Game, P: Palette, k: number) {
    const s = Math.max(0.85, k);
    for (const n of g.nodes) {
      const [vx, vy] = VERTS[n.at], x = this.X(vx), y = this.Y(vy);
      const mast = n.id === 'tower' || g.sectors.some((q) => q.node === n.id && q.tech === 'radio');
      if (n.id === 'office') { ctx.fillStyle = LAND.ground; ctx.fillRect(x - 9 * s, y - 9 * s, 18 * s, 18 * s); ctx.strokeStyle = P.accent; ctx.lineWidth = 2; ctx.strokeRect(x - 7 * s, y - 7 * s, 14 * s, 14 * s); ctx.fillStyle = P.accent; for (let r = 0; r < 3; r++) ctx.fillRect(x - 4 * s, y - 4 * s + r * 3.4 * s, 8 * s, 1.6); this.tag(ctx, P, 'OFFICE', x + 8, y + 20 * s, P.dim); continue; }
      if (mast) {
        const my = n.at === 'tower' ? y : y - 6 * s, mx = n.at === 'tower' ? x : x + 20 * s;
        ctx.strokeStyle = LAND.ground; ctx.lineWidth = 5; const go = () => { ctx.beginPath(); ctx.moveTo(mx - 5 * s, my + 8 * s); ctx.lineTo(mx, my - 14 * s); ctx.lineTo(mx + 5 * s, my + 8 * s); ctx.moveTo(mx - 3 * s, my); ctx.lineTo(mx + 3 * s, my); ctx.stroke(); }; go();
        ctx.strokeStyle = P.ink; ctx.lineWidth = 1.5; go();
        for (const r of [5, 9]) { ctx.beginPath(); ctx.arc(mx, my - 14 * s, r * s, -0.7, 0.7); ctx.moveTo(mx + Math.cos(Math.PI - 0.7) * r * s, my - 14 * s + Math.sin(Math.PI - 0.7) * r * s); ctx.arc(mx, my - 14 * s, r * s, Math.PI - 0.7, Math.PI + 0.7); ctx.stroke(); }
      }
      if (n.id !== 'tower') { ctx.fillStyle = LAND.ground; ctx.fillRect(x - 5, y - 5, 10, 10); ctx.fillStyle = n.dsl ? P.dim : P.accent; ctx.fillRect(x - 3, y - 3, 6, 6); }
    }
  }
  private rain(ctx: CanvasRenderingContext2D, w: number, H: number, P: Palette, a: number, still: boolean) {
    ctx.strokeStyle = P.ink; ctx.globalAlpha = Math.min(0.2, a * 0.5); ctx.lineWidth = 1; ctx.beginPath();
    const r = rand(99), t = still ? 0 : this.phase * 260;
    for (let i = 0; i < w / 6; i++) { const x = r() * (w + 60), y = (r() * H + t * (0.8 + r() * 0.4)) % (H + 20) - 10; ctx.moveTo(x, y); ctx.lineTo(x - 3, y + 10); }
    ctx.stroke(); ctx.globalAlpha = 1;
  }

  /** what the chosen overlay says about each zone: a tint, and always the same thing in words */
  private values(g: Game, P: Palette, o: Overlay): { fill: string; a: number; text: string; tone?: string }[] {
    const rep = reputation(g);
    return ZONES.map((d, i) => {
      const z = g.zones[i], si = sectorIndex(g, z.seg), s = g.sectors[si], f = g.flow.sectors[si], none = { fill: '', a: 0, text: '' };
      switch (o) {
        case 'coverage': return s ? { fill: P.accent, a: 0.13, text: `${z.subs} of ${z.homes}` } : { ...none, text: `${z.homes} homes` };
        case 'congestion': return s && f ? { fill: f.cap <= 0 ? P.crit : utilColor(P, f.u), a: 0.1 + 0.16 * Math.min(1, f.u), text: f.cap <= 0 ? 'Dark' : `${Math.round(f.u * 100)}% full`, tone: f.u >= 0.85 ? utilColor(P, f.u) : undefined } : none;
        case 'signal': {
          if (!s) return none;
          if (s.tech !== 'radio') return { fill: P.ok, a: 0.15, text: 'Wired' };
          const good = z.signal >= 0.65, fair = z.signal >= SIGNAL_MIN + 0.12;
          return { fill: good ? P.ok : fair ? P.accent : P.warn, a: 0.16, text: good ? 'Good signal' : fair ? 'Fair signal' : 'Weak signal', tone: good || fair ? undefined : P.warn };
        }
        case 'demand': {
          const known = z.survey > 0 && z.survey <= g.t, mid = interest(g, d.id, 'poles', s ? s.goodwill : rep, 1) * (known ? z.luck : 1), e = known ? SURVEYED : UNSURVEYED;
          return { fill: P.ink, a: Math.min(0.2, mid / 700), text: `${Math.round(mid * (1 - e))}–${Math.round(mid * (1 + e))} want in` };
        }
        case 'vastband': return { fill: P.ink, a: d.vastband * 0.17, text: `Vastband ${Math.round(d.vastband * 100)}%` };
        case 'outages': return s && f ? (f.cap <= 0 ? { fill: P.crit, a: 0.28, text: `${z.subs} offline`, tone: P.crit } : { fill: P.ok, a: 0.1, text: 'Online' }) : none;
      }
    });
  }

  private taken: [number, number, number, number][] = [];
  private labels(ctx: CanvasRenderingContext2D, g: Game, P: Palette, val: { text: string; tone?: string }[], selected: string | null, w: number, H: number) {
    const small = w < 560 || H < 300, fs = small ? 11 : 12.5;
    const rank = (i: number) => (ZONES[i].id === selected ? 1e6 : 0) + (i === this.hover ? 1e5 : 0) + (g.zones[i].seg ? 1000 : 0) + ZONES[i].households;
    const order = ZONES.map((_, i) => i).sort((a, b) => rank(b) - rank(a));
    ctx.textAlign = 'center';
    for (const i of order) {
      const z = ZONES[i], on = z.id === selected, served = !!g.zones[i].seg;
      ctx.font = `600 ${fs}px ${P.display}`; const name = z.name.toUpperCase(), a = ctx.measureText(name).width;
      ctx.font = `10px ${P.mono}`; const b = val[i].text ? ctx.measureText(val[i].text).width : 0, ww = Math.max(a, b) / 2 + 3;
      const X = Math.max(ww + 2, Math.min(w - ww - 2, this.X(z.x)));
      const fits = (y: number, two: boolean) => { const r = [X - ww, y - fs, X + ww, y + (two ? 13 : 3)] as const; return r[1] > 0 && r[3] < H && this.taken.every((t) => r[2] < t[0] || r[0] > t[2] || r[3] < t[1] || r[1] > t[3]); };
      const below = this.Y(z.y) + (small ? 21 : 28), above = this.Y(z.y) - (small ? 30 : 38);
      let y = 0, two = !!b;
      for (const [yy, t] of [[below, two], [above, two], [below, false], [above, false]] as [number, boolean][]) if (fits(yy, t)) { y = yy; two = t; break; }
      const btn = this.btns[i], css = `left:${this.X(z.x) - 22}px;top:${this.Y(z.y) - 22}px`;
      if (btn.dataset.css !== css) { btn.dataset.css = css; btn.style.cssText = css; }
      const aria = `${z.name}${val[i].text ? `: ${val[i].text}` : ''}`; if (btn.ariaLabel !== aria) btn.ariaLabel = aria;
      if (btn.getAttribute('aria-pressed') !== String(on)) { btn.setAttribute('aria-pressed', String(on)); if (on) this.btns.forEach((q, n) => { q.tabIndex = n === i ? 0 : -1; }); }
      if (!y) continue;
      this.taken.push([X - ww, y - fs, X + ww, y + (two ? 13 : 3)]);
      ctx.lineJoin = 'round'; ctx.strokeStyle = LAND.ground; ctx.lineWidth = 4; ctx.font = `600 ${fs}px ${P.display}`;
      ctx.strokeText(name, X, y); ctx.fillStyle = on ? P.accent : served ? P.ink : P.dim; ctx.fillText(name, X, y);
      if (two) { ctx.font = `10px ${P.mono}`; ctx.strokeText(val[i].text, X, y + 11); ctx.fillStyle = val[i].tone ?? P.dim; ctx.fillText(val[i].text, X, y + 11); }
    }
    this.taken = [];
  }
}
export const buildWhen = (g: Game, days: number) => { if (days > 6) return `in ${days} days`; const t = g.t + days * 86400; return `${DAYS[dayOf(t)].slice(0, 3)} ${fmtTime(t)}`; };

