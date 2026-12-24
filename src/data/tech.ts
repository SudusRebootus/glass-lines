// The ways to reach a zone. Costs in dollars, times in days, capacity in Mbps.
export type Tech = 'radio' | 'dsl' | 'cable' | 'poles' | 'buried';

export interface TechDef {
  id: Tech; name: string; good: string; bad: string;
  /** fixed cost, per kilometre of route, per home passed */
  site: number; perKm: number; perHome: number;
  days: number; kmPerDay: number;
  /** access capacity, and after an upgrade */
  cap: number; capUp: number; upCost: number; upName: string;
  /** capacity of the line back towards the office */
  trunk: number;
  /** how attractive it is, 0 to 1 */
  appeal: number;
  price: number;
  /** running costs per cycle: the site, and each customer */
  rent: number; perSub: number;
  /** traffic against an average home: slow lines simply carry less */
  use: number;
  /** line cuts per kilometre per cycle */
  cuts: number;
  cutBy: string[];
}

export const TECH: Record<Tech, TechDef> = {
  radio: {
    id: 'radio', name: 'Wireless tower', good: 'Cheap, fast to build, reaches neighboring zones', bad: 'Limited capacity, blocked by hills and trees, weaker in rain',
    site: 24000, perKm: 0, perHome: 0, days: 2.5, kmPerDay: 0, cap: 330, capUp: 560, upCost: 9000, upName: 'New radio', trunk: 700, appeal: 0.55, price: 60, rent: 420, perSub: 2, use: 1, cuts: 0, cutBy: [],
  },
  dsl: {
    id: 'dsl', name: 'Leased copper', good: 'Ready tomorrow, nothing to dig', bad: 'Slow, and Vastband owns the line',
    site: 3500, perKm: 0, perHome: 0, days: 1, kmPerDay: 0, cap: 110, capUp: 170, upCost: 4000, upName: 'More pairs', trunk: 1000, appeal: 0.34, price: 45, rent: 150, perSub: 17, use: 0.55, cuts: 0, cutBy: [],
  },
  cable: {
    id: 'cable', name: 'Cable', good: 'Good speed at a moderate price', bad: 'The whole neighborhood shares it at 20:00',
    site: 7000, perKm: 1500, perHome: 42, days: 2, kmPerDay: 5, cap: 340, capUp: 700, upCost: 8000, upName: 'Split the node', trunk: 1500, appeal: 0.78, price: 65, rent: 260, perSub: 3, use: 1.05, cuts: 0.026,
    cutBy: ['a truck that was taller than its driver believed', 'a falling branch'],
  },
  poles: {
    id: 'poles', name: 'Fiber on poles', good: 'Excellent speed', bad: 'Pole permits, storms, squirrels',
    site: 9000, perKm: 2100, perHome: 68, days: 3.5, kmPerDay: 4, cap: 1200, capUp: 2500, upCost: 9000, upName: 'Faster optics', trunk: 4000, appeal: 0.96, price: 80, rent: 380, perSub: 3, use: 1.12, cuts: 0.035,
    cutBy: ['a squirrel, who has been identified', 'a tree that had been leaning since spring', 'a pickup truck and a utility pole, in that order'],
  },
  buried: {
    id: 'buried', name: 'Buried fiber', good: 'Best speed and reliability', bad: 'Expensive, slow to build, backhoes',
    site: 12000, perKm: 4600, perHome: 105, days: 4, kmPerDay: 2, cap: 2500, capUp: 5000, upCost: 12000, upName: 'Faster optics', trunk: 10000, appeal: 1.0, price: 80, rent: 240, perSub: 2, use: 1.12, cuts: 0.009,
    cutBy: ['a backhoe, eight feet from the sign that said not to'],
  },
};
export const TECHS: Tech[] = ['radio', 'dsl', 'cable', 'poles', 'buried'];
/** crossing the river or the railway needs a permit and a bore or a bridge */
export const CROSSING = { cost: 2600, days: 0.5 };
/** following a road where your own line already runs */
export const SHARED_EDGE = 0.45;

// ---- radio reach, in map units --------------------------------------------------
export const RADIO_REACH = 205;
/** how far a tower's own dish can shoot back to the network */
export const DISH_REACH = 275;
export const SIGNAL_MIN = 0.35;
export const SIGNAL_LOSS = { open: 0, built: 0.06, water: 0, woods: 0.24, hills: 0.3 };

// ---- people --------------------------------------------------------------------
export const TAKE_BASE = 0.66;
export const TAKE_VASTBAND = 0.52;
/** how each income level feels about the price of each technology */
export const TAKE_INCOME: Record<Tech, [number, number, number]> = { radio: [1.05, 1, 0.92], dsl: [1.2, 0.95, 0.7], cable: [0.98, 1, 1.02], poles: [0.8, 1, 1.14], buried: [0.8, 1, 1.14] };
export const JOIN_PER_HOUR = 0.024;          // share of the remaining interest that signs up each working hour
export const INSTALLS_PER_DAY = 16;
export const INSTALL_FEE = 49;
export const UNSURVEYED = 0.35, SURVEYED = 0.09;
export const SURVEY = { cost: 450, seconds: 3 * 3600 };

// ---- money and crews ---------------------------------------------------------------
export const CREWS = 2;
export const LOAN = { down: 0.2, cycles: 10, rate: 0.012, max: 260000 };
export const REPAIR = { fixS: 2.5 * 3600, kmh: 38, cost: 350 };
export const PORT_JOB = { cost: 14000, seconds: 12 * 3600, cap: 4000 };
export const CORE_JOB = { cost: 22000, seconds: 12 * 3600, cap: 10000 };
/** upgrades on anything built after the first tower */
export const NODE_JOB_S = 9 * 3600;
export const LEAVE_PER_HOUR = 0.006;        // share of the customers above the natural level who leave each hour
