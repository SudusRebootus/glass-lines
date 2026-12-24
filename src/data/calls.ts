// Calls that need an answer. `when` names the situation that makes the phone ring.
// Effects: cash, goodwill in the caller's sector, or a promise that is checked later.
export type CallWhen = 'latency' | 'sd' | 'hold' | 'calm' | 'loss' | 'patch' | 'final' | 'burst';

export interface CallOption {
  label: string;
  /** what the player is told before choosing */
  hint: string;
  cash?: number;
  goodwill?: number;
  /** the sector must be green when this many minutes have passed */
  promise?: { minutes: number; win: number; lose: number };
  reply: string;
}
export interface CallDef {
  id: string;
  who: string;
  about: string;
  when: CallWhen;
  sector?: string;
  text: string;
  options: CallOption[];
  /** goodwill change if nobody picks up */
  ignore: number;
  ignored: string;
}

export const CALLS: CallDef[] = [
  {
    id: 'stoat', who: 'Gerald Stoat', about: 'You did this on purpose', when: 'latency',
    text: 'I sit down at eight. It slows down at eight. You will understand if I do not call that a coincidence.',
    options: [
      { label: 'Promise green in 45 min', hint: 'Goodwill +3 if his sector is green by then, −5 if not', promise: { minutes: 45, win: 3, lose: -5 }, reply: 'I have written down the time. I have also written down your name.' },
      { label: 'Credit $20', hint: 'Costs $20, goodwill +1', cash: -20, goodwill: 1, reply: 'So you admit it.' },
      { label: 'Explain peak hours', hint: 'Free, goodwill −1', goodwill: -1, reply: 'I have been explained to by professionals.' },
    ],
    ignore: -2, ignored: 'Gerald Stoat left a four-minute message. It has chapters.',
  },
  {
    id: 'kit', who: 'Kit Moreno, 15', about: 'Bug report with graphs', when: 'latency', sector: 'east',
    text: 'Latency on the East sector goes nonlinear above 90% load, graph attached. Steps to reproduce: be in Fairlane Park after dinner. Severity: ranked match at nine.',
    options: [
      { label: 'Promise green in 60 min', hint: 'Goodwill +4 if East is green by then, −4 if not', promise: { minutes: 60, win: 4, lose: -4 }, reply: 'Acknowledged. I will leave the ticket open until I have verified the fix.' },
      { label: 'Thank them properly', hint: 'Free, goodwill +1', goodwill: 1, reply: 'Thanks. I have attached a second graph in case you liked the first one.' },
    ],
    ignore: -1, ignored: 'Kit Moreno escalated the ticket to themselves and marked it "won\'t fix (yet)".',
  },
  {
    id: 'pruitt', who: 'Mrs. Pruitt, 81', about: 'The picture has gone soft', when: 'sd', sector: 'north',
    text: 'I am recording every episode of a program from four countries, dear, and I would like them sharp. My late husband never got to see how it ends. I am doing it properly.',
    options: [
      { label: 'Say it lifts tonight', hint: 'Goodwill +3 if North is green in 90 min, −4 if not', promise: { minutes: 90, win: 3, lose: -4 }, reply: 'You are very kind. Do not tell me your name, I would only record over it.' },
      { label: 'Post her two box sets', hint: 'Costs $85, goodwill +2', cash: -85, goodwill: 2, reply: 'I already have those, but the thought is in high definition.' },
      { label: 'Say it is temporary', hint: 'Free, goodwill −1', goodwill: -1, reply: 'So was the war, dear.' },
    ],
    ignore: -3, ignored: 'Mrs. Pruitt will call back. She has nowhere to be.',
  },
  {
    id: 'nell', who: 'Nell, Daily Grind café', about: 'Card reader keeps timing out', when: 'loss', sector: 'south',
    text: 'I have eleven people in line and the card machine is having a think. I am giving coffee away, and they have noticed.',
    options: [
      { label: 'Cover tonight\'s coffee', hint: 'Costs $140, goodwill +3', cash: -140, goodwill: 3, reply: 'You are now the most popular utility in town. Low bar. Still.' },
      { label: 'Promise green in 30 min', hint: 'Goodwill +4 if South is green by then, −6 if not', promise: { minutes: 30, win: 4, lose: -6 }, reply: 'Thirty minutes. The kettle and I are both watching.' },
    ],
    ignore: -3, ignored: 'The Daily Grind has put a sign on the card machine. The sign has your phone number on it.',
  },
  {
    id: 'uncle', who: 'Teddy Lund', about: 'My download is at 4%', when: 'hold',
    text: 'It has said 4% since six o\'clock. My cousin across the county has the whole thing. He is being gracious about it, which is worse.',
    options: [
      { label: 'Say it runs overnight', hint: 'Free, goodwill −1', goodwill: -1, reply: 'I will sit with it.' },
      { label: 'Credit $15', hint: 'Costs $15, goodwill +1', cash: -15, goodwill: 1, reply: 'I am going to spend this on the same game.' },
    ],
    ignore: -2, ignored: 'Teddy Lund has started a petition. It is at 4%.',
  },
  {
    id: 'patchkid', who: 'Principal Okafor', about: 'Nobody will be at school tomorrow', when: 'patch', sector: 'east',
    text: 'I understand there is a video game tonight. If it finishes downloading by nine, I lose the entire ninth grade. If it does not, I get them, but they will be unbearable.',
    options: [
      { label: 'Side with the school', hint: 'Goodwill +1', goodwill: 1, reply: 'Bless you. I was never here.' },
      { label: 'Donate to the library', hint: 'Costs $200, goodwill +3', cash: -200, goodwill: 3, reply: 'We will buy a book. We may buy two.' },
    ],
    ignore: 0, ignored: 'Principal Okafor has bought extra coffee instead.',
  },
  {
    id: 'bar', who: 'Lou, The Ninth Pin', about: 'Forty people, one television', when: 'final', sector: 'south',
    text: 'If the match freezes in here tonight I will be handing out your home address. I do not have it, but somebody at the bar will.',
    options: [
      { label: 'Promise green in 90 min', hint: 'Goodwill +5 if South is green by then, −7 if not', promise: { minutes: 90, win: 5, lose: -7 }, reply: 'Good. First one is on you.' },
      { label: 'Buy the bar a round', hint: 'Costs $260, goodwill +4', cash: -260, goodwill: 4, reply: 'They are singing something about you. It is mostly positive.' },
      { label: 'Promise nothing', hint: 'Goodwill −1', goodwill: -1, reply: 'Honest. Nobody here likes that.' },
    ],
    ignore: -3, ignored: 'Lou at The Ninth Pin is now telling people you hung up.',
  },
  {
    id: 'sales', who: 'Brent, Trunkline Transit', about: 'Have you thought about more commit?', when: 'burst',
    text: 'I see you are bursting! Love that for you. I can waive a little something if you take a survey about how the bursting made you feel.',
    options: [
      { label: 'Take the survey', hint: 'Earns $75, goodwill −1: you miss a call while doing it', cash: 75, goodwill: -1, reply: 'Question one of sixty.' },
      { label: 'Decline', hint: 'Nothing happens', reply: 'Totally respect that. I will call on Thursday.' },
    ],
    ignore: 0, ignored: 'Brent from Trunkline Transit will circle back.',
  },
  {
    id: 'cat', who: 'Odette Farrow', about: 'The cat is on the router', when: 'calm',
    text: 'It is warm and he is fourteen. The internet comes and goes with his breathing. I am not asking you to move him. I am asking what my options are.',
    options: [
      { label: 'Send a longer cable', hint: 'Costs $25, goodwill +2', cash: -25, goodwill: 2, reply: 'He has moved to the cable. We are all very happy.' },
      { label: 'Suggest a blanket', hint: 'Free, goodwill +1', goodwill: 1, reply: 'He would like you to know it is the wrong blanket.' },
    ],
    ignore: -1, ignored: 'The Farrow cat remains on the router.',
  },
  {
    id: 'ghost', who: 'Walt Eckhart', about: 'Somebody named a network after me', when: 'calm',
    text: 'There is a Wi-Fi called "Walt Is Wrong About The Fence". I live next to a fence. I would like it turned off at the source.',
    options: [
      { label: 'Explain whose router it is', hint: 'Free, goodwill −1', goodwill: -1, reply: 'I know whose router it is. That is why I called you and not them.' },
      { label: 'Offer him a free rename', hint: 'Costs $10, goodwill +2', cash: -10, goodwill: 2, reply: 'Mine will be "The Survey Says Otherwise". Thank you.' },
    ],
    ignore: -1, ignored: 'A second network has appeared near the Eckhart fence.',
  },
];
