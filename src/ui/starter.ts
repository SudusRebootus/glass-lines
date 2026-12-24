// The first evening. Three sides of town, one sentence about how things are, one thing to do at a time.
// No milliseconds, no diagrams: those arrive with the control room the next morning.
import { DAY_S, SPARE_MOVE_S } from '../data/balance';
import { fmtTime, linkName, sectorIndex } from '../sim/engine';
import type { Command, Game } from '../sim/types';
import { cls, h, text } from './dom';

export interface StartHost { game: () => Game; send: (c: Command) => boolean; speed: () => number; setSpeed: (s: number) => void; skip: () => void; morning: () => void }
const SVG = 'http://www.w3.org/2000/svg';
const HOUSES = 11;
const fullWord = (u: number) => (u < 0.6 ? 'Plenty of room' : u < 0.8 ? 'Getting busy' : u < 0.93 ? 'Nearly full' : u < 1 ? 'Full' : 'Too full');
const tone = (u: number) => (u < 0.85 ? '' : u < 0.95 ? 'warn' : 'crit');

function street(): { el: SVGSVGElement; windows: SVGRectElement[] } {
  const el = document.createElementNS(SVG, 'svg'); el.setAttribute('viewBox', '0 0 264 40'); el.setAttribute('class', 'street'); el.setAttribute('aria-hidden', 'true');
  const windows: SVGRectElement[] = [];
  for (let i = 0; i < HOUSES; i++) {
    const x = i * 24 + 2, t = 14 + ((i * 7) % 5) * 2, roof = document.createElementNS(SVG, 'path'), body = document.createElementNS(SVG, 'rect');
    roof.setAttribute('d', `M${x - 1.5} ${40 - t} L${x + 10} ${40 - t - 9} L${x + 21.5} ${40 - t} Z`); roof.setAttribute('class', 'roof');
    for (const [k, v] of Object.entries({ x, y: 40 - t, width: 20, height: t })) body.setAttribute(k, String(v)); body.setAttribute('class', 'wall'); el.append(roof, body);
    for (const dx of [4, 12]) { const w = document.createElementNS(SVG, 'rect'); for (const [k, v] of Object.entries({ x: x + dx, y: 40 - t + 4, width: 4, height: 4.5 })) w.setAttribute(k, String(v)); w.setAttribute('class', 'win'); el.append(w); windows.push(w); }
  }
  return { el, windows };
}

export class StarterView {
  private mood = h('div', { class: 'start-mood', role: 'status' }); private why = h('p', { class: 'start-why' });
  private clock = h('b'); private now = h('i', { class: 'now' });
  private play = h('button', { class: 'btn primary start-play', onclick: () => this.host.setSpeed(this.host.speed() ? 0 : 1) }, 'Play');
  private fast = h('button', { class: 'btn start-fast', 'aria-pressed': 'false', onclick: () => { if (this.night()) this.host.morning(); else this.host.setSpeed(this.host.speed() === 4 ? 1 : 4); } }, 'Faster');
  private step = h('b'); private lesson = h('p');
  private sides: { id: string; el: HTMLElement; bar: HTMLElement; word: HTMLElement; slow: HTMLButtonElement; spare: HTMLButtonElement; note: HTMLElement; win: SVGRectElement[] }[];
  el: HTMLElement;
  constructor(private host: StartHost) {
    const PLACE: [string, string, string][] = [['north', 'North', 'Orchard Hill'], ['east', 'East', 'Fairlane Park'], ['south', 'South', 'Downtown']];
    this.sides = PLACE.map(([id, name, place]) => {
      const bar = h('i'), word = h('span', { class: 'side-word' }), note = h('p', { class: 'side-note' }), s = street();
      const slow = h('button', { class: 'btn', 'aria-pressed': 'false', 'data-start': `slow-${id}`, onclick: () => { const g = host.game(), on = g.sectors[sectorIndex(g, id)].downloads !== 'open'; host.send({ k: 'downloads', sector: id, v: on ? 'open' : 'slow' }); } }, 'Slow downloads');
      const spare = h('button', { class: 'btn', 'data-start': `spare-${id}`, onclick: () => host.send({ k: 'spare', to: id }) }, 'Send the spare channel');
      return { id, bar, word, slow, spare, note, win: s.windows, el: h('section', { class: 'side', 'aria-label': name }, h('div', { class: 'side-name' }, h('b', {}, name), h('span', {}, place)), s.el as unknown as HTMLElement, h('div', { class: 'side-bar' }, bar), word, h('div', { class: 'side-acts' }, spare, slow), note) };
    });
    this.el = h('main', { class: 'starter' },
      h('div', { class: 'start-lesson', 'aria-live': 'polite' }, this.step, this.lesson),
      h('div', { class: 'start-head' }, h('div', {}, this.mood, this.why), h('div', { class: 'start-ctl' }, this.play, this.fast)),
      h('div', { class: 'evening', role: 'img', 'aria-label': 'The evening, from 16:00 to midnight. It is busiest at 20:00' }, h('div', { class: 'eve-line' }, h('i', { class: 'peak' }), this.now, this.clock), h('div', { class: 'eve-marks' }, h('span', {}, '16:00'), h('span', {}, 'Busiest around 20:00'), h('span', {}, 'Midnight'))),
      h('div', { class: 'sides' }, ...this.sides.map((s) => s.el)),
      h('button', { class: 'start-skip', onclick: () => host.skip() }, 'I know this already. Open the control room'));
  }
  private night() { const g = this.host.game(); return g.t >= 23 * 3600; }
  update(lesson: string, step: string) {
    const g = this.host.game(), f = g.flow, hour = (g.t % DAY_S) / 3600, late = g.t >= DAY_S ? 24 : hour;
    text(this.step, step); text(this.lesson, lesson);
    const bad = f.status === 'degraded' || f.status === 'outage', mid = f.status === 'congested', at = f.bottleneck, side = sectorIndex(g, at) >= 0;
    text(this.mood, bad ? 'Too slow' : mid ? 'Slowing down' : 'Fast for everyone'); cls(this.mood, `start-mood ${bad ? 'crit' : mid ? 'warn' : 'ok'}`);
    text(this.why, bad || mid ? (side ? `More people want the internet in ${linkName(at)} than its antenna can carry.` : 'The three sides together are more than your tower can carry.') : hour < 17 ? 'Most people are still at work.' : late >= 22.5 ? 'The town is going to bed.' : 'People are home, and it is holding.');
    text(this.clock, fmtTime(g.t)); const x = Math.min(100, Math.max(0, ((late - 16) / 8) * 100)); this.now.style.left = this.clock.style.left = `${x}%`; this.clock.style.transform = `translateX(-${x}%)`;
    const run = this.host.speed(); text(this.play, run ? 'Pause' : 'Play'); this.fast.setAttribute('aria-pressed', String(run === 4)); const night = this.night(); text(this.fast, night ? 'Skip to morning' : 'Faster'); cls(this.fast, `btn start-fast${night ? ' primary' : run === 4 ? ' on' : ''}`);
    const lit = hour < 5 ? 0.12 : late < 17 ? 0.25 : late < 20 ? 0.25 + ((late - 17) / 3) * 0.7 : late < 22 ? 0.95 : Math.max(0.2, 0.95 - (late - 22) * 0.38);
    for (const s of this.sides) {
      const i = sectorIndex(g, s.id); if (i < 0) continue;
      const u = f.sectors[i].u, sec = g.sectors[i], slow = sec.downloads !== 'open', here = g.spare.at === s.id && !g.spare.to, due = g.spare.to === s.id;
      s.bar.style.width = `${Math.min(100, u * 100)}%`; cls(s.bar, tone(u)); text(s.word, fullWord(u)); cls(s.word, `side-word ${tone(u)}`); cls(s.el, `side ${tone(u)}`);
      text(s.slow, slow ? 'Let downloads go' : 'Slow downloads'); s.slow.setAttribute('aria-pressed', String(slow)); cls(s.slow, `btn${slow ? ' on' : ''}`);
      text(s.spare, here ? 'Spare channel is here' : due ? 'Spare channel is coming' : 'Send the spare channel'); s.spare.disabled = here || !!g.spare.to;
      text(s.note, due ? `Here at ${fmtTime(g.spare.until)}. It takes ${SPARE_MOVE_S / 60} minutes.` : slow && sec.backlog > 8000 ? 'Some downloads are waiting.' : '');
      s.win.forEach((w, k) => w.classList.toggle('lit', ((k * 37 + s.id.length * 11) % 100) / 100 < lit));
    }
  }
}
