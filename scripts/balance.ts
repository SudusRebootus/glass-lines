// Headless balance run: every bot, several seeds, both modes.
import { newGame, apply } from '../src/sim/engine';
import { BOTS, playOut } from '../src/sim/bots';
import { forecastTotal, burstOutlook } from '../src/sim/traffic';
import type { Mode } from '../src/sim/types';

const g0 = newGame('week', 1);
console.log('forecast 20:00 by day', [0, 1, 2, 3, 4, 5, 6].map((d) => forecastTotal(g0, d * 86400 + 20 * 3600).toFixed(0)).join(' '));
console.log('forecast minutes over commit', burstOutlook(g0).join(' '), 'sum', burstOutlook(g0).reduce((a, b) => a + b, 0), 'budget 500');
// options: --patch or --week for one mode, --bot=name, --seeds=n, --long for eight cycles in a row
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const modes = (['patch', 'week'] as Mode[]).filter((m) => process.argv.includes(`--${m}`) || !process.argv.some((a) => a === '--patch' || a === '--week' || a === '--long'));
const seeds = Array.from({ length: Number(arg('seeds') ?? 2) }, (_, i) => i + 1);
const pad = (s: string | number, n: number) => String(s).padStart(n);
for (const mode of modes) {
  console.log(`\n${mode}\n${'bot'.padEnd(11)} seed  red  worst  rep  p95  over$  profit  equip  left  tix  stars`);
  for (const [name, bot] of Object.entries(BOTS).filter(([n]) => !arg('bot') || n === arg('bot'))) for (const seed of seeds) {
    const r = playOut(newGame(mode, seed), bot).report!;
    console.log(name.padEnd(11), pad(seed, 4), pad(r.redMin, 4), pad(r.worst.toFixed(0), 6), pad(r.goodwill.toFixed(0), 4), pad(r.p95.toFixed(0), 4), pad(r.overCost.toFixed(0), 6), pad(r.profit.toFixed(0), 7), pad(r.equipment, 6), pad(r.burstLeft, 5), pad(r.tickets, 4), ' ', r.goals.map((x) => (x.done ? '★' : '·')).join(''));
  }
}
if (process.argv.includes('--long')) {
  console.log('\n8 cycles: cash and reputation after each');
  for (const name of ['idle', 'sensible']) {
    const g = newGame('week', 5); const out: string[] = [];
    for (let i = 0; i < 8; i++) { playOut(g, BOTS[name]); out.push(`${(g.cash / 1000).toFixed(1)}k/${g.report!.goodwill.toFixed(0)}`); apply(g, { k: 'next' }); }
    console.log(name.padEnd(10), out.join('  '));
  }
}
