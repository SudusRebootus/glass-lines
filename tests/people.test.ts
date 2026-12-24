import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as B from '../src/data/balance';
import * as D from '../src/data/people';
import { apply, newGame, projectedProfit, refresh, reputation, run } from '../src/sim/engine';
import { daily, feeFor, matches, monthly, planPreview, preview, techOf } from '../src/sim/people';
import { forecastTotal } from '../src/sim/traffic';
import type { Customer, Game } from '../src/sim/types';
import { decode } from '../src/ui/save';

const find = (g: Game, n: string) => g.people.find((c) => c.n === n)!;
const home = (g: Game) => g.plans[0];
const days = (n: number) => (n * B.DAY_S) / B.STEP_S;
const total = (g: Game) => g.sectors.reduce((a, s) => a + s.homes, 0);

test('every subscriber is a person: people, zones and segments always agree', () => {
  const g = newGame('week', 5); assert.equal(g.people.length, 180);
  for (let i = 0; i < 60 && g.phase === 'run'; i++) { run(g, 720); assert.equal(g.people.length, total(g)); assert.equal(g.zones.reduce((a, z) => a + z.subs, 0), g.people.length); }
  assert.equal(new Set(g.people.map((c) => c.i)).size, g.people.length);
});
test('Mrs. Pruitt moves about 6 TB a month and hardly touches the evening', () => {
  const g = newGame('week', 5), c = find(g, 'Mrs. Pruitt'), d = daily(g, c, 'radio');
  assert.ok(monthly(c) > 5000 && monthly(c) < 7000, `${monthly(c)}`); assert.ok(d.eve / d.gb < 0.05); assert.ok(d.at20 < 3);
});
test('heavy use at night costs nothing at 20:00; a quarter as much in the evening does', () => {
  const at8 = (n: string) => { const g = newGame('week', 5); if (n) { const c = find(g, n); g.people.splice(g.people.indexOf(c), 1); refresh(g); } return forecastTotal(g, 20 * 3600); };
  const base = at8('');
  assert.ok(base - at8('Mrs. Pruitt') < 4); assert.ok(base - at8('Teddy Lund') > 10);
});
test('a limit at peak only bites in the evening', () => {
  const g = newGame('week', 5), c = find(g, 'Teddy Lund'), before = daily(g, c, 'radio');
  assert.ok(apply(g, { k: 'cust', id: c.i, a: 'peak' })); const after = daily(g, c, 'radio');
  assert.ok(after.eve < before.eve * 0.4); assert.ok(Math.abs((after.gb - after.eve) - (before.gb - before.eve)) < 0.01);
  assert.ok(apply(g, { k: 'cust', id: c.i, a: 'free' })); assert.deepEqual(daily(g, c, 'radio'), before);
});
test('a cap with a slowdown lasts until Sunday, and the meter starts again', () => {
  const g = newGame('week', 5); apply(g, { k: 'plan', v: { ...home(g), cap: 1000, at: 'slow' } });
  run(g, 1e6); const n = g.people.filter((c) => c.capped).length; assert.ok(n > 1, `${n}`);
  apply(g, { k: 'next' }); assert.equal(g.people.filter((c) => c.capped || c.c > 0).length, 0);
});
test('overage: $10 for each started 100 GB over the cap, on the Sunday bill', () => {
  const g = newGame('week', 5); apply(g, { k: 'plan', v: { ...home(g), cap: 1000, at: 'fee' } });
  run(g, 1e6); const due = g.people.reduce((a, c) => { const over = c.c * D.MONTH - 1000; return a + (over > 0 ? Math.ceil(over / 100) * 10 : 0); }, 0);
  assert.ok(due > 200); assert.ok(Math.abs(g.report!.overage - due) <= 60, `${g.report!.overage} ${due}`);
  assert.equal(Math.round(g.cash - B.START_CASH), Math.round(g.report!.profit));
});
test('a charge under a cap is accepted; without one it costs far more goodwill', () => {
  const hit = (cap: number) => { const g = newGame('week', 5); if (cap) apply(g, { k: 'plan', v: { ...home(g), cap, at: 'nothing' } }); const c = find(g, 'Teddy Lund'), m = c.m; assert.equal(feeFor(g, c).fair, cap > 0); assert.ok(apply(g, { k: 'cust', id: c.i, a: 'fee' })); assert.equal(apply(g, { k: 'cust', id: c.i, a: 'fee' }), false); return m - c.m; };
  assert.ok(hit(0) > hit(1000) * 2);
});
test('raising a price annoys the people on it and scares off new ones; the preview says so', () => {
  const g = newGame('week', 5), v = planPreview(g, { ...home(g), price: 90 }), shared = v.lines.find((l) => l.line === 'shared')!;
  assert.equal(v.money, 180 * 30); assert.ok(shared.after < shared.before * 0.75);
  const h = newGame('week', 5); apply(h, { k: 'plan', v: { ...home(h), price: 90 } });
  run(g, 1e6); run(h, 1e6); assert.ok(h.report!.left > g.report!.left + 10); assert.ok(reputation(h) < reputation(g));
});
test('unhappy people complain, then review, then ask to cancel, then go, unless someone asks them to stay', () => {
  const g = newGame('week', 5), c = find(g, 'Gerald Stoat'); g.sectors.forEach((s) => { s.goodwill = 0; });
  for (let i = 0; i < 20 && c.st < 3; i++) { c.m = 0; run(g, days(1)); if (g.phase === 'report') apply(g, { k: 'next' }); }
  assert.equal(c.st, 3); const lines = c.h.map((x) => x[1]).join('|'); assert.match(lines, /review/); assert.match(lines, /cancel/);
  assert.ok(apply(g, { k: 'cust', id: c.i, a: 'keep' })); assert.ok(c.m >= c.pa); run(g, days(1)); assert.ok(g.people.includes(c));
});
test('a rule does to people what its preview said it would', () => {
  const g = newGame('week', 5), r: D.Rule = { id: 0, over: 1500, when: 'evening', act: 'peak' }, v = preview(g, r);
  assert.ok(v.hits.length >= 2); assert.equal(v.harmless, 0); assert.ok(v.hits.every((c) => matches(g, c, r) && c.ev >= D.EVENING_MBPS));
  const ids = v.hits.map((c) => c.i); apply(g, { k: 'rule', v: r }); run(g, days(1.1));
  assert.ok(g.people.filter((c) => ids.includes(c.i)).every((c) => c.lim === 1));
  assert.equal(find(g, 'Mrs. Pruitt').lim, 0);
  const any = preview(g, { ...r, when: 'any', act: 'end' }); assert.ok(any.harmless > 0);
});
test('plans are checked before they are accepted, and one in use cannot be removed', () => {
  const g = newGame('week', 5), bad = (x: object) => assert.equal(apply(g, { k: 'plan', v: { ...home(g), ...x } }), false);
  bad({ price: 5 }); bad({ speed: 77 }); bad({ name: '  ' }); assert.equal(apply(g, { k: 'drop', id: 1 }), false);
  assert.ok(apply(g, { k: 'plan', v: { id: 0, name: 'Big', price: 80, speed: 300, cap: 0, at: 'nothing', on: ['shared'] } })); assert.equal(g.plans.length, 4);
  assert.ok(apply(g, { k: 'drop', id: 4 })); assert.ok(Number.isFinite(projectedProfit(g)));
});
test('a phase 2 save opens with the same number of customers in the same places', () => {
  const raw = readFileSync(new URL('./fixtures/save-v2.json', import.meta.url), 'utf8'), old = JSON.parse(raw).state, g = decode(raw);
  assert.equal(g.cash, old.cash); assert.deepEqual(g.zones.map((z) => z.subs), old.zones.map((z: { subs: number }) => z.subs));
  assert.ok(g.people.every((c: Customer) => g.plans.find((p) => p.id === c.p)!.on.length && techOf(g, c)));
  run(g, 1e6); assert.equal(g.phase, 'report'); assert.ok(g.report!.profit > 5000, `${g.report!.profit}`);
});
