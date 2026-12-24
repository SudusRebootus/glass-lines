// Network diagram: homes, three sectors, the tower, the backhaul, the core and the uplink.
// Drawn on canvas, with real buttons laid over each link so it works by mouse, touch and keyboard.
import { SECTORS } from '../data/balance';
import { linkName, linkOf } from '../sim/engine';
import type { Game, LinkId } from '../sim/types';
import { fit, utilColor, type Palette } from './charts';
import { h } from './dom';

export const LINKS: LinkId[] = [...SECTORS.map((s) => s.id), 'backhaul', 'core', 'uplink'];

export class NetworkView {
  canvas = h('canvas', { class: 'net-canvas', 'aria-hidden': 'true' });
  private btns: HTMLButtonElement[];
  el: HTMLElement;
  private phase: number[] = LINKS.map(() => 0);

  constructor(onSelect: (id: LinkId) => void) {
    this.btns = LINKS.map((id) => h('button', { class: 'net-hit', onclick: () => onSelect(id) }));
    this.el = h('div', { class: 'net' }, this.canvas, ...this.btns);
  }

  draw(g: Game, P: Palette, selected: LinkId | null, dt: number, still: boolean) {
    const { ctx, w, h: H } = fit(this.canvas);
    if (w < 100) return;
    const f = g.flow, small = w < 560;
    const xHome = small ? 6 : 26, xTower = w * (small ? 0.38 : 0.42), xOffice = w * 0.68, xNet = w - (small ? 26 : 74);
    const rowY = (i: number) => H * (0.2 + 0.3 * i), mid = H * 0.5;
    const pipe = (k: number, x0: number, x1: number, y: number, title: string) => {
      const id = LINKS[k], l = linkOf(f, id), tight = f.bottleneck === id && l.u > 0.6, sel = selected === id;
      const th = id === 'core' ? 0 : 13, col = l.cap <= 0 ? P.crit : utilColor(P, l.u);
      if (th) {
        ctx.fillStyle = P.panel2; ctx.fillRect(x0, y - th / 2, x1 - x0, th);
        ctx.fillStyle = col; ctx.globalAlpha = 0.42;
        const fh = Math.min(1, l.u) * th; ctx.fillRect(x0, y + th / 2 - fh, x1 - x0, fh); ctx.globalAlpha = 1;
        ctx.strokeStyle = sel ? P.accent : P.line; ctx.lineWidth = sel ? 2 : 1; ctx.strokeRect(x0 + 0.5, Math.round(y - th / 2) + 0.5, x1 - x0 - 1, th);
        if (l.cap > 0) {
          if (!still) this.phase[k] = (this.phase[k] + dt * (l.u >= 1 ? 9 : 60 * (1 - 0.8 * Math.pow(l.u, 6)))) % 1000;
          const gap = Math.max(7, 46 - 40 * Math.min(1, l.u));
          ctx.fillStyle = P.ink; ctx.globalAlpha = 0.8;
          for (let x = x0 + 4 + (this.phase[k] % gap); x < x1 - 3; x += gap) ctx.fillRect(x, y - 1.5, 3, 3);
          ctx.globalAlpha = 1;
        }
      }
      const cx = (x0 + x1) / 2;
      ctx.font = `600 ${small ? 11 : 12}px ${P.display}`; ctx.fillStyle = sel ? P.accent : P.dim;
      ctx.textAlign = 'left'; const ty = id === 'core' ? y - 34 : y - 12;
      if (id === 'core') { ctx.textAlign = 'center'; ctx.fillText(title, cx, ty); } else ctx.fillText(title, x0, ty);
      ctx.font = `${small ? 10 : 11}px ${P.mono}`; ctx.fillStyle = l.u >= 0.85 || l.cap <= 0 ? col : P.ink;
      const pct = l.cap <= 0 ? 'DARK' : `${Math.round(l.u * 100)}%`;
      if (id === 'core') ctx.fillText(pct, cx, y + 36);
      else if (small && k > 2) ctx.fillText(pct, x0, y + 20); // too narrow for both numbers
      else { ctx.textAlign = 'right'; ctx.fillText(pct, x1, ty); ctx.textAlign = 'left'; ctx.fillStyle = P.dim; if (!small || !tight) ctx.fillText(`${Math.round(l.offered)}/${Math.round(l.cap)}`, x0, y + 20); }
      if (tight) {
        // the real bottleneck: a word and a pair of pinch marks, not just a colour
        ctx.fillStyle = col; ctx.textAlign = id === 'core' ? 'center' : 'right'; ctx.font = `700 11px ${P.display}`;
        ctx.fillText('TIGHTEST', id === 'core' ? cx : x1, y + (id === 'core' ? 48 : small && k > 2 ? 33 : 20));
        for (const s of small && k > 2 ? [1] : [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx - 6, y + s * (th / 2 + 8)); ctx.lineTo(cx + 6, y + s * (th / 2 + 8)); ctx.lineTo(cx, y + s * (th / 2 + 2)); ctx.closePath(); ctx.fill(); }
      }
      const b = this.btns[k], bx = x0 - 2, by = id === 'core' ? y - 46 : y - 24;
      const css = `left:${bx}px;top:${by}px;width:${x1 - x0 + 4}px;height:${id === 'core' ? 90 : 48}px`;
      if (b.dataset.css !== css) { b.dataset.css = css; b.style.cssText = css; }
      const name = `${linkName(id)}: ${pct} full${tight ? ', the tightest link' : ''}`;
      if (b.ariaLabel !== name) b.ariaLabel = name;
      const pressed = String(sel); if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
    };

    // risers joining the three sectors to the tower
    ctx.strokeStyle = P.line; ctx.lineWidth = 2;
    const tx = xTower + (small ? 9 : 20);
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(xTower, rowY(i)); ctx.lineTo(tx, rowY(i)); ctx.lineTo(tx, mid); ctx.stroke(); }
    SECTORS.forEach((s, i) => {
      if (!small) this.houses(ctx, xHome - 20, rowY(i) + 7, P, f.sectors[i].cap > 0);
      const spare = g.spare.to === s.id ? ' · spare due' : g.spare.at === s.id && !g.spare.to ? ' +spare' : '';
      pipe(i, small ? xHome : xHome + 26, xTower - 4, rowY(i), (small ? s.name : `${s.name} · ${s.area}`).toUpperCase() + spare.toUpperCase());
    });
    // tower: a lattice mast
    ctx.strokeStyle = P.dim; ctx.lineWidth = 1.5; ctx.fillStyle = P.panel; const m = small ? 7 : 11;
    ctx.fillRect(tx - m, mid - 24, m * 2, 46);
    ctx.beginPath(); ctx.moveTo(tx, mid - 26); ctx.lineTo(tx - m, mid + 22); ctx.lineTo(tx + m, mid + 22); ctx.closePath(); ctx.moveTo(tx - m * 0.6, mid + 6); ctx.lineTo(tx + m * 0.6, mid + 6); ctx.moveTo(tx - m * 0.3, mid - 10); ctx.lineTo(tx + m * 0.3, mid - 10); ctx.stroke();
    if (!small) { ctx.font = `600 11px ${P.display}`; ctx.fillStyle = P.faint; ctx.textAlign = 'center'; ctx.fillStyle = P.panel; ctx.fillRect(tx - 20, mid + 24, 40, 15); ctx.fillStyle = P.faint; ctx.fillText('TOWER', tx, mid + 36); }
    const oh = small ? 13 : 20;
    pipe(3, tx + m + (small ? 4 : 10), xOffice - oh - (small ? 3 : 10), mid, small ? 'BACKHAUL' : g.lease && g.t >= g.lease.from ? 'BACKHAUL +LEASED' : 'BACKHAUL');
    // the office, with the core router in it
    ctx.fillStyle = P.panel2; ctx.strokeStyle = selected === 'core' ? P.accent : P.dim; ctx.lineWidth = selected === 'core' ? 2 : 1.5;
    ctx.fillRect(xOffice - oh, mid - 20, oh * 2, 40); ctx.strokeRect(xOffice - oh, mid - 20, oh * 2, 40);
    ctx.fillStyle = P.faint; for (let r = 0; r < 3; r++) ctx.fillRect(xOffice - oh + 5, mid - 12 + r * 10, oh * 2 - 10, 3);
    pipe(4, xOffice - oh, xOffice + oh, mid, 'CORE');
    pipe(5, xOffice + oh + (small ? 3 : 10), xNet - (small ? 4 : 8), mid, small ? 'UPLINK' : g.hold ? 'UPLINK · HELD' : 'UPLINK');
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
