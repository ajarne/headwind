import type { Card } from '../engine/call';

// This example and both edits are checked byte for byte against the WebStorm fixtures.
const harbour: Card = {
  version: 1,
  practice: true,
  team: 'Breakwater',
  map: 'Harbour',
  setup: 'Cypher · Trapwire at B Lobby',
  hits: 56,
  rounds: 96,
  forecastPct: 58,
  chancePct: 58,
  routes: [
    { site: 'A', contact: 4851, absent: 4851, present: 4851 },
    { site: 'B', contact: 4442, absent: 4442, present: 5442 },
  ],
  call: 'A',
  note: '',
};

const sample = JSON.stringify(harbour);
export const matchesHarbour = (forecast: Card) => JSON.stringify(forecast) === sample;
export const inspection =
  'At 20% setup chance, call B. Route costs in points — A 48.51, B 46.42. Ties go to the first listed site.';

export function reviewFile(which: 'changed' | 'corrected') {
  const card = { ...harbour, chancePct: 20, call: which === 'changed' ? 'A' : 'B' };
  return new File([JSON.stringify(card, null, 2) + '\n'], which + '.headwind.json', { type: 'application/json' });
}
