/** Seconds since the barrier dropped, as the round clock players see (1:40 counting down). */
export function clock(elapsed: number): string {
  const left = Math.max(0, Math.round(100 - elapsed));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

export const percent = (p: number) => `${Math.round(p * 100)}%`;
/** Forecasts that would round to 100% are printed as 99% in a list and as "nearly every round" in a sentence: nothing on the
 * track record vouches for certainty, nor for anything above its highest class. Counts keep their 100%. */
const NEARLY = 0.995;
export const forecast = (p: number) => (p >= NEARLY ? '99%' : percent(p));
/** "in 71% of rounds", "in nearly every round" */
export const inRounds = (p: number) => (p >= NEARLY ? 'in nearly every round' : `in ${percent(p)} of rounds`);
/** The same after a first one: "in 80% of rounds; not knowing that, in 71%" */
export const inShort = (p: number) => (p >= NEARLY ? 'in nearly every round' : `in ${percent(p)}`);
/** The same the way one says it on voice: "in 7 of 10 rounds". The exact number always stands beside it. */
export function outOfTen(p: number): string {
  const n = Math.round(p * 10);
  if (n >= 10) return 'in nearly every round';
  if (n === 5) return 'in half of the rounds';
  return n ? `in ${n} of 10 rounds` : 'in hardly any round';
}
/** A difference between two shares, in points. */
export const points = (p: number) => Math.round(p * 100);

export function day(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Agent ids as GRID writes them. */
export const AGENTS = (
  'astra breach brimstone chamber clove cypher deadlock fade gekko harbor iso jett kay/o killjoy miks neon omen phoenix ' +
  'raze reyna sage skye sova tejo veto viper vyse waylay yoru'
).split(' ');
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const agentName = (id: string) => (id === 'kay/o' ? 'KAY/O' : capital(id));

/** "Viper’s", "Iso’s" */
export const whose = (name: string) => `${name}\u2019s`;

export const mapName = capital;

export function list(items: string[]): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** "1 match", "3 matches" */
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const article = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a');

/** One to five, the way one says it. */
export const NUMBERS = ['nobody', 'one', 'two', 'three', 'four', 'five'];

/** "45 min", "5 h 40 min" */
export const duration = (minutes: number) =>
  minutes < 90 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
