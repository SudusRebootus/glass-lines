// Network diagram: every segment, the line it uses, the core and the uplink.
// Drawn on canvas, with real buttons laid over each link so it works by mouse, touch and keyboard.
import { linkName, linkOf } from '../sim/engine';
import type { Game, LinkId } from '../sim/types';
import { fit, utilColor, type Palette } from './charts';
import { h } from './dom';

/** each site with the segments behind it, in drawing order */
const groups = (g: Game) => g.nodes.filter((n) => n.id !== 'office').map((n) => ({ node: n, segs: g.sectors.filter((s) => s.node === n.id), line: g.links.find((l) => l.a === n.id && !l.ring)! })).filter((x) => x.line);
export const linkOrder = (g: Game): LinkId[] => [...groups(g).flatMap((x) => [...x.segs.map((s) => s.id), x.line.id]), 'core', 'uplink'];

export class NetworkView {
  canvas = h('canvas', { class: 'net-canvas', 'aria-hidden': 'true' });
  private btns = new Map<LinkId, HTMLButtonElement>();
  private inner = h('div', { class: 'net-inner' }, this.canvas);
  el = h('div', { class: 'net' }, this.inner);
  private phase: Record<string, number> = {};

  constructor(private onSelect: (id: LinkId) => void) {}

  draw(g: Game, P: Palette, selected: LinkId | null, dt: number, still: boolean) {
    const order = linkOrder(g), gs = groups(g), rows = gs.reduce((a, x) => a + Math.max(1, x.segs.length), 0);
    const tall = `${Math.max(this.el.clientHeight, rows > 3 ? rows * 52 + 16 : 0)}px`;
    if (this.inner.style.height !== tall) this.inner.style.height = tall;
    for (const [id, b] of this.btns) if (!order.includes(id)) { b.remove(); this.btns.delete(id); }
    for (const id of order) if (!this.btns.has(id)) { const b = h('button', { class: 'net-hit', onclick: () => this.onSelect(id) }); this.btns.set(id, b); this.inner.append(b); }
    const { ctx, w, h: H } = fit(this.canvas);
    if (w < 100) return;
    const f = g.flow, small = w < 560;
    const xHome = small ? 6 : 26, xTower = w * (small ? 0.38 : 0.42), xOffice = w * 0.68, xNet = w - (small ? 26 : 74);
    const step = rows <= 3 ? H * 0.3 : (H - 16) / rows, y0 = rows <= 3 ? H * 0.5 - (step * (rows - 1)) / 2 : 8 + step * 0.55;
    const rowY = (i: number) => y0 + step * i;
    // core and uplink stay in view while a long list scrolls
    const mid = rows > 3 ? Math.min(H - 60, this.el.scrollTop + this.el.clientHeight / 2) : H * 0.5;
    const pipe = (id: LinkId, narrow: boolean, x0: number, x1: number, y: number, title: string) => {
      const l = linkOf(f, id), tight = f.bottleneck === id && l.u > 0.6, sel = selected === id;
      const th = id === 'core' ? 0 : 13, col = l.cap <= 0 ? P.crit : utilColor(P, l.u);
      if (th) {
        ctx.fillStyle = P.panel2; ctx.fillRect(x0, y - th / 2, x1 - x0, th);
        ctx.fillStyle = col; ctx.globalAlpha = 0.42;
        const fh = Math.min(1, l.u) * th; ctx.fillRect(x0, y + th / 2 - fh, x1 - x0, fh); ctx.globalAlpha = 1;
        ctx.strokeStyle = sel ? P.accent : P.line; ctx.lineWidth = sel ? 2 : 1; ctx.strokeRect(x0 + 0.5, Math.round(y - th / 2) + 0.5, x1 - x0 - 1, th);
        if (l.cap > 0) {
          if (!still) this.phase[id] = ((this.phase[id] ?? 0) + dt * (l.u >= 1 ? 9 : 60 * (1 - 0.8 * Math.pow(l.u, 6)))) % 1000;
          const gap = Math.max(7, 46 - 40 * Math.min(1, l.u));
          ctx.fillStyle = P.ink; ctx.globalAlpha = 0.8;
          for (let x = x0 + 4 + ((this.phase[id] ?? 0) % gap); x < x1 - 3; x += gap) ctx.fillRect(x, y - 1.5, 3, 3);
          ctx.globalAlpha = 1;
        }
      }
      const cx = (x0 + x1) / 2;
      ctx.font = `600 ${small ? 11 : 12}px ${P.display}`; ctx.fillStyle = sel ? P.accent : P.dim;
      ctx.textAlign = 'left'; const ty = id === 'core' ? y - 34 : y - 12;
      if (id === 'core') { ctx.textAlign = 'center'; ctx.fillText(title, cx, ty); } else ctx.fillText(title, x0, ty);
      ctx.font = `${small ? 10 : 11}px ${P.mono}`; ctx.fillStyle = l.u >= 0.85 || l.cap <= 0 ? col : P.ink;
      const pct = l.cap <= 0 ? (g.links.some((q) => q.id === id && q.cut) ? 'CUT' : 'DARK') : `${Math.round(l.u * 100)}%`;
      if (id === 'core') ctx.fillText(pct, cx, y + 36);
      else if (small && narrow) ctx.fillText(pct, x0, y + 20); // too narrow for both numbers
      else { ctx.textAlign = 'right'; ctx.fillText(pct, x1, ty); ctx.textAlign = 'left'; ctx.fillStyle = P.dim; if (!small || !tight) ctx.fillText(`${Math.round(l.offered)}/${Math.round(l.cap)}`, x0, y + 20); }
      if (tight) {
        // the real bottleneck: a word and a pair of pinch marks, not just a colour
        ctx.fillStyle = col; ctx.textAlign = id === 'core' ? 'center' : 'right'; ctx.font = `700 11px ${P.display}`;
        ctx.fillText('TIGHTEST', id === 'core' ? cx : x1, y + (id === 'core' ? 48 : small && narrow ? 33 : 20));
        for (const s of small && narrow ? [1] : [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx - 6, y + s * (th / 2 + 8)); ctx.lineTo(cx + 6, y + s * (th / 2 + 8)); ctx.lineTo(cx, y + s * (th / 2 + 2)); ctx.closePath(); ctx.fill(); }
      }
      const b = this.btns.get(id)!, bx = x0 - 2, by = id === 'core' ? y - 46 : y - 24;
      const css = `left:${bx}px;top:${by}px;width:${x1 - x0 + 4}px;height:${id === 'core' ? 90 : 48}px`;
      if (b.dataset.css !== css) { b.dataset.css = css; b.style.cssText = css; }
      const name = `${linkName(id)}: ${pct} full${tight ? ', the tightest link' : ''}`;
      if (b.ariaLabel !== name) b.ariaLabel = name;
      const pressed = String(sel); if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
    };

    const tx = xTower + (small ? 9 : 20), m = small ? 7 : 11, oh = small ? 13 : 20, bus = xOffice - oh - (small ? 8 : 26);
    const fitText = (t: string, max: number) => { ctx.font = `600 ${small ? 11 : 12}px ${P.display}`; if (ctx.measureText(t).width <= max) return t; while (t.length > 3 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1); return `${t.trimEnd()}…`; };
    // everything that ends at the office meets on one riser
    const ends: number[] = [];
    let row = 0;
    for (const { node, segs, line } of gs) {
      const ys = segs.length ? segs.map((_, i) => rowY(row + i)) : [rowY(row)], my = (ys[0] + ys[ys.length - 1]) / 2;
      row += ys.length;
      ctx.strokeStyle = P.line; ctx.lineWidth = 2;
      segs.forEach((_, i) => { ctx.beginPath(); ctx.moveTo(xTower, ys[i]); ctx.lineTo(tx, ys[i]); ctx.lineTo(tx, my); ctx.stroke(); });
      segs.forEach((s, i) => {
        if (!small) this.houses(ctx, xHome - 20, ys[i] + 7, P, linkOf(f, s.id).cap > 0);
        const spare = g.spare.to === s.id ? ' · spare due' : g.spare.at === s.id && !g.spare.to ? ' +spare' : '';
        const x0 = small ? xHome : xHome + 26;
        pipe(s.id, false, x0, xTower - 4, ys[i], fitText((small ? s.name : node.id === 'tower' ? `${s.name} · ${s.area}` : linkName(s.id)).toUpperCase() + spare.toUpperCase(), xTower - x0 - 44));
      });
      const mast = segs.some((s) => s.tech === 'radio');
      ctx.strokeStyle = P.dim; ctx.lineWidth = 1.5; ctx.fillStyle = P.panel;
      if (mast) {
        ctx.fillRect(tx - m, my - 24, m * 2, 46);
        ctx.beginPath(); ctx.moveTo(tx, my - 26); ctx.lineTo(tx - m, my + 22); ctx.lineTo(tx + m, my + 22); ctx.closePath(); ctx.moveTo(tx - m * 0.6, my + 6); ctx.lineTo(tx + m * 0.6, my + 6); ctx.moveTo(tx - m * 0.3, my - 10); ctx.lineTo(tx + m * 0.3, my - 10); ctx.stroke();
      } else { ctx.fillRect(tx - 6, my - 6, 12, 12); ctx.strokeRect(tx - 6, my - 6, 12, 12); }
      if (!small && node.id === 'tower' && rows <= 3) { ctx.fillStyle = P.panel; ctx.fillRect(tx - 20, my + 24, 40, 15); ctx.fillStyle = P.faint; ctx.textAlign = 'center'; ctx.font = `600 11px ${P.display}`; ctx.fillText('TOWER', tx, my + 36); }
      const ring = g.links.some((l) => l.ring && l.a === node.id) ? ' +RING' : '', up = g.nodes.find((n) => n.id === line.b)!;
      const what = line.id === 'backhaul' ? (!small && g.lease && g.t >= g.lease.from ? 'BACKHAUL +LEASED' : 'BACKHAUL') : small ? 'LINE' : `${line.kind === 'radio' ? 'DISH' : line.kind === 'dsl' ? 'LEASED' : 'LINE'}${up.id === 'office' ? '' : ` TO ${up.name.toUpperCase()}`}`;
      const x0 = tx + m + (small ? 4 : 10), x1 = rows <= 3 ? xOffice - oh - (small ? 3 : 10) : bus - 4;
      pipe(line.id, true, x0, x1, my, fitText(what + ring, x1 - x0 - 34));
      if (up.id === 'office') ends.push(my);
    }
    if (rows > 3) {
      const ys = [...ends, mid]; ctx.strokeStyle = P.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bus, Math.min(...ys)); ctx.lineTo(bus, Math.max(...ys));
      for (const y of ends) { ctx.moveTo(bus - 4, y); ctx.lineTo(bus, y); } ctx.moveTo(bus, mid); ctx.lineTo(xOffice - oh, mid); ctx.stroke();
    }
    // the office, with the core router in it
    ctx.fillStyle = P.panel2; ctx.strokeStyle = selected === 'core' ? P.accent : P.dim; ctx.lineWidth = selected === 'core' ? 2 : 1.5;
    ctx.fillRect(xOffice - oh, mid - 20, oh * 2, 40); ctx.strokeRect(xOffice - oh, mid - 20, oh * 2, 40);
    ctx.fillStyle = P.faint; for (let r = 0; r < 3; r++) ctx.fillRect(xOffice - oh + 5, mid - 12 + r * 10, oh * 2 - 10, 3);
    pipe('core', true, xOffice - oh, xOffice + oh, mid, 'CORE');
    pipe('uplink', true, xOffice + oh + (small ? 3 : 10), xNet - (small ? 4 : 8), mid, small ? 'UPLINK' : g.hold ? 'UPLINK · HELD' : 'UPLINK');
    ctx.strokeStyle = P.dim; ctx.lineWidth = 1.5; const r = small ? 10 : 17, gx = xNet + r + 2;
    ctx.beginPath(); ctx.arc(gx, mid, r, 0, Math.PI * 2); ctx.moveTo(gx - r, mid); ctx.lineTo(gx + r, mid); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(gx, mid, r * 0.45, r, 0, 0, Math.PI * 2); ctx.stroke();
    if (!small) { ctx.fillStyle = P.faint; ctx.textAlign = 'center'; ctx.font = `600 11px ${P.display}`; ctx.fillText('INTERNET', gx, mid + 36); }
  }

  private houses(ctx: CanvasRenderingContext2D, x: number, y: number, P: Palette, lit: boolean) {
    for (let k = 0; k < 3; k++) {
      const bx = x + k * 13, bh = 9 + (k % 2) * 3;
      ctx.fillStyle = P.line; ctx.fillRect(bx, y - bh, 10, bh);
      ctx.beginPath(); ctx.moveTo(bx - 1, y - bh); ctx.lineTo(bx + 5, y - bh - 6); ctx.lineTo(bx + 11, y - bh); ctx.fill();
      if (lit) { ctx.fillStyle = P.ink; ctx.fillRect(bx + 3, y - bh + 3, 3, 3); }
    }
  }
}
