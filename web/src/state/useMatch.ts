import { fileOf, loadGround, loadOpponent, reliefOf, type Opponent } from '../data/load';
import type { Index, TeamEntry } from '../data/types';
import type { Ground } from '../engine/ground';
import type { Link } from './link';
import { useLoaded } from './useLoaded';

/** One map and, if there is tape of them on it, one opponent. */
export interface Match {
  id: string;
  map: string;
  ground: Ground;
  opponent: Opponent | null;
  /** addresses of the map's picture and of its data, for images and the planner */
  relief: string;
  file: string;
}

async function load(key: string): Promise<Match> {
  const [map, team] = key.split('|') as [string, string];
  const [ground, opponent, relief, file] = await Promise.all([
    loadGround(map),
    team ? loadOpponent(team, map) : null,
    reliefOf(map),
    fileOf(map),
  ]);
  return { id: key, map, ground, opponent, relief, file };
}

/** Replace teams and maps that are not in the data by the first ones that are. */
export function known(index: Index, link: Link): Link {
  const team = index.teams.some((t) => t.id === link.team) ? link.team : index.teams[0]!.id;
  const map = index.maps.some((m) => m.id === link.map) ? link.map : index.maps[0]!.id;
  return { ...link, team, map };
}

/** The match an address asks for, after `known`. */
export function useMatch(index: Index, link: Link) {
  const team: TeamEntry = index.teams.find((t) => t.id === link.team)!;
  return { team, map: link.map, ...useLoaded(`${link.map}|${team.maps[link.map] ? team.id : ''}`, load) };
}
