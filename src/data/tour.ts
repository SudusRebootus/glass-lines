// The first weeks, one thing at a time. A guided game starts with one simple screen and earns the rest.
import type { Game } from '../sim/types';

export type Part = 'room' | 'numbers' | 'day' | 'burst' | 'board' | 'tiles' | 'queue' | 'map' | 'people' | 'cases' | 'net';
const DAY = 86400;
/** what is new at each step, when it arrives, and how it is introduced */
export const STEPS: { parts: Part[]; ready: (g: Game) => boolean; title: string; text: string; show?: Part }[] = [
  { parts: [], ready: () => true, title: '', text: '' },
  { parts: ['room', 'net', 'board'], ready: (g) => g.cycle > 1 || g.t >= 1 * DAY + 8 * 3600, title: 'The control room', show: 'board',
    text: 'You got through your first evening. This is the same town, seen from the control room. The big number is how long people wait: green is good. Below it are the lines between the town and the internet. On the right are the controls you used last night.' },
  { parts: ['burst'], ready: (g) => g.cycle > 1 || g.t >= 1 * DAY + 15 * 3600, title: 'The burst budget', show: 'burst',
    text: 'You pay for a fixed amount of internet, called the commit. You may go over it for free, but only for 8 hours and 20 minutes a week. Tonight a big game update comes out, so tonight is what those hours are for. You can now turn down picture quality too: HD is a small nudge, SD is a big one.' },
  { parts: ['queue'], ready: (g) => g.cycle > 1 || g.t >= 2 * DAY + 8 * 3600, title: 'The phone', show: 'queue',
    text: 'People have found your number. A call waits in the queue for a little over an hour. Click it, read it, and choose an answer. Most answers cost a little money, a little goodwill, or a promise you then have to keep.' },
  { parts: ['day'], ready: (g) => g.cycle > 1 || g.t >= 3 * DAY + 8 * 3600, title: 'The forecast', show: 'day',
    text: 'This chart shows the whole day. The colored part has happened, and the dashed line is what the forecast expects. Where the dashed line crosses the commit, you will be spending burst. It lets you plan the evening at lunch.' },
  { parts: ['map', 'tiles'], ready: (g) => g.cycle >= 2, title: 'The coverage map', show: 'map',
    text: 'You have survived a week, and there is money in the bank. The map shows who else you could reach. Choose a zone and press "Plan a build" to see what it would cost and what it should earn. Nobody makes you build. One zone is plenty for now.' },
  { parts: ['people', 'numbers'], ready: (g) => g.cycle >= 3, title: 'Your customers', show: 'people',
    text: 'You can now see who uses what. A few homes use far more than the rest, and only some of them are a problem: what matters is whether they do it in the evening. You can also change your prices and plans. From this week, unhappy people can leave.' },
  { parts: ['cases'], ready: (g) => g.cycle >= 4, title: 'The abuse desk', show: 'cases',
    text: 'Now and then somebody will report one of your addresses. The letter gives an address and a time, never a name. Match them to the log, look at the evidence, and decide what is fair. Two or three a week, and each one waits four days.' },
];
/** how far a guided game has come; 99 shows everything */
export function stepOf(g: Pick<Game, 'guided' | 'cycle' | 't'>): number {
  if (!g.guided) return 99;
  let n = 0; STEPS.forEach((s, i) => { if (s.ready(g as Game)) n = i; }); return n;
}
export function partsOf(g: Game): Set<Part> {
  if (g.mode === 'notice') return new Set<Part>(['room', 'cases', 'people', 'queue']);
  if (g.mode === 'patch') return new Set<Part>(['room', 'net', 'board', 'day', 'burst', 'queue', 'numbers']);
  const n = stepOf(g), all = STEPS.flatMap((s, i) => (i <= n ? s.parts : []));
  return new Set(n === 99 ? STEPS.flatMap((s) => s.parts) : all);
}

/** the first evening, one instruction at a time. `at` names the control to point to */
export interface Hint { text: string; at: string; done: (g: Game, ui: { speed: number }) => boolean }
export const FIRST_EVENING: Hint[] = [
  { text: 'You run the internet in a small town. Soon everyone gets home and wants it at the same time. Press Play.', at: '.start-play', done: (_, ui) => ui.speed > 0 },
  { text: 'East is the busiest side of town, and it will be full by eight. You have one spare channel. Send it there.', at: '[data-start="spare-east"]', done: (g) => g.spare.to === 'east' || g.spare.at === 'east' },
  { text: 'Good. Now keep an eye on South: half of Downtown is downloading a free game tonight. When its bar turns amber, slow its downloads. Hardly anyone notices.', at: '[data-start="slow-south"]', done: (g) => g.sectors.some((s) => s.downloads !== 'open') || g.t % DAY > 21.5 * 3600 || g.t > DAY },
  { text: 'That helps at once. The downloads are only waiting, so let them go when the town goes to bed, around 22:30.', at: '', done: (g) => (g.t % DAY > 22.4 * 3600 && g.sectors.every((s) => s.downloads === 'open')) || g.t > DAY },
  { text: 'That was your first evening. Every evening is like this one, with something extra. Skip to the morning when you are ready.', at: '', done: (g) => g.t >= DAY + 8 * 3600 },
];
export const opened = (g: Game, p: Part) => !g.guided || partsOf(g).has(p);
/** one plain sentence about right now */
export function plain(g: Game, full: string, pct: number): string {
  const f = g.flow, off = f.sectors.reduce((a, l, i) => a + (l.cap <= 0 ? g.sectors[i].homes : 0), 0);
  if (off) return `${off} homes are offline.`;
  if (f.status === 'degraded') return `Too slow. ${full} is asked for more than it can carry.`;
  if (f.status === 'congested') return `Slowing down. ${full} is ${pct}% full.`;
  return pct > 80 ? `Fast for everyone, but ${full} is filling up.` : 'Fast for everyone.';
}
