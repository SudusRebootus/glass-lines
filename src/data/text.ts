// Plain-English explanations: tooltips, guides and briefings.
export const TIPS = {
  latency: 'How long a round trip takes, in thousandths of a second, for the worst-off 5% of your customers. Under 40 feels instant. Over 80, calls stutter and games are unplayable.',
  loss: 'The share of traffic that never arrives because a link was asked for more than it can carry. Films stop, card machines time out.',
  busiest: 'The fullest link between the town and the internet. This is the one to fix: widening any other link changes nothing.',
  headroom: 'How much more traffic fits through the shared part of the network (backhaul and uplink) before it is full.',
  worst: 'The highest latency reading since midnight.',
  pipe: 'Traffic arriving at your busiest link. With room to spare, packets pass straight through. As it fills they bunch up and wait, and that wait is the latency. When the queue is full, packets are dropped.',
  chart: 'Coloured areas: traffic carried, by type. Dashed line: what the forecast says the town will ask for. A gap between them is traffic you are holding back.',
  commit: 'The rate you have agreed to pay for, used or not. You may go above it for free for 5% of the cycle.',
  burst: 'Your supplier reads the meter every 5 minutes and forgives the highest 5% of readings each week: 8 h 20 min. Each reading above the commit spends 5 minutes. After that, the bill follows your highest remaining reading.',
  subscribers: 'Paying homes. New ones sign up where you have built, faster when your reputation is good. Installs are limited to 16 a day.',
  traffic: 'What the network is carrying right now, in megabits per second.',
  tickets: 'Complaints still open. They come from real congestion or from limits you set, and fade once the cause is gone.',
  reputation: 'How the town feels about you, from 0 to 100. Congestion and limits wear it down. Clean evenings slowly bring it back.',
  profit: 'Fees minus running costs and the uplink bill as it stands now. Equipment you buy is not included.',
  streaming: 'Picture quality you allow for video. Full: untouched. HD: about a quarter less traffic, and few people notice. SD: about half, and everyone notices.',
  downloads: 'Updates, backups and big files. Slow or Hold keeps them waiting instead of cancelling them. When you let go, they come back on top of normal traffic.',
  waiting: 'Downloads being held back, in gigabytes. They will all still want to happen.',
  spare: 'One extra radio channel, worth 80 Mbps, that can serve one sector at a time. Moving it takes 25 minutes, and it helps nobody on the way.',
  hold: 'Hold at commit: the uplink stops at the committed rate. No burst is spent, but anything above it queues. Allow burst: the full 1,000 Mbps port is open.',
  auto: 'Hand the traffic controls to Dale. He is safe and heavy-handed: he limits early, limits everyone, and never moves the spare channel.',
  coverage: 'Homes that could buy from you, as a share of the county.',
  map: 'Millbrook County. Solid lines are yours. Choose a zone to see who lives there and what it would take to reach it.',
  signups: 'How many homes would probably sign up in the end. It is a range because it is a guess. A survey narrows it.',
  payback: 'How many weekly cycles of profit it takes to earn the building cost back.',
  survey: 'Someone with a clipboard knocks on doors for three hours. The forecast for the zone becomes much tighter, for good or bad.',
  route: 'Lines follow roads. Drag the dashed line on the map to pass somewhere else, or drag it to another of your sites to start there. Sharing a road with your own line is cheaper.',
  crossing: 'Crossing the river or the railway needs a permit and special drilling.',
  loan: 'Pay 20% now and the rest over ten weeks, with interest, every Sunday. If Sunday leaves you below zero, the bank takes over.',
  ring: 'A second route back to the network over different roads. It earns nothing. When a line is cut, everyone behind it stays online.',
  sector: 'A tower antenna covering one side of town. Everyone in the sector shares its capacity.',
  backhaul: 'The radio link from the first tower back to your office. Everything behind that tower shares it.',
  core: 'Your main router. It has plenty of room.',
  uplink: 'Your connection to the rest of the internet, rented from Trunkline Transit.',
};

export interface Guide { title: string; summary: string; points: [string, string][] }
export const GUIDES: Guide[] = [
  {
    title: 'Your first evening', summary: 'Traffic climbs until about 20:00. Your job is to keep the big number green without paying for capacity you do not need.',
    points: [
      ['Watch the big number', 'It is how long the worst-off customers wait. Green is under 40 ms. It climbs slowly, then suddenly.'],
      ['Find the tight spot', 'The network diagram marks the busiest link. Only fixing that link helps.'],
      ['Pick what it costs you', 'Limiting traffic costs goodwill. Bursting spends the burst budget. Leased lines and new radios cost money.'],
    ],
  },
  {
    title: 'The burst budget', summary: 'You pay for a fixed rate, the commit. You can go above it for free, but only for 8 h 20 min a week.',
    points: [
      ['Every 5 minutes', 'the meter takes a reading. Any reading above the commit spends 5 minutes of the budget.'],
      ['How far above does not matter', 'while you have budget left. Once you go over, spend big rather than long.'],
      ['When it runs out', 'the bill is set by the highest reading that is not forgiven, for the whole cycle. The meter resets on Sunday at midnight.'],
    ],
  },
  {
    title: 'Limiting traffic', summary: 'Limits work at once and cost no money. The town pays in patience.',
    points: [
      ['Streaming', 'HD is a small nudge few people notice. SD is a big cut everyone notices.'],
      ['Downloads', 'Held downloads wait. They come back when you let go, so release them late and one sector at a time.'],
      ['Per sector', 'Limit only the side of town that is full. Limiting a quiet sector annoys people for nothing, unless the shared links are the tight spot.'],
    ],
  },
  {
    title: 'Growing', summary: 'The coverage map shows who you could reach. Nobody makes you build, but the bills are easier with more people paying them.',
    points: [
      ['Choose a zone, then a technology', 'Towers are cheap and share little capacity. Leased copper is instant and slow. Cable sits in the middle. Fiber costs most and lasts.'],
      ['Read the forecast as a range', 'Surveys narrow it. Where Vastband is strong, fewer people will switch.'],
      ['Everyone leaves through the same uplink', 'More customers fill the core links you already have. Raise the commit and the port before the evening does it for you.'],
      ['Borrowing', 'is due every Sunday whether or not the customers have arrived yet.'],
    ],
  },
  {
    title: 'Keyboard', summary: 'Everything on the board has a key.',
    points: [
      ['Space, 1 to 4', 'Pause, or run at 1×, 2×, 4×, 8×.'],
      ['Arrows', 'Left and right choose a link. On the map, Tab to a zone and the arrows walk between zones.'],
      ['S and D', 'Change streaming or downloads for the chosen sector. Add Shift for every sector.'],
      ['C, B and L', 'C sends the spare channel to the chosen sector. B switches between burst and hold. L leases an extra line.'],
      ['N, O, E, P', 'N changes the tab, O the map overlay, E makes the map larger, P plans a build in the chosen zone.'],
      ['A, M, G', 'Auto all, sound, guides.'],
    ],
  },
];
