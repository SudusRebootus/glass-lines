// The Sunday-night report (and the end-of-shift report for Patch Day).
import * as B from '../data/balance';
import { REPORT_TIPS } from '../data/reporttips';
import type { uplinkBill } from './billing';
import type { Game, Report } from './types';

export function buildReport(g: Game, bill: ReturnType<typeof uplinkBill>, burstLeft: number): Report {
  const homes = B.SECTORS.reduce((a, s) => a + s.homes, 0);
  const days = g.mode === 'patch' ? g.days.slice(1) : g.days;
  const redMin = days.reduce((a, d) => a + d.redMin, 0);
  const goodwill = g.sectors.reduce((a, s, i) => a + s.goodwill * B.SECTORS[i].homes, 0) / homes;
  const income = homes * B.PLAN_PRICE;
  const fixed = B.FIXED_COSTS.map((c) => ({ name: c.name, amount: c.amount }));
  const profit = income - fixed.reduce((a, c) => a + c.amount, 0) - bill.total - g.spentCalls;
  const goals = g.mode === 'patch'
    ? [
      { text: `Under ${B.PATCH_GOALS.redMin} minutes in the red`, done: redMin < B.PATCH_GOALS.redMin },
      { text: 'Finish without overspending the burst budget', done: burstLeft >= 0 },
      { text: `Reputation ${B.PATCH_GOALS.goodwill} or better`, done: goodwill >= B.PATCH_GOALS.goodwill },
    ]
    : [
      { text: `Under ${B.WEEK_GOALS.redMin} minutes in the red all week`, done: redMin < B.WEEK_GOALS.redMin },
      { text: 'Uplink bill at the commit, with no overage', done: bill.over <= 0 },
      { text: `Reputation ${B.WEEK_GOALS.goodwill} or better, for under $${B.WEEK_GOALS.cashDrop.toLocaleString('en-US')} of equipment`, done: goodwill >= B.WEEK_GOALS.goodwill && g.spentEquipment < B.WEEK_GOALS.cashDrop },
    ];
  const r: Report = {
    mode: g.mode, cycle: g.cycle, income, fixed, commit: g.commit, p95: bill.p95, over: bill.over,
    commitCost: bill.commitCost, overCost: bill.overCost, profit, calls: g.spentCalls, equipment: g.spentEquipment,
    burstMin: g.days.reduce((a, d) => a + d.burstMin, 0), burstLeft, redMin,
    worst: Math.max(...days.map((d) => d.worst)), goodwill, tickets: g.ticketCount,
    leftoverGb: g.sectors.reduce((a, s) => a + s.backlog, 0) / 8000,
    days, samples: g.samples.map((s) => Math.round(s)), goals, tips: [],
  };
  r.tips = REPORT_TIPS.filter((x) => x.when(r, g)).slice(0, 3).map((x) => x.text(r, g));
  return r;
}
