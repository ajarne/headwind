import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { decode } from '../../src/data/container';
import type { Index, Side, TeamMeta } from '../../src/data/types';
import { paired } from '../../src/engine/drill';

const root = new URL('../../public/practice/', import.meta.url);
const league = JSON.parse(readFileSync(new URL('index.json', root), 'utf8')) as Index;
function team(id: string, map: string) {
  const file = gunzipSync(readFileSync(new URL('teams/' + id + '/' + map + '.hw', root)));
  return decode<TeamMeta>(Uint8Array.from(file).buffer).meta;
}

test('every practice clip is on the right side, includes the agent and shows the right case', () => {
  let count = 0;
  for (const t of league.teams)
    for (const map of Object.keys(t.maps)) {
      const data = team(t.id, map);
      for (const side of [data.atk, data.dfn]) {
        if (!side) continue;
        const from = side === data.dfn ? 5 : 0;
        for (const setup of side.setups) {
          const pair = paired(side, from === 5, setup);
          const eligible = side.rounds.map((r) =>
            side.matches[r.match]!.players.slice(from, from + 5).some((p) => p[1] === setup.agent),
          );
          if (!pair) {
            expect(
              eligible.some((ok, i) => ok && setup.seen.includes(i)) && eligible.some((ok, i) => ok && !setup.seen.includes(i)),
            ).toBe(false);
            continue;
          }
          count++;
          expect(eligible[pair.yes] && eligible[pair.no]).toBe(true);
          expect(setup.seen).toContain(pair.yes);
          expect(setup.seen).not.toContain(pair.no);
          const yes = side.rounds[pair.yes]!,
            no = side.rounds[pair.no]!;
          expect(pair.together).toBe(yes.match === no.match);
          expect(yes.gear.some(([ability]) => ability === setup.ability)).toBe(true);
          expect(paired({ ...side, rounds: side.rounds.map((r) => ({ ...r, won: !r.won })) }, from === 5, setup)).toEqual(pair);
        }
      }
    }
  expect(count).toBeGreaterThan(10);
});
test('prefer a near exception in the same match and never substitute the other side’s agent', () => {
  const original = team('904', 'harbour').dfn!;
  const example = original.matches.at(-1)!;
  const side: Side = {
    ...original,
    matches: [example, example],
    rounds: [1, 2, 3, 4, 5].map((n, i) => ({ ...original.rounds[i]!, n, match: i === 4 ? 1 : 0 })),
  };
  const setup = { agent: 'cypher', seen: [1, 2, 4] };
  expect(paired(side, true, setup)).toEqual({ yes: 2, no: 3, together: true });
  expect(paired(side, true, { ...setup, seen: [4] })).toEqual({ yes: 4, no: 3, together: false });
  expect(paired(side, true, { ...setup, seen: [0, 1, 2, 3, 4] })).toBeNull();
  const other = { ...example, players: example.players.slice(0, 5) };
  expect(paired({ ...side, matches: [other, example] }, true, setup)).toBeNull();
});
