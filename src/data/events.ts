// Things that bend the forecast. Each is announced ahead of time at its usual size;
// the real one differs a little in size and timing.
import type { TrafficClass } from './balance';

export interface EventDef {
  id: string;
  name: string;
  /** which weekday it falls on in the first week (Monday = 0); later weeks shuffle */
  firstDay: number;
  startH: number;
  hours: number;
  /** extra Mbps per home at full strength */
  add?: Partial<Record<TrafficClass, number>>;
  /** how strongly each zone takes part, 1 when not listed */
  sectors?: Record<string, number>;
  /** short synchronized bump: hours after start, length, and extra strength */
  spike?: { atH: number; lenH: number; add: Partial<Record<TrafficClass, number>> };
  /** fraction of backhaul capacity left at full strength */
  backhaul?: number;
  /** fraction of the event spent building up, and again fading out */
  ramp: number;
  /** only on the first evening of a guided game */
  lesson?: boolean;
  short: string;
  notice: string;
}

export const EVENTS: EventDef[] = [
  {
    id: 'demo', name: 'Free game weekend, early', short: 'DEMO', firstDay: 0, startH: 18.75, hours: 2.9, ramp: 0.15, lesson: true,
    add: { downloads: 0.68, streaming: 0.32 }, sectors: { north: 0, east: 0, south: 1, west: 0 },
    notice: 'Half of Downtown is downloading a free game tonight.',
  },
  {
    id: 'patch', name: 'Game update', short: 'PATCH', firstDay: 1, startH: 17.5, hours: 5, ramp: 0.12,
    add: { downloads: 1.45 }, sectors: { north: 0.45, east: 1.55, south: 0.7, college: 1.6, lake: 0.4, hospital: 0.5 },
    notice: 'Hollow Kingdoms 4 ships a 140 GB update at 17:30. The patch notes say "minor fixes".',
  },
  {
    id: 'rain', name: 'Heavy rain', short: 'RAIN', firstDay: 2, startH: 18.5, hours: 3, ramp: 0.2, backhaul: 0.66,
    notice: 'Rain from 18:30. The backhaul is a radio dish pointed through it, and water is not see-through at that frequency.',
  },
  {
    id: 'finale', name: 'Series finale', short: 'FINALE', firstDay: 3, startH: 20.5, hours: 1.75, ramp: 0.12,
    add: { streaming: 0.75 }, sectors: { north: 1.35, east: 0.8, south: 0.9 },
    notice: 'The last episode of "The Lighthouse Accountant" goes out at 20:30. Orchard Hill has been talking about it since spring.',
  },
  {
    id: 'final', name: 'Championship night', short: 'FINAL', firstDay: 5, startH: 18.5, hours: 4, ramp: 0.12,
    add: { streaming: 0.62, other: 0.1 }, sectors: { north: 1, east: 1.05, south: 1 },
    spike: { atH: 2, lenH: 0.35, add: { other: 0.75, streaming: 0.25 } },
    notice: 'Championship final, 18:30. Halftime is about 20:30, when the whole county picks up a second screen at once.',
  },
];
