// "Three things worth considering", most useful first.
import type { Game, Report } from '../sim/types';

const hm = (m: number) => `${Math.floor(m / 60)} h ${m % 60} min`;
const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const REPORT_TIPS: { when: (r: Report, g: Game) => boolean; text: (r: Report, g: Game) => string }[] = [
  { when: (r, g) => r.mode === 'week' && r.loans > 0 && g.cash + r.profit < r.loans * 2, text: (r) => `Loan payments take $${Math.round(r.loans).toLocaleString('en-US')} every Sunday, and there is less than two weeks of them in the bank.` },
  { when: (r, g) => r.cuts > 0 && !g.links.some((l) => l.ring), text: (r) => `${r.cuts === 1 ? 'One line was' : `${r.cuts} lines were`} cut this week. A second route back to the network would have kept those homes online.` },
  { when: (_, g) => g.spare.at === 'north', text: () => 'The spare channel spent the shift on North, the quietest sector you have.' },
  { when: (r) => r.over > 0, text: (r) => `You went over the burst budget by ${hm(-r.burstLeft)}. The overage came to $${Math.round(r.overCost).toLocaleString('en-US')}. A bigger commit costs $250 per 50 Mbps.` },
  { when: (r) => r.mode === 'week' && r.burstLeft > 120, text: (r) => `${hm(r.burstLeft)} of free burst went unused. It does not carry over.` },
  { when: (r) => r.leftoverGb > 60, text: (r) => `${Math.round(r.leftoverGb)} GB of downloads were still waiting at the end. Letting them go around 23:00 gives them the night to clear.` },
  { when: (r) => r.redMin >= 15 && r.mode === 'week', text: (r) => { const d = r.days.reduce((a, x, i) => (x.redMin > r.days[a].redMin ? i : a), 0); return `${DAY[d]} was the worst night: ${r.days[d].redMin} minutes in the red.`; } },
  { when: (r, g) => r.redMin >= 15 && !g.backhaulUpgraded, text: () => 'When all three sectors are fine and the number is still amber, look at the links they share.' },
  { when: (r, g) => r.mode === 'week' && !g.builds && !g.projects.length && g.sectors.length === 3 && g.cash > 100000, text: () => 'The money in the bank is not connecting anybody. The coverage map has zones that would pay for themselves.' },
  { when: (r) => r.fines > 0, text: (r) => `Fines and settlements cost $${r.fines.toLocaleString('en-US')} this week. Sound notices need an answer, even a small one.` },
  { when: (r) => r.cases.wrong > 1 && r.cases.wrong > r.cases.right, text: () => 'More cases went wrong than right. The minutes in the address log and the time zone on the notice are the first two things to check.' },
  { when: (r) => r.mode === 'week' && r.left > 8, text: (r) => `${r.left} customers left this week. The usage monitor can show who is unhappy before they write it down.` },
  { when: (r, g) => r.mode === 'week' && r.redMin >= 30 && g.people.some((c) => c.ev > 9 && !c.lim), text: () => 'A handful of homes do most of the heavy downloading, and some of them do it at 20:00. The usage monitor can sort for that.' },
  { when: (r) => r.goodwill < 60, text: () => 'Reputation is low. SD streaming is the fastest way to lose it, and a quiet night is the only free way to get it back.' },
  { when: (r) => r.equipment > 9500, text: () => 'New equipment is paid for once. It earns its keep when it lets you connect more homes.' },
  { when: (r) => r.over === 0 && r.redMin < 15, text: () => 'A clean run. You could try a smaller commit and see how much of it you were really using.' },
  { when: () => true, text: () => 'Limits set on a sector with room to spare cost goodwill and gain nothing.' },
  { when: () => true, text: () => 'HD is close to free. SD is not.' },
  { when: () => true, text: () => 'The forecast is an average. Events can run a little early, late or large.' },
];
