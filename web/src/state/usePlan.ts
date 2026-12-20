import { useCallback, useEffect, useMemo, useState } from 'react';
import { ask } from '../engine/client';
import { crossed, effort, guarding, hazards } from '../engine/hazards';
import type { Expected } from '../engine/picks';
import { arriving, type Walk } from '../engine/planner';
import type { Match } from './useMatch';

/** The quietest way to one site. */
export interface Way {
  walk: Walk;
  /** what so many people would meet on the ways teams really take there */
  usual: number | null;
  /** likely setups it runs into */
  crossed: Expected[];
  /** other likely setups around the site */
  waiting: Expected[];
  /** contact and setups in one number, to compare sites */
  effort: number;
}

export interface Plan {
  /** best walk per arrival time, per site; null while the planner works */
  walks: Walk[][] | null;
  ways: Way[] | null;
  site: number;
  way: Way | null;
  error: Error | null;
  retry: () => void;
}

interface Wish {
  /** site number, -1 for the easiest one */
  site: number;
  /** seconds after the barrier drops, 0 for the time teams usually take */
  arrive: number;
  /** how many go together */
  size: number;
}

/** The quietest walk to every site of a map, for the arrival that was asked for. */
export function usePlan(match: Match, setups: Expected[], wish: Wish, active = true): Plan {
  const { ground, file } = match;
  const { size, arrive } = wish;
  const [found, setFound] = useState<{ key: unknown[]; walks: Walk[][] } | null>(null);
  const [failure, setFailure] = useState<{ key: unknown[]; error: Error } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new attempt is a new question
  const key = useMemo(() => [ground, setups, size], [ground, setups, size, attempt]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    ask(file, { size, hazards: hazards(ground, setups) }).then(
      (walks) => current && setFound({ key, walks }),
      (error: unknown) => current && setFailure({ key, error: error as Error }),
    );
    return () => {
      current = false;
    };
  }, [active, ground, file, setups, size, key]);

  const walks = active && found?.key === key ? found.walks : null;
  const ways = useMemo(
    () =>
      walks?.map((all, i): Way => {
        const site = ground.meta.sites[i]!;
        const walk = arriving(all, arrive || site.seconds)!;
        const met = crossed(ground, setups, walk.path);
        const waiting = guarding(setups, site.site).filter((s) => !met.includes(s));
        return {
          walk,
          usual: ground.usually(i, walk.arrive, size),
          crossed: met,
          waiting,
          effort: effort(walk, met, waiting),
        };
      }) ?? null,
    [walks, ground, setups, size, arrive],
  );
  const site = wish.site >= 0 && wish.site < ground.meta.sites.length ? wish.site : ways ? easiest(ways) : 0;
  return {
    walks,
    ways,
    site,
    way: ways?.[site] ?? null,
    error: failure?.key === key ? failure.error : null,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  };
}

/** The way with the least to overcome, by number. */
export const easiest = (ways: Way[]) => ways.reduce((b, w, i) => (w.effort < ways[b]!.effort ? i : b), 0);
