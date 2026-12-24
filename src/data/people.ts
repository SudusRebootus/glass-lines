// Who the customers are, what they buy, and what can be done about them.
import type { TrafficClass } from './balance';
import type { ZoneKind } from './county';

export interface HouseKind {
  id: string; name: string;
  /** traffic against an average home, by class */
  mul: Record<TrafficClass, number>;
  /** how low their mood can fall before they complain; lower is more patient */
  patience: number;
  /** chance of extra heavy traffic: [share, least, most] in Mbps, overnight and all evening */
  night?: [number, number, number]; evening?: [number, number, number];
}
export const KINDS: HouseKind[] = [
  { id: 'couple', name: 'Couple', mul: { streaming: 0.9, gaming: 0.4, downloads: 0.6, work: 1.0, other: 0.8 }, patience: 28 },
  { id: 'family', name: 'Family', mul: { streaming: 1.6, gaming: 1.2, downloads: 1.1, work: 1.0, other: 1.5 }, patience: 32, evening: [0.015, 7, 13] },
  { id: 'retired', name: 'Retired', mul: { streaming: 0.8, gaming: 0.1, downloads: 0.3, work: 0.2, other: 0.7 }, patience: 20, night: [0.02, 6, 14] },
  { id: 'gamer', name: 'Gaming household', mul: { streaming: 0.9, gaming: 3.6, downloads: 2.4, work: 0.5, other: 1.0 }, patience: 38, evening: [0.05, 8, 16] },
  { id: 'single', name: 'Lives alone', mul: { streaming: 0.7, gaming: 0.7, downloads: 0.8, work: 0.8, other: 0.6 }, patience: 29, night: [0.02, 6, 12] },
  { id: 'office', name: 'Works from home', mul: { streaming: 0.9, gaming: 0.3, downloads: 1.0, work: 4.0, other: 1.3 }, patience: 36, night: [0.07, 7, 16] },
  { id: 'students', name: 'Shared student house', mul: { streaming: 1.5, gaming: 2.4, downloads: 2.0, work: 1.4, other: 1.6 }, patience: 26, evening: [0.06, 7, 15], night: [0.05, 8, 18] },
  { id: 'collector', name: 'Digital collector', mul: { streaming: 1.0, gaming: 0.4, downloads: 1.4, work: 0.8, other: 1.0 }, patience: 30, night: [0.75, 9, 24], evening: [0.25, 8, 18] },
];
/** odds of each household, in the order above */
export const TOWNSFOLK: Record<ZoneKind, number[]> = {
  town: [22, 10, 10, 10, 24, 16, 5, 3], suburb: [20, 34, 22, 6, 6, 10, 0, 2], trailer: [16, 24, 12, 24, 18, 2, 1, 3], college: [6, 4, 2, 14, 18, 6, 47, 3],
  hospital: [26, 26, 10, 6, 20, 10, 0, 2], mill: [18, 32, 14, 16, 16, 2, 0, 2], lake: [30, 20, 34, 2, 6, 6, 0, 2], farm: [24, 34, 26, 4, 6, 4, 0, 2],
  new: [20, 40, 2, 10, 8, 18, 0, 2], village: [22, 28, 24, 8, 10, 6, 0, 2],
};

export const FIRST = ['Ada', 'Bruno', 'Cleo', 'Desmond', 'Edith', 'Franklin', 'Greta', 'Hollis', 'Imogen', 'Jonah', 'Kaya', 'Leopold', 'Marguerite', 'Ned', 'Opal', 'Percy', 'Quentin', 'Rosalind', 'Silas', 'Thelma', 'Ulric', 'Vera', 'Winston', 'Yolanda', 'Zeke', 'Beatrix', 'Curtis', 'Dolores', 'Emmett', 'Flora', 'Gus', 'Hattie', 'Ivo', 'June', 'Lorna', 'Milo', 'Nadia', 'Otis', 'Petra', 'Ruben'];
export const LAST = ['Abbott', 'Birch', 'Calloway', 'Dunn', 'Eckhart', 'Farrow', 'Gable', 'Hobbs', 'Ingram', 'Jessup', 'Kettle', 'Lund', 'Marsh', 'Nettles', 'Oakes', 'Pike', 'Quill', 'Rusk', 'Sorrel', 'Tibbs', 'Underhill', 'Vance', 'Wick', 'Yarrow', 'Ambler', 'Bristow', 'Crane', 'Dobbs', 'Ellery', 'Finch', 'Grubb', 'Harker', 'Ives', 'Joyner', 'Keel', 'Loomis', 'Mott', 'Norwood', 'Odell', 'Plunkett', 'Rudge', 'Slocum', 'Thorne', 'Upton', 'Vickers', 'Wexler'];

/** people the town knows; they are there from the first evening */
export interface Regular { name: string; zone: string; kind: string; night?: number; evening?: number; patience: number; note: string }
export const REGULARS: Regular[] = [
  { name: 'Mrs. Pruitt', zone: 'north', kind: 'retired', night: 70, patience: 10, note: '81. Records every episode of a program from four countries, overnight, in high definition.' },
  { name: 'Moreno household', zone: 'east', kind: 'gamer', evening: 5, patience: 24, note: 'Kit, 15, files bug reports with graphs. The graphs are correct.' },
  { name: 'Gerald Stoat', zone: 'north', kind: 'single', patience: 46, note: 'Takes outages personally. Keeps a log.' },
  { name: 'Daily Grind café', zone: 'south', kind: 'office', evening: 4, patience: 34, note: 'Nell runs the counter. The Wi-Fi password is on the wall, and through the window.' },
  { name: 'Teddy Lund', zone: 'east', kind: 'gamer', evening: 13, patience: 30, note: 'Leaves everything downloading from the moment he gets home.' },
  { name: 'Wendell Crane', zone: 'south', kind: 'collector', evening: 11, patience: 33, note: 'Keeps a copy of the internet, in case.' },
];

// ---- plans ------------------------------------------------------------------------
export type Line = 'copper' | 'shared' | 'fiber';
export const LINES: { id: Line; name: string; max: number }[] = [
  { id: 'copper', name: 'Leased copper', max: 20 }, { id: 'shared', name: 'Wireless and cable', max: 300 }, { id: 'fiber', name: 'Fiber', max: 1000 },
];
export type AtCap = 'nothing' | 'warn' | 'slow' | 'fee' | 'offer';
export interface Plan {
  id: number; name: string; price: number; speed: number;
  /** monthly allowance in GB, 0 for none */
  cap: number; at: AtCap;
  /** which lines it is sold on; empty means it is no longer sold */
  on: Line[];
}
export const FIRST_PLANS: Plan[] = [
  { id: 1, name: 'Home', price: 60, speed: 100, cap: 0, at: 'nothing', on: ['shared'] },
  { id: 2, name: 'Copper', price: 45, speed: 20, cap: 0, at: 'nothing', on: ['copper'] },
  { id: 3, name: 'Fiber', price: 80, speed: 500, cap: 0, at: 'nothing', on: ['fiber'] },
];
export const MAX_PLANS = 6;
export const PRICE = { min: 20, max: 160, step: 5 };
export const SPEEDS = [20, 50, 100, 300, 500, 1000];
export const CAPS = [0, 500, 1000, 2000, 4000];
export const AT_CAP: Record<AtCap, { label: string; what: string }> = {
  nothing: { label: 'Nothing', what: 'The cap is only a number on the bill.' },
  warn: { label: 'Warn', what: 'A message goes out. Some people cut back a little.' },
  slow: { label: 'Slow', what: 'Slowed all day until the week ends. Saves traffic, and they will tell people.' },
  fee: { label: 'Charge', what: '$10 for each extra 100 GB. Good money, bad feeling.' },
  offer: { label: 'Offer', what: 'Offers the next plan up. Some take it, and nobody minds being asked.' },
};
/** faster plans carry a little more traffic at the peak, slower ones less */
export const SPEED_USE: Record<number, number> = { 20: 0.55, 50: 0.86, 100: 1, 300: 1.06, 500: 1.12, 1000: 1.17 };
export const SPEED_PULL = 0.13;                    // interest grows with (speed / usual speed) to this power
export const PRICE_PULL = [1.5, 1.05, 0.7];        // how sharply each income level reacts to price
export const PRICE_MOOD = [130, 95, 65];           // mood lost if the price were double the usual one
export const CAP_FEAR: Record<AtCap, number> = { nothing: 0, warn: 0.25, slow: 0.9, fee: 1, offer: 0.35 };
export const VARIETY = 0.06;                       // a second sensible choice on the menu
export const OVERAGE = 10;                         // dollars per 100 GB, as shown

// ---- usage ------------------------------------------------------------------------
/** one billing week is shown as a month */
export const MONTH = 4.345;
export const HEAVY_GB = 1500;
export const PEAK_LIMIT = 0.35, DAY_LIMIT = 0.3;   // what is left of a limited customer's traffic
/** share of the overnight peak, hour by hour from 00:00 */
export const NIGHT_CURVE = [.45, .85, 1, 1, 1, .9, .5, .12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, .05, .2];

// ---- moods and leaving ---------------------------------------------------------------
export const MOOD_PULL = 0.35;                     // share of the way to where it is heading, per day
export const MOOD_PEAK = 10, MOOD_DAY = 28, MOOD_CAPPED = 24;
export const SOUR = 0.6;                           // how much of the average customer's grievance reaches your reputation
export const LEAVE_NOTICE_S = 86400;
export const SAVE_CREDIT = 40;
export const TICKET_CREDIT = 10;
export const WORD_REVIEW = 12, WORD_GOOD = 14, WORD_KEEP = 0.86;   // reputation from one review in a town of one customer, and how much of it survives a day
export const REFER = 0.012;                        // chance a day that a happy customer brings a neighbor

export type Act = 'leave' | 'notice' | 'peak' | 'day' | 'fee' | 'offer' | 'end' | 'free' | 'sorry' | 'credit' | 'keep';
export const ACTS: Record<'notice' | 'peak' | 'day' | 'fee' | 'offer' | 'end', { label: string; what: string }> = {
  notice: { label: 'Friendly notice', what: 'Ask them to move big jobs to the night. Free, and it works on some people.' },
  peak: { label: 'Slow at peak', what: 'Slowed from 18:00 to 23:00 only.' },
  day: { label: 'Slow all day', what: 'Slowed around the clock. They will notice.' },
  fee: { label: 'Charge for excess', what: '$10 for each 100 GB over the cap. Without a cap in their plan, they never agreed to it.' },
  offer: { label: 'Offer an upgrade', what: 'The next plan up. They can say no.' },
  end: { label: 'End service', what: 'Gone today. People talk.' },
};
export type RuleWhen = 'any' | 'evening' | 'busy';
export interface Rule { id: number; over: number; when: RuleWhen; act: keyof typeof ACTS }
export const RULE_OVER = [1000, 1500, 2500, 4000];
export const RULE_WHEN: Record<RuleWhen, string> = { any: 'at any hour', evening: 'mostly in the evening', busy: 'in the evening, where it is crowded' };
export const MAX_RULES = 4;
/** Mbps at 20:00, above an ordinary home, that counts as an evening habit */
export const EVENING_MBPS = 6;

// ---- what people say -------------------------------------------------------------------
export const REVIEWS_BAD: Record<string, string[]> = {
  service: ['Evenings only work if you go to bed.', 'Bought it for the family. Now we talk.', 'It is fast at four in the morning. I know, because I was still waiting.', 'Two stars less than my old modem, which was on fire.', 'The support line is very polite about it.'],
  price: ['For this money I expected it to come with a person.', 'The bill arrives faster than anything else they deliver.', 'They put the price up and the quality stayed where it was, out of loyalty.'],
  limit: ['They slowed me down for using the thing I pay for.', 'I was told I use too much internet. I was not told how much there is.', 'Unlimited, they said. Then we discussed the word.'],
};
export const REVIEWS_GOOD = ['It works. I have nothing to say. That is the review.', 'My son has stopped shouting at the wall.', 'Called them once. A person answered. I hung up out of surprise.', 'The film finished before we did.', 'I recommended it to my neighbor and we are still speaking.'];
export const REVIEWS_ENDED = ['Cut off with no more than a letter. The letter arrived by post, because of course it did.', 'Nine years a customer, one spreadsheet later I am not.', 'They ended my service. My usage was, I am told, "remarkable".'];
export const NOTICE_YES = ['moved the big downloads to the small hours', 'had no idea, and was rather pleased to be noticed', 'found the setting, eventually, with help'];
export const NOTICE_NO = ['read it and did nothing', 'replied "noted", and it was not', 'asked whether this was a survey'];
