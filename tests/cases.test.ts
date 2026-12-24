import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as B from '../src/data/balance';
import * as D from '../src/data/cases';
import { apply, newGame, run } from '../src/sim/engine';
import { best, cardAt, evidence, hasLog, holders, judge, openCase } from '../src/sim/cases';
import { opened, partsOf } from '../src/data/tour';
import { clerk } from '../src/sim/bots';
import type { Case, Game } from '../src/sim/types';
import { decode, encode } from '../src/ui/save';

const many = (seeds: number[]): { g: Game; c: Case }[] => seeds.flatMap((s) => { const g = newGame('notice', s); return g.cases.map((c) => ({ g, c })); });
const ALL = many([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const real = ALL.filter(({ c }) => hasLog(c) && c.truth !== 'fake');

test('address logs never overlap, except for homes that share an address', () => {
  for (const { c } of ALL) {
    const spans = [...new Map(c.leases.map((l) => [`${l.from}-${l.to}`, l])).values()];
    for (let i = 1; i < spans.length; i++) assert.ok(spans[i].from >= spans[i - 1].to, `${c.id}`);
    assert.ok(c.leases.every((l) => l.to > l.from)); assert.equal(new Set(c.leases.map((l) => l.who)).size, c.leases.length);
  }
});
test('the converted time always points at the right home, and the unconverted one never does', () => {
  assert.ok(real.length > 80);
  for (const { c } of real) {
    const at = holders(c, c.at).map((l) => l.who); assert.ok(at.includes(c.real)); assert.equal(at.length, c.shared ? 3 : 1);
    const add = D.ZONES_T[c.tz].add; if (add) assert.ok(!holders(c, c.at + add * 3600).some((l) => l.who === c.real));
  }
});
test('some addresses change hands within two minutes, and some notices use another time zone', () => {
  assert.ok(real.filter(({ c }) => c.leases.some((l) => Math.abs(l.from - c.at) === 120 || Math.abs(l.to - c.at) === 120)).length > 10);
  assert.ok(real.filter(({ c }) => c.tz > 0).length > 30);
});
test('every worthless notice carries something that gives it away', () => {
  const fakes = ALL.filter(({ c }) => c.truth === 'fake'); assert.ok(fakes.length > 15);
  for (const { g, c } of fakes) {
    const tell = !c.addr.startsWith(D.OUR_NET) || c.at > g.t || !holders(c, c.at).length || /Nobody has heard|register/.test(evidence(g, c, 'sender').text);
    assert.ok(tell, c.tell);
  }
});
test('homes that share an address can be told apart: by port with better logging, by traffic without', () => {
  const g = newGame('notice', 3); g.logging = true; let n = 0;
  for (let i = 0; i < 80; i++) { const c = openCase(g, 'piracy')!; if (!c.shared) continue; n++; const hit = c.leases.filter((l) => l.ports && c.port >= l.ports[0] && c.port <= l.ports[1] && c.at >= l.from && c.at < l.to); assert.deepEqual(hit.map((l) => l.who), [c.real]); }
  assert.ok(n > 4);
  for (const { g: x, c } of real.filter((q) => q.c.shared)) { const says = holders(c, c.at).map((l) => { c.sus = l.who; return { who: l.who, dull: /ordinary day/.test(evidence(x, c, 'traffic').text) }; }); assert.deepEqual(says.filter((s) => !s.dull).map((s) => s.who), [c.real]); c.sus = 0; }
});
test('evidence arrives after its delay, stays the same, and needs a person where it is about one', () => {
  const g = newGame('week', 5); const c = openCase(g, 'piracy')!, who = c.leases[0]?.who ?? 0;
  assert.equal(apply(g, { k: 'card', id: c.id, card: 'traffic' }), false); assert.equal(apply(g, { k: 'card', id: c.id, card: 'inspect' }), false);
  if (who) { assert.ok(apply(g, { k: 'suspect', id: c.id, who })); assert.ok(apply(g, { k: 'card', id: c.id, card: 'traffic' })); assert.equal(cardAt(c, 'traffic'), g.t + 7200); assert.deepEqual(evidence(g, c, 'traffic'), evidence(g, c, 'traffic')); }
});
test('decisions are weighed both ways: ignoring the guilty costs exposure, punishing the innocent costs trust', () => {
  const g = newGame('week', 5), c = openCase(g, 'piracy')!; const as = (truth: D.Truth, dec: D.Decision, sus = c.real) => { c.truth = truth; c.sus = sus; c.shared = false; return judge(c, dec, g.people.find((p) => p.i === sus), 'X'); };
  assert.ok(as('guilty', 'dismiss').legal > 8); assert.equal(as('guilty', 'warn').grade, 'right'); assert.equal(as('cafe', 'forward').grade, 'right');
  const other = g.people.find((p) => p.i !== c.real)!.i, bad = as('guilty', 'end', other); assert.equal(bad.grade, 'wrong'); assert.ok(bad.paper && bad.word < 0 && bad.legal > 0);
  assert.equal(as('fake', 'dispute').grade, 'right'); assert.equal(as('fake', 'suspend').grade, 'wrong'); assert.equal(as('hacked', 'cleanup').grade, 'right'); assert.equal(as('legal', 'warn').grade, 'wrong');
});
test('there is always a good answer', () => { for (const { g, c } of ALL) { const b = best(g, c); c.sus = b.sus; assert.equal(judge(c, b.dec, g.people.find((p) => p.i === b.sus), 'X').grade, 'right', `${c.kind} ${c.truth} ${b.dec}`); } });
test('a suspended customer is offline, does not pay, and comes back', () => {
  const g = newGame('week', 5), c = openCase(g, 'resell')!, p = g.people.find((x) => x.i === c.sus)!, before = g.sectors.reduce((a, s) => a + s.fees, 0);
  assert.ok(apply(g, { k: 'decide', id: c.id, dec: 'suspend' })); assert.ok(g.sectors.reduce((a, s) => a + s.fees, 0) < before); assert.ok(p.sus! > g.t);
  run(g, (3.1 * B.DAY_S) / B.STEP_S); assert.equal(p.sus, undefined); assert.equal(apply(g, { k: 'decide', id: c.id, dec: 'warn' }), false);
});
test('ignoring the desk ends in lawsuits and the loss of the franchise', () => {
  const g = newGame('week', 5); g.legal = 99; for (let i = 0; i < 12 && !g.over; i++) { g.legal = Math.max(g.legal, 101); run(g, 1e6); if (!g.over) apply(g, { k: 'next' }); }
  assert.equal(g.over, 'franchise'); assert.equal(g.phase, 'report'); assert.equal(g.report!.lost, 'franchise'); assert.ok(g.report!.fines >= D.SUIT);
});
test('Notice and Notice: careful work earns three stars, a blank drawer does not', () => {
  const play = (care: number | null) => { const g = newGame('notice', 4); while (g.phase === 'run') { if (care !== null && g.t % 3600 === 0) { for (const c of g.cases) c.t = Math.min(c.t, g.t - 9 * 3600); clerk(g, care); } run(g, 30); } return g.report!; };
  assert.equal(play(1).goals.filter((x) => x.done).length, 3); const lazy = play(null); assert.ok(lazy.goals.filter((x) => x.done).length < 2); assert.equal(lazy.cases.right + lazy.cases.fair + lazy.cases.wrong, 20);
});
test('cases survive saving, no text is left unfilled, and a phase 3 save opens', () => {
  const g = newGame('week', 9); run(g, 8640 * 5); const copy = decode(encode(g)); run(g, 4000); run(copy, 4000); assert.deepEqual(copy, g); assert.ok(g.cases.length > 0);
  for (const { g: x, c } of ALL) { c.sus = c.sus || c.real; for (const k of D.KIND[c.kind].cards) assert.ok(!/undefined|NaN|\{/.test(evidence(x, c, k as Exclude<D.Card, 'log'>).text)); }
  const old = decode(readFileSync(new URL('./fixtures/save-v3.json', import.meta.url), 'utf8')); assert.equal(old.cases.length, 0); run(old, 1e6); assert.equal(old.phase, 'report');
});
test('a guided game opens one part at a time, and holds back what the player cannot see yet', () => {
  const g = newGame('week', 5, true); assert.deepEqual([...partsOf(g)], []); assert.equal(newGame('week', 5).guided, false); assert.equal(partsOf(newGame('week', 5)).size, 11);
  run(g, (16 * 360)); assert.ok(opened(g, 'board')); assert.ok(!opened(g, 'burst'));
  const sizes: number[] = []; while (g.phase === 'run') { run(g, 360); sizes.push(partsOf(g).size); } assert.ok(sizes.every((n, i) => !i || n - sizes[i - 1] <= 1), 'one new thing at a time'); assert.equal(g.report!.left, 0); assert.equal(g.cases.length, 0); assert.ok(!opened(g, 'map'));
  apply(g, { k: 'next' }); assert.ok(opened(g, 'map') && !opened(g, 'people')); run(g, 1e6); apply(g, { k: 'next' }); assert.ok(opened(g, 'people') && !opened(g, 'cases')); run(g, 1e6); assert.equal(g.cases.length, 0);
  apply(g, { k: 'next' }); run(g, 8640 * 3); assert.ok(g.cases.length > 0);
});
test('the first evening: South fills up, and slowing its downloads is enough', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const at = (slow: boolean) => { const g = newGame('week', seed, true); apply(g, { k: 'spare', to: 'east' }); let worst = 0, bad = 0; while (g.t < B.DAY_S) { run(g, 6); const u = g.flow.sectors[2].u; if (slow && u > 0.85) apply(g, { k: 'downloads', sector: 'south', v: 'slow' }); worst = Math.max(worst, u); if (g.flow.headline > B.AMBER_MS) bad++; } return { worst, bad }; };
    assert.ok(at(false).worst > 0.86, `${seed} ${at(false).worst}`); assert.ok(at(true).bad < 12, `${seed} ${at(true).bad}`);
  }
});
