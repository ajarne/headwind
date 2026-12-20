import { useMemo, type ReactNode } from 'react';
import type { Ground } from '../engine/ground';
import { AROUND, expectedOf, IN_THE_WAY, LIKELY } from '../engine/hazards';
import { directions } from '../engine/legs';
import type { Expected } from '../engine/picks';
import type { Walk } from '../engine/planner';
import { easiest, type Plan, type Way } from '../state/usePlan';
import { capital, clock, count, forecast, list, NUMBERS, percent } from './format';
import { phrase } from './outlook';

interface Props {
  team: string;
  ground: Ground;
  plan: Plan;
  size: number;
  /** false if there is nothing on file about this opponent */
  tape: boolean;
  onSite: (site: number) => void;
  onArrive: (second: number) => void;
  second: number;
  onSecond: (second: number) => void;
}

/** "for two together", "for one player alone" */
export const company = (size: number) => (size > 1 ? `for ${NUMBERS[size]} together` : 'for one player alone');

/** The quietest way to each site, and what waits there. */
export function FlightPlan({ team, ground, plan, size, tape, onSite, onArrive, second, onSecond }: Props) {
  const { walks, ways, site, way, error, retry } = plan;
  const { sites } = ground.meta;
  const steps = useMemo(() => (way ? directions(ground, way.walk.path, sites[site]!.site) : []), [ground, way, sites, site]);
  const names = sites.map((s) => s.site);
  return (
    <section aria-labelledby="plan">
      <h2 id="plan">The quiet way in</h2>
      <p className="quiet">
        Contact on the way to each site {company(size)}, and how many likely setups{' '}
        {tape ? `of ${team} are on the way or around the site` : 'teams have there'}.
      </p>
      <div className="options" role="group" aria-label="Site">
        {names.map((name, i) => (
          <button key={name} type="button" aria-pressed={i === site} onClick={() => onSite(i)}>
            <span className="letter">{name}</span>
            <strong>{ways ? percent(ways[i]!.walk.chance) : '\u2026'}</strong>
            <span className="quiet">{ways ? tally(ways[i]!) : '\u2026'}</span>
          </button>
        ))}
      </div>
      {error ? (
        <p>
          {error.message === 'unreachable site' ? 'No route could be found to every site in time.' : 'The planner did not start.'}{' '}
          <button type="button" className="text" onClick={retry}>
            Try again
          </button>
        </p>
      ) : !walks || !ways || !way ? (
        <p className="quiet">Planning {ground.spots.toLocaleString('en-US')} places, every half second.</p>
      ) : (
        <>
          <p>{verdict(names, ways)}</p>
          <Comparison names={names} ways={ways} />
          <p>
            On {names[site]} at {clock(way.walk.arrive)}: <strong className="big">{percent(way.walk.chance)}</strong> risk that
            the first fight finds you on the way.
            {way.usual !== null && (
              <>
                {' '}
                The usual ways carry <strong>{percent(way.usual)}</strong>.
              </>
            )}
          </p>
          <ArrivalChart ground={ground} walks={walks[site]!} walk={way.walk} site={site} size={size} onArrive={onArrive} />
          <ol className="legs">
            {steps.map((step, i) => (
              <li
                key={`${step.at} ${step.text}`}
                aria-current={second >= step.at && (i === steps.length - 1 || second < steps[i + 1]!.at) ? 'step' : undefined}
              >
                <button type="button" onClick={() => onSecond(step.at)}>
                  <time>{clock(step.at)}</time> {step.text}
                  {step.loud && <span className="quiet">, loud</span>}
                  {step.hold > 0 && <span className="quiet">, hold {step.hold} s</span>}
                </button>
              </li>
            ))}
          </ol>
          <p>
            {steps.some((s) => s.loud) && 'Everybody hears that door turn. The risk above counts it. '}
            {obstacles(way)}
          </p>
        </>
      )}
    </section>
  );
}

/** Separates our judgement about the cost of utility from the contact forecast. */
export function Comparison({ names, ways }: { names: string[]; ways: Way[] }) {
  const best = easiest(ways);
  const score = (n: number) => (n * 100).toFixed(1);
  return (
    <details className="compare-sites">
      <summary>How we compare sites</summary>
      <p>
        Start with contact in points. For each setup at {percent(LIKELY)} or higher, multiply its chance by {IN_THE_WAY * 100} on
        the way or {AROUND * 100} around the site. These weights are a judgement call.
      </p>
      <table aria-label="Site comparison in points">
        <thead>
          <tr>
            <th scope="col">Site</th>
            <th scope="col">Contact</th>
            <th scope="col">On way</th>
            <th scope="col">Nearby</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {ways.map((w, i) => (
            <tr key={names[i]} data-best={best === i || undefined}>
              <th scope="row">
                {names[i]} <time>{clock(w.walk.arrive)}</time>
              </th>
              <td>{score(w.walk.chance)}</td>
              <td>{score(IN_THE_WAY * expectedOf(w.crossed))}</td>
              <td>{score(AROUND * expectedOf(w.waiting))}</td>
              <td>{score(w.effort)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="quiet">We suggest {names[best]} for the lowest total before rounding. Times show when you reach each site.</p>
    </details>
  );
}

const tally = ({ crossed, waiting }: Way) =>
  !crossed.length && !waiting.length
    ? 'no habit on file'
    : crossed.length
      ? `${crossed.length} on the way, ${waiting.length} around`
      : `${count(waiting.length, 'likely setup')} around`;

/** How much contact a setup in the way is worth is our judgement (METHOD.md). Sites closer together than this, in
 * chance of contact, could as well be ranked the other way round, and the verdict says so. */
const CLOSE = 0.05;

/** Guards are told apart from this many setups on, weighed as the choice of the site weighs them. */
const SOME = 0.005;

/**
 * What speaks for site `a` against site `b`, whose setups weigh more, in what the buttons show: nothing or fewer in the way,
 * or fewer around the site. Where the counts do not show it, the weighted cost of utility is lower (METHOD.md).
 */
function lighter(a: Way, b: Way): 'free' | 'way' | 'around' | 'cost' {
  if (a.crossed.length < b.crossed.length) return a.crossed.length ? 'way' : 'free';
  if (a.crossed.length === b.crossed.length && a.waiting.length < b.waiting.length) return 'around';
  return 'cost';
}

/** The same, said of the chosen site after "but". */
const BUT = {
  free: 'no likely setup stands in the way',
  way: 'less stands in the way',
  around: 'less waits around the site',
  cost: 'setups cost fewer points there',
};

/** The same, said of another site. */
const AT = {
  free: (site: string) => `no likely setup stands in the way to ${site}`,
  way: (site: string) => `less stands in the way to ${site}`,
  around: (site: string) => `less waits around ${site}`,
  cost: (site: string) => `setups cost fewer points at ${site}`,
};

/**
 * Which way in is the easiest, and what speaks for another one. Contact is compared as the buttons show it, in whole
 * percent, and setups by what the buttons count, so that the sentence never says what the buttons beside it deny.
 */
export function verdict(names: string[], ways: Way[]): string {
  const easy = easiest(ways);
  const mine = ways[easy]!;
  const me = names[easy]!;
  const contact = (w: Way) => Math.round(w.walk.chance * 100);
  const guard = (w: Way) => w.effort - w.walk.chance;
  const others = ways.flatMap((w, i) =>
    i === easy ? [] : [{ w, name: names[i]!, louder: contact(w) - contact(mine), lighter: guard(w) < guard(mine) - SOME }],
  );
  // only another site that is better in one respect makes the choice a matter of weights
  const rivals = others.filter((o) => o.louder < 0 || o.lighter);
  const close = rivals.some((o) => o.w.effort - mine.effort < CLOSE) ? ' A close call.' : '';
  const quieter = others.filter((o) => o.louder < 0).sort((a, b) => a.louder - b.louder || a.w.effort - b.w.effort)[0];
  if (quieter)
    return `${me} costs ${count(-quieter.louder, 'point')} more contact than ${quieter.name}, but ${BUT[lighter(mine, quieter.w)]}.${close}`;
  const level = others.filter((o) => o.louder === 0);
  const all = level.length === others.length;
  const first = !level.length
    ? `${me} is the quietest way in`
    : !all
      ? `No way in is quieter than ${me}`
      : others.length === 1
        ? `${me} and ${level[0]!.name} are equally quiet`
        : 'The ways in are equally quiet';
  const barer = others.filter((o) => o.lighter).sort((a, b) => guard(a.w) - guard(b.w))[0];
  if (barer) {
    const there = AT[lighter(barer.w, mine)](barer.name);
    return barer.louder > 0
      ? `${first}. ${capital(there)}, for ${count(barer.louder, 'point')} more contact.${close}`
      : `${first}, and ${there}.${close}`;
  }
  // nothing speaks for another site: say how the setups compare where that can be said
  const heavier = others.filter((o) => guard(o.w) > guard(mine) + SOME);
  const same = (w: Way) => w.crossed.length === mine.crossed.length && w.waiting.length === mine.waiting.length;
  if (heavier.length === others.length) {
    // A clear path can still leave more setups at the site. Name the cost
    // instead of calling that site the least guarded.
    if (heavier.every((o) => mine.waiting.length <= o.w.waiting.length && lighter(mine, o.w) !== 'cost'))
      return all
        ? `${first}, and ${me} is the least guarded site.`
        : level.length
          ? `${first}, and it is the least guarded site.`
          : `${first} and the least guarded site.`;
    return `${first}, and setups cost the fewest points at ${me}.`;
  }
  if (!heavier.length && others.every((o) => same(o.w))) return `${first}, with similar setup costs.`;
  return `${first}.`;
}

/** What to expect on the way and around the site, without false comfort. */
export function obstacles({ crossed, waiting }: Way): string {
  const named = (all: Expected[]) => list(all.slice(0, 4).map((s) => `${phrase(s)} (${forecast(s.chance)})`));
  if (!crossed.length && !waiting.length) return 'No habit on file for this way or the site. Clear it anyway.';
  return [
    crossed.length && `On the way, check for ${named(crossed)}.`,
    waiting.length &&
      `${crossed.length ? 'Around the site, also expect' : 'No likely setup on the way. Around the site, expect'} ${named(waiting)}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

const W = 460;
const H = 138;
const PAD = { left: 34, right: 10, top: 12, bottom: 22 };

/** Contact on the way against arrival time: the quietest way and the usual ones. Drag to pick an arrival. */
function ArrivalChart({
  ground,
  walks,
  walk,
  site,
  size,
  onArrive,
}: {
  ground: Ground;
  walks: Walk[];
  walk: Walk;
  site: number;
  size: number;
  onArrive: (second: number) => void;
}): ReactNode {
  const info = ground.meta.sites[site]!;
  const from = walks[0]!.arrive;
  const to = walks.at(-1)!.arrive;
  const real = info.usual.map((u) => [u.second, u.chance[size - 1]!] as const).filter(([s]) => s >= from && s <= to);
  const top = Math.min(1, Math.max(0.5, ...real.map(([, p]) => p + 0.06), ...walks.map((w) => w.chance + 0.06)));
  const x = (s: number) => PAD.left + ((s - from) / (to - from)) * (W - PAD.left - PAD.right);
  const y = (p: number) => PAD.top + (1 - p / top) * (H - PAD.top - PAD.bottom);
  const path = (points: readonly (readonly [number, number])[]) =>
    points.map(([s, p], i) => `${i ? 'L' : 'M'}${x(s).toFixed(1)} ${y(p).toFixed(1)}`).join('');
  const tag = real[Math.floor(real.length * 0.62)];
  return (
    <figure className="arrivals">
      <div>
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          {[0, 0.25, 0.5, 0.75]
            .filter((p) => p < top)
            .map((p) => (
              <g key={p}>
                <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={y(p)} y2={y(p)} />
                <text x={PAD.left - 6} y={y(p) + 4} textAnchor="end">
                  {Math.round(p * 100)}%
                </text>
              </g>
            ))}
          {Array.from({ length: 7 }, (_, i) => i * 10)
            .filter((s) => s >= from && s <= to)
            .map((s) => (
              <text key={s} x={x(s)} y={H - 5} textAnchor="middle">
                {clock(s)}
              </text>
            ))}
          <path className="usual-line" d={path(real)} />
          {tag && (
            <text x={x(tag[0])} y={y(tag[1]) - 7} textAnchor="middle">
              the usual ways
            </text>
          )}
          <path className="ours" d={path(walks.map((w) => [w.arrive, w.chance]))} />
          <line className="pick" x1={x(walk.arrive)} x2={x(walk.arrive)} y1={y(walk.chance)} y2={H - PAD.bottom} />
          <circle className="pick" cx={x(walk.arrive)} cy={y(walk.chance)} r="6" />
        </svg>
        <input
          type="range"
          min={from}
          max={to}
          step="0.5"
          value={walk.arrive}
          aria-label="Arrival on the site"
          aria-valuetext={`${clock(walk.arrive)}, ${percent(walk.chance)}`}
          style={{ left: `${(PAD.left / W) * 100}%`, right: `${(PAD.right / W) * 100}%` }}
          onChange={(e) => onArrive(Number(e.target.value))}
        />
      </div>
      <figcaption className="quiet">
        Arrival on {info.site} by round clock. Drag to choose another time. All of this holds as long as no fight starts elsewhere
        first.
      </figcaption>
    </figure>
  );
}
