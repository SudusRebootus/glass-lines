import './style.css';
import * as B from '../data/balance';
import { ZONES } from '../data/county';
import { LOAN, SURVEY, TECH, TECHS, type Tech } from '../data/tech';
import { KIND, LEGAL_FINE, LEGAL_LETTER } from '../data/cases';
import { FIRST_EVENING, partsOf, plain, STEPS, stepOf } from '../data/tour';
import { GUIDES, TIPS } from '../data/text';
import { burstLeftMin, freeSamples, uplinkBill } from '../sim/billing';
import { apply, callDef, DAYS, dayOf, eta, fmtTime, homesOf, leaseLive, linkName, linkOf, newGame, projectedProfit, portCap, reputation, run, sectorIndex, upgradeSpec } from '../sim/engine';
import { zoneIndex } from '../sim/county';
import { buildCost, buildProblem, canBorrow, coverage, loanPayment, nodeAt, outlook as buildOutlook, owed, peakPerSub, routeVia, starts, usesRoute } from '../sim/expand';
import { burstOutlook, forecastTotal } from '../sim/traffic';
import type { Command, Game, LinkId, Mode, Report } from '../sim/types';
import { RoomAudio } from './audio';
import { drawDay, drawLatency, drawMeter, readPalette, STACK, statusTone, utilColor } from './charts';
import { cls, h, hm, installTooltips, money, num, seg, text, type Seg } from './dom';
import { leaving, waiting } from '../sim/people';
import { CasesView } from './cases';
import { CustomersView, gbText, PersonPanel, type Host } from './customers';
import { buildWhen, CountyMap, type Drawing, type Overlay } from './map';
import { linkOrder, NetworkView } from './network';
import { StarterView } from './starter';
import { PacketStrip } from './packets';
import * as Save from './save';

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------
const SPEEDS = [0, 1, 2, 4, 8];
let game: Game = newGame('week', 1, true); // only a quiet backdrop for the menu
let started = false;
let speed = 0, lastSpeed = 1, acc = 0, lastFrame = 0, lastPanel = 0;
let selected: { kind: 'link'; id: LinkId } | { kind: 'call'; uid: number } | { kind: 'zone'; id: string } = { kind: 'link', id: 'east' };
let plan: { zone: string; tech: Tech; ring: boolean; from?: string; via?: string } | null = null;
let logSeen = 0, alarmSeen = 0, alarmUntil = 0, alarmText = '', savedHour = -1, savedAt = 0, unread = 0;
const options = Save.loadOptions();
const audio = new RoomAudio();
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
let P = readPalette();
const app = document.getElementById('app')!;

function send(c: Command): boolean {
  if (!started || !apply(game, c)) return false;
  audio.click(); refresh(); return true;
}

// ---------------------------------------------------------------------------
// top bar
// ---------------------------------------------------------------------------
const clockT = h('b'), clockD = h('small');
const cashEl = h('b');
const levelEl = h('div', { class: 'level-name' });
const miniMs = h('div', { class: 'mini-ms', 'aria-hidden': 'true' });
const speedBtns = SPEEDS.map((s, i) => h('button', { 'aria-pressed': 'false', 'aria-label': s ? `${s} times speed` : 'Pause', 'data-tip': s ? `${s}× speed (key ${i})` : 'Pause (Space)', onclick: () => setSpeed(s) }, s ? `${s}×` : '❚❚'));
const autoBtn = h('button', { class: 'btn auto-switch', role: 'switch', 'aria-checked': 'false', 'data-tip': `${TIPS.auto} (A)`, onclick: () => send({ k: 'auto', on: !game.auto }) }, h('i'), 'Auto all');
const soundBtn = h('button', { class: 'btn', 'aria-pressed': 'false', 'data-tip': 'Room sounds (M)', onclick: () => toggleSound() }, 'Sound off');
const topbar = h('header', { class: 'topbar' },
  h('div', { class: 'wordmark' }, 'Glass ', h('b', {}, 'Lines')), levelEl, miniMs,
  h('div', { class: 'spacer' }),
  h('div', { class: 'clock' }, clockT, clockD),
  h('div', { class: 'speed', role: 'group', 'aria-label': 'Game speed' }, ...speedBtns),
  h('div', { class: 'money' }, h('span', {}, 'Cash'), cashEl),
  h('div', { class: 'top-btns' }, autoBtn, soundBtn,
    h('button', { class: 'btn', 'data-tip': 'Short explanations (G)', onclick: () => showGuides() }, 'Guides'),
    h('button', { class: 'btn', onclick: () => showMenu() }, 'Menu')),
);
function setSpeed(s: number) {
  if (s > 0) lastSpeed = s;
  speed = s;
  speedBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(SPEEDS[i] === s)));
}
function toggleSound() {
  if (audio.enabled) audio.disable(); else audio.enable();
  text(soundBtn, audio.enabled ? 'Sound on' : 'Sound off');
  soundBtn.setAttribute('aria-pressed', String(audio.enabled));
}

// ---------------------------------------------------------------------------
// left column: instruments
// ---------------------------------------------------------------------------
const msNum = h('span'), msRead = h('div', { class: 'big-read' }, msNum, h('small', {}, 'ms'));
const mLoss = h('b'), mBusy = h('b'), mRoom = h('b'), mWorst = h('b');
const chip = h('span', { class: 'chip ok status-chip', role: 'status' }, 'Normal');
const plainEl = h('p', { class: 'plain-word', 'aria-live': 'polite' });
const strip = new PacketStrip();
const stripCanvas = h('canvas', { class: 'strip', 'data-tip': TIPS.pipe, role: 'img', 'aria-label': 'Packets queueing at the busiest link' });
const latCanvas = h('canvas', { id: 'latCanvas', role: 'img', 'aria-label': 'Latency scale and the last 60 minutes' });
const term = (label: string, tip: string) => h('span', { class: 'term', 'data-tip': tip, tabindex: 0 }, label);
const latPanel = h('section', { class: 'panel', 'data-view': 'watch' },
  h('div', { class: 'panel-title' }, term('Network latency', TIPS.latency), h('span', { class: 'aside' }, 'stay under 40 ms')),
  h('div', { class: 'read-head' }, msRead, plainEl,
    h('div', { class: 'read-meta' }, term('Packet loss', TIPS.loss), mLoss, term('Busiest link', TIPS.busiest), mBusy, term('Headroom', TIPS.headroom), mRoom, term('Worst today', TIPS.worst), mWorst),
    stripCanvas, chip),
  latCanvas);

const dayCanvas = h('canvas', { id: 'dayCanvas', role: 'img', 'aria-label': 'Traffic today by type, with forecast and capacity limits' });
const dayAside = h('span', { class: 'aside' });
const CLASS_LABEL: Record<B.TrafficClass, string> = { streaming: 'Streaming', gaming: 'Gaming', downloads: 'Downloads', work: 'Work', other: 'Other' };
const dayPanel = h('section', { class: 'panel day-panel', 'data-view': 'watch' },
  h('div', { class: 'panel-title' }, term('Traffic & capacity', TIPS.chart), dayAside),
  dayCanvas,
  h('div', { class: 'legend' }, ...[...STACK].reverse().map((c) => h('span', {}, h('i', { style: `background:var(--c-${c})` }), CLASS_LABEL[c])),
    h('span', {}, h('i', { class: 'dash' }), 'Forecast'), h('span', {}, h('i', { class: 'tick' }), 'Burst spent')));

const net = new NetworkView((id) => select({ kind: 'link', id }));
const logEl = h('div', { class: 'log', hidden: true, tabindex: 0, 'aria-label': 'Alarm log' });
type Tab = 'map' | 'people' | 'cases' | 'net' | 'log';
let tab: Tab = 'map', overlay_: Overlay = 'coverage', big = false;
const tabBtn = (t: Tab, ...label: (Node | string)[]) => h('button', { class: 'tab', role: 'tab', 'aria-selected': 'false', onclick: () => setTab(t) }, ...label);
const mapTab = tabBtn('map', h('span', { class: 'long' }, 'Coverage '), 'map'), peopleTab = tabBtn('people', 'Customers'), casesTab = tabBtn('cases', 'Cases'), netTab = tabBtn('net', 'Network', h('span', { class: 'long' }, ' diagram')), logTab = tabBtn('log', 'Alarm log');
const OVERLAYS: [Overlay, string, string][] = [
  ['coverage', 'Coverage', 'Tinted areas are served. The figure is customers of homes.'], ['congestion', 'Congestion', 'How full each area\'s own segment is right now.'],
  ['signal', 'Signal', 'How well the towers reach each area. Cables always do.'], ['demand', 'Demand', 'How many homes would want good service from you.'],
  ['vastband', 'Vastband', 'How firmly the big competitor sits in each area.'], ['outages', 'Outages', 'Who is online and who is not.'],
];
const overlaySeg = seg<Overlay>('Map overlay', OVERLAYS, (v) => setOverlay(v));
const mapNote = h('span', { class: 'map-note' });
const county = new CountyMap((id) => pickZone(id), (v) => dragRoute(v));
let who: number | null = null;
const host: Host = { game: () => game, send: (c) => send(c), open: (id) => openPerson(id), palette: () => P, current: () => who, roomy: (on) => { if (on !== roomy && innerWidth > 980) { if (on) wasRoomy = big; roomy = on; setBig(on || wasRoomy); } } };
let roomy = false, wasRoomy = false;
const desk = new CasesView({ game: () => game, send: (c) => send(c), person: (id) => openPerson(id) });
const people = new CustomersView(host), person = new PersonPanel(host, () => closePerson());
const mapWrap = h('div', { class: 'map-wrap' }, h('div', { class: 'map-bar' }, overlaySeg.el, mapNote), county.el);
const mapAside = h('span', { class: 'aside', 'data-tip': TIPS.coverage });
const bigBtn = h('button', { class: 'btn big-btn', 'aria-pressed': 'false', 'data-tip': 'Fill the left column (E)', onclick: () => setBig(!big) }, 'Expand');
const netPanel = h('section', { class: 'panel net-panel', 'data-view': 'network' }, h('div', { class: 'panel-title tabs', role: 'tablist' }, mapTab, peopleTab, casesTab, netTab, logTab, mapAside, bigBtn), h('p', { class: 'net-word' }, 'Homes on the left, the internet on the right. Everything in between is yours. The fullest pipe is the one that slows people down.'), mapWrap, people.el, desk.el, net.el, logEl);
function setOverlay(v: Overlay) { overlay_ = v; overlaySeg.set(v); text(mapNote, OVERLAYS.find((o) => o[0] === v)![2]); }
function setTab(t: Tab) {
  tab = t; mapWrap.hidden = t !== 'map'; people.el.hidden = t !== 'people'; desk.el.hidden = t !== 'cases'; casesTab.setAttribute('aria-selected', String(t === 'cases'));
  peopleTab.setAttribute('aria-selected', String(t === 'people')); net.el.hidden = t !== 'net'; logEl.hidden = t !== 'log';
  mapTab.setAttribute('aria-selected', String(t === 'map')); netTab.setAttribute('aria-selected', String(t === 'net')); logTab.setAttribute('aria-selected', String(t === 'log'));
  if (t === 'log') { unread = 0; text(logTab, 'Alarm log'); }
  host.roomy((t === 'people' && people.sub !== 'usage') || t === 'cases');
  if (t === 'cases') desk.update();
}
function setBig(on: boolean) { big = on; app.classList.toggle('big', on); text(bigBtn, on ? 'Shrink' : 'Expand'); bigBtn.setAttribute('aria-pressed', String(on)); }

// ---------------------------------------------------------------------------
// right column: decisions
// ---------------------------------------------------------------------------
const daleTag = h('strong'), daleText = h('span');
const dalePanel = h('div', { class: 'coach', 'aria-live': 'polite' }, daleTag, daleText);

const tile = (label: string, tip: string) => { const b = h('b'); return { b, el: h('div', { class: 'stat', 'data-tip': tip, tabindex: 0 }, h('span', {}, label), b) }; };
const T = { subs: tile('Subscribers', TIPS.subscribers), traffic: tile('Traffic', TIPS.traffic), room: tile('Headroom', TIPS.headroom), tix: tile('Tickets', TIPS.tickets), rep: tile('Reputation', TIPS.reputation), profit: tile('Profit/cycle', TIPS.profit) };
const sysPanel = h('section', { class: 'panel sys-panel', 'data-view': 'act' }, h('div', { class: 'sys-grid' }, ...Object.values(T).map((t) => t.el)));

// uplink and burst budget
const burstRead = h('b', { class: 'burst-read' }), burstNote = h('span', { class: 'aside' });
const burstFill = h('i');
const holdSeg = seg<'burst' | 'hold'>('Uplink limit', [['burst', 'Allow burst', TIPS.hold], ['hold', 'Hold at commit', TIPS.hold]], (v) => send({ k: 'hold', on: v === 'hold' }));
const dayCells = DAYS.map((d) => { const bar = h('i'), used = h('i', { class: 'used' }), lab = h('span'); return { bar, used, lab, el: h('div', { class: 'wk-day', tabindex: 0 }, h('div', { class: 'wk-bar' }, bar, used), h('b', {}, d.slice(0, 3)), lab) }; });
const burstPanel = h('section', { class: 'panel burst-panel', 'data-view': 'act' },
  h('div', { class: 'panel-title' }, term('Burst budget', TIPS.burst), burstNote),
  h('div', { class: 'burst-row' }, burstRead, h('div', { class: 'meter' }, burstFill), holdSeg.el),
  h('div', { class: 'week-strip', role: 'group', 'aria-label': 'Forecast time above the commit, by day' }, ...dayCells.map((c) => c.el)));

// traffic board
interface Row { id: string; el: HTMLElement; fill: HTMLElement; pct: HTMLElement; name: HTMLElement; s: Seg<B.StreamPolicy>; d: Seg<B.DownloadPolicy>; gb: HTMLElement }
const streamOpts: [B.StreamPolicy, string, string][] = [['full', 'Full', 'Streaming untouched'], ['hd', 'HD', 'About a quarter less streaming. Few people notice.'], ['sd', 'SD', 'About half the streaming. Everyone notices.']];
const downOpts: [B.DownloadPolicy, string, string][] = [['open', 'Open', 'Downloads run freely, including any that were waiting'], ['slow', 'Slow', 'About a third get through, the rest wait'], ['hold', 'Hold', 'Almost everything waits']];
let rows: Row[] = [];
const rowsEl = h('div', { class: 'board-rows' });
const makeRow = (id: string, label: string): Row => {
  const fill = h('i'), pct = h('span', { class: 'pct' }), gb = h('span', { class: 'gb' });
  const name = h('button', { class: 'row-name', title: label, onclick: () => select({ kind: 'link', id }) }, label);
  const st = seg<B.StreamPolicy>(`${label} streaming`, streamOpts, (v, all) => send({ k: 'stream', sector: all ? 'all' : id, v }));
  const dl = seg<B.DownloadPolicy>(`${label} downloads`, downOpts, (v, all) => send({ k: 'downloads', sector: all ? 'all' : id, v }));
  return { id, fill, pct, gb, name, s: st, d: dl, el: h('div', { class: 'board-row', 'data-row': id }, name, h('div', { class: 'util' }, h('div', { class: 'meter' }, fill), pct), st.el, dl.el, gb) };
};
const allS = seg<B.StreamPolicy>('All sectors streaming', streamOpts, (v) => send({ k: 'stream', sector: 'all', v }));
const allD = seg<B.DownloadPolicy>('All sectors downloads', downOpts, (v) => send({ k: 'downloads', sector: 'all', v }));
const boardPanel = h('section', { class: 'panel board-panel', 'data-view': 'act' },
  h('div', { class: 'board' },
    h('div', { class: 'board-row head' }, h('span', { class: 'panel-title' }, 'Traffic board'), h('span'), h('span', { class: 'col-stream' }, term('Streaming', TIPS.streaming)), term('Downloads', TIPS.downloads), term('Waiting', TIPS.waiting)),
    rowsEl,
    h('div', { class: 'board-row all' }, h('span', { class: 'row-name' }, 'All'), h('span', { class: 'foot-note' }, 'every sector'), allS.el, allD.el, h('span'))));

const queueEl = h('div', { class: 'queue' }), queueAside = h('span', { class: 'aside' });
const queuePanel = h('section', { class: 'panel queue-panel', 'data-view': 'act' }, h('div', { class: 'panel-title' }, 'Queue', queueAside), queueEl);
const detailEl = h('section', { class: 'panel detail', 'data-view': 'act network' });

const planEl = h('section', { class: 'panel plan', 'data-view': 'network', hidden: true });
const consoleEl = h('main', { class: 'console' }, h('div', { class: 'col' }, latPanel, dayPanel, netPanel), h('div', { class: 'col' }, dalePanel, sysPanel, burstPanel, boardPanel, queuePanel, detailEl, planEl, person.el));
const views = ['watch', 'act', 'network'] as const;
const viewBtns = views.map((v) => h('button', { 'aria-pressed': 'false', onclick: () => setView(v) }, { watch: 'Watch', act: 'Control', network: 'Map' }[v]));
const viewBar = h('nav', { class: 'view-bar', 'aria-label': 'Screen' }, ...viewBtns);
function setView(v: (typeof views)[number]) { app.dataset.view = v; viewBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(views[i] === v))); refresh(); }
const overlay = h('div', { class: 'overlay', hidden: true });
const starter = new StarterView({ game: () => game, send: (c) => send(c), speed: () => speed, setSpeed: (v) => { setSpeed(v); refresh(); }, morning: () => { while (game.t < B.DAY_S + 8 * 3600 && game.phase === 'run') run(game, 60); setSpeed(1); introduce(); refresh(); }, skip: () => { game.guided = false; endTour(); reveal(); setTab('map'); Save.autosave(game); refresh(); } });
app.append(topbar, starter.el, consoleEl, viewBar, overlay);
installTooltips();

// ---------------------------------------------------------------------------
// one thing at a time: which panels exist yet, the introductions, and the first evening
// ---------------------------------------------------------------------------
let shownKey = '', introduced = 99, hint = -1, aimed: Element | null = null;
function reveal() {
  const parts = partsOf(game), key = `parts:${[...parts].join()}`;
  if (key === shownKey) return;
  shownKey = key;
  for (const p of ['numbers', 'day', 'burst', 'board', 'tiles', 'queue', 'net'] as const) app.classList.toggle(`no-${p}`, !parts.has(p));
  app.classList.toggle('starting', !parts.has('room'));
  app.classList.toggle('calm', !parts.has('tiles') && game.mode === 'week');
  mapTab.hidden = !parts.has('map'); peopleTab.hidden = !parts.has('people'); casesTab.hidden = !parts.has('cases'); netTab.hidden = !parts.has('net');
  const lone = [mapTab, peopleTab, casesTab, netTab].filter((t) => !t.hidden).length < 2 && parts.has('net');
  app.classList.toggle('one-tab', lone && !parts.has('map') && game.mode === 'week');
  const open: Record<Tab, boolean> = { map: parts.has('map'), people: parts.has('people'), cases: parts.has('cases'), net: parts.has('net'), log: true };
  if (!open[tab]) setTab(open.cases && !open.net ? 'cases' : 'net');
  text(viewBtns[2], parts.has('map') ? 'Map' : parts.has('net') ? 'Network' : 'Desk');
}
/** a new part of the room opens: say what it is, once, with the clock stopped */
function introduce() {
  const n = stepOf(game);
  if (n === 99 || n <= introduced || !overlay.hidden || game.phase !== 'run') return;
  introduced = n; const s = STEPS[n], was = speed || lastSpeed; setSpeed(0);
  openSheet(true, h('div', { class: 'eyebrow' }, 'New today'), h('h2', {}, s.title), h('p', { class: 'lead' }, s.text),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => { closeSheet(); reveal(); if (s.show === 'map' || s.show === 'people' || s.show === 'cases') { setTab(s.show); if (innerWidth <= 980) setView('network'); } else if (innerWidth <= 980) setView(s.show === 'day' ? 'watch' : 'act'); point(s.show === 'burst' ? '.burst-panel' : s.show === 'queue' ? '.queue-panel' : s.show === 'board' ? '.board-panel' : s.show === 'day' ? '.day-panel' : '.net-panel'); window.setTimeout(() => { if (hint < 0) point(''); }, 6000); setSpeed(Math.min(2, was)); } }, 'Show me')));
}
function point(sel: string) { const el = sel ? document.querySelector(sel) : null; if (el === aimed) return; aimed?.classList.remove('aimed'); aimed = el; el?.classList.add('aimed'); }
function endTour() { hint = -1; point(''); options.toured = true; Save.saveOptions(options); refresh(); }
function tour() {
  if (hint < 0) return;
  while (hint < FIRST_EVENING.length && FIRST_EVENING[hint].done(game, { speed })) hint++;
  if (hint >= FIRST_EVENING.length) { endTour(); return; }
  point(FIRST_EVENING[hint].at);
}

function select(s: typeof selected) { selected = s; detailKey = ''; refresh(); }

// ---------------------------------------------------------------------------
// planning a build: the map takes the left side, this panel the right, and the town carries on
// ---------------------------------------------------------------------------
let planKey = '', wasBig = false;
function openPerson(id: number) {
  if (plan) closePlan();
  who = id; person.reset(); person.el.hidden = false; app.classList.add('planning'); refresh();
  if (innerWidth <= 980) person.el.scrollIntoView({ block: 'start' });
}
function closePerson() { if (who === null) return; who = null; person.el.hidden = true; app.classList.remove('planning'); refresh(); }
function pickZone(id: string) {
  if (who !== null) closePerson();
  if (plan) { plan = { zone: id, tech: bestTech(id, plan.tech), ring: false }; planKey = ''; }
  select({ kind: 'zone', id });
}
const bestTech = (zone: string, now: Tech): Tech => (buildProblem(game, zone, now) ? TECHS.find((t) => !buildProblem(game, zone, t)) ?? now : now);
function openPlan(zone: string) {
  if (game.mode !== 'week') return;
  closePerson();
  if (!plan) wasBig = big;
  plan = { zone, tech: bestTech(zone, 'poles'), ring: false }; planKey = '';
  selected = { kind: 'zone', id: zone };
  app.classList.add('planning'); planEl.hidden = false; setTab('map'); setBig(true);
  if (app.dataset.view !== 'network') setView('network'); else refresh();
}
function closePlan() { if (!plan) return; plan = null; planEl.hidden = true; app.classList.remove('planning'); setBig(wasBig); detailKey = ''; refresh(); }
function dragRoute(v: string) {
  if (!plan || v === plan.zone) return;
  const site = starts(game, plan.zone, plan.tech, plan.ring).find((n) => n.at === v);
  plan = { ...plan, ...(site ? { from: site.id, via: undefined } : { via: v }) }; refresh();
}
const planRoute = () => (plan ? routeVia(game, plan.zone, plan.tech, plan.ring, plan.from, plan.via) : null);
function drawing(): Drawing | null {
  if (!plan) return null;
  if (buildProblem(game, plan.zone, plan.tech, plan.ring)) return { zone: plan.zone, tech: plan.tech, ring: plan.ring, from: '', path: [], starts: [] };
  const r = planRoute();
  return { zone: plan.zone, tech: plan.tech, ring: plan.ring, from: game.nodes.find((n) => n.id === r?.from)?.at ?? '', path: r?.path ?? [], starts: starts(game, plan.zone, plan.tech, plan.ring).map((n) => n.at) };
}
const INCOME = ['Low', 'Middle', 'High'], GROUND = { open: 'Open', built: 'Built up', woods: 'Wooded', hills: 'Hilly', water: 'Lakeside' };
const span = (a: number, b: number, f: (v: number) => string = num) => (a === b ? f(a) : `${f(a)}–${f(b)}`);
const cycles = (a: number, b: number) => (!Number.isFinite(a) || a > 99 ? 'never' : !Number.isFinite(b) || b > 99 ? `${Math.ceil(a)}+ wk` : span(Math.ceil(a), Math.ceil(b), String) + ' wk');
function zoneFacts(id: string) {
  const i = zoneIndex(id), d = ZONES[i], z = game.zones[i], s = game.sectors[sectorIndex(game, z.seg)];
  const cell = (l: string, v: string) => h('div', {}, h('span', {}, l), h('b', {}, v));
  return h('div', { class: 'facts' }, cell('Homes', num(z.homes)), cell('Yours', s ? num(z.subs) : 'None'), cell('Income', INCOME[d.income - 1]), cell('Ground', GROUND[d.terrain]), cell('Vastband', `${Math.round(d.vastband * 100)}%`), cell('Served by', s ? (s.node === 'tower' ? 'First tower' : TECH[s.tech].name) : 'Nobody'));
}
function surveyBtn(id: string) {
  const z = game.zones[zoneIndex(id)], out = z.survey > game.t;
  return z.survey ? h('span', { class: 'foot-note' }, out ? `Survey back at ${fmtTime(z.survey)}.` : 'Surveyed: the forecast is tight.')
    : h('button', { class: 'btn', disabled: game.cash < SURVEY.cost || game.mode !== 'week', 'data-tip': TIPS.survey, onclick: () => send({ k: 'survey', zone: id }) }, `Survey · ${money(SURVEY.cost)}`);
}
function buildPlan() {
  if (!plan) return;
  const g = game, p = plan, z = g.zones[zoneIndex(p.zone)], d = ZONES[zoneIndex(p.zone)], r = buildProblem(g, p.zone, p.tech, p.ring) ? null : planRoute();
  // costs and forecasts move slowly; rebuild on the hour, or when something here changed
  const key = JSON.stringify([p, r, Math.floor(g.t / 3600), z.subs, z.seg, z.survey, z.survey > g.t, g.projects.length, g.links.length, Math.floor(g.cash / 50), g.loans.length]);
  if (key === planKey) return;
  planKey = key;
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.f, rep = reputation(g);
  const option = (tech: Tech, ring: boolean) => {
    const why = buildProblem(g, p.zone, tech, ring), on = p.tech === tech && p.ring === ring, rt = why ? null : on ? r : routeVia(g, p.zone, tech, ring, undefined, undefined);
    const q = rt && buildCost(g, p.zone, tech, rt.path, ring), o = q && !ring ? buildOutlook(g, p.zone, tech, q.cost, rep) : null;
    return h('button', { class: `opt${on ? ' on' : ''}`, 'aria-pressed': String(on), disabled: !!why && !on, 'data-f': `${tech}${ring}`, 'data-tip': ring ? TIPS.ring : `${TECH[tech].good}. ${TECH[tech].bad}.`, onclick: () => { plan = { zone: p.zone, tech, ring }; planKey = ''; refresh(); } },
      h('b', {}, ring ? `Ring, ${tech === 'poles' ? 'on poles' : 'buried'}` : TECH[tech].name),
      ...(q ? [h('span', {}, money(q.cost)), h('span', {}, `${q.days} d`), h('span', {}, o ? `+${span(o.lo, o.hi)}` : 'no one'), h('span', {}, o ? cycles(o.paybackLo, o.paybackHi) : '–')] : [h('span', { class: 'why' }, why)]));
  };
  const site = nodeAt(g, p.zone), rings = site && !site.dsl && z.seg ? (['poles', 'buried'] as Tech[]).map((t) => option(t, true)) : [];
  const t = TECH[p.tech], why = buildProblem(g, p.zone, p.tech, p.ring), body: (HTMLElement | null)[] = [];
  if (why || !r) body.push(h('p', { class: 'foot-note warn' }, why ? `${why}.` : 'No road leads there without sharing the line it should protect.'));
  else {
    const q = buildCost(g, p.zone, p.tech, r.path, p.ring), o = buildOutlook(g, p.zone, p.tech, q.cost, rep);
    const down = Math.ceil(q.cost * LOAN.down), principal = q.cost - down, pay = loanPayment(principal);
    const from = g.nodes.find((n) => n.id === r.from)!, evening = Math.floor(g.t / B.DAY_S) * B.DAY_S + 20 * 3600;
    const peak = forecastTotal(g, evening) + ((o.lo + o.hi) / 2) * peakPerSub(g, p.zone, p.tech), room = peak / portCap(g);
    const line = (l: string | HTMLElement, v: string, c = '') => h('div', { class: 'quote-line' }, typeof l === 'string' ? h('span', {}, l) : l, h('b', { class: c }, v));
    const list = starts(g, p.zone, p.tech, p.ring);
    body.push(h('p', { class: 'foot-note' }, p.ring ? TIPS.ring : `${t.good}. ${t.bad}.`),
      h('div', { class: 'quote-grid' },
        p.tech === 'dsl' ? line('Connects through', 'Vastband\'s exchange') : h('div', { class: 'quote-line' }, term(usesRoute(p.tech) ? 'Route starts at' : 'Dish points at', usesRoute(p.tech) ? TIPS.route : 'The site that carries this tower\'s traffic. Pointing at the office keeps it off the shared backhaul.'),
          list.length > 1 ? h('button', { class: 'btn', 'data-f': 'from', onclick: () => { const n = list[(list.findIndex((x) => x.id === r.from) + 1) % list.length]; plan = { ...p, from: n.id, via: undefined }; refresh(); } }, `${from.name} ▸`) : h('b', {}, from.name)),
        usesRoute(p.tech) ? line(term('Distance', TIPS.crossing), `${q.km.toFixed(1)} km${q.crossings ? `, ${q.crossings} crossing${q.crossings > 1 ? 's' : ''}` : ''}`) : null,
        line('Live', buildWhen(g, q.days)),
        p.ring ? line('New customers', 'none') : line(term('Likely signups', TIPS.signups), span(o.lo, o.hi)),
        p.ring ? null : line('Reaches', o.serves.length > 1 ? `${o.serves.length} zones` : 'this zone'),
        p.ring ? line('Protects', `${num(z.subs)} homes`) : line('Profit per cycle', span(Math.round(o.profitLo / 50) * 50, Math.round(o.profitHi / 50) * 50, money), o.profitLo < 0 ? 'warn' : ''),
        p.ring ? null : line(term('Pays back in', TIPS.payback), cycles(o.paybackLo, o.paybackHi).replace('wk', 'weeks')),
        p.ring ? null : line('Uplink at 20:00 then', `${Math.round(room * 100)}% full`, room > 0.95 ? 'crit' : room > 0.85 ? 'warn' : ''),
        !p.ring && peak > g.commit ? line('Commit you would need', `${num(Math.ceil((peak * 0.96) / 50) * 50)} Mbps`) : null,
        o.anchor && !p.ring ? line(d.anchor!.name, `${money(d.anchor!.fee)} a cycle`) : !p.ring && d.anchor && !z.contract ? line(`${d.anchor.name} wants`, d.anchor.wants) : null),
      h('div', { class: 'choices' },
        h('button', { class: 'choice-btn go', 'data-f': 'pay', disabled: g.cash < q.cost, onclick: () => order(false) }, h('b', {}, `Build · ${money(q.cost)}`), h('span', {}, g.cash < q.cost ? `You have ${money(g.cash)}` : `Leaves ${money(g.cash - q.cost)}`)),
        h('button', { class: 'choice-btn', 'data-f': 'loan', disabled: g.cash < down || !canBorrow(g, principal), 'data-tip': TIPS.loan, onclick: () => order(true) }, h('b', {}, `On credit · ${money(down)} now`), h('span', {}, canBorrow(g, principal) ? `Then ${money(pay)} every Sunday, ${LOAN.cycles} times` : 'The bank has lent you enough'))));
  }
  planEl.replaceChildren(
    h('div', { class: 'panel-title' }, `Plan · ${d.name}`, h('span', { class: 'aside' }, d.what), h('button', { class: 'btn', 'data-f': 'close', onclick: () => closePlan() }, 'Done')),
    zoneFacts(p.zone), h('div', { class: 'plan-survey' }, surveyBtn(p.zone)),
    h('div', { class: 'opts', role: 'group', 'aria-label': 'Technology' }, h('div', { class: 'opt head' }, h('span', {}, 'Build'), h('span', {}, 'Cost'), h('span', {}, 'Time'), h('span', {}, 'Signups'), h('span', {}, 'Payback')), ...TECHS.map((x) => option(x, false)), ...rings),
    ...body.filter((x): x is HTMLElement => !!x));
  if (focused) (planEl.querySelector(`[data-f="${focused}"]`) as HTMLElement | null)?.focus();
}
function order(loan: boolean) {
  const r = planRoute(); if (!plan || !r) return;
  send({ k: 'build', ring: plan.ring, zone: plan.zone, tech: plan.tech, from: r.from, path: r.path, loan }); planKey = ''; refresh();
}
/** a zone chosen outside planning mode: who lives there, and the way in */
function zoneDetail(id: string) {
  const g = game, z = g.zones[zoneIndex(id)], d = ZONES[zoneIndex(id)], job = g.projects.find((p) => p.zone === id);
  const key = JSON.stringify(['zone', id, z.subs, z.homes, z.seg, z.survey, z.survey > g.t, !!job, g.cash > SURVEY.cost]);
  if (key === detailKey) { live?.(); return; }
  detailKey = key;
  const note = h('span', { class: 'aside' }, d.what);
  detailEl.replaceChildren(h('div', { class: 'panel-title' }, d.name, note), zoneFacts(id),
    h('div', { class: 'zone-acts' },
      h('button', { class: 'btn primary', disabled: g.mode !== 'week', 'data-tip': g.mode !== 'week' ? 'Not in this scenario. There is no time to dig.' : 'Compare what it would cost to reach this zone (P)', onclick: () => openPlan(id) }, 'Plan a build'),
      z.seg ? h('button', { class: 'btn', onclick: () => select({ kind: 'link', id: z.seg }) }, 'Show its segment') : null, surveyBtn(id)),
    h('p', { class: 'foot-note' }, z.contract ? `${d.anchor!.name} pays ${money(d.anchor!.fee)} a cycle.` : d.anchor ? `${d.anchor.name} would pay ${money(d.anchor.fee)} a cycle for ${d.anchor.wants}.` : d.growing ? `The builders finish about ${d.growing} homes a week.` : ''));
  live = () => { const j = game.projects.find((p) => p.zone === id); if (j) text(note, `crew at work, live ${eta(game, j.end - game.t)}`); };
  live();
}

// ---------------------------------------------------------------------------
// detail panel: rebuilt only when what it offers changes, so buttons never move under the pointer
// ---------------------------------------------------------------------------
let detailKey = '';
let live: (() => void) | null = null;
const LINK_TEXT: Record<string, string> = { backhaul: TIPS.backhaul, core: TIPS.core, uplink: TIPS.uplink };

function buildDetail() {
  const g = game;
  if (selected.kind === 'call') {
    const uid = selected.uid, c = g.calls.find((x) => x.uid === uid);
    if (!c) { selected = { kind: 'link', id: g.flow.bottleneck }; detailKey = ''; }
    else {
      const key = `call${c.uid}`;
      if (key === detailKey) { live?.(); return; }
      detailKey = key;
      const d = callDef(c.def), left = h('span', { class: 'aside' });
      detailEl.replaceChildren(
        h('div', { class: 'panel-title' }, `Call · ${linkName(c.sector)}`, left),
        h('div', { class: 'case-head' }, h('b', {}, d.who), h('span', {}, d.about)),
        h('p', { class: 'quote' }, d.text),
        h('div', { class: 'choices' }, ...d.options.map((o, i) => h('button', { class: 'choice-btn', onclick: () => send({ k: 'call', uid: c.uid, choice: i }) }, h('b', {}, o.label), h('span', {}, o.hint)))));
      live = () => text(left, `hangs up in ${Math.max(0, Math.ceil((c.expires - game.t) / 60))} min`);
      live();
      return;
    }
  }
  if (selected.kind === 'zone') { zoneDetail(selected.id); return; }
  if (selected.kind === 'link' && !linkOrder(g).includes(selected.id)) selected = { kind: 'link', id: g.flow.bottleneck };
  const id = selected.kind === 'link' ? selected.id : g.flow.bottleneck;
  const si = sectorIndex(g, id), sec = si >= 0 ? g.sectors[si] : null;
  const key = JSON.stringify([id, g.spare, g.job, !!g.lease, leaseLive(g), g.cash >= B.LEASE.cost, g.cash >= (upgradeSpec(g, id)?.cost ?? 0), !!upgradeSpec(g, id), sec?.homes, g.repair, g.links.find((l) => l.id === id)?.cut, g.nextCommit, g.commit]);
  if (key === detailKey) { live?.(); return; }
  detailKey = key;
  const word = h('span', { class: 'aside' }), big = h('span', { class: 'mid-read' }), fill = h('i'), stat = h('span', { class: 'detail-stat' });
  const act = (label: string, hint: string, c: Command | null, tip?: string) => h('button', { class: 'choice-btn', disabled: !c, 'data-tip': tip, onclick: () => { if (c) send(c); } }, h('b', {}, label), h('span', {}, hint));
  const act2 = (what: string, ...a: Parameters<typeof act>) => { const b = act(...a); b.dataset.do = what; return b; };
  const acts: HTMLElement[] = [];
  const zoneBtn = (zone: string) => acts.push(h('button', { class: 'choice-btn', onclick: () => { setTab('map'); select({ kind: 'zone', id: zone }); } }, h('b', {}, 'Show on the map'), h('span', {}, 'Zone, rings and other builds')));
  const spec = upgradeSpec(g, id), upgradable = !!sec || ['backhaul', 'uplink', 'core'].includes(id);
  const upgrade = () => {
    if (g.job?.link === id) acts.push(act('Tech at work', `Done ${eta(g, g.job.end - g.t)}`, null));
    else if (!spec) acts.push(act('New gear installed', `${num(linkOf(g.flow, id).cap)} Mbps`, null));
    else acts.push(act(`${spec.name} · ${money(spec.cost)}`, g.job ? `Tech is busy with ${linkName(g.job.link)}` : `To ${num(spec.cap)} Mbps. Done ${eta(g, spec.seconds)}`, g.job || g.cash < spec.cost ? null : { k: 'upgrade', link: id }, `The field tech works for ${spec.seconds / 3600} hours.${spec.darkS ? ` The link is dark for the last ${spec.darkS / 60} minutes, so think about what time that will be.` : ''}`));
  };
  if (sec?.node === 'tower') {
    acts.push(g.spare.to === id ? act('Spare on its way', `Live at ${fmtTime(g.spare.until)}`, null)
      : g.spare.at === id && !g.spare.to ? act('Spare channel is here', `+${B.SPARE_CAP} Mbps`, null)
        : act2('spare', 'Move spare here', g.spare.to ? 'It is already moving' : `Free. +${B.SPARE_CAP} Mbps in ${B.SPARE_MOVE_S / 60} min`, g.spare.to ? null : { k: 'spare', to: id }, TIPS.spare));
    upgrade();
  } else if (sec) { upgrade(); zoneBtn(id.split(':')[0]); } else if (id === 'backhaul') {
    acts.push(g.lease ? act(leaseLive(g) ? 'Leased line is up' : 'Leased line ordered', leaseLive(g) ? `Until ${fmtTime(g.lease.until)}` : `Up at ${fmtTime(g.lease.from)}`, null)
      : act(`Lease a line · ${money(B.LEASE.cost)}`, `+${B.LEASE.cap} Mbps for 6 h, up in 30 min`, g.cash >= B.LEASE.cost ? { k: 'lease' } : null, 'Rented copper across town. Rain does not bother it. (L)'));
    upgrade();
  } else if (id === 'uplink') {
    acts.push(h('div', { class: 'stepper' }, h('span', { class: 'term', 'data-tip': `${TIPS.commit} Changes start with the next cycle, on Sunday at midnight.`, tabindex: 0 }, 'Next cycle\'s commit'),
      h('button', { class: 'btn', 'aria-label': 'Lower commit', disabled: g.nextCommit <= B.COMMIT_MIN, onclick: () => send({ k: 'commit', v: game.nextCommit - B.COMMIT_STEP }) }, '−'),
      h('b', {}, `${g.nextCommit} Mbps · ${money(g.nextCommit * B.COMMIT_PRICE)}`),
      h('button', { class: 'btn', 'aria-label': 'Raise commit', disabled: g.nextCommit >= portCap(g), onclick: () => send({ k: 'commit', v: game.nextCommit + B.COMMIT_STEP }) }, '+')));
    upgrade();
  } else if (upgradable) upgrade();
  else zoneBtn(id.split(':')[1]);
  const own = g.links.find((l) => l.id === id);
  detailEl.replaceChildren(
    h('div', { class: 'panel-title' }, sec ? (sec.node === 'tower' ? `${linkName(id)} sector · ${sec.area}` : `${linkName(id)} · ${TECH[sec.tech].name}`) : linkName(id), word),
    h('div', { class: 'detail-read' }, big, h('div', { class: 'meter' }, fill)), stat,
    h('p', { class: 'detail-text' }, sec ? `${sec.homes} homes share ${sec.tech === 'radio' ? 'this antenna' : 'this segment'}.` : LINK_TEXT[id] ?? (own?.cut ? `Cut: ${own.by}. ${g.repair?.link === id ? `Fixed around ${eta(g, g.repair.end - g.t)}.` : 'Waiting for the truck.'}` : 'Carries everything behind this site back towards the office.')),
    h('div', { class: 'choices' }, ...acts));
  live = () => {
    const l = linkOf(game.flow, id), tight = game.flow.bottleneck === id && l.u > 0.6;
    text(word, l.cap <= 0 ? (own?.cut ? 'cut' : 'dark') : tight ? 'tightest link right now' : l.u >= 0.85 ? 'getting full' : 'has room');
    text(big, `${num(l.offered)} of ${num(l.cap)} Mbps`);
    fill.style.width = `${Math.min(100, l.u * 100)}%`; fill.style.background = utilColor(P, l.u);
    const bill = uplinkBill(game.samples, game.commit, B.COMMIT_PRICE, B.OVER_PRICE);
    text(stat, id === 'uplink' ? `Bill so far ${money(bill.total)}${bill.over > 0 ? `, of which ${money(bill.overCost)} is overage` : ', all of it commit'} · adds ${l.ms.toFixed(0)} ms`
      : `${Math.round(l.u * 100)}% full · adds ${l.ms.toFixed(0)} ms${l.loss > 0.001 ? ` · dropping ${(l.loss * 100).toFixed(1)}%` : ''}${si >= 0 ? ` · goodwill ${game.sectors[si].goodwill.toFixed(0)}` : ''}`);
  };
  live();
}

let queueKey = '';
function updateQueue() {
  const g = game, known = partsOf(g).has('people'), use = known ? waiting(g).slice(0, 3) : [], bye = leaving(g);
  const key = JSON.stringify([g.calls.map((c) => c.uid), g.promises.length, selected, g.projects.map((p) => p.uid), g.links.map((l) => l.cut), g.repair?.link, who, use.map((c) => c.i), bye.slice(0, 2).map((c) => c.i), bye.length, g.tickets.length, g.cases.map((c) => (c.dec ? 0 : c.id)), Math.floor(g.t / 3600), g.legalStep]);
  if (key !== queueKey) {
    queueKey = key;
    const items: HTMLElement[] = g.calls.map((c) => {
      const d = callDef(c.def), on = selected.kind === 'call' && selected.uid === c.uid;
      return h('button', { class: `q-item${on ? ' on' : ''}`, onclick: () => select({ kind: 'call', uid: c.uid }) }, h('span', { class: 'q-tag' }, 'Call'), h('b', {}, d.who), h('span', { class: 'q-about' }, d.about), h('span', { class: 'q-left', 'data-uid': c.uid }));
    });
    for (const l of g.links) if (l.cut) items.push(h('button', { class: `q-item${selected.kind === 'link' && selected.id === l.id ? ' on' : ''}`, onclick: () => select({ kind: 'link', id: l.id }) }, h('span', { class: 'q-tag crit' }, 'Cut'), h('b', {}, linkName(l.id)), h('span', { class: 'q-about' }, g.repair?.link === l.id ? `truck sent, fixed ${eta(g, g.repair.end - g.t)}` : 'waiting for the truck'), h('span')));
    for (const p of g.promises) items.push(h('div', { class: 'q-item promise' }, h('span', { class: 'q-tag' }, 'Promise'), h('b', {}, callDef(p.def).who), h('span', { class: 'q-about' }, `${linkName(p.sector)} green by ${fmtTime(p.due)}`), h('span', { class: 'q-left' }, `+${p.win}/−${-p.lose}`)));
    const one = (id: number, tag: string, tone: string, name: string, about: string) => h('button', { class: `q-item${who === id ? ' on' : ''}`, onclick: () => openPerson(id) }, h('span', { class: `q-tag ${tone}` }, tag), h('b', {}, name), h('span', { class: 'q-about' }, about), h('span'));
    for (const c of bye.slice(0, 2)) items.push(one(c.i, 'Leaving', 'crit', c.n, `${ZONES[c.z].name}, asked to cancel`));
    const more = (f: 'unhappy' | 'tickets', tag: string, b: string, about: string) => h('button', { class: 'q-item', onclick: () => { setTab('people'); people.pick(f); if (innerWidth <= 980) setView('network'); } }, h('span', { class: 'q-tag' }, tag), h('b', {}, b), h('span', { class: 'q-about' }, about), h('span'));
    if (bye.length > 2) items.push(more('unhappy', 'Leaving', `${bye.length - 2} more`, 'see who is unhappy'));
    if (g.tickets.length && known) { const n: Record<string, number> = {}; for (const t of g.tickets) n[t.sector] = (n[t.sector] ?? 0) + 1; const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0][0]; items.push(more('tickets', 'Tickets', `${g.tickets.length} open`, `most from ${linkName(top)}`)); }
    const todo = g.cases.filter((c) => !c.dec).sort((a, b) => a.due - b.due);
    for (const c of todo.slice(0, 3)) items.push(h('button', { class: 'q-item', onclick: () => { setTab('cases'); desk.open(c.id); if (innerWidth <= 980) setView('network'); } }, h('span', { class: 'q-tag' }, 'Case'), h('b', {}, KIND[c.kind].name), h('span', { class: 'q-about' }, c.title || c.from.split(',')[0] || g.people.find((p) => p.i === c.sus)?.n || ''), h('span', { class: 'q-left' }, g.mode === 'week' ? `${Math.max(1, Math.ceil((c.due - g.t) / 3600))} h` : '')));
    for (const c of use) items.push(one(c.i, 'Usage', '', c.n, `${gbText(c.d.reduce((a, b) => a + b, 0) / c.d.length * 30.4)} a month, ${c.ev >= 6 ? 'mostly evenings' : 'mostly overnight'}`));
    for (const p of g.projects) items.push(h('button', { class: `q-item${selected.kind === 'zone' && selected.id === p.zone ? ' on' : ''}`, onclick: () => { setTab('map'); select({ kind: 'zone', id: p.zone }); } }, h('span', { class: 'q-tag' }, 'Crew'), h('b', {}, ZONES[zoneIndex(p.zone)].name), h('span', { class: 'q-about' }, `${p.ring ? 'ring' : TECH[p.tech].name.toLowerCase()}, live ${eta(g, p.end - g.t)}`), h('span')));
    if (!items.length) items.push(h('div', { class: 'q-none' }, 'Nothing needs an answer right now.'));
    queueEl.replaceChildren(...items);
  }
  for (const el of queueEl.querySelectorAll<HTMLElement>('.q-left[data-uid]')) {
    const c = g.calls.find((x) => x.uid === Number(el.dataset.uid));
    if (c) text(el, `${Math.max(0, Math.ceil((c.expires - g.t) / 60))} min`);
  }
  const open = queueEl.querySelectorAll('button').length; text(queueAside, open > 1 ? `${open} open` : '');
  text(viewBtns[1], open ? `Control (${open})` : 'Control');
}

// ---------------------------------------------------------------------------
// panels, ten times a second
// ---------------------------------------------------------------------------
const STATUS = { normal: 'Normal', congested: 'Congested', degraded: 'Degraded', outage: 'Outage' };
let outlookKey = '', outlook: number[] = [];
function refresh() {
  reveal(); tour();
  if (app.classList.contains('starting')) { starter.update(hint >= 0 ? FIRST_EVENING[hint].text : 'The night is quiet. Tomorrow morning you get the keys to the control room.', hint >= 0 ? `${hint + 1} of ${FIRST_EVENING.length}` : ''); updateLog(); return; }
  const g = game, f = g.flow, tone = statusTone[f.status];
  text(plainEl, plain(g, linkName(f.bottleneck), Math.round(Math.min(9.99, linkOf(f, f.bottleneck).u) * 100)));
  text(clockT, fmtTime(g.t)); text(clockD, `${DAYS[Math.max(0, dayOf(g.t - (g.phase === 'report' ? 1 : 0)))].slice(0, 3)} · week ${g.cycle}`);
  text(cashEl, money(g.cash));
  text(levelEl, g.mode === 'patch' ? 'Patch Day' : g.mode === 'notice' ? 'Notice and Notice' : 'Millbrook Broadband');
  text(msNum, f.headline.toFixed(0)); cls(msRead, `big-read ${tone}`);
  text(miniMs, `${f.headline.toFixed(0)} ms`); cls(miniMs, `mini-ms ${tone}`);
  text(chip, STATUS[f.status]); cls(chip, `chip ${tone} status-chip`);
  text(mLoss, `${(f.headLoss * 100).toFixed(1)}%`);
  text(mBusy, `${linkName(f.bottleneck)} ${Math.round(Math.min(9.99, linkOf(f, f.bottleneck).u) * 100)}%`);
  const room = Math.max(0, Math.min(f.backhaul.cap - f.backhaul.offered, f.uplink.cap - f.core.served));
  text(mRoom, `${num(room)} Mbps`); text(mWorst, `${g.today.worst.toFixed(0)} ms`);
  const total = f.uplink.served;
  text(dayAside, `Mbps · ${num(total)} now`);
  text(T.subs.b, num(homesOf(g))); text(T.traffic.b, `${num(total)}`); text(T.room.b, num(room)); cls(T.room.b, room < 40 ? 'crit' : room < 100 ? 'warn' : '');
  text(T.tix.b, String(g.tickets.length)); cls(T.tix.b, g.tickets.length > 12 ? 'crit' : g.tickets.length > 4 ? 'warn' : '');
  const rep = reputation(g); text(T.rep.b, rep.toFixed(0)); cls(T.rep.b, rep < 40 ? 'crit' : rep < 55 ? 'warn' : '');
  const prof = projectedProfit(g); text(T.profit.b, money(prof)); cls(T.profit.b, prof < 0 ? 'crit' : ''); text(mapAside, `${Math.round(coverage(g) * 100)}% of homes covered${g.loans.length ? ` · ${money(owed(g))} owed, ${money(g.loans.reduce((a, l) => a + l.payment, 0))} due Sunday` : ''}`);

  // burst
  const left = burstLeftMin(g.samples, g.commit), all = freeSamples() * 5;
  const bill = uplinkBill(g.samples, g.commit, B.COMMIT_PRICE, B.OVER_PRICE);
  text(burstRead, left >= 0 ? hm(left) : `${hm(left)} over`); cls(burstRead, `burst-read ${left < 0 ? 'crit' : left < 120 ? 'warn' : ''}`);
  const bursting = f.uplink.served > g.commit;
  text(burstNote, left < 0 ? `overage so far ${money(bill.overCost)}` : bursting ? `spending now: ${num(f.uplink.served - g.commit)} above the commit` : 'free time above the commit left this week'); cls(burstNote, `aside${left < 0 ? ' crit' : bursting ? ' live' : ''}`);
  burstFill.style.width = `${Math.max(0, (left / all) * 100)}%`; cls(burstFill, left < 120 ? 'warn' : '');
  holdSeg.set(g.hold ? 'hold' : 'burst');
  const ok = `${g.cycle}:${Math.floor(g.t / 1800)}:${g.commit}`;
  if (ok !== outlookKey) { outlookKey = ok; outlook = burstOutlook(g); }
  const today = g.days.length - 1;
  dayCells.forEach((c, d) => {
    const used = g.days[d]?.burstMin ?? 0, need = d >= today ? outlook[d] : 0, ev = g.events.find((e) => dayOf(e.start) === d);
    c.el.hidden = g.mode === 'patch' && d > 1;
    cls(c.el, `wk-day${d === today ? ' today' : d < today ? ' past' : ''}`);
    c.used.style.height = `${Math.min(100, (used / 360) * 100)}%`; c.bar.style.height = `${Math.min(100, ((used + need) / 360) * 100)}%`;
    text(c.lab, d < today ? `${Math.floor(used / 60)}:${String(used % 60).padStart(2, '0')}` : ev ? { demo: '', patch: 'Patch', rain: 'Rain', finale: 'Finale', final: 'Final' }[ev.def] ?? '' : '');
    const tip = `${DAYS[d]}: ${used ? `${hm(used)} spent. ` : ''}${d >= today ? `${hm(need)} above the commit still forecast if nothing is limited.` : used ? '' : 'Nothing spent.'}`;
    if (c.el.dataset.tip !== tip) c.el.dataset.tip = tip;
  });

  if (rows.length !== g.sectors.length || rows.some((r, i) => r.id !== g.sectors[i].id)) { rows = g.sectors.map((s) => rows.find((r) => r.id === s.id) ?? makeRow(s.id, s.name)); rowsEl.replaceChildren(...rows.map((r) => r.el)); boardPanel.classList.toggle('grown', rows.some((r) => r.id.includes(':'))); }
  rows.forEach((r, i) => {
    const l = f.sectors[i], s = g.sectors[i];
    r.fill.style.width = `${Math.min(100, l.u * 100)}%`; r.fill.style.background = utilColor(P, l.u);
    text(r.pct, l.cap <= 0 ? 'dark' : `${Math.round(l.u * 100)}%`);
    r.s.set(s.streaming); r.d.set(s.downloads);
    const gb = s.backlog / 8000; text(r.gb, gb < 1 ? '–' : `${gb.toFixed(0)} GB`);
    cls(r.el, `board-row${selected.kind === 'link' && selected.id === r.id ? ' on' : ''}`);
  });
  const same = <T,>(v: T[]) => (v.every((x) => x === v[0]) ? v[0] : null);
  allS.set(same(g.sectors.map((s) => s.streaming))); allD.set(same(g.sectors.map((s) => s.downloads)));
  autoBtn.classList.toggle('on', g.auto); autoBtn.setAttribute('aria-checked', String(g.auto));

  const alarm = performance.now() < alarmUntil && f.status !== 'normal';
  cls(dalePanel, `coach${alarm ? ' alert' : ''}`); text(daleTag, alarm ? 'Alarm' : 'Dale, NOC'); text(daleText, alarm ? alarmText : g.dale.text);
  updateQueue(); buildDetail(); buildPlan(); updateLog();
  if (who !== null && !person.update(who)) closePerson();
  if (tab === 'people') people.update(); else if (tab === 'cases') desk.update();
  const todo = g.cases.filter((c) => !c.dec).length; text(casesTab, todo ? `Cases (${todo})` : 'Cases');
  if (dayCanvas.clientWidth) drawDay(dayCanvas, g, P);
  audio.load(linkOf(f, f.bottleneck).u);
}

function updateLog() {
  const fresh = game.log.filter((l) => l.n > logSeen);
  if (!fresh.length) return;
  for (const l of fresh) {
    logEl.prepend(h('div', { class: `lv-${l.level}` }, h('time', {}, `${DAYS[dayOf(l.t)].slice(0, 3)} ${fmtTime(l.t)}`), h('b', {}, { info: 'Note', warn: 'Warning', crit: 'Alarm', good: 'Clear', ticket: 'Ticket' }[l.level]), h('span', {}, l.text)));
    if (l.level === 'crit' || l.level === 'warn') unread++;
    if (l.level === 'crit') { alarmText = l.text; alarmUntil = performance.now() + 9000; audio.alarm(); }
    if (l.level === 'good') audio.good();
    if (l.text.includes('Signups are open') || l.text.includes('has been moved over')) audio.handshake();
    if (l.text.startsWith('Call waiting')) audio.ring();
  }
  logSeen = game.logN;
  while (logEl.childElementCount > 160) logEl.lastElementChild!.remove();
  if (tab === 'log') unread = 0;
  text(logTab, unread ? `Alarm log (${unread})` : 'Alarm log');
}

// ---------------------------------------------------------------------------
// loop: fixed steps; the frame rate only decides how many
// ---------------------------------------------------------------------------
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000);
  lastFrame = now;
  const running = started && speed > 0 && game.phase === 'run' && overlay.hidden;
  if (running) {
    acc += (dt * B.GAME_S_PER_REAL_S * speed) / B.STEP_S;
    const n = Math.floor(acc); acc -= n;
    run(game, n);
    if (game.alarm.serial !== alarmSeen) {
      alarmSeen = game.alarm.serial;
      if (options.slowOnAlarm && speed > 1 && !app.classList.contains('starting')) setSpeed(1);
    }
    const hour = Math.floor(game.t / 3600);
    if (hour !== savedHour && now - savedAt > 10000) { savedHour = hour; savedAt = now; Save.autosave(game); }
    introduce();
    if (game.phase === 'report') { refresh(); showReport(game.report!); }
  }
  const moving = running ? dt : 0;
  if (latCanvas.clientWidth) { drawLatency(latCanvas, game, P); strip.draw(stripCanvas, game.flow, P, moving, calm.matches); }
  if (tab === 'net' && net.el.clientWidth) net.draw(game, P, selected.kind === 'link' ? selected.id : null, moving, calm.matches);
  if (tab === 'map' && county.el.clientWidth) county.draw(game, P, selected.kind === 'zone' ? selected.id : null, overlay_, drawing(), moving, calm.matches);
  if (now - lastPanel > 100) { lastPanel = now; refresh(); }
}

// ---------------------------------------------------------------------------
// sheets
// ---------------------------------------------------------------------------
let returnFocus: HTMLElement | null = null;
function openSheet(narrow: boolean, ...kids: (Node | null)[]) {
  if (overlay.hidden) returnFocus = document.activeElement as HTMLElement | null;
  overlay.replaceChildren(h('div', { class: `sheet${narrow ? ' narrow' : ''}`, role: 'dialog', 'aria-modal': 'true' }, ...kids.filter((k): k is Node => !!k)));
  overlay.hidden = false; overlay.scrollTop = 0;
  topbar.inert = starter.el.inert = consoleEl.inert = viewBar.inert = true;
  (overlay.querySelector('.btn.primary') as HTMLElement | null)?.focus({ preventScroll: true });
}
function closeSheet() {
  overlay.hidden = true; topbar.inert = starter.el.inert = consoleEl.inert = viewBar.inert = false;
  returnFocus?.focus?.({ preventScroll: true });
}
const stars = (n: number) => h('span', { class: 'stars', role: 'img', 'aria-label': `${n} of 3 stars` }, '★'.repeat(n), h('span', { class: 'off' }, '☆'.repeat(3 - n)));

function play(g: Game, s = 1) {
  game = g; started = true; acc = 0; logSeen = 0; unread = 0; alarmSeen = g.alarm.serial; alarmUntil = 0; savedHour = Math.floor(g.t / 3600); outlookKey = ''; queueKey = ''; detailKey = '';
  shownKey = ''; introduced = stepOf(g); point(''); hint = g.guided && g.cycle === 1 && g.t < 17 * 3600 ? 0 : -1;
  { const p = partsOf(g); setTab(p.has('map') ? 'map' : p.has('net') || !p.has('cases') ? 'net' : 'cases'); }
  closePlan(); closePerson(); people.reset(); desk.reset(); selected = { kind: 'link', id: sectorIndex(g, 'east') >= 0 ? 'east' : g.flow.bottleneck };
  logEl.replaceChildren(); updateLog(); alarmUntil = 0; unread = 0; text(logTab, 'Alarm log');
  closeSheet(); refresh(); strip.prime(g.flow, stripCanvas.clientWidth);
  if (g.phase === 'report') showReport(g.report!); else setSpeed(hint >= 0 ? 0 : s);
}
const newSeed = () => (Math.random() * 1e9) | 0;

function showMenu() {
  setSpeed(0);
  const mid = started && game.phase === 'run';
  if (started) Save.autosave(game);
  const saved = Save.loadSave(), best = Save.loadStars();
  const msg = h('span', { class: 'foot-note', role: 'status' });
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => {
    const f = file.files?.[0]; if (!f) return;
    f.text().then((r) => play(Save.decode(r), 0)).catch((e: Error) => text(msg, e.message));
  } });
  const slow = h('button', { class: `btn auto-switch${options.slowOnAlarm ? ' on' : ''}`, role: 'switch', 'aria-checked': String(options.slowOnAlarm), onclick: () => { options.slowOnAlarm = !options.slowOnAlarm; Save.saveOptions(options); slow.classList.toggle('on', options.slowOnAlarm); slow.setAttribute('aria-checked', String(options.slowOnAlarm)); } }, h('i'), 'Slow to 1× on a serious alarm');
  const liveWeek = mid && game.mode === 'week';
  openSheet(false,
    h('div', { class: 'eyebrow' }, 'Internet operations, Millbrook County'),
    h('h1', {}, 'Glass ', h('b', {}, 'Lines')),
    h('p', { class: 'lead' }, 'Run a small internet provider. Everybody in town wants the same thing at 20:00, and you did not buy that much of it. Spend money now, or squeeze one more evening out of what is already there.'),
    h('div', { class: 'campaign-card' },
      h('div', {}, h('span', { class: 'num' }, 'THE MAIN GAME'), h('span', { class: 'nm' }, 'Millbrook Broadband'), h('span', { class: 'tg' }, 'One tower, 180 homes and $150,000. Starts simple, and opens up one piece at a time.')),
      h('div', { class: 'campaign-actions' },
        liveWeek ? h('button', { class: 'btn primary', onclick: () => { closeSheet(); setSpeed(lastSpeed); } }, 'Resume')
          : saved && !saved.over ? h('button', { class: 'btn primary', onclick: () => play(saved, saved.phase === 'run' ? 1 : 0) }, `Continue: ${DAYS[dayOf(saved.t - (saved.phase === 'report' ? 1 : 0))].slice(0, 3)}, week ${saved.cycle}`) : null,
        h('button', { class: `btn${liveWeek || (saved && !saved.over) ? '' : ' primary'}`, onclick: () => { if (saved && !saved.over) showBrief('week'); else beginWeek(true); } }, saved ? 'New game' : 'Play'), best.week ? stars(best.week) : null)),
    h('details', { class: 'more', open: !!saved || !!options.toured }, h('summary', {}, 'Short scenarios, for when you know your way around'),
    h('div', { class: 'campaign-card plain' },
      h('div', {}, h('span', { class: 'num' }, 'ONE EVENING'), h('span', { class: 'nm' }, 'Patch Day'), h('span', { class: 'tg' }, 'A 140 GB game update, 90 minutes of burst left, and ten hours on the clock. Two to three minutes at 1×.')),
      h('div', { class: 'campaign-actions' }, mid && game.mode === 'patch' ? h('button', { class: 'btn primary', onclick: () => { closeSheet(); setSpeed(lastSpeed); } }, 'Resume') : null, h('button', { class: 'btn', onclick: () => showBrief('patch') }, 'Play Patch Day'), best.patch ? stars(best.patch) : null)),
    h('div', { class: 'campaign-card plain' },
      h('div', {}, h('span', { class: 'num' }, 'TWO DAYS AT THE DESK'), h('span', { class: 'nm' }, 'Notice and Notice'), h('span', { class: 'tg' }, 'Twenty unanswered letters, exposure at 48, and a lawyer who has your number. The clock can wait while you read.')),
      h('div', { class: 'campaign-actions' }, mid && game.mode === 'notice' ? h('button', { class: 'btn primary', onclick: () => { closeSheet(); setSpeed(lastSpeed); } }, 'Resume') : null, h('button', { class: 'btn', onclick: () => showBrief('notice') }, 'Play Notice and Notice'), best.notice ? stars(best.notice) : null))),
    h('div', { class: 'menu-row' }, slow,
      h('button', { class: 'btn', disabled: !(started && game.mode === 'week') && !saved, onclick: () => exportSave(started && game.mode === 'week' ? game : saved!) }, 'Export save'),
      h('button', { class: 'btn', onclick: () => file.click() }, 'Import save'), file, msg));
}
function exportSave(g: Game) {
  const a = h('a', { href: URL.createObjectURL(new Blob([Save.encode(g)], { type: 'application/json' })), download: `glass-lines-week${g.cycle}.json` });
  a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function beginWeek(guided: boolean) { const g = newGame('week', newSeed(), guided); play(g); Save.autosave(g); }
function showBrief(mode: Mode) {
  const begin = (guided: boolean) => { const g = newGame(mode, newSeed(), guided); play(g, mode === 'notice' ? 0 : 1); Save.autosave(g); };
  const old = Save.loadSave(), replace = mode === 'week' && old && !old.over;
  openSheet(true,
    h('div', { class: 'eyebrow' }, mode === 'patch' ? 'One evening · Tuesday 16:00 to 02:00' : mode === 'notice' ? 'Two days and a bit · Monday 16:00 to Thursday 02:00' : 'Monday, 16:00'),
    h('h2', {}, mode === 'patch' ? 'Patch Day' : mode === 'notice' ? 'Notice and Notice' : 'You have the board'),
    h('p', { class: 'lead' }, mode === 'patch' ? 'At 17:30 every console in town starts pulling down 140 GB. Somebody else spent most of this week\'s burst budget yesterday. They have since left the industry.' : mode === 'notice' ? 'The last person at the abuse desk answered none of these. He filed them, neatly, in a drawer marked "later". It is later.' : 'The co-op has changed hands, and the hands are yours. The town is about to come home, sit down and press play.'),
    mode === 'week' ? h('p', {}, 'Your first evening has one simple screen. The control room opens the next morning, and everything else arrives one piece at a time.') : mode === 'notice' ? h('ol', { class: 'brief' },
      h('li', {}, h('b', {}, 'Find who had the address.'), ' Match the notice to the address log. Check its time zone, and mind the minutes.'),
      h('li', {}, h('b', {}, 'Doubt everything a little.'), ' Some letters are invented, some are mistaken, and some customers have guests.'),
      h('li', {}, h('b', {}, 'Choose a fair answer.'), ' Ignoring a sound notice worries the lawyers. Punishing the wrong person ends up in the paper.')) :
    h('ol', { class: 'brief' },
      h('li', {}, h('b', {}, 'Keep the big number green.'), ' It is how long the worst-off customers wait. It climbs slowly, then suddenly.'),
      h('li', {}, h('b', {}, 'Find the tightest link.'), ' It is named next to the big number. Fixing any other link does nothing.'),
      h('li', {}, h('b', {}, 'Choose what it costs.'), ' Limits cost goodwill. Going above your commit spends burst budget. New capacity costs cash.')),
    h('p', { class: 'foot-note' }, 'Anything with a dotted underline explains itself. Space pauses, and you can change things while paused.'),
    replace ? h('p', { class: 'foot-note warn' }, 'Starting a new week replaces your saved one.') : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => showMenu() }, 'Back'), ...(mode === 'week' ? [h('button', { class: 'btn', onclick: () => begin(false) }, 'Show me everything at once')] : []), h('button', { class: 'btn primary', onclick: () => begin(mode === 'week') }, mode === 'week' ? 'Start' : 'Take the board')));
}
function showGuides() {
  const was = speed; setSpeed(0);
  openSheet(false, h('h2', {}, 'Guides'),
    h('div', { class: 'guides' }, ...GUIDES.map((g) => h('section', {}, h('h3', {}, g.title), h('p', {}, g.summary), h('dl', {}, ...g.points.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]))))),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => { closeSheet(); setSpeed(was); } }, 'Back to the board')));
}

function showReport(r: Report) {
  setSpeed(0);
  const n = r.lost ? 0 : r.goals.filter((x) => x.done).length;
  Save.saveStars(r.mode, n);
  Save.autosave(game);
  const st = (l: string, v: string, c = '') => h('div', { class: 'stat' }, h('span', {}, l), h('b', { class: c }, v));
  const row = (l: string, v: number) => h('tr', { class: v < 0 && l === 'Uplink overage' ? 'bad' : '' }, h('td', {}, l), h('td', {}, money(v)));
  const meter = h('canvas', { class: 'meter-canvas', role: 'img', 'aria-label': `Billing meter: billed reading ${Math.round(r.p95)} Mbps against a commit of ${r.commit}` });
  const commitB = h('b');
  const showC = () => text(commitB, `${game.nextCommit} Mbps · ${money(game.nextCommit * B.COMMIT_PRICE)}`);
  const step = (d: number) => { apply(game, { k: 'commit', v: game.nextCommit + d }); Save.autosave(game); showC(); };
  showC();
  openSheet(false,
    h('div', { class: 'eyebrow' }, r.mode === 'patch' ? 'Wednesday, 02:00' : r.mode === 'notice' ? 'Thursday, 02:00' : `Sunday night, week ${r.cycle}`),
    h('div', { class: 'report-head' }, h('h2', {}, r.lost === 'franchise' ? 'Franchise lost' : r.bankrupt ? 'Bankrupt' : r.mode !== 'week' ? 'End of shift' : 'Weekly report'), stars(n)),
    r.bankrupt ? h('p', { class: 'lead crit' }, `Sunday's payments left the account at ${money(game.cash)}. The bank has sent someone to collect the keys, and a van for the router.`) : null,
    r.lost === 'franchise' ? h('p', { class: 'lead crit' }, 'After the second lawsuit the county council met for eleven minutes. Vastband has kindly offered to take over your customers.') : null,
    h('ul', { class: 'goal-list' }, ...r.goals.map((x) => h('li', { class: x.done ? 'done' : 'miss' }, h('b', {}, x.done ? 'Done' : 'Missed'), x.text))),
    h('div', { class: 'report-grid' }, ...(r.cases.right + r.cases.fair + r.cases.wrong ? [st('Good, so-so, bad', `${r.cases.right}, ${r.cases.fair}, ${r.cases.wrong}`), st('Legal exposure', r.legal.toFixed(0), r.legal >= LEGAL_FINE ? 'crit' : r.legal >= LEGAL_LETTER ? 'warn' : '')] : []), ...(r.mode === 'week' ? [st('Subscribers', `${num(r.subs)} (+${r.joined} −${r.left})`), st('County covered', `${Math.round(r.coverage * 100)}%`), ...(r.owed ? [st('Still owed', money(r.owed))] : []), ...(r.cuts ? [st('Line cuts', String(r.cuts), 'warn')] : [])] : []), st('Reputation', r.goodwill.toFixed(0)), ...(r.mode === 'notice' ? [] : [st('Time in the red', hm(r.redMin), r.redMin > 60 ? 'crit' : ''), st('Worst latency', `${r.worst.toFixed(0)} ms`), st('Tickets', String(r.tickets)), st(r.burstLeft >= 0 ? 'Burst left' : 'Burst overspent', hm(r.burstLeft), r.burstLeft < 0 ? 'crit' : '')])),
    r.mode === 'notice' ? null : h('div', { class: 'report-cols' },
      r.mode === 'week' ? h('table', { class: 'week' }, h('tbody', {}, row('Plan fees and contracts', r.income), r.overage ? row('Overage charges', r.overage) : '', r.installs ? row('Installation fees', r.installs) : '', r.running ? row('Sites, lines and repairs', -r.running) : '', r.loans ? row('Loan payments', -r.loans) : '', ...r.fixed.map((x) => row(x.name, -x.amount)), row(`Uplink commit, ${r.commit} Mbps`, -r.commitCost), row('Uplink overage', -r.overCost), row('Calls and credits', -r.calls), r.fines ? row('Fines and settlements', -r.fines) : '',
        h('tr', { class: 'sum' }, h('td', {}, 'Profit this cycle'), h('td', {}, money(r.profit))), r.equipment ? row('Equipment bought', -r.equipment) : '', r.build ? row('Spent on building', -r.build) : '')) : null,
      h('div', {}, h('h3', {}, 'The billing meter'), meter, h('p', { class: 'foot-note' }, 'Grey: the highest 5%, forgiven. ', r.over > 0 ? `The billed reading is ${Math.round(r.over)} Mbps above the commit: ${money(r.overCost)} extra.` : 'The billed reading is within the commit, so there is nothing extra to pay.'))),
    r.mode === 'notice' ? null : h('div', {}, h('h3', {}, 'Worth considering'), h('ul', { class: 'goals' }, ...r.tips.map((t) => h('li', {}, t)))),
    r.mode === 'week' && !r.lost ? h('div', { class: 'stepper' }, h('span', {}, 'Commit for next week'), h('button', { class: 'btn', 'aria-label': 'Lower commit', onclick: () => step(-B.COMMIT_STEP) }, '−'), commitB, h('button', { class: 'btn', 'aria-label': 'Raise commit', onclick: () => step(B.COMMIT_STEP) }, '+')) : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => showMenu() }, 'Menu'),
      r.mode !== 'week' ? h('button', { class: 'btn primary', onclick: () => { const m = r.mode; play(newGame(m, newSeed()), m === 'notice' ? 0 : 1); } }, 'Try again')
        : r.lost ? h('button', { class: 'btn primary', onclick: () => showBrief('week') }, 'Start again')
        : h('button', { class: 'btn primary', onclick: () => { const seen = introduced; apply(game, { k: 'next' }); play(game); introduced = seen; Save.autosave(game); } }, `Start week ${r.cycle + 1}`)));
  if (r.mode !== 'notice') drawMeter(meter, r.samples, r.commit, r.p95, P);
}

// ---------------------------------------------------------------------------
// keyboard
// ---------------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!overlay.hidden) { if (e.key === 'Escape' && started && game.phase === 'run') { closeSheet(); } return; }
  if (e.key === 'Escape' && who !== null) { closePerson(); return; }
  if (e.key === 'Escape' && plan) { closePlan(); return; }
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const onBtn = (e.target as HTMLElement).tagName === 'BUTTON';
  const id = selected.kind === 'link' ? selected.id : 'east', si = sectorIndex(game, id), LINKS = linkOrder(game);
  const k = e.key.toLowerCase(), aim = e.shiftKey ? 'all' : si >= 0 ? id : 'all';
  const cur = game.sectors[Math.max(0, si)];
  const cycle = <T,>(xs: readonly T[], v: T) => xs[(xs.indexOf(v) + 1) % xs.length];
  switch (k) {
    case ' ': if (onBtn) return; e.preventDefault(); setSpeed(speed ? 0 : lastSpeed); break;
    case '0': setSpeed(0); break;
    case '1': case '2': case '3': case '4': setSpeed(SPEEDS[Number(k)]); break;
    case 'arrowleft': case 'arrowright': { e.preventDefault(); const i = LINKS.indexOf(id), d = k === 'arrowright' ? 1 : -1; select({ kind: 'link', id: LINKS[(i + d + LINKS.length) % LINKS.length] }); break; }
    case 's': send({ k: 'stream', sector: aim, v: cycle(['full', 'hd', 'sd'] as const, cur.streaming) }); break;
    case 'd': send({ k: 'downloads', sector: aim, v: cycle(['open', 'slow', 'hold'] as const, cur.downloads) }); break;
    case 'c': if (si >= 0) send({ k: 'spare', to: id }); break;
    case 'b': send({ k: 'hold', on: !game.hold }); break;
    case 'l': send({ k: 'lease' }); break;
    case 'a': send({ k: 'auto', on: !game.auto }); break;
    case 'n': { const p = partsOf(game); setTab(cycle((['map', 'people', 'cases', 'net', 'log'] as const).filter((t) => t === 'log' || p.has(t)), tab)); }; break;
    case 'o': if (!partsOf(game).has('map')) break; setTab('map'); setOverlay(cycle(OVERLAYS.map((o) => o[0]), overlay_)); break;
    case 'u': if (partsOf(game).has('people')) setTab(tab === 'people' ? 'net' : 'people'); break;
    case 'k': if (partsOf(game).has('cases')) setTab(tab === 'cases' && partsOf(game).has('net') ? 'net' : 'cases'); break;
    case 'e': setBig(!big); break;
    case 'p': if (!partsOf(game).has('map')) break; if (plan) closePlan(); else openPlan(selected.kind === 'zone' ? selected.id : 'riverside'); break;
    case 'm': toggleSound(); break;
    case 'g': showGuides(); break;
  }
});
// a mouse click should not leave the button holding the space bar
document.addEventListener('click', (e) => { if (e.detail > 0 && overlay.hidden) (document.activeElement as HTMLElement | null)?.blur?.(); });
window.addEventListener('pagehide', () => { if (started) Save.autosave(game); });
document.addEventListener('visibilitychange', () => { if (document.hidden && started) Save.autosave(game); });

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
document.fonts?.ready.then(() => { P = readPalette(); });
setView('watch'); setSpeed(0); setTab('net'); setOverlay('coverage');
showMenu();
requestAnimationFrame(frame);
