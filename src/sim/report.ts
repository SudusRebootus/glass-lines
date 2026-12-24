// The Sunday-night report (and the end-of-shift report for Patch Day).
import * as B from '../data/balance';
import { NOTICE_GOALS } from '../data/cases';
import { REPORT_TIPS } from '../data/reporttips';
import { coverage, owed } from './expand';
import { reputation } from './engine';
import type { uplinkBill } from './billing';
import type { Game, Report } from './types';

export function buildReport(g: Game, bill: ReturnType<typeof uplinkBill>, burstLeft: number): Report {
  const homes = g.sectors.reduce((a, s) => a + s.homes, 0);
  const days = g.mode === 'patch' ? g.days.slice(1) : g.days;
  const redMin = days.reduce((a, d) => a + d.redMin, 0);
  const goodwill = reputation(g);
  const income = Math.round(g.fees), running = Math.round(g.running), loans = g.loans.reduce((a, l) => a + l.payment, 0);
  const fixed = B.FIXED_COSTS.map((c) => ({ name: c.name, amount: c.amount }));
  const profit = income + g.overage + g.installFees - running - loans - fixed.reduce((a, c) => a + c.amount, 0) - bill.total - g.spentCalls - g.fines;
  const goals = g.mode === 'notice'
    ? [
      { text: `${NOTICE_GOALS.right} of ${NOTICE_GOALS.cases} cases handled well`, done: g.caseWeek.right >= NOTICE_GOALS.right },
      { text: `Legal exposure under ${NOTICE_GOALS.legal}`, done: g.legal < NOTICE_GOALS.legal },
      { text: `Reputation ${NOTICE_GOALS.goodwill} or better`, done: goodwill >= NOTICE_GOALS.goodwill },
    ]
    : g.mode === 'patch'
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
    mode: g.mode, cycle: g.cycle, subs: homes, joined: g.joined, coverage: coverage(g), builds: g.builds, running, loans, owed: owed(g),
    installs: g.installFees, left: g.left, overage: g.overage, build: g.spentBuild, cuts: g.cuts, bankrupt: false, lost: g.over, legal: g.legal, fines: g.fines, cases: { ...g.caseWeek }, income, fixed, commit: g.commit, p95: bill.p95, over: bill.over,
    commitCost: bill.commitCost, overCost: bill.overCost, profit, calls: g.spentCalls, equipment: g.spentEquipment,
    burstMin: g.days.reduce((a, d) => a + d.burstMin, 0), burstLeft, redMin,
    worst: Math.max(...days.map((d) => d.worst)), goodwill, tickets: g.ticketCount,
    leftoverGb: g.sectors.reduce((a, s) => a + s.backlog, 0) / 8000,
    days, samples: g.samples.map((s) => Math.round(s)), goals, tips: [],
  };
  r.tips = REPORT_TIPS.filter((x) => x.when(r, g)).slice(0, 3).map((x) => x.text(r, g));
  return r;
}
