import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decode } from '../../src/data/container';
import type { MapMeta, Setup } from '../../src/data/types';
import { Ground } from '../../src/engine/ground';
import type { Expected } from '../../src/engine/picks';

const file = (name: string) => readFileSync(new URL(`../../../contract/${name}`, import.meta.url));

function unpack(gzipped: Uint8Array) {
  const raw = gunzipSync(gzipped);
  return decode<MapMeta>(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

/** Two rooms of 20 x 20 m and a corridor between them that is rough for the first twelve seconds. */
export const twoRooms = () => new Ground(unpack(file('two_rooms.hw')));

/** What the Python side computes on the same map. */
export const expected = JSON.parse(file('two_rooms.json').toString()) as {
  /** arrival in half seconds to the chance for usual company, for one player and for five */
  plans: Record<string, [number, number, number]>;
  rays: [number, number, number, number][];
  clear: number[];
  locks: { chances: number[]; normal: number[]; pairs: number[][]; cases: { locked: number[]; chances: number[] }[] };
};

export const always = (p: number): [number, number, number] => [p, p, p];

const placement = {
  ability: 'trapwire',
  label: 'Trapwire',
  agent: 'cypher',
  kind: 'trap',
  zone: 'East',
  x: 26,
  y: 11,
  aim: null,
  spot: 20,
} as const;

/** A setup on a team's tape: 30 of 60 rounds unless told otherwise. */
export const taped = (change: Partial<Setup> = {}): Setup => ({
  ...placement,
  player: 'someone',
  now: null,
  seen: [],
  hits: 30,
  rounds: 60,
  matches: 4,
  of: 5,
  normal: 0.1,
  given: always(0.5),
  ahead: always(0.4),
  ...change,
});

/** The forecast for one. They bring the agent in four matches of five, other teams in one of two. */
export const setup = (change: Partial<Expected> = {}): Expected => ({
  ...placement,
  normal: 0.1,
  given: 0.5,
  brought: 0.8,
  chance: 0.4,
  own: taped(),
  tape: 0.4,
  usual: 0.05,
  ...change,
});
