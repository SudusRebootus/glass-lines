// Abuse cases: who writes to you, about what, and what the evidence sounds like.
// Every company, title and person here is made up. Addresses use the block reserved for documentation.

export type CaseKind = 'piracy' | 'infected' | 'resell' | 'business' | 'scan';
export type Truth = 'guilty' | 'cafe' | 'guest' | 'hacked' | 'legal' | 'fake' | 'fine';
export type Card = 'log' | 'sender' | 'traffic' | 'history' | 'reply' | 'inspect';
export type Decision = 'dismiss' | 'dispute' | 'forward' | 'warn' | 'cleanup' | 'suspend' | 'end';
export type Weight = 'weak' | 'fair' | 'strong';

export const OUR_NET = '203.0.113.', OTHER_NET = '198.51.100.';
/** hours to add to Millbrook time */
export const ZONES_T: { id: string; label: string; add: number }[] = [
  { id: 'local', label: 'Millbrook time', add: 0 }, { id: 'utc', label: 'UTC', add: 6 }, { id: 'utc', label: 'UTC', add: 6 },
  { id: 'east', label: 'UTC−4', add: 2 }, { id: 'west', label: 'UTC−8', add: -2 }, { id: 'euro', label: 'UTC+1', add: 7 },
];
export const LOCAL_LABEL = 'Millbrook time (UTC−6)';

export const KIND: Record<CaseKind, { name: string; what: string; cards: Card[]; odds: number }> = {
  piracy: { name: 'Copyright notice', what: 'Somebody says a film, game or album was shared from one of your addresses.', cards: ['sender', 'traffic', 'history', 'reply', 'inspect'], odds: 50 },
  infected: { name: 'Spam report', what: 'Another network says one of your addresses is sending junk mail.', cards: ['sender', 'traffic', 'history', 'reply', 'inspect'], odds: 18 },
  scan: { name: 'Attack report', what: 'Another network says one of your addresses is trying its doors.', cards: ['sender', 'traffic', 'history', 'reply', 'inspect'], odds: 14 },
  resell: { name: 'Possible reselling', what: 'One home, with the traffic of several.', cards: ['traffic', 'history', 'reply', 'inspect'], odds: 9 },
  business: { name: 'Business on a home plan', what: 'A home that keeps shop hours.', cards: ['traffic', 'history', 'reply', 'inspect'], odds: 9 },
};
/** how often each truth is behind each kind of case */
export const TRUTHS: Record<CaseKind, [Truth, number][]> = {
  piracy: [['guilty', 46], ['cafe', 7], ['guest', 10], ['hacked', 9], ['legal', 10], ['fake', 18]],
  infected: [['hacked', 62], ['guilty', 14], ['fine', 16], ['fake', 8]],
  scan: [['hacked', 40], ['guilty', 28], ['fine', 22], ['fake', 10]],
  resell: [['guilty', 58], ['fine', 42]],
  business: [['guilty', 55], ['fine', 45]],
};

export const CARDS: Record<Exclude<Card, 'log'>, { name: string; hours: number; cost: number; person: boolean; what: string }> = {
  sender: { name: 'Check the sender', hours: 1, cost: 0, person: false, what: 'Who they are, and how their other notices held up.' },
  traffic: { name: 'Traffic pattern', hours: 2, cost: 0, person: true, what: 'How much this customer sent and received around that time. Amounts only, not contents.' },
  history: { name: 'Prior history', hours: 0, cost: 0, person: true, what: 'What is already on file.' },
  reply: { name: 'Ask the customer', hours: 7, cost: 0, person: true, what: 'They will know you are asking. People do not always tell the truth.' },
  inspect: { name: 'Deep inspection', hours: 1, cost: 40, person: true, what: 'Look inside their traffic. Accurate, and exactly as intrusive as it sounds.' },
};
export const WEIGHT: Record<Weight, string> = { weak: 'Weak', fair: 'Fair', strong: 'Strong' };

export const DECIDE: Record<Decision, { label: string; what: string; person: boolean }> = {
  dismiss: { label: 'Dismiss', what: 'File it and do nothing.', person: false },
  dispute: { label: 'Dispute', what: 'Write back to the sender and say why it does not hold.', person: false },
  forward: { label: 'Forward it', what: 'Pass it on to the customer, without blame.', person: true },
  warn: { label: 'Warn', what: 'A formal warning. It goes on their file.', person: true },
  cleanup: { label: 'Require cleanup', what: 'They must fix their equipment, with your help.', person: true },
  suspend: { label: 'Suspend', what: 'Offline for three days.', person: true },
  end: { label: 'End service', what: 'For good.', person: true },
};

// ---- numbers ----------------------------------------------------------------------------
export const CASES_WEEK = 3.2, CASES_PER_SUB = 1 / 160, CASES_MAX = 9;   // new cases a week: base, per customer, most
export const FIRST_CASE_S = 2.6 * 86400;                                 // nothing before the first Wednesday afternoon
export const CASE_DAYS = 4;                                              // days before a case counts as ignored
export const RESULT_H: [number, number] = [8, 70];
export const SUSPEND_S = 3 * 86400;
export const LOGGING = { cost: 2400, week: 120 };
export const INSPECT = { cost: 3500, week: 200, leakDay: 0.022, breachDay: 0.005 };
export const LEGAL_DECAY = 0.9;                                          // points a day
export const LEGAL_LETTER = 35, LEGAL_FINE = 60, LEGAL_SUIT = 100;
export const FINE = 4500, FINE_RELIEF = 14, SUIT = 42000, SUIT_RELIEF = 45;
export const PAPER_ODDS = 0.45;
export const NOTICE_GOALS = { cases: 20, days: 2.42, right: 14, legal: 40, goodwill: 60, start: 48 };

// ---- piracy ---------------------------------------------------------------------------------
/** [title, kind, size in GB] */
export const TITLES: [string, string, number][] = [
  ['Eleven Quiet Dentists', 'film', 9.4], ['Harbor of Knives', 'film', 12.1], ['Moss', 'film', 6.8], ['Sergeant Pancake 3', 'film', 7.7], ['The Understudy\'s Understudy', 'film', 5.9],
  ['The Lighthouse Accountant, season 2', 'series', 21.6], ['Midwife to the Stars', 'series', 18.3], ['Gravel', 'series', 14.9], ['Hollow Kingdoms 3', 'game', 64], ['Tractor Tycoon Deluxe', 'game', 22.4], ['Submarine Vet', 'game', 11.5],
  ['Songs for an Empty Fridge', 'album', 0.4], ['Live at the Bus Depot', 'album', 0.6], ['The Duke Regrets', 'film', 8.2], ['A Goose in Winter', 'film', 10.3],
];
/** free software that shares a name with something that is not free */
export const LEGAL_TITLES: [string, string, number, string, number][] = [
  ['Otter', 'film', 11.2, 'Otter OS 14 installer', 3.9], ['Penguin Harbor', 'film', 8.8, 'Penguin Harbor desktop, free edition', 2.7], ['Blender Boy', 'series', 16.5, 'a free drawing program', 0.8], ['Red Hatchet', 'film', 9.1, 'Hatchet Linux, server image', 5.2],
];
export const RIGHTS: [string, string][] = [
  ['Corrigan & Vole, for Lantern Pictures', 'notices@corriganvole.example'], ['Brightmoor Rights Office', 'claims@brightmoor.example'], ['Pellworth Media Protection', 'desk4@pellworth.example'],
  ['Dunmore Games, legal desk', 'legal@dunmoregames.example'], ['Halcyon Records Trust', 'rights@halcyontrust.example'],
];
export const FAKES: [string, string][] = [
  ['Global Copyright Taskforce Online', 'taskforce.official@freemail.example'], ['World Media Police Dept.', 'urgent-notice@freemail.example'], ['AutoClaim (automated)', 'no-reply@autoclaim.example'], ['Intellectual Asset Recovery', 'pay-now@assetrecover.example'],
];
export const NETS: [string, string][] = [
  ['Harbor Hosting, abuse desk', 'abuse@harborhost.example'], ['Tri-County Bank, network security', 'netsec@tricountybank.example'], ['Eastlake University IT', 'security@eastlake.example'], ['PostRoute Mail', 'postmaster@postroute.example'], ['Marlow Clinics IT', 'alerts@marlowclinics.example'],
];
export const DEMANDS = ['Settle this matter today for $350, payable by gift card.', 'Failure to respond within 60 minutes will result in deletion of your internet.', 'Our system has detected your guilt automatically. Please do not reply, nobody reads this.'];

// ---- what each piece of evidence says ----------------------------------------------------------
/** {n} first name, {t} title, {gb} amount */
export const REPLIES: Record<Truth | 'wrong', { w: Weight; text: string[] }> = {
  guilty: { w: 'weak', text: ['"It was not me. Also, how would you even know? Also, it was my brother."', '"I thought it was free. It was on the internet."', '"I have no idea what that is and I did not finish it anyway."', '"My lawyer says to say nothing, so: nothing. He is also my cousin."', '"I would like to know who told you, and whether they enjoyed it."'] },
  cafe: { w: 'fair', text: ['"That was a customer at table four. I do not check what people download, I check whether they return the cups."', '"The Wi-Fi password is on the wall. It is also on the internet, it turns out."'] },
  guest: { w: 'fair', text: ['"My nephew stayed that week. He is no longer staying. I can send you his address."', '"We had a house full for the funeral. Somebody was clearly coping in their own way."', '"I was in the hospital until Thursday. The house-sitter had the password and, apparently, plans."'] },
  hacked: { w: 'fair', text: ['"The router? It is the same one since 2011. The light on it has been red for some time."', '"The doorbell has been warm lately. Is that anything?"', '"The computer has been slow, and it opens by itself in the night. We thought it was the cat."'] },
  legal: { w: 'fair', text: ['"Yes, that was me. It is an operating system. It is free. I can explain why it is better, if you have an hour."', '"I shared an installer, which is how it is meant to be shared. I will gladly send you the license. It is long."'] },
  fake: { w: 'fair', text: ['"I got one of these last year too. They wanted gift cards."', '"I was not even home. I was not even a customer yet, I think."'] },
  fine: { w: 'fair', text: ['"There are nine of us. Three generations. Somebody is always watching something."', '"It is the choir\'s newsletter. Four hundred and twelve members. Mostly altos."', '"It is homework. The class is called Network Security. The machine I am attacking is also mine."', '"I sell jam at the church fair. Once a year. I would not call it an empire."'] },
  wrong: { w: 'fair', text: ['"I honestly have no idea what this is about."', '"We were asleep. We are in our seventies. We are always asleep."', '"Are you sure you have the right house?"', '"That does not sound like us. That does not sound like anyone we know."'] },
};
export const FINE_WHY: Record<'infected' | 'scan' | 'resell' | 'business', { say: string; traffic: string }> = {
  infected: { say: '"It is the choir\'s newsletter. Four hundred and twelve members. Mostly altos."', traffic: 'One batch of 412 messages on the first of the month, sent in four minutes. Nothing else.' },
  scan: { say: '"It is homework. The class is called Network Security. The machine I am testing belongs to the college, and they said to."', traffic: 'Every attempt goes to one machine at Harlan College, on weekday afternoons, and stops at five.' },
  resell: { say: '"There are nine of us. Three generations and a lodger. Somebody is always watching something."', traffic: 'Heavy, but it all rises and falls together: one household getting up, going out, coming home.' },
  business: { say: '"I sell jam at the church fair and answer letters about it. I would not call it an empire."', traffic: 'A little work traffic most mornings. No visitors coming in, no card payments.' },
};
export const GUILTY_WHY: Record<'infected' | 'scan' | 'resell' | 'business', { say: string; traffic: string }> = {
  infected: { say: '"Everyone on my list signed up. Some of them signed up by having an address."', traffic: 'Forty thousand messages a day, sent in office hours, with a lunch break.' },
  scan: { say: '"I was only looking. If the door opens, is it even a door?"', traffic: 'Thousands of attempts on eleven different networks, by hand, mostly on Friday nights.' },
  resell: { say: '"The neighbors help with the bill. That is just being neighborly, with a price list."', traffic: 'Four separate households\' worth of evenings, all behind one address, and one of them works nights.' },
  business: { say: '"It is more of a hobby. The hobby has a loading dock."', traffic: 'Steady visitors coming in from outside, nine to six, with card payments all day.' },
};
export const HACKED_TRAFFIC = ['It runs day and night without a pause, including while the household is plainly asleep.', 'The same small burst every ninety seconds, around the clock, for nine days.'];

// ---- how things turn out ---------------------------------------------------------------------------
export const PAPER = ['Local ISP cuts off {who}; {who} asks why', '"I only wanted to check the weather," says disconnected {who}', 'Millbrook Broadband: judge, jury and router'];
export const AGAIN_PEOPLE = 0.25;
