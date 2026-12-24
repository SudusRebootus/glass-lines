// The Customers tab: usage monitor, plans and standing rules. And the panel for one person.
import { CLASSES, type TrafficClass } from '../data/balance';
import { ZONES } from '../data/county';
import * as D from '../data/people';
import { TIPS } from '../data/text';
import { linkName, sectorIndex } from '../sim/engine';
import { daily, dayShape, feeFor, flagsOf, monthly, nextPlan, noticeOdds, offerOdds, planOf, planPreview, preview, speedOn, techOf, validPlan, type Flag } from '../sim/people';
import type { Command, Customer, Game } from '../sim/types';
import { fit, STACK, type Palette } from './charts';
import { cls, h, money, num, seg, text } from './dom';

export interface Host { game: () => Game; send: (c: Command) => boolean; open: (id: number) => void; palette: () => Palette; current: () => number | null; /** the editors want the whole left column */ roomy: (on: boolean) => void }
export const gbText = (gb: number) => (gb >= 1000 ? `${(gb / 1000).toFixed(1)} TB` : `${Math.round(gb)} GB`);
export const moodWord = (c: Customer) => (c.st >= 3 ? 'Leaving' : c.m < c.pa ? 'Angry' : c.m < c.pa + 15 ? 'Uneasy' : c.m > 76 ? 'Happy' : 'Fine');
const moodTone = (c: Customer) => (c.st >= 3 || c.m < c.pa ? 'crit' : c.m < c.pa + 15 ? 'warn' : '');
const TONE: Partial<Record<Flag, string>> = { 'over cap': 'warn', evening: 'warn', unhappy: 'warn', leaving: 'crit' };
const term = (label: string, tip: string) => h('span', { class: 'term', 'data-tip': tip, tabindex: 0 }, label);
const eveShare = (g: Game, c: Customer) => { const d = daily(g, c, techOf(g, c)); return d.gb > 0 ? d.eve / d.gb : 0; };
export type Filter = 'all' | 'heavy' | 'evening' | 'cap' | 'unhappy' | 'slowed' | 'tickets';
type SortKey = 'name' | 'zone' | 'plan' | 'use' | 'eve' | 'pays' | 'mood';
const ROW = 28;

interface RowEl { el: HTMLElement; id: number; name: HTMLElement; zone: HTMLElement; plan: HTMLElement; bar: HTMLElement; use: HTMLElement; spark: HTMLCanvasElement; eve: HTMLElement; pays: HTMLElement; mood: HTMLElement; flags: HTMLElement; key: string }

export class CustomersView {
  sub: 'usage' | 'plans' | 'rules' = 'usage';
  private filter: Filter = 'all';
  private sort: SortKey = 'use';
  private up = false;
  private list: Customer[] = [];
  private listKey = '';
  private rows: RowEl[] = [];
  private search = h('input', { type: 'search', class: 'field', placeholder: 'Name or zone', 'aria-label': 'Find a customer', oninput: () => { this.listKey = ''; this.scroll.scrollTop = 0; this.update(); } });
  private count = h('span', { class: 'map-note' });
  private inner = h('div', { class: 'cust-inner' });
  private scroll = h('div', { class: 'cust-scroll', tabindex: 0, 'aria-label': 'Customers', onscroll: () => this.paint() }, this.inner);
  private heads: Partial<Record<SortKey, HTMLElement>> = {};
  private subSeg = seg<'usage' | 'plans' | 'rules'>('Customers view', [['usage', 'Usage monitor'], ['plans', 'Plans'], ['rules', 'Standing rules']], (v) => this.show(v));
  private filterSeg = seg<Filter>('Show', [['all', 'Everyone'], ['heavy', 'Heavy', 'More than 1.5 TB a month'], ['evening', 'Evening', 'Heavy use while everyone else is online'], ['cap', 'Over cap'], ['slowed', 'Slowed'], ['unhappy', 'Unhappy'], ['tickets', 'Tickets', 'People with an open complaint']], (v) => this.pick(v));
  private usage: HTMLElement;
  private plans = h('div', { class: 'menu-view' });
  private rules = h('div', { class: 'menu-view' });
  el: HTMLElement;
  private draft: D.Plan | null = null;
  private rule: D.Rule = { id: 0, over: 1500, when: 'evening', act: 'peak' };
  private menuKey = '';

  constructor(private host: Host) {
    const head = (k: SortKey, label: string, tip?: string) => { const b = h('button', { class: 'cust-h', 'data-tip': tip, onclick: () => { if (this.sort === k) this.up = !this.up; else { this.sort = k; this.up = k === 'name' || k === 'zone' || k === 'mood'; } this.listKey = ''; this.scroll.scrollTop = 0; this.update(); } }, label); this.heads[k] = b; return b; };
    this.usage = h('div', { class: 'usage-view' },
      h('div', { class: 'cust-bar' }, this.filterSeg.el, this.search, this.count),
      h('div', { class: 'cust-row head' }, head('name', 'Customer'), head('zone', 'Zone'), head('plan', 'Plan'), head('use', 'Use a month', TIPS.usage), h('span', {}, '7 days'), head('eve', 'Evening', TIPS.evening), head('pays', 'Pays'), head('mood', 'Mood', TIPS.mood), h('span', {}, 'Flags')),
      this.scroll);
    this.el = h('div', { class: 'cust-wrap' }, h('div', { class: 'map-bar' }, this.subSeg.el), this.usage, this.plans, this.rules);
    this.show('usage'); this.filterSeg.set('all');
  }
  show(v: 'usage' | 'plans' | 'rules') { this.sub = v; this.subSeg.set(v); this.usage.hidden = v !== 'usage'; this.plans.hidden = v !== 'plans'; this.rules.hidden = v !== 'rules'; this.menuKey = ''; if (this.scroll.isConnected) { this.host.roomy(v !== 'usage'); this.update(); } }
  pick(v: Filter) { this.filter = v; this.filterSeg.set(v); this.listKey = ''; this.scroll.scrollTop = 0; this.show('usage'); }
  reset() { this.draft = null; this.listKey = ''; this.menuKey = ''; this.filter = 'all'; this.filterSeg.set('all'); this.search.value = ''; this.show('usage'); }

  update() {
    if (!this.el.clientWidth) return;
    if (this.sub === 'usage') { this.collect(); this.paint(); } else if (this.sub === 'plans') this.drawPlans(); else this.drawRules();
  }
  private collect() {
    const g = this.host.game(), q = this.search.value.trim().toLowerCase();
    const key = JSON.stringify([this.filter, this.sort, this.up, q, g.people.length, Math.floor(g.t / 21600), g.logN, g.tickets.length]);
    if (key === this.listKey) return;
    this.listKey = key;
    const open = new Set(g.tickets.map((t) => t.who));
    const keep = (c: Customer) => {
      if (q && !c.n.toLowerCase().includes(q) && !ZONES[c.z].name.toLowerCase().includes(q)) return false;
      if (this.filter === 'all') return true;
      if (this.filter === 'tickets') return open.has(c.n);
      const f = flagsOf(g, c);
      return this.filter === 'cap' ? f.includes('over cap') : this.filter === 'unhappy' ? c.st > 0 || c.m < c.pa : this.filter === 'evening' ? c.ev >= D.EVENING_MBPS : f.includes(this.filter);
    };
    const val: Record<SortKey, (c: Customer) => number | string> = { name: (c) => c.n, zone: (c) => ZONES[c.z].name, plan: (c) => planOf(g, c.p).name, use: monthly, eve: (c) => eveShare(g, c), pays: (c) => planOf(g, c.p).price, mood: (c) => c.m - c.pa };
    const get = val[this.sort];
    this.list = g.people.filter(keep).map((c) => ({ c, v: get(c) })).sort((a, b) => (a.v < b.v ? -1 : a.v > b.v ? 1 : a.c.i - b.c.i) * (this.up ? 1 : -1)).map((x) => x.c);
    for (const [k, b] of Object.entries(this.heads)) { const on = k === this.sort; cls(b!, `cust-h${on ? ' on' : ''}`); b!.setAttribute('aria-sort', on ? (this.up ? 'ascending' : 'descending') : 'none'); b!.dataset.dir = on ? (this.up ? '▴' : '▾') : ''; }
    text(this.count, `${num(this.list.length)} of ${num(g.people.length)}`);
    this.inner.style.height = `${Math.max(this.list.length * ROW, 40)}px`;
    this.inner.dataset.empty = this.list.length ? '' : 'Nobody here fits that.';
  }
  /** only the rows in view exist, however many customers there are */
  private paint() {
    const g = this.host.game(), P = this.host.palette(), view = this.scroll.clientHeight, first = Math.max(0, Math.floor(this.scroll.scrollTop / ROW) - 1), n = Math.min(this.list.length - first, Math.ceil(view / ROW) + 3);
    while (this.rows.length < n) { const r = this.makeRow(); this.rows.push(r); this.inner.append(r.el); }
    this.rows.forEach((r, k) => {
      const c = k < n ? this.list[first + k] : undefined;
      r.el.hidden = !c; if (!c) return;
      const top = `${(first + k) * ROW}px`; if (r.el.style.top !== top) r.el.style.top = top;
      const p = planOf(g, c.p), use = monthly(c), over = p.cap ? (c.c * D.MONTH) / p.cap : use / 6000;
      r.id = c.i;
      cls(r.el, `cust-row${this.host.current() === c.i ? ' on' : ''}`);
      text(r.name, c.n); text(r.zone, ZONES[c.z].name); text(r.plan, p.name); text(r.use, p.cap ? `${(use / 1000).toFixed(1)} / ${p.cap / 1000} TB` : gbText(use));
      r.bar.style.width = `${Math.min(100, over * 100)}%`; cls(r.bar, p.cap && over > 1 ? 'warn' : p.cap ? '' : 'plain');
      text(r.eve, `${Math.round(eveShare(g, c) * 100)}%`); text(r.pays, `$${p.price}`); text(r.mood, moodWord(c)); cls(r.mood, `mood ${moodTone(c)}`);
      const f = flagsOf(g, c).filter((x, _, all) => x !== 'leaving' && x !== 'unhappy' && !(x === 'heavy' && (all.includes('evening') || all.includes('overnight') || all.includes('over cap')))), fk = f.join();
      if (r.flags.dataset.k !== fk) { r.flags.dataset.k = fk; r.flags.replaceChildren(...f.map((x) => h('span', { class: `flag ${TONE[x] ?? ''}` }, x))); }
      const sk = `${c.i}:${c.d.join()}`;
      if (r.key !== sk && r.spark.clientWidth) { r.key = sk; spark(r.spark, c, P); }
    });
  }
  private makeRow(): RowEl {
    const e = (c = '') => h('span', { class: c });
    const r = { id: 0, key: '', name: h('b'), zone: e(), plan: e(), bar: h('i'), use: e('fig'), spark: h('canvas', { class: 'spark', 'aria-hidden': 'true' }), eve: e('fig'), pays: e('fig'), mood: e('mood'), flags: e('flags') } as unknown as RowEl;
    r.el = h('button', { class: 'cust-row', onclick: () => this.host.open(r.id) }, r.name, r.zone, r.plan, h('span', { class: 'use' }, h('span', { class: 'meter' }, r.bar), r.use), r.spark, r.eve, r.pays, r.mood, r.flags);
    return r;
  }

  // ---- plans -------------------------------------------------------------------------
  private drawPlans() {
    const g = this.host.game();
    if (!this.draft) this.draft = clone(g.plans[0]);
    const d = this.draft, key = JSON.stringify(['p', d, g.plans, g.people.length, Math.floor(g.t / 21600)]);
    if (key === this.menuKey) return;
    this.menuKey = key;
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.f, set = (x: Partial<D.Plan>) => { this.draft = { ...d, ...x }; this.drawPlans(); };
    const live = g.plans.find((p) => p.id === d.id), changed = !live || JSON.stringify(live) !== JSON.stringify(d);
    const card = (p: D.Plan) => { const n = g.people.reduce((a, c) => a + (c.p === p.id ? 1 : 0), 0); return h('button', { class: `opt plan-card${p.id === d.id ? ' on' : ''}`, 'aria-pressed': String(p.id === d.id), 'data-f': `c${p.id}`, onclick: () => { this.draft = clone(p); this.drawPlans(); } }, h('b', {}, p.name), h('span', {}, `$${p.price}`), h('span', { class: 'sub' }, `${p.speed} Mbps, ${p.cap ? gbText(p.cap) : 'no cap'}`), h('span', { class: 'sub right' }, p.on.length ? `${n} on it` : `${n}, not sold`)); };
    const opts = <T extends string>(label: string, tip: string, name: string, list: [T, string, string?][], now: T, on: (v: T) => void) => { const s = seg<T>(name, list, on); s.set(now); for (const b of s.el.querySelectorAll('button')) b.dataset.f = `${name}${b.dataset.v}`; return h('div', { class: 'form-row' }, term(label, tip), s.el); };
    const v = planPreview(g, d), nm = h('input', { class: 'field', maxlength: 14, value: d.name, 'aria-label': 'Plan name', 'data-f': 'name', onchange: (e: Event) => set({ name: (e.target as HTMLInputElement).value }) });
    const effect: HTMLElement[] = [];
    const say = (t: string, c = '') => effect.push(h('li', { class: c }, t));
    if (live) {
      if (v.subs) say(`${v.subs} customers are on this plan.`); else say('Nobody is on this plan yet.');
      if (d.price !== live.price) say(`${v.money >= 0 ? 'About ' + money(Math.abs(v.money)) + ' more' : 'About ' + money(-v.money) + ' less'} a cycle, if everyone stays.`);
    } else say('New customers choose from the menu. Nobody is moved onto a new plan.');
    if (d.cap && v.subs) say(`${v.hit} of ${v.subs} already use more than ${gbText(d.cap)}.`, v.share > 0.25 ? 'warn' : '');
    if (v.upset) say(`About ${v.upset} more would be unhappy enough to think about leaving.`, 'warn');
    for (const l of v.lines) { const k = l.before > 0 ? l.after / l.before - 1 : l.after > 0 ? 1 : 0; const name = D.LINES.find((x) => x.id === l.line)!.name.toLowerCase(); if (!l.after && l.before) say(`Nothing would be for sale on ${name}.`, 'warn'); else if (Math.abs(k) > 0.015) say(`${k > 0 ? `${Math.round(k * 100)}% more` : `${Math.round(-k * 100)}% fewer`} people would want to join on ${name}.`); }
    this.plans.replaceChildren(
      h('div', { class: 'menu-list' }, ...g.plans.map(card), g.plans.length < D.MAX_PLANS ? h('button', { class: 'btn', 'data-f': 'new', disabled: g.mode === 'patch', onclick: () => { this.draft = { id: 0, name: 'New plan', price: 75, speed: 300, cap: 2000, at: 'offer', on: ['shared', 'fiber'] }; this.drawPlans(); } }, 'New plan') : h('span', { class: 'foot-note' }, 'Six plans is plenty.')),
      h('div', { class: 'menu-form' },
        h('div', { class: 'form-row' }, h('span', {}, 'Name'), nm),
        h('div', { class: 'form-row' }, term('Price', TIPS.planPrice), h('div', { class: 'stepper' }, h('button', { class: 'btn', 'aria-label': 'Lower price', 'data-f': 'less', disabled: d.price <= D.PRICE.min, onclick: () => set({ price: d.price - D.PRICE.step }) }, '−'), h('b', {}, `$${d.price} a cycle`), h('button', { class: 'btn', 'aria-label': 'Raise price', 'data-f': 'more', disabled: d.price >= D.PRICE.max, onclick: () => set({ price: d.price + D.PRICE.step }) }, '+'))),
        opts('Speed', TIPS.planSpeed, 'Speed', D.SPEEDS.map((s) => [String(s), String(s)] as [string, string]), String(d.speed), (x) => set({ speed: Number(x) })),
        opts('Monthly cap', TIPS.planCap, 'Cap', D.CAPS.map((s) => [String(s), s ? gbText(s).replace('.0', '') : 'None'] as [string, string]), String(d.cap), (x) => set({ cap: Number(x) })),
        d.cap ? opts<D.AtCap>('At the cap', TIPS.atCap, 'At the cap', (Object.keys(D.AT_CAP) as D.AtCap[]).map((k) => [k, D.AT_CAP[k].label, D.AT_CAP[k].what]), d.at, (x) => set({ at: x })) : h('div', { class: 'form-row' }, h('span', {}, 'At the cap'), h('span', { class: 'foot-note' }, 'No cap, so nothing happens.')),
        h('div', { class: 'form-row' }, term('Sold on', TIPS.soldOn), h('div', { class: 'seg' }, ...D.LINES.map((l) => h('button', { 'aria-pressed': String(d.on.includes(l.id)), 'data-f': `on${l.id}`, 'data-tip': d.speed > l.max ? `This line tops out at ${l.max} Mbps` : undefined, onclick: () => set({ on: d.on.includes(l.id) ? d.on.filter((x) => x !== l.id) : [...d.on, l.id] }) }, l.name)))),
        h('ul', { class: 'effects' }, ...effect),
        h('div', { class: 'zone-acts' },
          h('button', { class: 'btn primary', 'data-f': 'apply', disabled: !changed || !validPlan(d) || g.mode === 'patch', onclick: () => { const ids = g.plans.map((p) => p.id); if (this.host.send({ k: 'plan', v: d })) { const made = g.plans.find((p) => !ids.includes(p.id)); this.draft = clone(made ?? g.plans.find((p) => p.id === d.id)!); this.menuKey = ''; this.drawPlans(); } } }, live ? 'Apply change' : 'Add to the menu'),
          live && changed ? h('button', { class: 'btn', 'data-f': 'undo', onclick: () => { this.draft = clone(live); this.drawPlans(); } }, 'Undo') : null,
          live && !v.subs && g.plans.length > 1 ? h('button', { class: 'btn', 'data-f': 'drop', onclick: () => { if (this.host.send({ k: 'drop', id: d.id })) { this.draft = null; this.menuKey = ''; this.drawPlans(); } } }, 'Remove plan') : null)));
    if (focus) (this.plans.querySelector(`[data-f="${focus}"]`) as HTMLElement | null)?.focus();
  }

  // ---- standing rules ------------------------------------------------------------------
  private drawRules() {
    const g = this.host.game(), r = this.rule, key = JSON.stringify(['r', r, g.rules, Math.floor(g.t / 21600), g.people.length]);
    if (key === this.menuKey) return;
    this.menuKey = key;
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.f, set = (x: Partial<D.Rule>) => { this.rule = { ...r, ...x }; this.drawRules(); };
    const words = (x: D.Rule) => `Over ${gbText(x.over)} ${D.RULE_WHEN[x.when]}: ${D.ACTS[x.act].label.toLowerCase()}`;
    const opts = <T extends string>(label: string, list: [T, string, string?][], now: T, on: (v: T) => void) => { const s = seg<T>(label, list, on); s.set(now); for (const b of s.el.querySelectorAll('button')) b.dataset.f = `${label}${b.dataset.v}`; return h('div', { class: 'form-row' }, h('span', {}, label), s.el); };
    const v = preview(g, r), n = v.hits.length, out: HTMLElement[] = [], say = (t: string, c = '') => out.push(h('li', { class: c }, t));
    say(n ? `${n} ${n === 1 ? 'customer fits' : 'customers fit'} this today: ${v.hits.slice(0, 3).map((c) => c.n).join(', ')}${n > 3 ? ` and ${n - 3} more` : ''}.` : 'Nobody fits this today. It would wait for someone who does.');
    if (n) {
      if (v.harmless) say(`${v.harmless} of them do it at night, when it costs you almost nothing.`, r.act === 'offer' || r.act === 'notice' ? '' : 'warn');
      if (v.mbps > 1) say(`Takes about ${num(v.mbps)} Mbps off the evening.`); else if (r.act !== 'offer' && r.act !== 'fee') say('Does nothing for the evening.');
      if (Math.abs(v.money) >= 1) say(`About ${money(Math.abs(v.money))} ${v.money > 0 ? 'more' : 'less'} a cycle.`);
      if (v.upset) say(r.act === 'fee' ? `${v.upset} have no cap in their plan and never agreed to a charge.` : `About ${v.upset} would take it badly.`, 'warn');
    }
    this.rules.replaceChildren(
      h('div', { class: 'menu-list' }, ...(g.rules.length ? g.rules.map((x) => h('div', { class: 'rule-card' }, h('span', {}, words(x)), h('button', { class: 'btn', 'aria-label': `Remove: ${words(x)}`, onclick: () => { this.host.send({ k: 'unrule', id: x.id }); this.menuKey = ''; this.drawRules(); } }, 'Remove'))) : [h('p', { class: 'foot-note' }, 'No standing rules. Every case comes to you.')])),
      h('div', { class: 'menu-form' },
        opts('Uses over', D.RULE_OVER.map((x) => [String(x), gbText(x)] as [string, string]), String(r.over), (x) => set({ over: Number(x) })),
        opts<D.RuleWhen>('When', [['any', 'Any hour'], ['evening', 'Evening'], ['busy', 'Crowded evening', 'Only where the segment passes 85% at 20:00']], r.when, (x) => set({ when: x })),
        opts('Then', (Object.keys(D.ACTS) as D.Rule['act'][]).map((k) => [k, { notice: 'Notice', peak: 'Slow at peak', day: 'Slow all day', fee: 'Charge', offer: 'Offer', end: 'End' }[k], D.ACTS[k].what] as [D.Rule['act'], string, string]), r.act, (x) => set({ act: x })),
        h('p', { class: 'foot-note' }, `${words(r)}. Rules look at everyone once a day.`),
        h('ul', { class: 'effects' }, ...out),
        h('div', { class: 'zone-acts' }, h('button', { class: 'btn primary', 'data-f': 'on', disabled: g.rules.length >= D.MAX_RULES || g.mode === 'patch' || g.rules.some((x) => x.over === r.over && x.when === r.when && x.act === r.act), onclick: () => { this.host.send({ k: 'rule', v: r }); this.menuKey = ''; this.drawRules(); } }, 'Switch the rule on'))));
    if (focus) (this.rules.querySelector(`[data-f="${focus}"]`) as HTMLElement | null)?.focus();
  }
}
const clone = (p: D.Plan): D.Plan => ({ ...p, on: [...p.on] });
function spark(cv: HTMLCanvasElement, c: Customer, P: Palette) {
  const { ctx, w, h: H } = fit(cv), top = Math.max(...c.d, 1), n = 7, bw = w / n;
  ctx.fillStyle = P.dim; c.d.forEach((v, i) => { const y = Math.max(1, (v / top) * (H - 2)); ctx.fillRect((n - c.d.length + i) * bw, H - y, bw - 1.5, y); });
}

// ---------------------------------------------------------------------------
// one customer
// ---------------------------------------------------------------------------
const LABEL: Record<TrafficClass, string> = { streaming: 'Streaming', gaming: 'Gaming', downloads: 'Downloads', work: 'Work', other: 'Other' };
export class PersonPanel {
  el = h('section', { class: 'panel plan person', 'data-view': 'network act', hidden: true });
  private key = '';
  constructor(private host: Host, private close: () => void) {}
  reset() { this.key = ''; }
  update(id: number): boolean {
    const g = this.host.game(), c = g.people.find((x) => x.i === id);
    if (!c) return false;
    const key = JSON.stringify([c, Math.floor(g.t / 3600), g.tickets.some((t) => t.who === c.n), g.cash < 40, g.plans, g.zones[c.z].seg]);
    if (key === this.key) return true;
    this.key = key;
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.f;
    const p = planOf(g, c.p), t = techOf(g, c), use = monthly(c), d = daily(g, c, t), si = sectorIndex(g, g.zones[c.z].seg), s = g.sectors[si], days = Math.max(0, Math.round((g.t - c.t) / 86400));
    const share = d.gb ? d.eve / d.gb : 0, busy = s ? Math.round((g.busy[s.id] ?? g.flow.sectors[si].u) * 100) : 0, reg = D.REGULARS.find((r) => r.name === c.n);
    const fact = (l: string, v: string, tone = '') => h('div', {}, h('span', {}, l), h('b', { class: tone }, v));
    const cv = h('canvas', { class: 'person-chart', role: 'img', 'aria-label': `Traffic by hour. ${Math.round(share * 100)}% of it falls between 18:00 and 23:00` });
    const act = (a: D.Act, label: string, hint: string, ok = true, go = false) => h('button', { class: `choice-btn${go ? ' go' : ''}`, disabled: !ok, 'data-f': a, onclick: () => { this.host.send({ k: 'cust', id: c.i, a }); } }, h('b', {}, label), h('span', {}, hint));
    const odds = (x: number) => (x > 0.6 ? 'Probably works' : x > 0.35 ? 'Might work' : 'Unlikely to work');
    const up = nextPlan(g, c), fee = feeFor(g, c), ticket = g.tickets.find((x) => x.who === c.n), acts: HTMLElement[] = [];
    if (c.st >= 3) acts.push(act('keep', `Ask them to stay · ${money(D.SAVE_CREDIT)}`, `Leaves in ${Math.max(1, Math.ceil((c.out - g.t) / 3600))} h otherwise`, g.cash >= D.SAVE_CREDIT, true));
    if (ticket) acts.push(act('credit', `Answer with ${money(D.TICKET_CREDIT)} credit`, 'Closes the ticket. Cheers them up', g.cash >= D.TICKET_CREDIT), act('sorry', 'Answer with an apology', 'Closes the ticket. Helps a little'));
    acts.push(
      ...(c.capped && !c.lim ? [act('free', 'Lift the cap slowdown', 'Full speed until Sunday')] : []),
      act('leave', c.seen ? 'Left alone' : 'Leave alone', c.seen ? 'Already decided' : 'Takes them out of the queue', !c.seen),
      act('notice', D.ACTS.notice.label, `${odds(noticeOdds(c))}${c.asked ? `. Asked ${c.asked} time${c.asked > 1 ? 's' : ''} already` : ''}`),
      c.lim === 1 ? act('free', 'Lift the peak limit', 'Back to full speed') : act('peak', D.ACTS.peak.label, d.at20 * (1 - D.PEAK_LIMIT) < 1.5 ? 'Changes nothing at 20:00' : `Frees ${Math.round(d.at20 * (1 - D.PEAK_LIMIT))} Mbps at 20:00`, c.lim !== 2),
      c.lim === 2 ? act('free', 'Lift the limit', 'Back to full speed') : act('day', D.ACTS.day.label, 'Around the clock', c.lim !== 1),
      act('fee', fee.sum ? `Charge ${money(fee.sum)}` : D.ACTS.fee.label, c.fined === g.cycle ? 'Charged this cycle' : !fee.sum ? 'Nothing to charge for' : fee.fair ? 'Over the cap in their plan' : 'Their plan has no cap', fee.sum > 0 && c.fined !== g.cycle),
      act('offer', up ? `Offer ${up.name} · $${up.price}` : D.ACTS.offer.label, up ? odds(offerOdds(g, c)) : 'No better plan is sold here', !!up),
      act('end', D.ACTS.end.label, `${money(p.price)} a cycle goes with them`));
    const evening = c.ev >= D.EVENING_MBPS;
    this.el.replaceChildren(
      h('div', { class: 'panel-title' }, c.n, h('span', { class: 'aside' }, ZONES[c.z].name), h('button', { class: 'btn', 'data-f': 'close', onclick: () => this.close() }, 'Done')),
      reg ? h('p', { class: 'foot-note' }, reg.note) : '' as unknown as HTMLElement,
      h('div', { class: 'facts' }, fact('Household', D.KINDS[c.k].name), fact('Plan', `${p.name}, $${p.price}`), fact('Speed', `${speedOn(p, t)} Mbps`), fact('Customer for', days > 60 ? `${Math.round(days / 30)} months` : `${days} days`), fact('Mood', moodWord(c), moodTone(c)), fact('Monthly use', `${gbText(use)}${p.cap ? ` of ${gbText(p.cap)}` : ''}`, p.cap && c.c * D.MONTH > p.cap ? 'warn' : '')),
      h('div', { class: 'person-head' }, term('Traffic by hour', TIPS.personChart), h('span', { class: 'foot-note' }, `${Math.round(share * 100)}% of it between 18:00 and 23:00`)),
      cv,
      h('div', { class: 'legend' }, ...[...STACK].reverse().map((k) => h('span', {}, h('i', { style: `background:var(--c-${k})` }), LABEL[k]))),
      h('p', { class: 'detail-text' }, s ? `At 20:00 they use ${Math.round(d.at20)} Mbps. ${linkName(s.id)} reaches ${busy}% then, shared by ${num(s.homes)} homes.${c.nx > 5 && !evening ? ' Most of the heavy traffic runs while the town is asleep.' : ''}` : ''),
      h('div', { class: 'choices' }, ...acts),
      h('div', { class: 'history' }, ...(c.h.length ? [...c.h].reverse().map(([at, what]) => h('div', {}, h('time', {}, ago(g.t - at)), h('span', {}, what))) : [h('div', {}, h('span', {}, 'Nothing on file.'))])));
    drawPerson(cv, dayShape(g, c), this.host.palette());
    if (focus) (this.el.querySelector(`[data-f="${focus}"]:not(:disabled)`) as HTMLElement | null)?.focus();
    return true;
  }
}
const ago = (s: number) => (s < 3600 ? 'just now' : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`);
function drawPerson(cv: HTMLCanvasElement, shape: number[][], P: Palette) {
  const { ctx, w, h: H } = fit(cv); if (w < 60) return;
  const L = 30, B = 15, sum = shape[0].map((_, i) => shape.reduce((a, r) => a + r[i], 0)), top = Math.max(4, ...sum) * 1.12, bw = (w - L - 4) / 24, y = (v: number) => H - B - (v / top) * (H - B - 4);
  ctx.fillStyle = P.panel2; ctx.fillRect(L + 18 * bw, 2, 5 * bw, H - B - 2);
  ctx.font = `10px ${P.mono}`; ctx.fillStyle = P.dim; ctx.textAlign = 'right';
  for (const v of [0, top / 2, top / 1.12]) ctx.fillText(String(Math.round(v)), L - 5, y(v) + 3);
  ctx.textAlign = 'center'; for (const i of [0, 6, 12, 18, 23]) ctx.fillText(`${String(i).padStart(2, '0')}`, L + (i + 0.5) * bw, H - 3);
  for (let i = 0; i < 24; i++) { let base = 0; for (const c of STACK) { const v = shape[CLASSES.indexOf(c)][i]; ctx.fillStyle = P.cls[c]; ctx.fillRect(L + i * bw, y(base + v), bw - 1.5, y(base) - y(base + v)); base += v; } }
  ctx.strokeStyle = P.line; ctx.beginPath(); ctx.moveTo(L, H - B + 0.5); ctx.lineTo(w - 4, H - B + 0.5); ctx.stroke();
}
