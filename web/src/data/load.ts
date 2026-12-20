import { Ground } from '../engine/ground';
import { fetchContainer } from './container';
import { awaitKey, dropKey, findKey } from './key';
import { type Key, keyFrom, nameOf, unseal } from './seal';
import type { Index, MapMeta, TeamMeta, TrackRecord } from './types';

/** What is on file about an opponent on one map. Walks are [round, player, second, xy]; players 0-4 attack. */
export interface Opponent {
  meta: TeamMeta;
  dfn?: Uint8Array;
  atk?: Uint8Array;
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

/** Where files come from: path to an address that can be fetched, shown as an image or handed to a worker. */
type Source = (path: string) => Promise<string>;

const folder =
  (name: string): Source =>
  (path) =>
    Promise.resolve(`${import.meta.env.BASE_URL}${name}/${path}`);

const TYPES: Record<string, string> = { json: 'application/json', webp: 'image/webp' };

/** Files that are encrypted on the server get an address of their own once they are open. */
const opened = (key: Key): Source =>
  once(async (path) => {
    const response = await fetch(await SEALED(await nameOf(key, path)));
    if (!found(response)) throw new Error(`sealed/${path} is missing (${response.status})`);
    const type = TYPES[path.split('.').at(-1)!] ?? 'application/octet-stream';
    return URL.createObjectURL(new Blob([await unseal(key, await response.arrayBuffer())], { type }));
  });

const SEALED = folder('sealed');
const PRACTICE = folder('practice');

/** Which forecasts came with this site. The build knows and writes it into the page (scripts/forecasts.ts). */
const CAME = document.querySelector<HTMLMetaElement>('meta[name="forecasts"]')?.content;
let source = CAME === 'data' ? folder('data') : PRACTICE;
if (CAME === 'sealed') awaitKey();

const indexOf = async (from: Source) => (await json(await from('index.json'))) as Index;

/** The sealed forecasts if the key fits, or why they stay closed. */
async function unlock(): Promise<Source | 'locked' | 'wrong key'> {
  const key = findKey();
  if (!key) return 'locked';
  try {
    const real = opened(await keyFrom(key));
    await real('index.json');
    return real;
  } catch (error) {
    // only the browser's cryptography complains this way; a site that does not answer says nothing about the key
    if (!(error instanceof DOMException)) throw error;
    dropKey();
    return 'wrong key';
  }
}

/** Real forecasts if they have been built, the encrypted ones of a published site if somebody has the key, or else the
 * practice league that ships with the code. */
export async function loadIndex(): Promise<Index> {
  if (CAME !== 'sealed') return indexOf(source);
  const real = await unlock();
  if (typeof real === 'string') return { ...(await indexOf(PRACTICE)), sealed: real };
  source = real;
  return indexOf(real);
}

/** The track record is a table of totals over all real matches; unlike the forecasts it is part of the code base. */
export const loadRecord = () => json(`${import.meta.env.BASE_URL}record.json`) as Promise<TrackRecord>;

/** Addresses of a map's picture and of its data. */
export const reliefOf = (map: string) => source(`maps/${map}.webp`);
export const fileOf = (map: string) => source(`maps/${map}.hw`);

export const loadGround = once(async (map) => new Ground(await fetchContainer<MapMeta>(await fileOf(map))));

const team = once(async (path): Promise<Opponent> => {
  const { meta, arrays } = await fetchContainer<TeamMeta>(await source(`teams/${path}.hw`));
  return { meta, dfn: arrays.dfn?.data as Uint8Array | undefined, atk: arrays.atk?.data as Uint8Array | undefined };
});
export const loadOpponent = (id: string, map: string) => team(`${id}/${map}`);
