import { useMemo } from 'react';
import type { AttackReport } from '../data/types';
import type { Ground } from '../engine/ground';
import { expectCaught, firstCrossing, type Wire } from '../engine/wires';

export interface WireTest {
  place: string;
  /** rounds in which the line goes off */
  caught: Set<number>;
  hits: number;
  rounds: number;
  /** share of everybody's attacks */
  normal: number;
  expect: number;
  /** median seconds before the first shot, null when it caught too little to say */
  lead: number | null;
  /** can it be strung before the barrier drops? */
  inTime: boolean;
}

/** String a line and see which of their recorded attacks would have run into it. */
export function useWireTest(ground: Ground, report: AttackReport | undefined, walks: Uint8Array | undefined, wire: Wire | null) {
  return useMemo<WireTest | null>(() => {
    if (!wire || !report || !walks) return null;
    const { rounds } = report;
    const quietUntil = rounds.map((r) => Math.floor(Math.min(r.first ?? 99, r.plant?.[0] ?? 99)));
    const when = firstCrossing(walks, rounds.length, 10, wire, quietUntil);
    const caught = new Set(rounds.flatMap((_, i) => (when[i]! >= 0 ? [i] : [])));
    const leads = [...caught].flatMap((i) => (rounds[i]!.first === null ? [] : [rounds[i]!.first - when[i]!]));
    leads.sort((a, b) => a - b);
    // suggested lines were counted in all rounds on file, others are tried on those that came with the map
    const listed = ground.meta.stations.find((s) => s.line.every((v, i) => v === wire[i]));
    const normal =
      listed?.catches ?? firstCrossing(ground.attackers, ground.attacks, 5, wire).filter((s) => s >= 0).length / ground.attacks;
    const spot = ground.spotAt((wire[0] + wire[2]) / 2, (wire[1] + wire[3]) / 2);
    return {
      place: spot < 0 ? 'Off the map' : ground.zoneName(spot),
      caught,
      hits: caught.size,
      rounds: rounds.length,
      normal,
      expect: expectCaught(caught.size, rounds.length, normal),
      lead: leads.length >= 5 ? leads[leads.length >> 1]! : null,
      inTime: spot >= 0 && ground.reach[spot] === 1,
    };
  }, [ground, report, walks, wire]);
}
