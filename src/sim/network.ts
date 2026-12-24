// The shape of the network: which way each node reaches the office, given what is cut.
import type { Game, NetNode } from './types';

/** for each node, the link indexes from it to the office in order; null when it is cut off */
export function routes(g: Pick<Game, 'nodes' | 'links'>, without = -1): Record<string, number[] | null> {
  const out: Record<string, number[] | null> = { office: [] };
  const live = (i: number) => i !== without && !g.links[i].cut;
  // primary lines first, then whatever rings can still reach
  for (const rings of [false, true]) {
    for (let grew = true; grew;) {
      grew = false;
      g.links.forEach((l, i) => {
        if (!live(i) || (l.ring && !rings)) return;
        if (out[l.b] && !out[l.a]) { out[l.a] = [i, ...out[l.b]!]; grew = true; }
        else if (rings && out[l.a] && !out[l.b]) { out[l.b] = [i, ...out[l.a]!]; grew = true; }
      });
    }
  }
  for (const n of g.nodes) out[n.id] ??= null;
  return out;
}
/** would this node stay online if its own line were cut? */
export function onRing(g: Pick<Game, 'nodes' | 'links'>, node: NetNode | string): boolean {
  const id = typeof node === 'string' ? node : node.id;
  const path = routes({ nodes: g.nodes, links: g.links.map((l) => ({ ...l, cut: false })) })[id];
  if (!path || !path.length) return id === 'office';
  return path.every((i) => routes({ nodes: g.nodes, links: g.links.map((l) => ({ ...l, cut: false })) }, i)[id] !== null);
}
