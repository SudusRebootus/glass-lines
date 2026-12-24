import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as B from '../src/data/balance';
import { CALLS } from '../src/data/calls';
import { ZONES } from '../src/data/county';
import type { Tech } from '../src/data/tech';
import { burstLeftMin, freeSamples, percentile95, uplinkBill } from '../src/sim/billing';
import { pathEdges, pathKm, zoneIndex } from '../src/sim/county';
import { bestRoute, buildCost, outlook, validPath } from '../src/sim/expand';
import { apply, cutLine, newGame, run } from '../src/sim/engine';
import { overflow, pathMs, queueMs, worstOff } from '../src/sim/latency';
import type { Command, Game } from '../src/sim/types';
import { decode, encode } from '../src/ui/save';

test('95th percentile: the top 5% of a full cycle is forgiven, the next reading is billed', () => {
  assert.equal(B.SAMPLES_PER_CYCLE, 2016);
  assert.equal(freeSamples(), 100);
  const s = Array.from({ length: 2016 }, (_, i) => i + 1); // 1..2016
  assert.equal(percentile95(s), 1916);
  assert.equal(percentile95([...s].reverse()), 1916);
});

test('exactly 100 readings above the commit are free, the 101st sets the bill', () => {
  const at = (n: number) => Array.from({ length: 2016 }, (_, i) => (i < n ? 900 : 300));
  assert.deepEqual(uplinkBill(at(100), 500, 5, 14), { p95: 300, over: 0, commitCost: 2500, overCost: 0, total: 2500 });
  assert.equal(burstLeftMin(at(100), 500), 0);
  assert.equal(uplinkBill(at(101), 500, 5, 14).overCost, 400 * 14);
  assert.equal(burstLeftMin(at(101), 500), -5);
  assert.equal(burstLeftMin([], 500), 500); // 8 h 20 min
});

test('a cycle in progress never shows a bill higher than its final one would be', () => {
  const s: number[] = []; let last = 0;
  for (let i = 0; i < 2016; i++) { s.push(300 + ((i * 7919) % 500)); if (i % 200 === 0 || i === 2015) { const b = uplinkBill(s, 500, 5, 14).total; assert.ok(b >= last); last = b; } }
});

test('latency curve matches the design: 32 ms at 90%, 52 at 95%, 112 at 98%, capped there', () => {
  const at = (u: number) => Math.round(pathMs([u]));
  assert.deepEqual([at(0), at(0.9), at(0.95), at(0.98), at(1.5)], [14, 32, 52, 112, 112]);
  for (let u = 0; u < 0.98; u += 0.01) assert.ok(queueMs(u + 0.01) > queueMs(u));
  assert.equal(overflow(500, 1000), 0);
  assert.equal(overflow(1000, 800), 0.19999999999999996);
  assert.equal(overflow(100, 0), 1);
});

test('the headline is what the worst-off 5% see', () => {
  assert.equal(worstOff([{ v: 100, n: 4 }, { v: 50, n: 96 }], 0.05), 50);
  assert.equal(worstOff([{ v: 100, n: 5 }, { v: 50, n: 95 }], 0.05), 100);
});

// ---- the same game at every speed ------------------------------------------------
const SCRIPT: [number, Command][] = [
  [16.5, { k: 'spare', to: 'east' }], [18, { k: 'downloads', sector: 'east', v: 'slow' }], [19, { k: 'stream', sector: 'all', v: 'hd' }],
  [20, { k: 'lease' }], [21, { k: 'hold', on: true }], [23, { k: 'downloads', sector: 'all', v: 'open' }], [24, { k: 'hold', on: false }],
  [30, { k: 'upgrade', link: 'east' }], [42, { k: 'auto', on: true }],
];
/** play like the browser does: uneven frames, whole steps, commands between frames */
function playAt(speed: number, hours: number): Game {
  const g = newGame('week', 77); const todo = [...SCRIPT]; let acc = 0, frame = 0;
  while (g.t < hours * 3600) {
    const dt = 0.012 + ((frame++ * 37) % 11) / 1000;
    acc += (dt * B.GAME_S_PER_REAL_S * speed) / B.STEP_S;
    let n = Math.floor(acc); acc -= n;
    while (n > 0) {
      while (todo.length && g.t >= todo[0][0] * 3600) apply(g, todo.shift()![1]);
      const stop = Math.min(todo.length ? todo[0][0] * 3600 : Infinity, hours * 3600);
      const k = Math.min(n, (stop - g.t) / B.STEP_S);
      if (k <= 0) break;
      run(g, k); n -= k;
    }
  }
  return g;
}
test('1x and 8x give identical results for the same commands', () => {
  const a = playAt(1, 50), b = playAt(8, 50);
  assert.equal(a.t, b.t);
  assert.deepEqual(a, b);
  assert.notDeepEqual(newGame('week', 78).flow, newGame('week', 77).flow);
});

test('save and load: a loaded game continues exactly like the original', () => {
  const g = newGame('week', 5);
  apply(g, { k: 'spare', to: 'east' }); apply(g, { k: 'downloads', sector: 'east', v: 'hold' }); run(g, 2000);
  const copy = decode(encode(g));
  assert.deepEqual(copy, g);
  run(g, 6000); run(copy, 6000);
  assert.deepEqual(copy, g);
});
test('every log line, ticket and call has text, even on a dreadful week', () => {
  const g = newGame('week', 8);
  apply(g, { k: 'downloads', sector: 'all', v: 'hold' }); apply(g, { k: 'stream', sector: 'all', v: 'sd' });
  while (g.phase === 'run') { run(g, 360); assert.ok(g.log.every((l) => l.text && !/undefined|NaN|\{/.test(l.text))); assert.ok(g.tickets.every((x) => x.text)); assert.ok(!/undefined|\{/.test(g.dale.text)); }
});
test('bad saves are refused with a readable message', () => {
  assert.throws(() => decode('nope'), /not a Glass Lines save/);
  assert.throws(() => decode('{"game":"other"}'), /not a Glass Lines save/);
  assert.throws(() => decode(encode(newGame('week', 1)).replace('"version":3', '"version":99')), /newer version/);
  assert.throws(() => decode('{"game":"glass-lines","version":1,"state":{"t":1}}'), /damaged/);
});

// ---- the network ---------------------------------------------------------------
test('widening a link that is not the bottleneck does nothing for the headline', () => {
  const a = newGame('week', 3), b = newGame('week', 3);
  b.sectors[0].upgraded = true; // North, never the tight one
  run(a, 1440); run(b, 1440); // 20:00
  assert.equal(a.flow.bottleneck, 'east');
  assert.equal(b.flow.headline, a.flow.headline);
  const c = newGame('week', 3); c.sectors[1].upgraded = true; run(c, 1440);
  assert.ok(c.flow.headline < a.flow.headline - 10);
});
test('held downloads come back instead of vanishing', () => {
  const held = newGame('week', 9), free = newGame('week', 9);
  apply(held, { k: 'downloads', sector: 'all', v: 'hold' });
  run(held, 1800); run(free, 1800);
  const gb = held.sectors.reduce((s, x) => s + x.backlog, 0) / 8000;
  assert.ok(gb > 100, `${gb}`);
  assert.ok(held.flow.uplink.served < free.flow.uplink.served);
  apply(held, { k: 'downloads', sector: 'all', v: 'open' });
  run(held, 180); run(free, 180);
  assert.ok(held.flow.uplink.offered > free.flow.uplink.offered + 80);
});
test('holding at the commit never spends burst', () => {
  const g = newGame('patch', 2); apply(g, { k: 'hold', on: true });
  const before = burstLeftMin(g.samples, g.commit);
  run(g, 1e6);
  assert.equal(burstLeftMin(g.samples, g.commit), before);
});
test('the week closes on Sunday at midnight and the next one starts clean', () => {
  const g = newGame('week', 4); run(g, 1e6);
  assert.equal(g.t, B.CYCLE_S); assert.equal(g.phase, 'report'); assert.equal(g.samples.length, 2016);
  assert.equal(Math.round(g.cash - B.START_CASH), Math.round(g.report!.profit));
  apply(g, { k: 'commit', v: 650 }); assert.equal(g.commit, 500);
  assert.ok(apply(g, { k: 'next' })); assert.equal(g.commit, 650); assert.equal(g.samples.length, 0);
  run(g, 100); assert.equal(g.phase, 'run');
});
test('call ids are unique and promises name both outcomes', () => {
  assert.equal(new Set(CALLS.map((c) => c.id)).size, CALLS.length);
  for (const c of CALLS) for (const o of c.options) if (o.promise) assert.ok(o.promise.win > 0 && o.promise.lose < 0);
});

// ---- the county ------------------------------------------------------------------
const build = (g: Game, zone: string, tech: Tech, ring = false, loan = false) => {
  const r = bestRoute(g, zone, tech, ring); assert.ok(r, `${zone} ${tech}`);
  return apply(g, { k: 'build', ring, zone, tech, from: r.from, path: r.path, loan });
};
const days = (n: number) => (n * B.DAY_S) / B.STEP_S;

test('every zone can be reached by road from the office, and routes follow real roads', () => {
  const g = newGame('week', 1);
  for (const z of ZONES) { const r = bestRoute(g, z.id, 'buried', false, 'office')!; assert.ok(validPath(r.path, 'office', z.id), z.id); assert.ok(pathKm(r.path) > 0.5); }
});
test('a build costs what was quoted, takes the time that was quoted, and then people sign up', () => {
  const g = newGame('week', 6), r = bestRoute(g, 'riverside', 'poles')!, q = buildCost(g, 'riverside', 'poles', r.path);
  const o = outlook(g, 'riverside', 'poles', q.cost, 70), z = g.zones[zoneIndex('riverside')];
  assert.ok(build(g, 'riverside', 'poles')); assert.equal(g.cash, B.START_CASH - q.cost);
  assert.equal(build(g, 'riverside', 'cable'), false);
  run(g, days(q.days) - 6); assert.equal(z.seg, ''); run(g, 12); assert.equal(z.seg, 'riverside:poles');
  for (let i = 0; i < 3; i++) { run(g, 1e6); apply(g, { k: 'next' }); }
  assert.ok(z.subs >= o.lo * 0.8 && z.subs <= o.hi * 1.15, `${o.lo} ${z.subs} ${o.hi}`);
  assert.equal(g.sectors.reduce((a, s) => a + s.homes, 0), g.zones.reduce((a, x) => a + x.subs, 0));
});
test('a survey narrows the forecast', () => {
  const g = newGame('week', 6), w = () => { const o = outlook(g, 'westgate', 'poles', 1, 70); return (o.hi - o.lo) / (o.hi + o.lo); };
  const before = w(); apply(g, { k: 'survey', zone: 'westgate' }); run(g, 1100); assert.ok(w() < before / 2);
});
test('a cut line takes its homes down; a ring keeps them online', () => {
  const make = (ring: boolean) => {
    const g = newGame('week', 6); g.cash = 1e6; build(g, 'riverside', 'buried'); run(g, days(7));
    if (g.phase === 'report') apply(g, { k: 'next' });
    if (ring) { assert.ok(build(g, 'riverside', 'buried', true)); while (g.projects.length) { run(g, 360); if (g.phase === 'report') apply(g, { k: 'next' }); } }
    const l = g.links.find((x) => x.id === 'line:riverside')!, i = g.sectors.findIndex((s) => s.id === 'riverside:buried');
    assert.equal(l.cut, false); cutLine(g, l, 'a test'); run(g, 1);
    return { g, l, i };
  };
  const a = make(false), b = make(true);
  assert.equal(a.g.flow.loss[a.i], 1); assert.ok(a.g.flow.ms.every(Number.isFinite));
  assert.ok(b.g.flow.loss[b.i] < 0.01, `${b.g.flow.loss[b.i]}`);
  run(a.g, 6 * 360); assert.equal(a.l.cut, false); // the truck came
});
test('ring routes never share a road with the line they protect', () => {
  const g = newGame('week', 6); g.cash = 1e6; build(g, 'riverside', 'poles'); run(g, days(6));
  const own = g.links.find((x) => x.id === 'line:riverside')!, r = bestRoute(g, 'riverside', 'poles', true)!;
  const used = new Set(pathEdges(own.path).map((e) => e.key));
  assert.ok(pathEdges(r.path).every((e) => !used.has(e.key)));
  assert.equal(apply(g, { k: 'build', ring: true, zone: 'riverside', tech: 'poles', from: own.b, path: own.path, loan: false }), false);
});
test('replacing the first antennas with fiber moves their customers and the spare channel', () => {
  const g = newGame('week', 6); g.cash = 1e6; const z = g.zones[zoneIndex('north')], n = z.subs;
  build(g, 'north', 'poles'); run(g, days(6.5));
  assert.equal(z.seg, 'north:poles'); assert.ok(z.subs >= n - 8); assert.equal(g.sectors.some((s) => s.id === 'north'), false);
  assert.notEqual(g.spare.at, 'north'); run(g, 1e6); assert.ok(Number.isFinite(g.report!.profit));
});
test('loans are due every Sunday and an empty account ends the game', () => {
  const g = newGame('week', 6), q = buildCost(g, 'riverside', 'poles', bestRoute(g, 'riverside', 'poles')!.path);
  assert.ok(build(g, 'riverside', 'poles', false, true)); assert.equal(g.cash, B.START_CASH - Math.ceil(q.cost * 0.2));
  const owe = g.loans[0].principal; run(g, 1e6);
  assert.equal(g.report!.loans, g.loans[0].payment); assert.ok(g.loans[0].principal < owe);
  apply(g, { k: 'next' }); g.cash = -50000; run(g, 1e6);
  assert.equal(g.over, 'bankrupt'); assert.equal(apply(g, { k: 'next' }), false);
});
test('a grown network also plays the same at any speed and survives saving', () => {
  const make = (chunk: number) => { const g = newGame('week', 31); build(g, 'quail', 'radio'); build(g, 'college', 'poles', false, true); while (g.t < 6 * B.DAY_S) run(g, Math.min(chunk, (6 * B.DAY_S - g.t) / B.STEP_S)); return g; };
  const a = make(1), b = make(13); assert.deepEqual(a, b);
  const c = decode(encode(a)); run(a, 4000); run(c, 4000); assert.deepEqual(c, a);
});
test('a save from the first version opens, keeps its cash and plays on', () => {
  const raw = readFileSync(new URL('./fixtures/save-v1.json', import.meta.url), 'utf8'), old = JSON.parse(raw).state, g = decode(raw);
  assert.equal(g.cash, old.cash); assert.equal(g.t, old.t); assert.equal(g.sectors[1].homes, 66); assert.equal(g.sectors[1].goodwill, old.sectors[1].goodwill);
  run(g, 1e6); assert.equal(g.phase, 'report'); assert.ok(Math.abs(g.report!.income - 10800) < 500, `${g.report!.income}`);
});
