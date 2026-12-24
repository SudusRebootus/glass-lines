// Millbrook County, drawn by hand on a 1000 x 700 sheet. One unit is 40 metres.
import type { TrafficClass } from './balance';

export const MAP_W = 1000, MAP_H = 700, KM_PER_UNIT = 0.04;

export type Terrain = 'open' | 'built' | 'woods' | 'hills' | 'water';
export type ZoneKind = 'town' | 'suburb' | 'trailer' | 'college' | 'hospital' | 'mill' | 'lake' | 'farm' | 'new' | 'village';

export interface Anchor { name: string; fee: number; mbps: number; ring: boolean; wants: string }
export interface ZoneDef {
  id: string; name: string; what: string; kind: ZoneKind; x: number; y: number;
  households: number; income: 1 | 2 | 3; terrain: Terrain;
  /** Vastband's share of homes that could switch, 0 to 1 */
  vastband: number;
  /** a business that signs a contract once it gets what it wants */
  anchor?: Anchor;
  /** homes added every week while the builders are at it */
  growing?: number;
}

export const ZONES: ZoneDef[] = [
  { id: 'south', name: 'Downtown', what: 'Shops, flats and the courthouse', kind: 'town', x: 462, y: 356, households: 380, income: 2, terrain: 'built', vastband: 0.9 },
  { id: 'north', name: 'Orchard Hill', what: 'Older suburb with older trees', kind: 'suburb', x: 412, y: 242, households: 260, income: 3, terrain: 'hills', vastband: 0.75 },
  { id: 'east', name: 'Fairlane Park', what: 'Trailer park, many consoles', kind: 'trailer', x: 628, y: 322, households: 240, income: 1, terrain: 'open', vastband: 0.5 },
  { id: 'westgate', name: 'Westgate', what: 'Older suburb, wide lawns', kind: 'suburb', x: 322, y: 338, households: 300, income: 2, terrain: 'built', vastband: 0.8 },
  { id: 'college', name: 'Harlan College', what: 'Dorms and one very old library', kind: 'college', x: 582, y: 214, households: 180, income: 1, terrain: 'built', vastband: 0.6, anchor: { name: 'Harlan College', fee: 1300, mbps: 70, ring: false, wants: 'fiber' } },
  { id: 'hospital', name: 'Mercy Hospital', what: 'Hospital and nurses\' housing', kind: 'hospital', x: 366, y: 438, households: 95, income: 3, terrain: 'built', vastband: 0.7, anchor: { name: 'Mercy Hospital', fee: 1700, mbps: 45, ring: true, wants: 'fiber on a ring' } },
  { id: 'mill', name: 'Millbrook Steel', what: 'Steel mill and mill row', kind: 'mill', x: 640, y: 446, households: 75, income: 1, terrain: 'built', vastband: 0.4, anchor: { name: 'Millbrook Steel', fee: 1100, mbps: 35, ring: false, wants: 'fiber' } },
  { id: 'riverside', name: 'Riverside', what: 'Terraces along the water', kind: 'suburb', x: 498, y: 478, households: 220, income: 2, terrain: 'built', vastband: 0.7 },
  { id: 'depot', name: 'Depot Street', what: 'Warehouses turning into flats', kind: 'town', x: 410, y: 536, households: 150, income: 2, terrain: 'built', vastband: 0.55 },
  { id: 'quail', name: 'Quail Run', what: 'New subdivision, still being built', kind: 'new', x: 748, y: 238, households: 70, income: 3, terrain: 'open', vastband: 0.15, growing: 12 },
  { id: 'lake', name: 'Lake Addie', what: 'Summer cabins, busy on weekends', kind: 'lake', x: 866, y: 176, households: 165, income: 3, terrain: 'water', vastband: 0.1 },
  { id: 'tansy', name: 'Tansy Flats', what: 'Farmland, flat as advertised', kind: 'farm', x: 720, y: 104, households: 60, income: 2, terrain: 'open', vastband: 0.2 },
  { id: 'harrow', name: 'Harrow', what: 'Village with a green', kind: 'village', x: 562, y: 88, households: 105, income: 2, terrain: 'open', vastband: 0.4 },
  { id: 'fork', name: 'North Fork', what: 'Mill village on the upper river', kind: 'village', x: 372, y: 92, households: 90, income: 2, terrain: 'woods', vastband: 0.35 },
  { id: 'spring', name: 'Cold Spring', what: 'Houses you cannot see from the road', kind: 'village', x: 226, y: 190, households: 80, income: 2, terrain: 'woods', vastband: 0.25 },
  { id: 'pine', name: 'Pine Ridge', what: 'Hill farms and a fire lookout', kind: 'farm', x: 96, y: 118, households: 60, income: 1, terrain: 'hills', vastband: 0.05 },
  { id: 'eckhart', name: 'Eckhart Farms', what: 'Corn, soy and a disputed fence', kind: 'farm', x: 110, y: 338, households: 55, income: 2, terrain: 'open', vastband: 0.2 },
  { id: 'bramble', name: 'Bramble', what: 'Crossroads village', kind: 'village', x: 208, y: 492, households: 95, income: 1, terrain: 'open', vastband: 0.3 },
  { id: 'kettle', name: 'Kettle Hollow', what: 'Steep lanes, steep opinions', kind: 'village', x: 268, y: 626, households: 85, income: 1, terrain: 'hills', vastband: 0.1 },
  { id: 'longacre', name: 'Long Acre', what: 'Dairy farms', kind: 'farm', x: 478, y: 634, households: 60, income: 2, terrain: 'open', vastband: 0.15 },
  { id: 'ferris', name: 'Ferris Junction', what: 'Rail town with a good diner', kind: 'village', x: 694, y: 584, households: 135, income: 2, terrain: 'open', vastband: 0.4 },
  { id: 'shale', name: 'Shale Creek', what: 'Quarry workers and commuters', kind: 'village', x: 798, y: 440, households: 115, income: 2, terrain: 'hills', vastband: 0.3 },
  { id: 'dunmore', name: 'Dunmore', what: 'Big fields, big sheds', kind: 'farm', x: 902, y: 330, households: 65, income: 2, terrain: 'open', vastband: 0.15 },
  { id: 'line', name: 'County Line', what: 'The last house is technically elsewhere', kind: 'farm', x: 890, y: 594, households: 50, income: 1, terrain: 'woods', vastband: 0.05 },
];

/** how each kind of place uses the network, against an average home */
export const MIX: Record<ZoneKind, Record<TrafficClass, number>> = {
  town: { streaming: 0.95, gaming: 0.8, downloads: 0.9, work: 2.2, other: 1.2 },
  suburb: { streaming: 1.0, gaming: 0.5, downloads: 0.6, work: 1.0, other: 1.0 },
  trailer: { streaming: 1.02, gaming: 1.7, downloads: 1.5, work: 0.6, other: 1.1 },
  college: { streaming: 1.0, gaming: 2.0, downloads: 1.6, work: 1.4, other: 1.3 },
  hospital: { streaming: 0.9, gaming: 0.5, downloads: 0.8, work: 2.0, other: 1.0 },
  mill: { streaming: 1.0, gaming: 1.0, downloads: 1.0, work: 0.7, other: 1.0 },
  lake: { streaming: 0.75, gaming: 0.4, downloads: 0.5, work: 0.6, other: 0.8 },
  farm: { streaming: 0.9, gaming: 0.6, downloads: 0.8, work: 1.1, other: 1.0 },
  new: { streaming: 1.1, gaming: 1.2, downloads: 1.2, work: 1.6, other: 1.1 },
  village: { streaming: 1.0, gaming: 0.8, downloads: 0.9, work: 0.9, other: 1.0 },
};

/** places on the road network that are not the middle of a zone */
export const JUNCTIONS: Record<string, [number, number]> = {
  office: [486, 392], tower: [532, 292],
  xeast: [762, 332], xlake: [806, 214], xnorth: [474, 156], xwest: [214, 340], xsouth: [578, 560], xhill: [152, 226], xshore: [830, 92],
};

/** roads; 'h' is the county highway */
export const ROADS: [string, string, ('h' | 'r')?][] = [
  ['office', 'south'], ['south', 'westgate', 'h'], ['westgate', 'xwest', 'h'], ['xwest', 'eckhart', 'h'], ['south', 'tower', 'h'], ['tower', 'east', 'h'], ['east', 'xeast', 'h'], ['xeast', 'dunmore', 'h'],
  ['xeast', 'quail'], ['quail', 'xlake'], ['xlake', 'lake'], ['quail', 'tansy'], ['tansy', 'xshore'], ['xshore', 'lake'], ['lake', 'dunmore'],
  ['south', 'north'], ['north', 'westgate'], ['north', 'xnorth'], ['xnorth', 'fork'], ['xnorth', 'college'], ['xnorth', 'harrow'], ['college', 'harrow'], ['harrow', 'tansy'], ['tower', 'college'], ['college', 'quail'], ['fork', 'harrow'],
  ['fork', 'spring'], ['spring', 'xhill'], ['xhill', 'pine'], ['xhill', 'eckhart'], ['spring', 'xwest'], ['spring', 'north'],
  ['office', 'riverside'], ['office', 'hospital'], ['hospital', 'westgate'], ['hospital', 'depot'], ['riverside', 'depot'], ['riverside', 'mill'], ['mill', 'east'], ['mill', 'shale'], ['shale', 'xeast'], ['shale', 'dunmore'],
  ['mill', 'ferris'], ['ferris', 'line', 'h'], ['shale', 'line'], ['ferris', 'xsouth', 'h'], ['xsouth', 'riverside'], ['xsouth', 'longacre', 'h'], ['longacre', 'depot'], ['longacre', 'kettle', 'h'], ['kettle', 'depot'], ['kettle', 'bramble', 'h'],
  ['bramble', 'hospital'], ['bramble', 'xwest'], ['bramble', 'eckhart'], ['shale', 'ferris'],
];

export const RIVER: [number, number][] = [[446, -10], [440, 50], [462, 112], [508, 176], [498, 244], [506, 300], [540, 350], [560, 408], [556, 470], [584, 520], [622, 560], [612, 630], [640, 710]];
export const RAIL: [number, number][] = [[-10, 418], [150, 416], [290, 398], [400, 398], [452, 428], [540, 436], [600, 500], [690, 530], [820, 520], [1010, 486]];
export const LAKE: [number, number][] = [[884, 72], [938, 60], [972, 96], [962, 150], [934, 196], [904, 154], [878, 122]];
/** hilltops, as [x, y, radius, rings] */
export const HILLS: [number, number, number, number][] = [[62, 92, 86, 4], [410, 212, 50, 3], [838, 400, 72, 4], [246, 672, 82, 4], [150, 170, 46, 2], [330, 640, 40, 2]];
export const WOODS: [number, number, number][] = [[262, 118, 66], [190, 250, 44], [330, 58, 46], [420, 58, 24], [908, 648, 62], [822, 640, 40], [54, 232, 44], [170, 600, 52], [952, 250, 40], [340, 170, 34], [40, 560, 48], [748, 670, 34]];
