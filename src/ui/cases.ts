// The abuse desk: a list of cases, the file on one of them, and the tools that make them easier.
import * as D from '../data/cases';
import { TIPS } from '../data/text';
import { eta } from '../sim/engine';
import { cardAt, evidence, hasLog, legalWord, noticeTime, stamp } from '../sim/cases';
import type { Case, Command, Game } from '../sim/types';
import { cls, h, money, text } from './dom';

export interface DeskHost { game: () => Game; send: (c: Command) => boolean; person: (id: number) => void }
const term = (label: string, tip: string) => h('span', { class: 'term', 'data-tip': tip, tabindex: 0 }, label);
const GRADE = { right: 'Good call', fair: 'Could be worse', wrong: 'Bad call', '': '' };
const TONE = { right: 'ok', fair: '', wrong: 'crit', '': '' };

export class CasesView {
  private at = 0;
  private key = ''; private listKey = '';
  private list = h('div', { class: 'case-list' });
  private file = h('div', { class: 'case-file' });
  private legal = h('b'); private legalBar = h('i'); private score = h('span', { class: 'foot-note' });
  private tools = h('div', { class: 'zone-acts' });
  el = h('div', { class: 'cases' },
    h('div', { class: 'case-side' }, h('div', { class: 'legal' }, h('div', { class: 'legal-head' }, term('Legal exposure', TIPS.legal), this.legal), h('div', { class: 'meter' }, this.legalBar), this.score), this.list, this.tools),
    this.file);
  constructor(private host: DeskHost) {}
  open(id: number) { this.at = id; this.key = this.listKey = ''; this.update(); this.file.scrollTop = 0; }
  reset() { this.at = 0; this.key = this.listKey = ''; }

  update() {
    if (!this.el.clientWidth) return;
    const g = this.host.game(), open = g.cases.filter((c) => !c.dec).sort((a, b) => a.due - b.due), wait = g.cases.filter((c) => c.dec && !c.done), done = g.cases.filter((c) => c.done).slice(-14).reverse();
    if (!g.cases.some((c) => c.id === this.at)) this.at = open[0]?.id ?? wait[0]?.id ?? done[0]?.id ?? 0;
    text(this.legal, `${legalWord(g.legal)}, ${Math.round(g.legal)}`); cls(this.legal, g.legal >= D.LEGAL_FINE ? 'crit' : g.legal >= D.LEGAL_LETTER ? 'warn' : '');
    this.legalBar.style.width = `${Math.min(100, g.legal)}%`; cls(this.legalBar, g.legal >= D.LEGAL_LETTER ? 'warn' : '');
    const w = g.caseWeek; text(this.score, w.right + w.fair + w.wrong ? `Results this week: ${w.right} good, ${w.fair} so-so, ${w.wrong} bad` : 'No results yet this week.');
    const hour = Math.floor(g.t / 3600), key = JSON.stringify([hour, this.at, open.map((c) => c.id), wait.length, done.map((c) => c.id), g.logging, g.inspect, g.cash > 4000]);
    if (key !== this.listKey) {
      this.listKey = key;
      const focus = (document.activeElement as HTMLElement | null)?.dataset?.f;
      const item = (c: Case) => { const late = !c.dec && c.due - g.t < 86400 && g.mode === 'week'; return h('button', { class: `case-item${c.id === this.at ? ' on' : ''}`, 'data-f': `i${c.id}`, 'aria-pressed': String(c.id === this.at), onclick: () => this.open(c.id) }, h('b', {}, D.KIND[c.kind].name), h('span', { class: c.done ? TONE[c.verdict] : late ? 'warn' : '' }, c.done ? GRADE[c.verdict] : c.dec ? 'Waiting' : g.mode === 'notice' ? 'Open' : `${Math.max(1, Math.ceil((c.due - g.t) / 3600))} h left`), h('span', { class: 'sub' }, c.title ? `${c.title}` : hasLog(c) ? c.from.split(',')[0] : g.people.find((p) => p.i === c.sus)?.n ?? c.gone ?? 'A former customer')); };
      const group = (name: string, xs: Case[]) => (xs.length ? [h('h4', {}, `${name} (${xs.length})`), ...xs.map(item)] : []);
      this.list.replaceChildren(...group('To decide', open), ...group('Waiting for a result', wait), ...group('Closed', done), ...(g.cases.length ? [] : [h('p', { class: 'foot-note' }, 'No cases yet. Enjoy it.')]));
      this.tools.replaceChildren(
        g.logging ? h('span', { class: 'foot-note' }, `Better logging is on, ${money(D.LOGGING.week)} a week.`) : h('button', { class: 'btn', 'data-f': 'logging', disabled: g.cash < D.LOGGING.cost, 'data-tip': TIPS.logging, onclick: () => this.host.send({ k: 'tool', tool: 'logging', on: true }) }, `Better logging · ${money(D.LOGGING.cost)}`),
        h('button', { class: `btn auto-switch${g.inspect ? ' on' : ''}`, role: 'switch', 'aria-checked': String(g.inspect), 'data-f': 'inspect', disabled: !g.inspect && g.cash < D.INSPECT.cost, 'data-tip': TIPS.inspect, onclick: () => this.host.send({ k: 'tool', tool: 'inspect', on: !g.inspect }) }, h('i'), g.inspect ? 'Deep inspection' : `Deep inspection · ${money(D.INSPECT.cost)}`));
      if (focus) (this.el.querySelector(`[data-f="${focus}"]`) as HTMLElement | null)?.focus();
    }
    this.draw(g);
  }

  private draw(g: Game) {
    const c = g.cases.find((x) => x.id === this.at);
    if (!c) { if (this.key !== 'none') { this.key = 'none'; this.file.replaceChildren(h('p', { class: 'foot-note' }, 'When somebody reports one of your addresses, the letter lands here. It never says who. Finding out is your job.')); } return; }
    const ready = Object.values(c.cards).map((t) => t <= g.t), sus = g.people.find((p) => p.i === c.sus), key = JSON.stringify([c.id, c.sus, c.dec, c.done, c.cards, ready, g.inspect, !!sus, sus?.strikes, Math.floor(g.t / 3600), g.cash < 60]);
    if (key === this.key) return;
    this.key = key;
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.f, top = this.file.scrollTop, K = D.KIND[c.kind], log = hasLog(c), name = sus?.n ?? c.gone ?? '';
    const line = (l: string, v: string | HTMLElement) => h('div', {}, h('span', {}, l), typeof v === 'string' ? h('b', {}, v) : v);
    // the letter
    const letter = log ? h('section', { class: 'letter' },
      h('div', { class: 'letter-head' }, h('b', {}, c.from), h('span', {}, c.mail)),
      h('p', {}, c.kind === 'piracy' ? `We represent the owners of "${c.title}" (${c.what}). A copy was offered to others from an address on your network. Please take suitable action.` : c.kind === 'infected' ? 'Our mail servers have been receiving junk mail in quantity from an address on your network. Please make it stop.' : 'An address on your network has been trying the doors of our systems, one after another. Please look into it.'),
      h('div', { class: 'letter-facts' }, line('Address', `${c.addr}`), line('Time', h('b', {}, noticeTime(c))), line('Port', String(c.port)), c.kind === 'piracy' ? line('File size', `${c.gb} GB`) : null as unknown as HTMLElement),
      c.truth === 'fake' ? h('p', { class: 'demand' }, c.note) : null) : h('section', { class: 'letter' }, h('div', { class: 'letter-head' }, h('b', {}, 'From the usage monitor')), h('p', {}, c.kind === 'resell' ? `${name || 'This home'} is using what four homes would. It may be a large family. It may be a small business in other people's internet.` : `${name || 'This home'} is busy from nine to six, like an office, on a plan meant for homes. Working from home is allowed. Running a company from the garage needs another plan.`));
    // the address log
    let table: HTMLElement | null = null;
    if (log) {
      const picks = !c.dec;
      table = h('section', { class: 'card wide' }, h('div', { class: 'card-head' }, term('Address log', TIPS.addressLog), h('span', {}, `${D.LOCAL_LABEL} · yours are ${D.OUR_NET}0 to ${D.OUR_NET}255`)),
        c.leases.length ? h('div', { class: 'leases', role: 'group', 'aria-label': `Who held ${c.addr}` }, h('div', { class: 'lease head' }, h('span', {}, 'From'), h('span', {}, 'To'), h('span', {}, 'Customer'), h('span', {}, 'Ports')),
          ...c.leases.map((l) => { const gone = !g.people.some((p) => p.i === l.who); return h('button', { class: `lease${c.sus === l.who ? ' on' : ''}`, 'aria-pressed': String(c.sus === l.who), disabled: !picks || gone, 'data-f': `l${l.who}`, onclick: () => this.host.send({ k: 'suspect', id: c.id, who: l.who }) }, h('span', {}, stamp(l.from)), h('span', {}, stamp(l.to)), h('b', {}, l.n), h('span', {}, l.ports ? `${l.ports[0]}–${l.ports[1]}` : c.shared && c.leases.filter((x) => x.from === l.from && x.to === l.to).length > 1 ? 'not recorded' : 'all')); }))
          : h('p', { class: 'foot-note' }, `No entry for ${c.addr}.`),
        h('p', { class: 'foot-note' }, !c.leases.length ? 'Your log has never seen that address.' : c.dec ? '' : c.sus ? `You have ${name} on the case. Choose another row to change that.` : 'Choose the row that fits the notice.'));
    }
    // cards
    const cards = K.cards.filter((k) => k !== 'inspect' || g.inspect || cardAt(c, 'inspect') !== undefined).map((k) => {
      const card = k as Exclude<D.Card, 'log'>, d = D.CARDS[card], t = cardAt(c, card), hrs = d.hours * (g.mode === 'notice' ? 0.35 : 1);
      if (t === undefined) {
        const need = d.person && !c.sus;
        return h('button', { class: 'card ask', 'data-f': `c${card}`, disabled: !!c.dec || need || g.cash < d.cost, 'data-tip': d.what, onclick: () => this.host.send({ k: 'card', id: c.id, card }) }, h('div', { class: 'card-head' }, h('b', {}, d.name)), h('p', {}, need ? 'Needs a customer on the case' : `${d.cost ? `${money(d.cost)}, ` : ''}${hrs ? `takes ${hrs < 1 ? `${Math.round(hrs * 60)} min` : `${Math.round(hrs * 10) / 10} h`}` : 'at once'}`));
      }
      if (t > g.t) return h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('b', {}, d.name), h('span', {}, `back ${eta(g, t - g.t)}`)), h('p', { class: 'foot-note' }, card === 'reply' ? 'The letter is on their kitchen table.' : 'Waiting for the answer.'));
      const e = evidence(g, c, card), n = { weak: 1, fair: 2, strong: 3 }[e.w];
      return h('div', { class: 'card found' }, h('div', { class: 'card-head' }, h('b', {}, d.name), h('span', { class: 'weight', 'data-tip': TIPS.weight, tabindex: 0 }, h('i', { class: n > 0 ? 'on' : '' }), h('i', { class: n > 1 ? 'on' : '' }), h('i', { class: n > 2 ? 'on' : '' }), `${D.WEIGHT[e.w]} evidence`)), h('p', {}, e.text));
    });
    // the decision, or what came of it
    const choice = (k: D.Decision) => { const d = D.DECIDE[k], need = d.person && !sus; return h('button', { class: 'choice-btn', 'data-f': `d${k}`, disabled: need, onclick: () => this.host.send({ k: 'decide', id: c.id, dec: k }) }, h('b', {}, d.label), h('span', {}, need ? 'Needs a customer' : d.what)); };
    const end = c.dec ? h('section', { class: `outcome ${c.done ? TONE[c.verdict] : ''}` }, h('div', { class: 'card-head' }, h('b', {}, c.dec === 'ignored' ? 'Never answered' : `You decided: ${D.DECIDE[c.dec].label.toLowerCase()}${D.DECIDE[c.dec].person && name ? `, ${name}` : ''}`), h('span', {}, c.done ? GRADE[c.verdict] : 'No word yet')), h('p', {}, c.done ? c.result : 'It can take a few days to find out whether that was right.'))
      : h('section', { class: 'decide' }, h('div', { class: 'card-head' }, h('b', {}, 'Your decision'), h('span', {}, g.mode === 'notice' ? 'Results come back within hours' : `Counts as ignored ${eta(g, c.due - g.t)}`)), h('div', { class: 'choices' }, ...(['dismiss', 'dispute', 'forward', 'warn', 'cleanup', 'suspend', 'end'] as D.Decision[]).filter((k) => k !== 'dispute' || log).map(choice)));
    this.file.replaceChildren(h('div', { class: 'file-head' }, h('b', {}, K.name), h('span', {}, `arrived ${stamp(c.t)}`), sus ? h('button', { class: 'btn', 'data-f': 'who', onclick: () => this.host.person(sus.i) }, `Open ${sus.n}`) : null),
      letter, ...(table ? [table] : []), h('div', { class: 'cards' }, ...cards), end);
    this.file.scrollTop = top;
    if (focus) (this.file.querySelector(`[data-f="${focus}"]:not(:disabled)`) as HTMLElement | null)?.focus();
  }
}
