// Dale, the tickets, and the alarm wording. Jokes live here, never on the instruments.

/** Dale says what is coming, not which button to press. {x} is filled in by the simulation. */
export const DALE = {
  welcome: 'Evening. Traffic climbs until about 20:00. East fills first: most homes, most consoles. The spare radio channel is on North, because the last owner\'s brother lives there.',
  sectorSoon: '{sector} runs out of room around {time} if the forecast holds.',
  backhaulSoon: 'All three sectors share one backhaul. It gets tight around {time}, and nothing you do on a single sector will widen it.',
  commitSoon: 'We cross the commit around {time}. Every minute above it comes out of the burst budget. That is what it is for, but it has to last until Sunday.',
  eventToday: '{notice}',
  eventTomorrow: 'Tomorrow: {name}. {notice}',
  backlog: '{gb} GB of downloads are waiting behind the hold. They do not get bored and leave. They all come back at once.',
  secondPeak: 'That bump is the held downloads coming back. Give it an hour.',
  budgetLow: 'Under two hours of burst left, and {days} still to go before the meter resets.',
  budgetGone: 'The burst budget is gone. From here, every extra megabit at the top goes on the bill.',
  spareIdle: 'North never gets past {pct}% on its own. Nice quiet channel up there. Shame about East.',
  hot: '{link} is the full one. Traffic does not ease off until about {time}, so this will not fix itself.',
  hotLate: '{link} is the full one. It should ease off soon by itself, if nothing else is queued up behind it.',
  quiet: ['Quiet. I do not trust it.', 'Nothing on the board. Good time for a sandwich.', 'Overnight is free capacity nobody thanks you for.', 'All green. Somewhere a squirrel is making plans.'],
  portSoon: 'Everyone in the county leaves through the same uplink, and it fills around {time}. More customers do not make it wider.',
  cut: '{line} is down. Cause: {by}. The truck is moving.',
  broke: 'I did the sums for Sunday and then I did them again. We do not have the money we are about to owe.',
  buildSoon: '{zone} goes live today. The crew says it is finished except for the part that makes it work.',
  leaving: '{n} people have asked to cancel. It takes them a day to go through with it, which is also how long you have.',
  sour: 'The network is behaving. The town is cross with the price list and the small print.',
  night: 'Somebody in {zone} moves an astonishing amount of data at three in the morning. Whether that is a problem depends on what else is happening at three in the morning.',
  firstCase: 'You have a letter. It has an address and a time on it, and no name, because they never put a name. The address log knows who. Mind the minutes.',
  caseLate: 'One of the cases on the desk runs out {time}. Not answering is also an answer, and the lawyers write it down.',
  legal: 'The lawyers have started copying each other in. Every sound notice we ignore makes that thread longer.',
  notice: 'Twenty letters, all from the drawer of the man before you. The lawyer calls at nine. I would start with the ones that are nonsense.',
  autoOn: 'I have the board. I shape early and I shape hard. People will notice, but nothing will catch fire.',
  autoOff: 'Your board again. Try not to make me stand up.',
};

export type TicketCause = 'latency' | 'loss' | 'sd' | 'hold' | 'dark';

/** ticket subject lines, by what actually caused them */
export const TICKETS: Record<TicketCause, string[]> = {
  latency: [
    'Everyone in my game is teleporting. I am told it is me.',
    'Video call froze with my mouth open. It was the thumbnail for the whole meeting.',
    'The internet is thinking about every click.',
    'I said hello to my sister and she answered during the next topic.',
    'Doorbell camera shows the visitor after they have left.',
    'My chess clock ran out while my move was in the mail.',
  ],
  loss: [
    'Film stops every two minutes. It is a thriller, so it took us a while to notice.',
    'Half of every page. The top half. The answer is always in the bottom half.',
    'Card reader at the counter says no. Customers say other things.',
    'The smart fridge is offline and has started beeping about it.',
    'I pay for all the internet and I am getting some of it.',
  ],
  sd: [
    'Is the picture supposed to have squares in it?',
    'The match is on and both teams are the same smudge.',
    'I bought a large television for this.',
    'My husband says it looks fine. My husband also needs new glasses.',
    'The nature documentary now features a brown rectangle. It is hunting.',
  ],
  hold: [
    'Download says "9 days remaining". It is my birthday in 2.',
    'Update stuck at 4%. My friends are playing without me and sending pictures.',
    'Backup has been "preparing" since lunch.',
    'The console says it is waiting. So am I. We have stopped speaking.',
  ],
  dark: [
    'Nothing works. I turned it off and on again, and then I turned the house off and on again.',
    'Is it down for everyone or have you singled me out?',
    'No internet. The children have come downstairs.',
  ],
};

export const LAST_NAMES = ['Abbott', 'Birch', 'Calloway', 'Dunn', 'Eckhart', 'Farrow', 'Gable', 'Hobbs', 'Ingram', 'Jessup', 'Kettle', 'Lund', 'Marsh', 'Nettles', 'Oakes', 'Pike', 'Quill', 'Rusk', 'Sorrel', 'Tibbs', 'Underhill', 'Vance', 'Wick', 'Yarrow'];
export const INITIALS = 'ABCDEFGHJKLMNPRSTW';
