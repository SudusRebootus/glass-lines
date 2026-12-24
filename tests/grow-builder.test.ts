import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOTS, campaign } from '../src/sim/bots';
import { newGame } from '../src/sim/engine';

const eight = (bot: string, seed: number) => campaign(newGame('week', seed), BOTS[bot], 8);
test('builder: growing from savings survives eight weeks and ends up earning well', () => {
  const g = eight('builder', 5);
  assert.equal(g.over, ''); assert.equal(g.cycle, 8); assert.ok(g.report!.profit > 8000, `${g.report!.profit}`); assert.ok(g.report!.subs > 300);
});
