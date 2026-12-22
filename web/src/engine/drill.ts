import type { Side, Setup } from '../data/types';
import type { Expected } from './picks';

/** The two clips share a map, a side, an agent and, if possible, a match.
 * No outcomes enter the selection. Only use negative examples in which
 * the team could actually have used the ability. */
export interface Pair {
  yes: number;
  no: number;
  together: boolean;
}

export function paired(side: Side, defending: boolean, setup: Pick<Setup, 'agent' | 'seen'>): Pair | null {
  const offset = defending ? 5 : 0;
  const eligible = side.matches.map((m) => m.players.slice(offset, offset + 5).some(([, name]) => name === setup.agent));
  const hits = new Set(setup.seen);
  // Newest mixed match, then the newest example and its closest exception.
  const rows = side.rounds.flatMap((r, i) => (eligible[r.match] ? [i] : [])).reverse();
  const yes = rows.filter((i) => hits.has(i));
  const no = rows.filter((i) => !hits.has(i));
  if (!yes.length || !no.length) return null;
  for (const i of yes) {
    const n = side.rounds[i]!;
    const peers = no.filter((j) => side.rounds[j]!.match === n.match);
    if (peers.length) {
      const gap = (j: number) => Math.abs(n.n - side.rounds[j]!.n);
      return { yes: i, no: peers.reduce((a, b) => (gap(b) < gap(a) ? b : a)), together: true };
    }
  }
  return { yes: yes[0]!, no: no[0]!, together: false };
}

export interface Drill {
  setup: Expected;
  pair: Pair;
}

export function drills(side: Side, defending: boolean, setups: Expected[]): Drill[] {
  return setups.flatMap((setup) => {
    if (!setup.own || setup.chance < 0.05) return [];
    const pair = paired(side, defending, setup.own);
    return pair ? [{ setup, pair }] : [];
  });
}

/** Practice cues, never estimates of the effect of a counter. */
export function response(s: Pick<Expected, 'zone' | 'label' | 'kind' | 'covers'>): [string, string] {
  const place = s.covers?.[0] ?? s.zone;
  switch (s.kind) {
    case 'trap':
      return [
        `Stop short of ${place}. Clear the ${s.label} before the second player crosses.`,
        'Check the next choke together. Keep the second clear in hand.',
      ];
    case 'eye':
      return [`Break the ${s.label} at ${place} before showing numbers.`, 'Clear the off-angle in pairs before the rest cross.'];
    case 'wall':
    case 'smoke':
      return [
        `If vision closes at ${place}, hold the edge and call a paired swing.`,
        'Keep spacing and clear the long sightline first.',
      ];
    case 'stall':
      return [
        `If they stall at ${place}, hold outside its reach and regroup.`,
        'Send the first pair to clear. Wait for their call before committing.',
      ];
    case 'recon':
      return [
        `Break or dodge the ${s.label}. Hide the second player until it passes.`,
        'Keep a second player close for the trade. Listen for late info.',
      ];
    case 'flash':
      return [`Call the ${s.label} from ${s.zone}. One turns, one holds.`, 'Hold the crossfire and wait for contact.'];
    default:
      return [
        `Call the ${s.label} from ${s.zone} and reset the crossfire.`,
        'Hold the first angle in pairs and wait for contact.',
      ];
  }
}

/**
 * One round to see it in: of the rounds with the setup in their two newest matches, the one in which it cost the other team
 * most, counted in players lost before three quarters of a minute were up. The newest of equals.
 */
export function telling(side: Pick<Side, 'matches' | 'rounds'>, defending: boolean, seen: number[]): number | null {
  const theirs = (p: number) => (defending ? p >= 5 : p < 5);
  const lost = (i: number) => side.rounds[i]!.deaths.filter(([p, step]) => !theirs(p) && step < 90).length;
  const recent = seen.filter((i) => side.rounds[i]!.match >= side.matches.length - 2);
  const from = recent.length ? recent : seen;
  return from.length ? from.reduce((best, i) => (lost(i) >= lost(best) ? i : best)) : null;
}
