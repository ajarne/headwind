import { useCallback, useEffect, useState } from 'react';
import { SHOWS, WHENS, type Question } from '../engine/used';

/** Everything that identifies what is on screen lives in the address, so any view can be sent to a teammate. */
export interface Link {
  page: 'forecast' | 'utility' | 'record' | 'briefing';
  map: string;
  team: string;
  side: 'attack' | 'defend';
  /** site number, -1 for the easiest one */
  site: number;
  /** arrival in seconds after the barrier drops, 0 for the usual one */
  arrive: number;
  /** attackers who go together, 1-5 */
  size: number;
  /** how long after their latest match on file yours is: 0 a week, 1 a month, 2 three months */
  ahead: number;
  /** what if they bring these agents? */
  picks: string[];
  /** what the utility map shows */
  ask: Question;
}

export const ANYTHING: Question = { show: 'placed', only: '', who: '', when: 'any', among: '' };

export const START: Link = {
  page: 'forecast',
  map: 'haven',
  team: '52324',
  side: 'attack',
  site: -1,
  arrive: 0,
  size: 2,
  ahead: 0,
  picks: [],
  ask: ANYTHING,
};

const PAGES = ['forecast', 'utility', 'record', 'briefing'] as const;

export function parse(hash: string): Link {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const q = new URLSearchParams(query);
  const number = (name: string, fallback: number) => {
    const v = Number(q.get(name) || NaN);
    return Number.isFinite(v) ? v : fallback;
  };
  const whole = (name: string, fallback: number, from: number, to: number) => {
    const v = number(name, fallback);
    return Number.isInteger(v) && v >= from && v <= to ? v : fallback;
  };
  return {
    page: PAGES.find((p) => p === path) ?? START.page,
    map: q.get('map') ?? START.map,
    team: q.get('vs') ?? START.team,
    side: q.get('side') === 'defend' ? 'defend' : 'attack',
    site: whole('site', START.site, 0, 2),
    arrive: number('arrive', START.arrive),
    size: whole('size', START.size, 1, 5),
    ahead: whole('ahead', START.ahead, 0, 2),
    picks: [...new Set((q.get('picks') ?? '').split(',').filter((p) => /^[a-z/]{2,12}$/.test(p)))].slice(0, 5),
    ask: {
      show: SHOWS.find((s) => s.id === q.get('show'))?.id ?? ANYTHING.show,
      only: q.get('only') ?? '',
      who: q.get('who') ?? '',
      when: WHENS.find((w) => w === q.get('when')) ?? 'any',
      among: q.get('among') ?? '',
    },
  };
}

export function format(link: Link): string {
  if (link.page === 'record') return '#/record';
  const q = new URLSearchParams({ map: link.map, vs: link.team, side: link.side });
  if (link.page === 'utility') {
    for (const [name, value] of Object.entries(link.ask) as [keyof Question, string][])
      if (value !== ANYTHING[name]) q.set(name, value);
    return `#/utility?${q}`;
  }
  if (link.site >= 0) q.set('site', String(link.site));
  if (link.arrive > 0) q.set('arrive', String(link.arrive));
  if (link.size !== START.size) q.set('size', String(link.size));
  if (link.ahead !== START.ahead) q.set('ahead', String(link.ahead));
  if (link.picks.length) q.set('picks', link.picks.join(','));
  return `#/${link.page}?${q}`;
}

export function useLink(): [Link, (change: Partial<Link>) => void] {
  const [link, setLink] = useState(() => parse(location.hash));
  useEffect(() => {
    const follow = () => setLink((old) => ({ ...old, ...parse(location.hash) }));
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  }, []);
  const go = useCallback((change: Partial<Link>) => {
    setLink((old) => {
      const next = { ...old, ...change };
      const hash = format(next);
      // a new page or match is a step the Back button should undo; fine-tuning is not
      const step = next.page !== old.page || next.map !== old.map || next.team !== old.team || next.side !== old.side;
      if (hash !== location.hash) history[step ? 'pushState' : 'replaceState'](null, '', hash);
      return next;
    });
  }, []);
  return [link, go];
}
