import './style.css';
import * as B from '../data/balance';
import { GUIDES, TIPS } from '../data/text';
import { burstLeftMin, freeSamples, uplinkBill } from '../sim/billing';
import { apply, callDef, DAYS, dayOf, eta, fmtTime, homes, leaseLive, linkName, linkOf, newGame, projectedProfit, reputation, run, sectorIndex } from '../sim/engine';
import { burstOutlook } from '../sim/traffic';
import type { Command, Game, LinkId, Mode, Report } from '../sim/types';
import { RoomAudio } from './audio';
import { drawDay, drawLatency, drawMeter, readPalette, STACK, statusTone, utilColor } from './charts';
import { cls, h, hm, installTooltips, money, num, seg, text, type Seg } from './dom';
import { LINKS, NetworkView } from './network';
import { PacketStrip } from './packets';
import * as Save from './save';

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------
const SPEEDS = [0, 1, 2, 4, 8];
let game: Game = newGame('week', 1);
let started = false;
let speed = 0, lastSpeed = 1, acc = 0, lastFrame = 0, lastPanel = 0;
let selected: { kind: 'link'; id: LinkId } | { kind: 'call'; uid: number } = { kind: 'link', id: 'east' };
let logSeen = 0, alarmSeen = 0, alarmUntil = 0, alarmText = '', savedHour = -1, unread = 0;
const options = Save.loadOptions();
const audio = new RoomAudio();
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
let P = readPalette();
const app = document.getElementById('app')!;

function send(c: Command) {
  if (!started) return;
  if (apply(game, c)) { audio.click(); refresh(); }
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
const strip = new PacketStrip();
const stripCanvas = h('canvas', { class: 'strip', 'data-tip': TIPS.pipe, role: 'img', 'aria-label': 'Packets queueing at the busiest link' });
const latCanvas = h('canvas', { id: 'latCanvas', role: 'img', 'aria-label': 'Latency scale and the last 60 minutes' });
const term = (label: string, tip: string) => h('span', { class: 'term', 'data-tip': tip, tabindex: 0 }, label);
const latPanel = h('section', { class: 'panel', 'data-view': 'watch' },
  h('div', { class: 'panel-title' }, term('Network latency', TIPS.latency), h('span', { class: 'aside' }, 'stay under 40 ms')),
  h('div', { class: 'read-head' }, msRead,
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
let tab: 'net' | 'log' = 'net';
const netTab = h('button', { class: 'tab', role: 'tab', 'aria-selected': 'true', onclick: () => setTab('net') }, 'Network diagram');
const logTab = h('button', { class: 'tab', role: 'tab', 'aria-selected': 'false', onclick: () => setTab('log') }, 'Alarm log');
const netPanel = h('section', { class: 'panel net-panel', 'data-view': 'network' }, h('div', { class: 'panel-title tabs', role: 'tablist' }, netTab, logTab, h('span', { class: 'aside' }, 'select a link to act on it')), net.el, logEl);
function setTab(t: 'net' | 'log') {
  tab = t; net.el.hidden = t !== 'net'; logEl.hidden = t !== 'log';
  netTab.setAttribute('aria-selected', String(t === 'net')); logTab.setAttribute('aria-selected', String(t === 'log'));
  if (t === 'log') { unread = 0; text(logTab, 'Alarm log'); }
}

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
const burstPanel = h('section', { class: 'panel', 'data-view': 'act' },
  h('div', { class: 'panel-title' }, term('Burst budget', TIPS.burst), burstNote),
  h('div', { class: 'burst-row' }, burstRead, h('div', { class: 'meter' }, burstFill), holdSeg.el),
  h('div', { class: 'week-strip', role: 'group', 'aria-label': 'Forecast time above the commit, by day' }, ...dayCells.map((c) => c.el)));

// traffic board
interface Row { id: string; el: HTMLElement; fill: HTMLElement; pct: HTMLElement; name: HTMLElement; s: Seg<B.StreamPolicy>; d: Seg<B.DownloadPolicy>; gb: HTMLElement }
const streamOpts: [B.StreamPolicy, string, string][] = [['full', 'Full', 'Streaming untouched'], ['hd', 'HD', 'About a quarter less streaming. Few people notice.'], ['sd', 'SD', 'About half the streaming. Everyone notices.']];
const downOpts: [B.DownloadPolicy, string, string][] = [['open', 'Open', 'Downloads run freely, including any that were waiting'], ['slow', 'Slow', 'About a third get through, the rest wait'], ['hold', 'Hold', 'Almost everything waits']];
const rows: Row[] = B.SECTORS.map((s) => {
  const fill = h('i'), pct = h('span', { class: 'pct' }), gb = h('span', { class: 'gb' });
  const name = h('button', { class: 'row-name', onclick: () => select({ kind: 'link', id: s.id }) }, s.name);
  const st = seg<B.StreamPolicy>(`${s.name} streaming`, streamOpts, (v, all) => send({ k: 'stream', sector: all ? 'all' : s.id, v }));
  const dl = seg<B.DownloadPolicy>(`${s.name} downloads`, downOpts, (v, all) => send({ k: 'downloads', sector: all ? 'all' : s.id, v }));
  return { id: s.id, fill, pct, gb, name, s: st, d: dl, el: h('div', { class: 'board-row' }, name, h('div', { class: 'util' }, h('div', { class: 'meter' }, fill), pct), st.el, dl.el, gb) };
});
const allS = seg<B.StreamPolicy>('All sectors streaming', streamOpts, (v) => send({ k: 'stream', sector: 'all', v }));
const allD = seg<B.DownloadPolicy>('All sectors downloads', downOpts, (v) => send({ k: 'downloads', sector: 'all', v }));
const boardPanel = h('section', { class: 'panel', 'data-view': 'act' },
  h('div', { class: 'board' },
    h('div', { class: 'board-row head' }, h('span', { class: 'panel-title' }, 'Traffic board'), h('span'), term('Streaming', TIPS.streaming), term('Downloads', TIPS.downloads), term('Waiting', TIPS.waiting)),
    ...rows.map((r) => r.el),
    h('div', { class: 'board-row all' }, h('span', { class: 'row-name' }, 'All'), h('span', { class: 'foot-note' }, 'every sector'), allS.el, allD.el, h('span'))));

const queueEl = h('div', { class: 'queue' }), queueAside = h('span', { class: 'aside' });
const queuePanel = h('section', { class: 'panel queue-panel', 'data-view': 'act' }, h('div', { class: 'panel-title' }, 'Queue', queueAside), queueEl);
const detailEl = h('section', { class: 'panel detail', 'data-view': 'act network' });

const consoleEl = h('main', { class: 'console' }, h('div', { class: 'col' }, latPanel, dayPanel, netPanel), h('div', { class: 'col' }, dalePanel, sysPanel, burstPanel, boardPanel, queuePanel, detailEl));
const views = ['watch', 'act', 'network'] as const;
const viewBtns = views.map((v) => h('button', { 'aria-pressed': 'false', onclick: () => setView(v) }, { watch: 'Watch', act: 'Control', network: 'Network' }[v]));
const viewBar = h('nav', { class: 'view-bar', 'aria-label': 'Screen' }, ...viewBtns);
function setView(v: (typeof views)[number]) { app.dataset.view = v; viewBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(views[i] === v))); refresh(); }
const overlay = h('div', { class: 'overlay', hidden: true });
app.append(topbar, consoleEl, viewBar, overlay);
installTooltips();

function select(s: typeof selected) { selected = s; detailKey = ''; refresh(); }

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
  const id = selected.kind === 'link' ? selected.id : g.flow.bottleneck;
  const si = sectorIndex(id), sec = si >= 0 ? g.sectors[si] : null;
  const key = JSON.stringify([id, g.spare, g.job, !!g.lease, leaseLive(g), g.cash >= B.LEASE.cost, g.cash >= B.RADIO_JOB.cost, g.cash >= B.BACKHAUL_JOB.cost, sec?.upgraded, g.backhaulUpgraded, g.nextCommit, g.commit]);
  if (key === detailKey) { live?.(); return; }
  detailKey = key;
  const word = h('span', { class: 'aside' }), big = h('span', { class: 'mid-read' }), fill = h('i'), stat = h('span', { class: 'detail-stat' });
  const act = (label: string, hint: string, c: Command | null, tip?: string) => h('button', { class: 'choice-btn', disabled: !c, 'data-tip': tip, onclick: () => { if (c) send(c); } }, h('b', {}, label), h('span', {}, hint));
  const acts: HTMLElement[] = [];
  const upgrade = (link: LinkId, done: boolean, spec: typeof B.RADIO_JOB, label: string, cap: number) => {
    if (done) acts.push(act('New gear installed', `${num(cap)} Mbps`, null));
    else if (g.job?.link === link) acts.push(act('Tech at work', `Swap-over ${eta(g, g.job.end - g.t)}`, null));
    else acts.push(act(`${label} · ${money(spec.cost)}`, g.job ? `Tech is busy with ${linkName(g.job.link)}` : `To ${num(cap)} Mbps. Done ${eta(g, spec.seconds)}`, g.job || g.cash < spec.cost ? null : { k: 'upgrade', link }, `The field tech works for ${spec.seconds / 3600} hours. The link is dark for the last ${spec.darkS / 60} minutes, so think about what time that will be.`));
  };
  if (sec) {
    acts.push(g.spare.to === id ? act('Spare on its way', `Live at ${fmtTime(g.spare.until)}`, null)
      : g.spare.at === id && !g.spare.to ? act('Spare channel is here', `+${B.SPARE_CAP} Mbps`, null)
        : act('Move spare here', g.spare.to ? 'It is already moving' : `Free. +${B.SPARE_CAP} Mbps in ${B.SPARE_MOVE_S / 60} min`, g.spare.to ? null : { k: 'spare', to: id }, TIPS.spare));
    upgrade(id, sec.upgraded, B.RADIO_JOB, 'New radio', B.SECTOR_CAP_NEW);
  } else if (id === 'backhaul') {
    acts.push(g.lease ? act(leaseLive(g) ? 'Leased line is up' : 'Leased line ordered', leaseLive(g) ? `Until ${fmtTime(g.lease.until)}` : `Up at ${fmtTime(g.lease.from)}`, null)
      : act(`Lease a line · ${money(B.LEASE.cost)}`, `+${B.LEASE.cap} Mbps for 6 h, up in 30 min`, g.cash >= B.LEASE.cost ? { k: 'lease' } : null, 'Rented copper across town. Rain does not bother it. (L)'));
    upgrade('backhaul', g.backhaulUpgraded, B.BACKHAUL_JOB, 'New dish', B.BACKHAUL_CAP_NEW);
  } else if (id === 'uplink') {
    acts.push(h('div', { class: 'stepper' }, h('span', { class: 'term', 'data-tip': `${TIPS.commit} Changes start with the next cycle, on Sunday at midnight.`, tabindex: 0 }, 'Next cycle\'s commit'),
      h('button', { class: 'btn', 'aria-label': 'Lower commit', disabled: g.nextCommit <= B.COMMIT_MIN, onclick: () => send({ k: 'commit', v: game.nextCommit - B.COMMIT_STEP }) }, '−'),
      h('b', {}, `${g.nextCommit} Mbps · ${money(g.nextCommit * B.COMMIT_PRICE)}`),
      h('button', { class: 'btn', 'aria-label': 'Raise commit', disabled: g.nextCommit >= B.PORT_CAP, onclick: () => send({ k: 'commit', v: game.nextCommit + B.COMMIT_STEP }) }, '+')));
  }
  detailEl.replaceChildren(
    h('div', { class: 'panel-title' }, sec ? `${linkName(id)} sector · ${B.SECTORS[si].area}` : linkName(id), word),
    h('div', { class: 'detail-read' }, big, h('div', { class: 'meter' }, fill)), stat,
    h('p', { class: 'detail-text' }, sec ? `${B.SECTORS[si].homes} homes share this antenna.` : LINK_TEXT[id]),
    h('div', { class: 'choices' }, ...acts));
  live = () => {
    const l = linkOf(game.flow, id), tight = game.flow.bottleneck === id && l.u > 0.6;
    text(word, l.cap <= 0 ? 'dark' : tight ? 'tightest link right now' : l.u >= 0.85 ? 'getting full' : 'has room');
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
  const g = game;
  const key = JSON.stringify([g.calls.map((c) => c.uid), g.promises.length, selected]);
  if (key !== queueKey) {
    queueKey = key;
    const items: HTMLElement[] = g.calls.map((c) => {
      const d = callDef(c.def), on = selected.kind === 'call' && selected.uid === c.uid;
      return h('button', { class: `q-item${on ? ' on' : ''}`, onclick: () => select({ kind: 'call', uid: c.uid }) }, h('span', { class: 'q-tag' }, 'Call'), h('b', {}, d.who), h('span', { class: 'q-about' }, d.about), h('span', { class: 'q-left', 'data-uid': c.uid }));
    });
    for (const p of g.promises) items.push(h('div', { class: 'q-item promise' }, h('span', { class: 'q-tag' }, 'Promise'), h('b', {}, callDef(p.def).who), h('span', { class: 'q-about' }, `${linkName(p.sector)} green by ${fmtTime(p.due)}`), h('span', { class: 'q-left' }, `+${p.win}/−${-p.lose}`)));
    if (!items.length) items.push(h('div', { class: 'q-none' }, 'Nobody is waiting on the line.'));
    queueEl.replaceChildren(...items);
  }
  for (const el of queueEl.querySelectorAll<HTMLElement>('.q-left[data-uid]')) {
    const c = g.calls.find((x) => x.uid === Number(el.dataset.uid));
    if (c) text(el, `${Math.max(0, Math.ceil((c.expires - g.t) / 60))} min`);
  }
  text(queueAside, g.calls.length ? `${g.calls.length} waiting` : '');
  text(viewBtns[1], g.calls.length ? `Control (${g.calls.length})` : 'Control');
}

// ---------------------------------------------------------------------------
// panels, ten times a second
// ---------------------------------------------------------------------------
const STATUS = { normal: 'Normal', congested: 'Congested', degraded: 'Degraded', outage: 'Outage' };
let outlookKey = '', outlook: number[] = [];
function refresh() {
  const g = game, f = g.flow, tone = statusTone[f.status];
  text(clockT, fmtTime(g.t)); text(clockD, `${DAYS[Math.max(0, dayOf(g.t - (g.phase === 'report' ? 1 : 0)))].slice(0, 3)} · week ${g.cycle}`);
  text(cashEl, money(g.cash));
  text(levelEl, g.mode === 'patch' ? 'Patch Day' : 'Millbrook Broadband');
  text(msNum, f.headline.toFixed(0)); cls(msRead, `big-read ${tone}`);
  text(miniMs, `${f.headline.toFixed(0)} ms`); cls(miniMs, `mini-ms ${tone}`);
  text(chip, STATUS[f.status]); cls(chip, `chip ${tone} status-chip`);
  text(mLoss, `${(f.headLoss * 100).toFixed(1)}%`);
  text(mBusy, `${linkName(f.bottleneck)} ${Math.round(Math.min(9.99, linkOf(f, f.bottleneck).u) * 100)}%`);
  const room = Math.max(0, Math.min(f.backhaul.cap - f.backhaul.offered, f.uplink.cap - f.core.served));
  text(mRoom, `${num(room)} Mbps`); text(mWorst, `${g.today.worst.toFixed(0)} ms`);
  const total = f.uplink.served;
  text(dayAside, `Mbps · ${num(total)} now`);
  text(T.subs.b, String(homes)); text(T.traffic.b, `${num(total)}`); text(T.room.b, num(room)); cls(T.room.b, room < 40 ? 'crit' : room < 100 ? 'warn' : '');
  text(T.tix.b, String(g.tickets.length)); cls(T.tix.b, g.tickets.length > 12 ? 'crit' : g.tickets.length > 4 ? 'warn' : '');
  const rep = reputation(g); text(T.rep.b, rep.toFixed(0)); cls(T.rep.b, rep < 40 ? 'crit' : rep < 55 ? 'warn' : '');
  const prof = projectedProfit(g); text(T.profit.b, money(prof)); cls(T.profit.b, prof < 0 ? 'crit' : '');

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
    text(c.lab, d < today ? `${Math.floor(used / 60)}:${String(used % 60).padStart(2, '0')}` : ev ? { patch: 'Patch', rain: 'Rain', finale: 'Finale', final: 'Final' }[ev.def] ?? '' : '');
    const tip = `${DAYS[d]}: ${used ? `${hm(used)} spent. ` : ''}${d >= today ? `${hm(need)} above the commit still forecast if nothing is limited.` : used ? '' : 'Nothing spent.'}`;
    if (c.el.dataset.tip !== tip) c.el.dataset.tip = tip;
  });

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
  updateQueue(); buildDetail(); updateLog();
  drawDay(dayCanvas, g, P);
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
      if (options.slowOnAlarm && speed > 1) setSpeed(1);
    }
    const hour = Math.floor(game.t / 3600);
    if (hour !== savedHour) { savedHour = hour; Save.autosave(game); }
    if (game.phase === 'report') { refresh(); showReport(game.report!); }
  }
  const moving = running ? dt : 0;
  if (latCanvas.clientWidth) { drawLatency(latCanvas, game, P); strip.draw(stripCanvas, game.flow, P, moving, calm.matches); }
  if (tab === 'net' && net.el.clientWidth) net.draw(game, P, selected.kind === 'link' ? selected.id : null, moving, calm.matches);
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
  topbar.inert = consoleEl.inert = viewBar.inert = true;
  (overlay.querySelector('.btn.primary') as HTMLElement | null)?.focus({ preventScroll: true });
}
function closeSheet() {
  overlay.hidden = true; topbar.inert = consoleEl.inert = viewBar.inert = false;
  returnFocus?.focus?.({ preventScroll: true });
}
const stars = (n: number) => h('span', { class: 'stars', role: 'img', 'aria-label': `${n} of 3 stars` }, '★'.repeat(n), h('span', { class: 'off' }, '☆'.repeat(3 - n)));

function play(g: Game, s = 1) {
  game = g; started = true; acc = 0; logSeen = 0; unread = 0; alarmSeen = g.alarm.serial; alarmUntil = 0; savedHour = Math.floor(g.t / 3600); outlookKey = ''; queueKey = ''; detailKey = '';
  selected = { kind: 'link', id: 'east' };
  logEl.replaceChildren(); updateLog(); alarmUntil = 0; unread = 0; text(logTab, 'Alarm log');
  closeSheet(); refresh(); strip.prime(g.flow, stripCanvas.clientWidth);
  if (g.phase === 'report') showReport(g.report!); else setSpeed(s);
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
      h('div', {}, h('span', { class: 'num' }, 'ONE BILLING WEEK'), h('span', { class: 'nm' }, 'Millbrook Broadband'), h('span', { class: 'tg' }, 'One tower, 180 homes, $150,000. Seven evenings share one burst budget. Runs on week after week.')),
      h('div', { class: 'campaign-actions' },
        liveWeek ? h('button', { class: 'btn primary', onclick: () => { closeSheet(); setSpeed(lastSpeed); } }, 'Resume')
          : saved ? h('button', { class: 'btn primary', onclick: () => play(saved, saved.phase === 'run' ? 1 : 0) }, `Continue: ${DAYS[dayOf(saved.t - (saved.phase === 'report' ? 1 : 0))].slice(0, 3)}, week ${saved.cycle}`) : null,
        h('button', { class: `btn${liveWeek || saved ? '' : ' primary'}`, onclick: () => showBrief('week') }, 'New week'), best.week ? stars(best.week) : null)),
    h('div', { class: 'campaign-card plain' },
      h('div', {}, h('span', { class: 'num' }, 'ONE EVENING'), h('span', { class: 'nm' }, 'Patch Day'), h('span', { class: 'tg' }, 'A 140 GB game update, 90 minutes of burst left, and ten hours on the clock. Two to three minutes at 1×.')),
      h('div', { class: 'campaign-actions' }, mid && game.mode === 'patch' ? h('button', { class: 'btn primary', onclick: () => { closeSheet(); setSpeed(lastSpeed); } }, 'Resume') : null, h('button', { class: 'btn', onclick: () => showBrief('patch') }, 'Play Patch Day'), best.patch ? stars(best.patch) : null)),
    h('div', { class: 'menu-row' }, slow,
      h('button', { class: 'btn', disabled: !(started && game.mode === 'week') && !saved, onclick: () => exportSave(started && game.mode === 'week' ? game : saved!) }, 'Export save'),
      h('button', { class: 'btn', onclick: () => file.click() }, 'Import save'), file, msg));
}
function exportSave(g: Game) {
  const a = h('a', { href: URL.createObjectURL(new Blob([Save.encode(g)], { type: 'application/json' })), download: `glass-lines-week${g.cycle}.json` });
  a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function showBrief(mode: Mode) {
  const replace = mode === 'week' && Save.loadSave();
  openSheet(true,
    h('div', { class: 'eyebrow' }, mode === 'patch' ? 'One evening · Tuesday 16:00 to 02:00' : 'Monday, 16:00'),
    h('h2', {}, mode === 'patch' ? 'Patch Day' : 'You have the board'),
    h('p', { class: 'lead' }, mode === 'patch' ? 'At 17:30 every console in town starts pulling down 140 GB. Somebody else spent most of this week\'s burst budget yesterday. They have since left the industry.' : 'The co-op has changed hands, and the hands are yours. The town is about to come home, sit down and press play.'),
    h('ol', { class: 'brief' },
      h('li', {}, h('b', {}, 'Keep the big number green.'), ' It is how long the worst-off customers wait. It climbs slowly, then suddenly.'),
      h('li', {}, h('b', {}, 'Find the tightest link.'), ' The network diagram marks it. Fixing any other link does nothing.'),
      h('li', {}, h('b', {}, 'Choose what it costs.'), ' Limits cost goodwill. Going above your commit spends burst budget. New capacity costs cash.')),
    h('p', { class: 'foot-note' }, 'Anything with a dotted underline explains itself. Space pauses, and you can change things while paused.'),
    replace ? h('p', { class: 'foot-note warn' }, 'Starting a new week replaces your saved one.') : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => showMenu() }, 'Back'), h('button', { class: 'btn primary', onclick: () => { const g = newGame(mode, newSeed()); play(g); Save.autosave(g); } }, 'Take the board')));
}

function showGuides() {
  const was = speed; setSpeed(0);
  openSheet(false, h('h2', {}, 'Guides'),
    h('div', { class: 'guides' }, ...GUIDES.map((g) => h('section', {}, h('h3', {}, g.title), h('p', {}, g.summary), h('dl', {}, ...g.points.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]))))),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => { closeSheet(); setSpeed(was); } }, 'Back to the board')));
}

function showReport(r: Report) {
  setSpeed(0);
  const n = r.goals.filter((x) => x.done).length;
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
    h('div', { class: 'eyebrow' }, r.mode === 'patch' ? 'Wednesday, 02:00' : `Sunday night, week ${r.cycle}`),
    h('div', { class: 'report-head' }, h('h2', {}, r.mode === 'patch' ? 'End of shift' : 'Weekly report'), stars(n)),
    h('ul', { class: 'goal-list' }, ...r.goals.map((x) => h('li', { class: x.done ? 'done' : 'miss' }, h('b', {}, x.done ? 'Done' : 'Missed'), x.text))),
    h('div', { class: 'report-grid' }, st('Reputation', r.goodwill.toFixed(0)), st('Time in the red', hm(r.redMin), r.redMin > 60 ? 'crit' : ''), st('Worst latency', `${r.worst.toFixed(0)} ms`), st('Tickets', String(r.tickets)), st(r.burstLeft >= 0 ? 'Burst left' : 'Burst overspent', hm(r.burstLeft), r.burstLeft < 0 ? 'crit' : '')),
    h('div', { class: 'report-cols' },
      r.mode === 'week' ? h('table', { class: 'week' }, h('tbody', {}, row(`Plan fees, ${homes} homes`, r.income), ...r.fixed.map((x) => row(x.name, -x.amount)), row(`Uplink commit, ${r.commit} Mbps`, -r.commitCost), row('Uplink overage', -r.overCost), row('Calls and credits', -r.calls),
        h('tr', { class: 'sum' }, h('td', {}, 'Profit this cycle'), h('td', {}, money(r.profit))), r.equipment ? row('Equipment bought', -r.equipment) : '')) : null,
      h('div', {}, h('h3', {}, 'The billing meter'), meter, h('p', { class: 'foot-note' }, 'Grey: the highest 5%, forgiven. ', r.over > 0 ? `The billed reading is ${Math.round(r.over)} Mbps above the commit: ${money(r.overCost)} extra.` : 'The billed reading is within the commit, so there is nothing extra to pay.'))),
    h('div', {}, h('h3', {}, 'Worth considering'), h('ul', { class: 'goals' }, ...r.tips.map((t) => h('li', {}, t)))),
    r.mode === 'week' ? h('div', { class: 'stepper' }, h('span', {}, 'Commit for next week'), h('button', { class: 'btn', 'aria-label': 'Lower commit', onclick: () => step(-B.COMMIT_STEP) }, '−'), commitB, h('button', { class: 'btn', 'aria-label': 'Raise commit', onclick: () => step(B.COMMIT_STEP) }, '+')) : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => showMenu() }, 'Menu'),
      r.mode === 'patch' ? h('button', { class: 'btn primary', onclick: () => play(newGame('patch', newSeed())) }, 'Try the evening again')
        : h('button', { class: 'btn primary', onclick: () => { apply(game, { k: 'next' }); play(game); Save.autosave(game); } }, `Start week ${r.cycle + 1}`)));
  drawMeter(meter, r.samples, r.commit, r.p95, P);
}

// ---------------------------------------------------------------------------
// keyboard
// ---------------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!overlay.hidden) { if (e.key === 'Escape' && started && game.phase === 'run') { closeSheet(); } return; }
  const onBtn = (e.target as HTMLElement).tagName === 'BUTTON';
  const id = selected.kind === 'link' ? selected.id : 'east', si = sectorIndex(id);
  const k = e.key.toLowerCase(), who = e.shiftKey ? 'all' : si >= 0 ? id : 'all';
  const cur = game.sectors[Math.max(0, si)];
  const cycle = <T,>(xs: readonly T[], v: T) => xs[(xs.indexOf(v) + 1) % xs.length];
  switch (k) {
    case ' ': if (onBtn) return; e.preventDefault(); setSpeed(speed ? 0 : lastSpeed); break;
    case '0': setSpeed(0); break;
    case '1': case '2': case '3': case '4': setSpeed(SPEEDS[Number(k)]); break;
    case 'arrowleft': case 'arrowright': { e.preventDefault(); const i = LINKS.indexOf(id), d = k === 'arrowright' ? 1 : -1; select({ kind: 'link', id: LINKS[(i + d + LINKS.length) % LINKS.length] }); break; }
    case 's': send({ k: 'stream', sector: who, v: cycle(['full', 'hd', 'sd'] as const, cur.streaming) }); break;
    case 'd': send({ k: 'downloads', sector: who, v: cycle(['open', 'slow', 'hold'] as const, cur.downloads) }); break;
    case 'c': if (si >= 0) send({ k: 'spare', to: id }); break;
    case 'b': send({ k: 'hold', on: !game.hold }); break;
    case 'l': send({ k: 'lease' }); break;
    case 'a': send({ k: 'auto', on: !game.auto }); break;
    case 'n': setTab(tab === 'net' ? 'log' : 'net'); break;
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
setView('watch'); setSpeed(0);
showMenu();
requestAnimationFrame(frame);
