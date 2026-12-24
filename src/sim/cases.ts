// The abuse desk. A case has a truth behind it that the player never sees directly: only a
// notice, an address log, and cards that each say a little. Decisions come back days later.
import * as D from '../data/cases';
import { ZONES } from '../data/county';
import { KINDS } from '../data/people';
import { opened } from '../data/tour';
import { remember, review } from './people';
import { next, pick, range, type RngState } from './rng';
import type { Case, Customer, Game, Lease, Level } from './types';

const H = 3600, DAY = 86400;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const stamp = (t: number) => { const m = Math.floor((((t % DAY) + DAY) % DAY) / 60); return `${DAYS[((Math.floor(t / DAY) % 7) + 7) % 7]} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const zoneOf = (c: Case) => D.ZONES_T[c.tz];
/** the time as the sender wrote it, in the sender's own time zone */
export const noticeTime = (c: Case) => `${stamp(c.at + zoneOf(c).add * H)} ${zoneOf(c).label}`;
export const hasLog = (c: Case) => c.kind === 'piracy' || c.kind === 'infected' || c.kind === 'scan';
const weighted = <T,>(r: RngState, xs: readonly [T, number][]): T => { let x = next(r) * xs.reduce((a, b) => a + b[1], 0); for (const [v, w] of xs) if ((x -= w) < 0) return v; return xs[xs.length - 1][0]; };

// ---- opening a case --------------------------------------------------------------------------
export function openCase(g: Game, kind?: D.CaseKind, first = false): Case | null {
  if (g.people.length < 12) return null;
  const r = g.rng, again = g.again.findIndex((a) => a.t <= g.t && g.people.some((p) => p.i === a.who));
  let k = kind ?? weighted(r, Object.entries(D.KIND).map(([id, d]) => [id as D.CaseKind, d.odds])), truth = weighted(r, D.TRUTHS[k]), who: Customer = pick(r, g.people);
  const busy = new Set(g.cases.filter((c) => !c.done).map((c) => c.real));
  if (first) { k = 'piracy'; truth = 'guilty'; who = g.people.find((p) => p.n === 'Teddy Lund') ?? who; }
  else if (again >= 0 && !kind) { who = g.people.find((p) => p.i === g.again[again].who)!; k = g.again[again].kind; truth = 'guilty'; g.again.splice(again, 1); }
  else {
    const cafe = g.people.find((p) => p.n === 'Daily Grind café');
    if (truth === 'cafe') { if (cafe) who = cafe; else truth = 'guest'; }
    for (let i = 0; i < 20 && (busy.has(who.i) || (truth !== 'cafe' && who.n === 'Daily Grind café') || (who.n === 'Mrs. Pruitt' && truth === 'guilty') || (k === 'resell' && who.d.reduce((a, b) => a + b, 0) < 90)); i++) who = pick(r, g.people);
  }
  const c: Case = {
    id: ++g.uid, kind: k, truth, real: who.i, t: g.t, due: g.t + D.CASE_DAYS * DAY, tz: 0, at: 0, addr: '', port: 0, from: '', mail: '', title: '', what: '', gb: 0, moved: 0, note: '', tell: '',
    leases: [], shared: false, sus: 0, cards: {}, dec: '', decT: 0, back: 0, done: false, verdict: '', result: '',
  };
  c.at = Math.floor((g.t - range(r, 9, 54) * H) / 60) * 60;
  if (k === 'piracy') {
    const legal = truth === 'legal' ? pick(r, D.LEGAL_TITLES) : null, t = legal ?? pick(r, D.TITLES);
    [c.title, c.what, c.gb] = t as [string, string, number];
    if (legal) { c.note = legal[3]; c.moved = legal[4]; } else c.moved = truth === 'fake' ? Math.round(range(r, 0.1, 0.9) * 10) / 10 : Math.round(c.gb * range(r, 0.97, 1.05) * 10) / 10;
    [c.from, c.mail] = pick(r, truth === 'fake' ? D.FAKES : D.RIGHTS);
  } else if (hasLog(c)) [c.from, c.mail] = pick(r, truth === 'fake' ? D.FAKES : D.NETS);
  if (hasLog(c)) {
    c.tz = first ? 0 : Math.floor(next(r) * D.ZONES_T.length);
    c.addr = D.OUR_NET + (2 + Math.floor(next(r) * 250)); c.port = 20000 + Math.floor(next(r) * 40000);
    if (truth === 'fake') { c.tell = weighted(r, [['notours', 3], ['gap', 3], ['future', 2], ['sender', 3]]); if (c.tell === 'notours') c.addr = D.OTHER_NET + (2 + Math.floor(next(r) * 250)); if (c.tell === 'future') c.at = Math.ceil((g.t + range(r, 20, 60) * H) / 60) * 60; c.note = pick(r, D.DEMANDS); }
    else c.shared = !first && next(r) < 0.2;
    makeLog(g, c, who, first);
  } else c.sus = who.i;
  g.cases.push(c);
  return c;
}
/** who held the address, and when. The tempting wrong answers are put there on purpose */
function makeLog(g: Game, c: Case, who: Customer, first: boolean) {
  if (c.tell === 'notours') return;
  const r = g.rng, seen = new Set([who.i]), m = (h: number) => Math.round(h * 60) * 60;
  const other = (): Customer => { for (let i = 0; i < 40; i++) { const p = pick(r, g.people); if (!seen.has(p.i)) { seen.add(p.i); return p; } } return g.people.find((p) => !seen.has(p.i)) ?? who; };
  const row = (p: Customer, from: number, to: number): Lease => ({ who: p.i, n: p.n, from, to, ports: null });
  const future = c.tell === 'future', at = future ? g.t - m(3) : c.at;
  // where the clock would point if somebody forgot to convert it
  const naive = at + D.ZONES_T[c.tz].add * H;
  let from = at - m(range(r, 0.8, 2.6)), to = at + m(range(r, 0.8, 1.9));
  // now and then the address changed hands two minutes either side
  if (!first && next(r) < 0.38) { if (next(r) < 0.6) from = at - 120; else to = at + 120; }
  if (naive > at) to = Math.min(to, naive - 600); else if (naive < at) from = Math.max(from, naive + 600);
  if (future) to = g.t;
  const log: Lease[] = [];
  if (c.tell === 'gap') { /* nobody had it */ } else if (c.shared) {
    // several homes behind one address: only the port tells them apart, if anybody wrote it down
    const homes = [who, other(), other()].sort((a, b) => a.i - b.i), step = 13000, base = 20000;
    c.port = base + homes.indexOf(who) * step + 500 + Math.floor(next(r) * (step - 1000));
    homes.forEach((p, i) => log.push({ ...row(p, from, to), ports: g.logging ? [base + i * step, base + (i + 1) * step - 1] : null }));
  } else log.push(row(who, from, to));
  // somebody else on either side, out far enough to cover every way of misreading the time
  const lo = Math.min(at, naive) - m(range(r, 5, 9)), hi = Math.min(g.t, Math.max(at, naive) + m(range(r, 2, 4)));
  for (let t = from; t > lo;) { const a = Math.max(lo - m(1), t - m(range(r, 2, 5))); log.push(row(other(), a, t)); t = a; }
  for (let t = to; t < hi;) { const b = Math.min(hi, t + m(range(r, 2, 5))); log.push(row(other(), t, b)); t = b; }
  c.leases = log.sort((a, b) => a.from - b.from || a.who - b.who);
}
/** the customers who held the address at a moment */
export const holders = (c: Case, t: number) => c.leases.filter((l) => t >= l.from && t < l.to);

// ---- evidence -----------------------------------------------------------------------------------
export interface Found { text: string; w: D.Weight }
const own = (c: Case, card: D.Card) => { const r = { a: (c.id * 7919 + c.sus * 131 + card.length * 17 + card.charCodeAt(0)) | 0 }; next(r); return r; };
/** what a card says, about the person currently on the case */
export function evidence(g: Game, c: Case, card: Exclude<D.Card, 'log'>): Found {
  const r = own(c, card), right = c.sus === c.real && c.truth !== 'fake', p = g.people.find((x) => x.i === c.sus);
  const k = c.kind as 'infected' | 'scan' | 'resell' | 'business';
  switch (card) {
    case 'sender':
      if (c.truth === 'fake' && c.tell !== 'sender' && next(r) < 0.45) return { w: 'weak', text: 'They exist, more or less. Nobody picks up. About one in four of their notices is withdrawn, which proves nothing about this one.' };
      if (c.truth === 'fake') return { w: 'strong', text: c.tell === 'sender' ? `Nobody has heard of them. ${140 + Math.floor(next(r) * 90)} notices sent this month to every network in the state, ${110 + Math.floor(next(r) * 25)} already withdrawn. The reply address is a free mailbox.` : 'Not in any register. The phone number belongs to a carpet warehouse. The carpet warehouse is tired of this.' };
      if (c.truth === 'legal') return { w: 'fair', text: `A real firm. This batch was matched by title only, by a machine. ${2 + Math.floor(next(r) * 4)} of their last 30 were withdrawn.` };
      return { w: 'fair', text: `A real ${c.kind === 'piracy' ? 'firm' : 'network'} with a named contact. ${next(r) < 0.5 ? 'None' : 'One'} of their last 30 reports was withdrawn.` };
    case 'traffic': {
      if (c.kind === 'resell' || c.kind === 'business') return { w: 'strong', text: (c.truth === 'guilty' ? D.GUILTY_WHY : D.FINE_WHY)[k].traffic };
      if (!right) return { w: 'fair', text: `An ordinary day for them. ${(range(r, 0.2, 1.6)).toFixed(1)} GB around that time, nearly all of it streaming, and nothing much going out.` };
      if (c.kind === 'piracy') {
        if (c.truth === 'hacked') return { w: 'strong', text: `${c.moved} GB went out around that time. ${pick(r, D.HACKED_TRAFFIC)}` };
        if (c.truth === 'cafe') return { w: 'fair', text: `${c.moved} GB, during opening hours, from a building where thirty devices come and go all day.` };
        if (c.truth === 'legal') return { w: 'strong', text: `${c.moved} GB moved around that time. The notice describes something of ${c.gb} GB.` };
        if (c.truth === 'guest') return { w: 'fair', text: `${c.moved} GB around that time. Nothing like it in the months before, and nothing since.` };
        return { w: 'fair', text: `${c.moved} GB around that time, and similar amounts on ${2 + Math.floor(next(r) * 5)} other evenings this month.` };
      }
      return { w: 'strong', text: c.truth === 'hacked' ? pick(r, D.HACKED_TRAFFIC) : (c.truth === 'guilty' ? D.GUILTY_WHY : D.FINE_WHY)[k].traffic };
    }
    case 'history': {
      if (!p) return { w: 'weak', text: 'No longer a customer.' };
      const n = p.strikes ?? 0, months = Math.max(0, Math.round((g.t - p.t) / DAY / 30));
      return { w: n ? 'fair' : 'weak', text: `${KINDS[p.k].name}, ${ZONES[p.z].name}, ${months ? `${months} months a customer` : 'new this month'}. ${n ? `${n === 1 ? 'One formal warning' : `${n} formal warnings`} on file.` : 'Nothing on file.'}` };
    }
    case 'reply': {
      const said = D.REPLIES[c.kind === 'resell' || c.kind === 'business' || right ? c.truth : 'wrong'];
      if ((c.truth === 'fine' || c.truth === 'guilty') && c.kind !== 'piracy' && (right || !hasLog(c))) return { w: c.truth === 'fine' ? 'fair' : 'weak', text: (c.truth === 'guilty' ? D.GUILTY_WHY : D.FINE_WHY)[k].say };
      // some guilty people have a very good story
      if (c.truth === 'guilty' && next(r) < 0.25) return { w: 'weak', text: pick(r, D.REPLIES.guest.text) };
      return { w: said.w, text: pick(r, said.text) };
    }
    case 'inspect': {
      const yes: Record<D.Truth, string> = {
        guilty: c.kind === 'piracy' ? `It is "${c.title}". It is on the household's main computer, with a tidy folder of others.` : 'It is deliberate. Somebody set it up, and named the files.', cafe: 'It came from a visitor\'s laptop on the public Wi-Fi.', guest: 'It came from a phone that was in the house for four days and never again.',
        hacked: 'The traffic belongs to a program nobody in the house installed. It is taking orders from elsewhere.', legal: `It is ${c.note}. The license says to share it.`, fake: 'Nothing like what the notice describes.', fine: 'Exactly what they say it is.',
      };
      return { w: 'strong', text: right || !hasLog(c) ? yes[c.truth] : 'Nothing like what the notice describes. A great deal of weather and one recipe, repeatedly.' };
    }
  }
}
export const cardKey = (c: Case, card: D.Card) => (card === 'sender' ? card : `${card}:${c.sus}`);
export const cardAt = (c: Case, card: D.Card): number | undefined => c.cards[cardKey(c, card)];
export function askCard(g: Game, c: Case, card: Exclude<D.Card, 'log'>): boolean {
  const d = D.CARDS[card];
  if (c.dec || !D.KIND[c.kind].cards.includes(card) || (d.person && !c.sus) || cardAt(c, card) !== undefined || (card === 'inspect' && !g.inspect) || g.cash < d.cost) return false;
  g.cash -= d.cost; g.spentCalls += d.cost;
  c.cards[cardKey(c, card)] = g.t + d.hours * H * (g.mode === 'notice' ? 0.35 : 1);
  if (card === 'reply') { const p = g.people.find((x) => x.i === c.sus); if (p) { p.m -= 3; remember(g, p, `Asked about a ${D.KIND[c.kind].name.toLowerCase()}`); } }
  return true;
}

// ---- judgment --------------------------------------------------------------------------------------
export interface Verdict { grade: 'right' | 'fair' | 'wrong'; legal: number; mood: number; word: number; paper: boolean; text: string; again?: boolean }
/** what a decision was really worth. Only ever shown afterwards */
export function judge(c: Case, dec: D.Decision, who: Customer | undefined, name: string): Verdict {
  const v = (grade: Verdict['grade'], text: string, x: Partial<Verdict> = {}): Verdict => ({ grade, text, legal: 0, mood: 0, word: 0, paper: false, ...x });
  const harsh = dec === 'suspend' || dec === 'end', strikes = who?.strikes ?? 0;
  if (dec === 'dismiss' || dec === 'dispute') {
    const blind = c.shared && !c.leases.some((l) => l.ports);
    if (blind && dec === 'dispute' && c.truth !== 'fake' && c.truth !== 'legal') return v('fair', 'You wrote back that three homes share that address and your log cannot tell them apart. They accepted it, and suggested a better log.', { legal: 2, again: c.truth === 'guilty' || c.truth === 'hacked' });
    switch (c.truth) {
      case 'fake': return v(dec === 'dispute' ? 'right' : 'fair', dec === 'dispute' ? `${c.from} never wrote back. Three other networks thanked you for the copy.` : `Nothing more was heard from ${c.from}. They are presumably busy.`, { legal: dec === 'dispute' ? -3 : 0 });
      case 'legal': return v(dec === 'dispute' ? 'right' : 'fair', dec === 'dispute' ? 'The sender withdrew it. It was free software with an unlucky name.' : 'The sender let it lapse. It turned out to be free software with an unlucky name.', { legal: dec === 'dispute' ? -3 : 2 });
      case 'fine': return v('right', c.kind === 'resell' ? 'It was one very full house. They were glad not to be asked.' : 'It was harmless, and you left it alone.', { mood: 3 });
      case 'cafe': case 'guest': return v('fair', 'The sender has it on record that you did nothing. The customer had done nothing either.', { legal: 4 });
      case 'hacked': return v('wrong', `The machine was infected and stayed that way.${c.kind === 'piracy' ? '' : ' Other networks have started refusing mail from the whole neighborhood.'}`, { legal: 6, word: c.kind === 'piracy' ? 0 : -1.5, again: true });
      default: return c.kind === 'resell' || c.kind === 'business' ? v('wrong', c.kind === 'resell' ? 'They were selling your line to the whole street. Now two streets.' : 'The shop is doing well. It has your cheapest plan to thank.', { again: true })
        : v('wrong', dec === 'dispute' ? 'The sender answered with logs, a stamp and a second signature. It was a sound report.' : 'It was a sound report, and there is now a record that you ignored it.', { legal: dec === 'dispute' ? 9 : 11, again: true });
    }
  }
  const innocent = c.sus !== c.real || c.truth === 'fake';
  if (innocent) {
    const missed = c.sus !== c.real && c.truth !== 'fake' && c.truth !== 'legal' ? 7 : 0;
    if (dec === 'forward') return v('wrong', `${name} had nothing to do with it and has written back at length.`, { mood: -6, legal: missed });
    if (dec === 'cleanup') return v('wrong', `${name} had two computers cleaned. Both were already clean.`, { mood: -10, legal: missed });
    return v('wrong', c.truth === 'fake' ? `The notice was worthless. ${name} was punished for it anyway.` : `Wrong house. It was never ${name}.`, { mood: harsh ? -45 : -18, word: harsh ? -3 : -0.8, paper: harsh, legal: missed });
  }
  switch (c.truth) {
    case 'guilty':
      if (dec === 'forward') return v('fair', `${name} read it, said "oh well", and may well do it again.`, { mood: -2, legal: hasLog(c) ? 1 : 0, again: true });
      if (dec === 'warn') return v('right', c.kind === 'business' ? `${name} has moved to a proper arrangement, with an invoice and everything.` : c.kind === 'resell' ? `${name} has closed the shop. The neighbors are asking you for prices.` : `${name} got the message. It has not happened again so far.`, { mood: -8, legal: hasLog(c) ? -4 : 0 });
      if (dec === 'cleanup') return v('fair', `There was nothing to clean. ${name} now knows that you know, which may be enough.`, { mood: -6, legal: 3, again: true });
      if (dec === 'suspend') return strikes || c.kind === 'scan' || c.kind === 'infected' ? v('right', `Three quiet days. ${name} has been a model citizen since.`, { mood: -18, legal: -5 }) : v('fair', `It was ${name}, and it has stopped. Three days offline was a lot for a first time, and the street agrees.`, { mood: -26, word: -0.8, legal: -3 });
      return strikes >= 2 || c.kind === 'infected' ? v('right', `${name} is gone. Nobody has written to defend them.`, { legal: -5 }) : v('fair', `It was ${name}. It was also ${strikes ? 'only the second' : 'the first'} time, and people noticed how fast it went.`, { word: -1.6, legal: -4, paper: strikes === 0 });
    case 'hacked':
      if (dec === 'cleanup') return v('right', `${name}'s router had been working for somebody else since spring. It works for ${name} again.`, { mood: 5, legal: -4 });
      if (dec === 'forward') return v('fair', `${name} passed it to a grandchild, who found something and unplugged it. Eventually.`, { mood: -1, legal: 1 });
      if (dec === 'suspend') return v('fair', `The infected machine went quiet, along with everything else in the house. ${name} had no idea it was there.`, { mood: -20, legal: -2, word: -0.6 });
      if (dec === 'warn') return v('wrong', `${name} was warned about something ${name} did not do. The machine is still at it.`, { mood: -14, legal: 4, again: true });
      return v('wrong', `${name} had a virus. You had them removed.`, { word: -3, paper: true });
    case 'legal':
      if (dec === 'forward') return v('fair', `${name} sent back the license, annotated. The sender withdrew.`, { mood: -3 });
      return v('wrong', `It was free software, shared the way it asks to be shared. ${name} has explained this to everyone.`, { mood: harsh ? -45 : -16, word: harsh ? -3 : -1, paper: harsh });
    case 'fine':
      if (dec === 'forward') return v('fair', `${name} explained, patiently. It was harmless.`, { mood: -3 });
      return v('wrong', `There was a perfectly good explanation. ${name} is now giving it to everyone.`, { mood: harsh ? -45 : -14, word: harsh ? -3 : -0.8, paper: harsh });
    default: // café, guest
      if (dec === 'forward') return v('right', c.truth === 'cafe' ? 'Nell has changed the password and put up a sign. The sign is quite rude.' : `${name} has had a word with the guest. The guest is no longer a guest.`, { mood: 1, legal: -3 });
      if (dec === 'cleanup') return v('fair', `Nothing was infected, but ${name} has a new password now, which is what mattered.`, { mood: -3, legal: -1 });
      if (dec === 'warn') return v('fair', `It was somebody else on ${name}'s Wi-Fi. The warning is on file all the same, and ${name} minds.`, { mood: -12, legal: -2 });
      return v('wrong', `${name} did not do it. A visitor did. ${name} is the one who is offline.`, { mood: -40, word: -2.6, paper: true });
  }
}

/** act on a decision now; how it turns out arrives later */
export function decide(g: Game, c: Case, dec: D.Decision, say: (l: Level, t: string) => void): boolean {
  const d = D.DECIDE[dec], p = g.people.find((x) => x.i === c.sus);
  if (!d || c.dec || (d.person && !p) || (dec === 'dispute' && !hasLog(c))) return false;
  const v = judge(c, dec, p, p?.n ?? '');
  c.dec = dec; c.decT = g.t; c.verdict = v.grade; c.result = v.text; c.effect = { legal: v.legal, mood: v.mood, word: v.word, paper: v.paper, again: !!v.again };
  c.back = g.t + Math.round(range(g.rng, ...(g.mode === 'notice' ? [2, 9] as [number, number] : D.RESULT_H)) * 60) * 60;
  if (p && d.person) {
    const about = D.KIND[c.kind].name.toLowerCase();
    remember(g, p, dec === 'forward' ? `Passed on a ${about}` : dec === 'warn' ? `Formal warning: ${about}` : dec === 'cleanup' ? `Asked to clean up: ${about}` : dec === 'suspend' ? `Suspended for three days: ${about}` : `Service ended: ${about}`);
    if (dec === 'warn' || dec === 'suspend') p.strikes = (p.strikes ?? 0) + 1;
    if (dec === 'suspend') { p.sus = g.t + D.SUSPEND_S; p.m -= 10; }
    if (dec === 'end') { c.gone = p.n; g.people.splice(g.people.indexOf(p), 1); g.left++; }
  }
  say('info', `${D.KIND[c.kind].name} closed: ${d.label.toLowerCase()}${p && d.person ? `, ${p.n}` : ''}.`);
  return true;
}
function settle(g: Game, c: Case, say: (l: Level, t: string) => void) {
  const e = c.effect!, p = g.people.find((x) => x.i === c.sus);
  c.done = true; g.caseWeek[c.verdict as 'right' | 'fair' | 'wrong']++;
  g.legal = clamp(g.legal + e.legal, 0, 130); g.word = clamp(g.word + e.word, -25, 12);
  if (p) { p.m = clamp(p.m + e.mood, 0, 100); if (e.mood <= -14 && next(g.rng) < 0.5) review(g, p, 1, 'Accused me of something, was wrong, and did not call back.'); }
  if (e.again && c.kind !== 'resell' && c.kind !== 'business' || e.again && next(g.rng) < 0.5) if (next(g.rng) < 0.8) g.again.push({ who: c.real, t: g.t + range(g.rng, 2, 7) * DAY, kind: c.kind });
  if (c.dec === 'warn' && c.truth === 'guilty' && next(g.rng) < D.AGAIN_PEOPLE) g.again.push({ who: c.real, t: g.t + range(g.rng, 4, 11) * DAY, kind: c.kind });
  if (e.paper && next(g.rng) < D.PAPER_ODDS) { g.word = clamp(g.word - 4, -25, 12); const kind = p ? KINDS[p.k].name.toLowerCase() : 'customer'; say('crit', `Front page of the Millbrook Ledger: "${pick(g.rng, D.PAPER).replaceAll('{who}', kind === 'lives alone' ? 'neighbor' : kind)}".`); }
  say(c.verdict === 'wrong' ? 'warn' : c.verdict === 'right' ? 'good' : 'info', `Case result: ${c.result}`);
}

// ---- time ------------------------------------------------------------------------------------------------
/** once a minute: results come back, and unanswered notices run out */
export function desk(g: Game, say: (l: Level, t: string) => void): boolean {
  let moved = false;
  for (const c of g.cases) {
    if (c.done) continue;
    if (c.dec && g.t >= c.back) { settle(g, c, say); moved = true; }
    else if (!c.dec && g.t >= c.due) {
      const v = judge(c, 'dismiss', undefined, ''), extra = c.truth === 'fake' || c.truth === 'fine' ? 0 : 2;
      c.dec = 'ignored'; c.decT = c.back = g.t; c.verdict = extra ? 'wrong' : 'fair'; c.result = extra ? `Nobody answered in time. ${v.text}` : 'Nobody answered, and nobody seems to mind.'; c.effect = { legal: v.legal + (extra && hasLog(c) ? extra : 0), mood: 0, word: v.word, paper: false, again: !!v.again };
      settle(g, c, say); moved = true;
    }
  }
  for (const p of g.people) if (p.sus && g.t >= p.sus) { delete p.sus; remember(g, p, 'Back online after a suspension'); moved = true; }
  if (g.cases.length > 60) { const old = g.cases.findIndex((c) => c.done); if (old >= 0) g.cases.splice(old, 1); }
  return moved;
}
/** once an hour: new cases, and what the lawyers make of it all */
export function office(g: Game, say: (l: Level, t: string) => void) {
  if (g.mode === 'week' && g.t >= D.FIRST_CASE_S && opened(g, 'cases')) {
    const hour = Math.floor(g.t / H) % 24, open = g.cases.filter((c) => !c.dec).length;
    const rate = Math.min(D.CASES_MAX, D.CASES_WEEK + g.people.length * D.CASES_PER_SUB) / (7 * 12), first = g.caseCount === 0;
    if (hour >= 8 && hour < 20 && open < 9 && (first || next(g.rng) < rate)) {
      const c = openCase(g, undefined, first);
      if (c) { g.caseCount++; say('info', `New case: ${D.KIND[c.kind].name.toLowerCase()}${c.from ? ` from ${c.from}` : ''}.`); }
    }
  }
  g.legal = Math.max(0, g.legal - D.LEGAL_DECAY / 24);
  if (g.logging) g.running += D.LOGGING.week / 168;
  if (g.inspect) {
    g.running += D.INSPECT.week / 168;
    if (!g.inspectKnown && next(g.rng) < D.INSPECT.leakDay / 24) { g.inspectKnown = true; g.word = clamp(g.word - 9, -25, 12); say('crit', 'Front page of the Millbrook Ledger: "Your internet company is reading over your shoulder". Deep inspection is public.'); }
    if (next(g.rng) < D.INSPECT.breachDay / 24) { g.legal = clamp(g.legal + 32, 0, 130); g.word = clamp(g.word - 7, -25, 12); say('crit', 'The inspection records have leaked. People can now read what their neighbors read. The lawyers are using the word "breach".'); }
  }
  if (g.inspectKnown) g.word = clamp(g.word - 1.4 / 24, -25, 12) ;
  if (g.legal < D.LEGAL_LETTER - 8) g.legalStep = 0;
  if (g.legalStep < 1 && g.legal >= D.LEGAL_LETTER) { g.legalStep = 1; say('warn', 'A letter from Corrigan & Vole: they are "building a picture". Ignored notices are most of the picture.'); }
  if (g.legal >= D.LEGAL_SUIT) {
    g.suits++; g.legal -= D.SUIT_RELIEF; g.legalStep = 2;
    if (g.mode === 'week') { g.cash -= D.SUIT; g.fines += D.SUIT; }
    say('crit', g.suits > 1 ? 'A second lawsuit. The county has asked for the franchise back.' : `A lawsuit. The settlement comes to $${D.SUIT.toLocaleString('en-US')}, and the county council would like to know why. There will not be a third chance.`);
    if (g.suits > 1) g.over = 'franchise';
  } else if (g.legalStep < 2 && g.legal >= D.LEGAL_FINE) {
    g.legalStep = 2; g.legal -= D.FINE_RELIEF; if (g.mode === 'week') { g.cash -= D.FINE; g.fines += D.FINE; }
    say('crit', `A fine of $${D.FINE.toLocaleString('en-US')} for notices that went unanswered.`);
  }
}
/** the end of a scenario: everything decided is settled, everything else is ignored */
export function closeDesk(g: Game, say: (l: Level, t: string) => void) {
  for (const c of g.cases) { if (c.done) continue; if (c.dec) c.back = g.t; else c.due = g.t; }
  desk(g, say);
}
/** exposure, in a word */
export const legalWord = (v: number) => (v >= D.LEGAL_FINE ? 'Serious' : v >= D.LEGAL_LETTER ? 'Raised' : v >= 15 ? 'Some' : 'Low');
/** the best answer, for scripted players and tests */
export function best(g: Game, c: Case): { dec: D.Decision; sus: number } {
  const p = g.people.find((x) => x.i === c.real);
  if (c.truth === 'fake' || c.truth === 'legal') return { dec: hasLog(c) ? 'dispute' : 'dismiss', sus: c.sus };
  if (c.truth === 'fine' || !p) return { dec: 'dismiss', sus: c.sus };
  return { sus: c.real, dec: c.truth === 'hacked' ? 'cleanup' : c.truth === 'guilty' ? ((p.strikes ?? 0) >= 2 ? 'end' : (p.strikes ?? 0) === 1 ? 'suspend' : 'warn') : 'forward' };
}
