import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOTS, playOut } from '../src/sim/bots';
import { newGame } from '../src/sim/engine';

const stars = (mode: 'patch' | 'week', bot: string, seed: number) => playOut(newGame(mode, seed), BOTS[bot]).report!.goals.filter((g) => g.done).length;

test('Patch Day: doing nothing fails, attention pays, set-and-forget lands in between', () => {
  for (const seed of [11, 12, 13]) {
    const idle = stars('patch', 'idle', seed), forget = stars('patch', 'setAndForget', seed), good = stars('patch', 'sensible', seed);
    assert.equal(idle, 0); assert.ok(forget < 3 && forget > 0, `forget ${forget}`); assert.equal(good, 3);
  }
});
test('the week: idle play goes over budget and is unhappy, Dale is safe but beatable', () => {
  assert.equal(stars('week', 'idle', 21), 0);
  assert.ok(stars('week', 'dale', 21) < 3);
  assert.equal(stars('week', 'sensible', 21), 3);
});
