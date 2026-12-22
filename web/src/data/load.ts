import { Ground } from '../engine/ground';
import type { Used } from '../engine/used';
import { fetchContainer } from './container';
import type { Index, MapMeta, TeamMeta, TrackRecord } from './types';

/** What is on file about an opponent on one map. Walks are [round, player, second, xy]; players 0-4 attack. */
export interface Opponent {
  meta: TeamMeta;
  dfn?: Uint8Array;
  atk?: Uint8Array;
  /** everything they used in those rounds, defending and attacking */
  used: { dfn?: Used; atk?: Used };
}

/** Keep every file once loaded; forget failures so that "Try again" really tries again. */
function once<T>(load: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const kept = new Map<string, Promise<T>>();
  return (key) => {
    let file = kept.get(key);
    if (!file) {
      file = load(key);
      kept.set(key, file);
      file.catch(() => kept.delete(key));
    }
    return file;
  };
}

/** Servers for single pages answer missing files with the start page. */
const found = (response: Response) => response.ok && !response.headers.get('content-type')?.includes('html');

const json = once(async (url: string): Promise<unknown> => {
  const response = await fetch(url);
  if (!found(response)) throw new Error(`${url} is missing (${response.status})`);
  return response.json();
});

/** Which forecasts came with this site. The build knows and writes it into the page (scripts/forecasts.ts). */
const CAME = document.querySelector<HTMLMetaElement>('meta[name="forecasts"]')?.content;
/** Address of a file of forecasts: the real ones, or the practice league that ships with the code. */
const source = (path: string) => `${import.meta.env.BASE_URL}${CAME === 'data' ? 'data' : 'practice'}/${path}`;

export const loadIndex = () => json(source('index.json')) as Promise<Index>;

/** The track record is a table of totals over all real matches; unlike the forecasts it is part of the code base. */
export const loadRecord = () => json(`${import.meta.env.BASE_URL}record.json`) as Promise<TrackRecord>;

/** Addresses of a map's picture and of its data. */
export const reliefOf = (map: string) => source(`maps/${map}.webp`);
export const fileOf = (map: string) => source(`maps/${map}.hw`);

export const loadGround = once(async (map) => new Ground(await fetchContainer<MapMeta>(fileOf(map))));

const team = once(async (path): Promise<Opponent> => {
  const { meta, arrays } = await fetchContainer<TeamMeta>(source(`teams/${path}.hw`));
  const bytes = (name: string) => arrays[name]?.data as Uint8Array | undefined;
  const used = (side: 'dfn' | 'atk') => {
    const [casts, guns, shots] = [bytes(`${side}Casts`), bytes(`${side}Guns`), bytes(`${side}Shots`)];
    return casts && guns && { casts, guns, shots: shots ?? new Uint8Array() };
  };
  return { meta, dfn: bytes('dfn'), atk: bytes('atk'), used: { dfn: used('dfn'), atk: used('atk') } };
});
export const loadOpponent = (id: string, map: string) => team(`${id}/${map}`);
