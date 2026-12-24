// Headless balance run: every bot, several seeds, both modes.
import { newGame, apply } from '../src/sim/engine';
import { BOTS, closeWeek, offers, playOut } from '../src/sim/bots';
import { forecastTotal, burstOutlook } from '../src/sim/traffic';
import type { Mode } from '../src/sim/types';

const g0 = newGame('week', 1);
console.log('forecast 20:00 by day', [0, 1, 2, 3, 4, 5, 6].map((d) => forecastTotal(g0, d * 86400 + 20 * 3600).toFixed(0)).join(' '));
console.log('forecast minutes over commit', burstOutlook(g0).join(' '), 'sum', burstOutlook(g0).reduce((a, b) => a + b, 0), 'budget 500');
// options: --patch or --week for one mode, --bot=name, --seeds=n, --long for eight cycles in a row
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const modes = (['patch', 'week'] as Mode[]).filter((m) => process.argv.includes(`--${m}`) || !process.argv.some((a) => a === '--patch' || a === '--week' || a === '--long' || a === '--offers'));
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
  console.log('\n8 cycles: cash, owed, subscribers, coverage, reputation, minutes in the red');
  const seed = Number(arg('seed') ?? 5);
  for (const name of arg('bot')?.split(',') ?? ['idle', 'sensible', 'builder', 'wide', 'fiber', 'overbuilder']) {
    const g = newGame('week', seed); const out: string[] = [];
    for (let i = 0; i < 8; i++) {
      if (g.over as string) break;
      playOut(g, BOTS[name]); const r = g.report!;
      out.push(`   ${i + 1}: cash ${pad((g.cash / 1000).toFixed(0), 4)}k  owed ${pad((r.owed / 1000).toFixed(0), 4)}k  profit ${pad(r.profit.toFixed(0), 7)}  over ${pad(r.overCost.toFixed(0), 6)}  subs ${pad(r.subs, 5)} +${r.joined}-${r.left}  cover ${pad((r.coverage * 100).toFixed(0), 3)}%  rep ${pad(r.goodwill.toFixed(0), 3)}  red ${pad(r.redMin, 4)}  cuts ${r.cuts}${r.bankrupt ? '  BANKRUPT' : ''}`);
      if (name !== 'idle') closeWeek(g); apply(g, { k: 'next' });
    }
    console.log(name + '\n' + out.join('\n'));
  }
}
if (process.argv.includes('--offers')) {
  console.log('\nbuilds on offer at the start');
  const g = newGame('week', 5);
  for (const o of offers(g)) console.log(o.zone.padEnd(10), o.tech.padEnd(7), pad(o.cost, 7), pad(o.profit.toFixed(0), 6), pad(o.payback.toFixed(1), 6), o.path.join('>'));
}
