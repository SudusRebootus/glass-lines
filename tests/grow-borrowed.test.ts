import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOTS, campaign } from '../src/sim/bots';
import { newGame } from '../src/sim/engine';

const eight = (bot: string, seed: number) => campaign(newGame('week', seed), BOTS[bot], 8);
test('borrowing for everything goes bankrupt within eight weeks', () => { for (const seed of [5, 6, 7]) assert.equal(eight('overbuilder', seed).over, 'bankrupt'); });
