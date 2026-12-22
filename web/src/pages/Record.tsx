import { useState, type ReactNode } from 'react';
import type { HabitRecord, RouteRecord, Said, Survival, TrackRecord } from '../data/types';
import { storm } from '../scene/palette';
import { day, mapName, NUMBERS, percent, points } from '../ui/format';
import { Reliability } from '../ui/Reliability';
import { Scan } from '../ui/Scan';
import { Trouble } from '../ui/Trouble';

const ABILITIES: Record<string, string> = {
  'toxic-screen': 'Viper’s Toxic Screen',
  'poison-cloud': 'Viper’s Poison Cloud',
  trademark: 'Trademark',
  alarmbot: 'Alarmbot',
  nanoswarm: 'Nanoswarm',
  'sonic-sensor': 'Sonic Sensor',
  'barrier-mesh': 'Barrier Mesh',
  turret: 'Turret',
  shear: 'Shear',
  razorvine: 'Razorvine',
  trapwire: 'Trapwire',
  'cyber-cage': 'Cyber Cage',
  spycam: 'Spycam',
  'arc-rose': 'Arc Rose',
  'recon-bolt': 'Sova’s Recon Bolt',
  haunt: 'Fade’s Haunt',
  'zero-point': 'KAY/O’s ZERO/point',
};

const number = (n: number) => n.toLocaleString('en-US');
/** A share as "71 times in 100" needs it. */
const outOf100 = (p: number) => Math.round(100 * p);

/** Share of a habit that is left a match later, in words. */
const left = (habit: HabitRecord) => (habit.survival ? percent(habit.survival.survives) : 'Nothing measurable');

interface Props {
  /** the maps we can draw */
  maps: string[];
  record: TrackRecord | null;
  error: Error | null;
  retry: () => void;
}

/** Every kind of forecast, checked on matches it had not seen. Good news and bad. */
export function Record({ maps, record: r, error, retry }: Props) {
  if (error) return <Trouble what="The track record did not load." error={error} retry={retry} />;
  if (!r) return <main className="record" aria-busy="true" />;
  const { any, agent, operator } = r.habits;
  const { product, attack } = any;
  const { sight, contact, routes } = r.summary;
  const s = any.survival!;
  const [tape, ours] = [product.sheet.at(-1)!, product.forecast.at(-1)!];
  const two = agent.update.locked.find((l) => l.k === 2);
  const hand = r.habits.setup.byHand;
  const league = r.otherLeague;

  return (
    <main className="record">
      <header>
        <h1>Does it come true?</h1>
        <p className="lede">
          Where the tape says {percent(tape.said)}, it happens in {percent(tape.happened)} of rounds. Where Headwind says{' '}
          {percent(ours.said)}, it happens in {percent(ours.happened)}.
        </p>
      </header>

      <Section title="Tape overstates, Headwind does not">
        <p>
          {number(product.n)} forecasts in {number(product.matches)} later matches, each made with the tape a coach would have had
          that morning. Rings are the plain share on that tape. Discs are the number Headwind shows: how likely they are to bring
          the agent, times how likely the setup is if they do. On the dotted line, what was said is what happened.
        </p>
        <p>
          In a single match the tape misses by <strong>{points(product.miss.sheet)} points</strong> on average and Headwind by{' '}
          <strong>{points(product.miss.forecast)}</strong>. Even with exactly the right chances one would miss by{' '}
          {points(product.miss.luck)}, because agents stay at home and a match is short. For what an attack opens with, the tape
          misses by {points(attack.miss.sheet)} points and Headwind by {points(attack.miss.forecast)}.
        </p>
        <div>
          <div className="pair">
            {(
              [
                ['What they set up', product],
                ['What their attack opens with', attack],
              ] as const
            ).map(([name, p]) => (
              <div key={name}>
                <h3>{name}</h3>
                <Reliability
                  top={1}
                  unit="forecasts"
                  label={`${name}: share said against share seen later, for the tape and for Headwind`}
                  series={[
                    { name: 'Tape', marks: p.sheet, shape: 'ring' },
                    { name: 'Headwind', marks: p.forecast, shape: 'disc' },
                  ]}
                />
              </div>
            ))}
          </div>
          <Bars
            title="What they set up: how far off in a single match, on average"
            mark="Headwind"
            rows={[
              ['Tape', product.miss.sheet],
              ['Tape, a fifth off everything', product.miss.rule],
              ['Headwind', product.miss.forecast],
              ['With the right chances', product.miss.luck],
            ]}
            show={(miss) => `${points(miss)} points`}
          />
        </div>
      </Section>

      <Section title="What is left of a habit a match later">
        <p>
          What a team does in {percent(s.sheet)} of rounds on tape, it does in {percent(s.next)} of rounds the next time. Other
          teams do it in {percent(s.normal)}, so {percent(s.survives)} of the habit is left. Each line runs from tape to next
          match, the tick is everyone else.
        </p>
        <p>
          Viper&rsquo;s wall mostly stays. Where a team likes to go hardly does. A setup belongs to a player in a team: if the
          same one has the agent again, {percent(hand.same!.survives)} of it is left, with somebody else{' '}
          {percent(hand.other!.survives)}. Who takes the agent to a new team takes {percent(hand.moved!.survives)} along. And tape
          goes stale:
        </p>
        <Ages ages={any.byAge} />
        <SurvivalTable record={r} />
      </Section>

      <Section title="What if they bring Killjoy?">
        <p>
          Tick an agent, and the chances of everything else move: only so many slots are left, some agents rarely come together,
          and a surprise says that they have something new. To check it, we told Headwind one to four of the five agents a team
          really brought, drawn at random, and asked for the others.
        </p>
        {two && (
          <p>
            With two known, the penalty for wrong guesses (log loss) is {two.plain.toFixed(2)} for a forecast that ignores them,{' '}
            {two.seats.toFixed(2)} for one that only counts the free slots and <strong>{two.updated.toFixed(2)}</strong> here.
          </p>
        )}
        <table className="slim">
          <caption className="quiet">Chance of an agent, with one to four others known</caption>
          <thead>
            <tr>
              <th scope="col">Said</th>
              <th scope="col">Came</th>
              <th scope="col">Cases</th>
            </tr>
          </thead>
          <tbody>
            {agent.update.reliability.map((b) => (
              <tr key={b.said}>
                <td>{percent(b.said)}</td>
                <td>{percent(b.happened)}</td>
                <td>{number(b.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="The storm map">
        <p>
          How likely the round&rsquo;s first fight is to find you within five seconds, by place and moment, on{' '}
          {number(contact.rounds)} later rounds. It keeps its word from calm to rough and for groups of any size, on the average
          of all maps. On a single map the rough places can be {percent(r.contact.worstMap)} off.
        </p>
        <p>
          Take a moment that led to a fight and one that did not: the forecast rates the right one as rougher{' '}
          {outOf100(contact.auc)} times in 100. Most of that is knowing the place. A map without a clock gets{' '}
          {outOf100(contact.aucPlace)}, a heatmap of kills {outOf100(contact.aucKills)}, the clock alone{' '}
          {outOf100(contact.aucClock)}, a coin 50.
        </p>
        <p>
          Rough does not mean lost. Where contact is rare, attackers get the first kill {outOf100(r.contact.duels[0]!.won)} times
          in 100; in the roughest places it is {outOf100(r.contact.duels.at(-1)!.won)}.
        </p>
        <div className="pair">
          <Reliability
            top={0.5}
            unit="player moments"
            label="Contact chance said against what happened"
            series={[{ name: 'Contact within five seconds', marks: r.contact.reliability, shape: 'disc', color: storm }]}
          />
          <table>
            <caption className="quiet">Contact within five seconds, by how many attackers are together</caption>
            <thead>
              <tr>
                <th scope="col">Together</th>
                <th scope="col">Said</th>
                <th scope="col">Happened</th>
              </tr>
            </thead>
            <tbody>
              {r.contact.company.map((c) => (
                <tr key={c.size}>
                  <th scope="row">{NUMBERS[c.size]}</th>
                  <td>{(c.said * 100).toFixed(1)}%</td>
                  <td>{(c.happened * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="The quiet way in">
        <p>
          Walks were planned on earlier matches. The ways teams really took to a site add up to {percent(routes.usual)} contact
          for usual company, about two together. The planned ones promised {percent(routes.promised)}; priced again with later
          matches only, they come to {percent(routes.kept)}. For five together it is {percent(routes.five.usual)},{' '}
          {percent(routes.five.promised)} and {percent(routes.five.kept)}.
        </p>
        <p>
          The harder test is people. When attackers in later matches came by a planned walk at the planned time, the first fight
          should have found them {number(Math.round(r.passersBy.expected))} times. It did {number(r.passersBy.found)} times.
        </p>
        <p>
          The calmest walk anybody took on the earlier tape is even a little better ({percent(routes.copied)}). The
          planner&rsquo;s merit is that it has an answer for every arrival and steers around what this opponent sets up.
        </p>
        <div>
          <RouteTable
            routes={[
              { name: 'About two together', ...routes },
              { name: 'Five together', ...routes.five },
            ]}
          />
          <details>
            <summary>All {routes.sites} ways in</summary>
            <RouteTable
              routes={Object.entries(r.routes).flatMap(([map, sites]) =>
                sites.map((site) => ({ ...site, name: `${mapName(map)} ${site.site}` })),
              )}
            />
          </details>
        </div>
      </Section>

      <Section title="Wires">
        <p>
          The best line per map, picked on earlier matches, notices {percent(r.wires.best)} of later attacks before the first
          shot. Where teams really string their Trapwires it is about {percent(r.wires.real)}. Many of those have another job:
          they guard a site while its defender looks elsewhere.
        </p>
        <p>
          Over {r.wires.lines} lines the later rate was {(r.wires.gap * 100).toFixed(1)} points off the earlier one on average, at
          worst {(r.wires.worstGap * 100).toFixed(0)}. How often a line catches one particular team cannot be forecast beyond
          that.
        </p>
        <Bars
          title="Attacks noticed before the first shot"
          mark="Best line per map"
          rows={[
            ['Best line per map', r.wires.best],
            ['Where teams string them', r.wires.real],
          ]}
        />
      </Section>

      <Section title="Maps without a map">
        <p>
          No file describes the maps, and none of Riot&rsquo;s artwork is used. The floor is where{' '}
          {Math.round(r.data.positions / 1e6)} million recorded positions were, heights come from the altitude of ability casts,
          and walls are found like bones in a CT scan: every hit is a ray that got through.
        </p>
        <p>
          Of {number(sight.hits)} later hits, {(sight.open * 100).toFixed(1)}% ran along a line the scan calls open. Reading walls
          off the floor plan alone would explain {percent(sight.floorOnly)}, since people shoot over boxes and through windows.
        </p>
        <Scan map={maps.includes('haven') ? 'haven' : maps[0]!} />
      </Section>

      {league && (
        <Section title="In another league">
          <p>
            {number(r.data.rounds)} rounds from {number(r.data.series)} series are on file, the last from {day(r.data.lastMatch)},
            and those of 2026 are all Game Changers. So we also learned from everything before June 2025 and forecast{' '}
            {league.setups.matches} matches of that summer&rsquo;s VCT, Masters Toronto included.
          </p>
          <p>
            Headwind was still closer than the tape there, but too low. Over {number(league.setups.n)} forecasts the tape missed
            by {points(league.setups.miss.sheet)} points and Headwind by {points(league.setups.miss.forecast)}, and setups came{' '}
            {percent(league.setups.more)} more often than Headwind said, in {league.setups.low} of the {league.setups.classes}{' '}
            classes of the chart. In the {league.masters.matches} matches of Masters Toronto alone it was no better than the tape:
            off by {(league.masters.miss.forecast * 100).toFixed(1)} points against {(league.masters.miss.sheet * 100).toFixed(1)}
            . At that tournament the tape was {Math.round(league.masters.age)} days old at the median and the agent came in{' '}
            {percent(league.masters.came)} of cases, so nothing had time to fade.
          </p>
          <p>
            Attackers were found by the first fight {percent(1 - league.contact.happened / league.contact.said)} less often than
            the storm map said.
          </p>
          <div className="pair">
            <div>
              <h3>What they set up, VCT in summer 2025</h3>
              <Reliability
                top={1}
                unit="forecasts"
                label="VCT setups: share said against share seen later, for the tape and for Headwind"
                series={[
                  { name: 'Tape', marks: league.setups.sheet, shape: 'ring' },
                  { name: 'Headwind', marks: league.setups.forecast, shape: 'disc' },
                ]}
              />
            </div>
          </div>
        </Section>
      )}

      <Section title="What Headwind does not forecast">
        <ul className="plain">
          <li>
            <strong>Who wins.</strong> We replayed planned executes against old rounds and scored them. In our trials the scores
            told won rounds from lost ones no better than a coin, so the app has no win chance.
          </li>
          <li>
            <strong>A team&rsquo;s favourite site.</strong> {left(r.habits.site)} of the lean is left a match later. The app says
            so and tells you not to stack.
          </li>
          <li>
            <strong>Where an Operator will stand.</strong> {left(r.habits.post)} of a favourite post is left. Whether one is in
            hand can be forecast, but only roughly: {offBy(operator)}.
          </li>
          {r.firstKill.left && (
            <li>
              <strong>How first duels with an Operator go.</strong> Teams that had the first kill in{' '}
              {percent(r.firstKill.left.sheet)} of their rounds with one had it in {percent(r.firstKill.left.next)} of those in
              the next match, like everybody else ({percent(r.firstKill.left.normal)}).
            </li>
          )}
          <li>
            <strong>Fights particular to one opponent.</strong> In our trials their own fights did not improve the storm map for
            their next match. It is the same against everyone; what they repeat is what differs.
          </li>
          <li>
            <strong>Smokes.</strong> The feed says where a controller stood, not where the smoke went. Only Viper&rsquo;s cloud
            and wall, which start from the caster, are in the forecast.
          </li>
          <li>
            <strong>Pistol rounds, saves and what follows a plant.</strong> Too few rounds per team, or too much that depends on
            what just happened.
          </li>
        </ul>
      </Section>
    </main>
  );
}

/** The largest class of forecasts, the one to judge a kind by. */
/** The class of forecasts that came true most above what was said and the one most below, in a sentence. */
function offBy(habit: HabitRecord): string {
  const gap = (m: Said) => m.happened - m.said;
  const under = habit.forecast.reduce((a, b) => (gap(b) > gap(a) ? b : a));
  const over = habit.forecast.reduce((a, b) => (gap(b) < gap(a) ? b : a));
  const one = (m: Said) => `where Headwind said ${percent(m.said)}, it was ${percent(m.happened)}`;
  return [...(gap(under) > 0.02 ? [one(under)] : []), ...(gap(over) < -0.02 ? [one(over).replace('Headwind', 'it')] : [])]
    .join(', and ')
    .replace(/^where it/, 'where Headwind');
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const span = (from: number, to: number) =>
  from === 0
    ? 'last week'
    : to > 1000
      ? 'older'
      : to > 60
        ? `${Math.round(from / 30)} to ${Math.round(to / 30)} months`
        : `${Math.round(from / 7)} to ${Math.round(to / 7)} weeks`;

/** How much is left by the age of the last tape. */
function Ages({ ages }: { ages: (Survival & { from: number; to: number })[] }) {
  return (
    <p className="ages">
      {ages.map((a) => (
        <span key={a.from}>
          <strong>{percent(Math.max(0, a.survives))}</strong> {span(a.from, a.to)}
        </span>
      ))}
    </p>
  );
}

/** Enough to see the pattern; the others are one click away. */
const TELLING = ['toxic-screen', 'trademark', 'alarmbot', 'trapwire', 'agent', 'operator', 'site', 'post'];

function SurvivalTable({ record }: { record: TrackRecord }) {
  const { any, agent, opening, operator, early, site, tempo, post } = record.habits;
  const named: [id: string, name: string, survival: Survival | null][] = [
    ...Object.entries(any.byAbility).map(([id, s]): [string, string, Survival] => [id, ABILITIES[id] ?? id, s]),
    ['agent', 'Agents they bring', agent.survival],
    ['opening', 'What an attack opens with', opening.survival],
    ['operator', 'An Operator in hand', operator.survival],
    ['early', 'Early positions in attack', early.survival],
    ['site', 'A favourite site', site.survival],
    ['tempo', 'Shots in the first 15 s', tempo.survival],
    ['post', 'The Operator’s post', post.survival],
  ];
  const [all, setAll] = useState(false);
  const known = named.flatMap(([id, name, s]) => (s ? [{ id, name, s }] : [])).sort((a, b) => b.s.survives - a.s.survives);
  const rows = all ? known : known.filter((k) => TELLING.includes(k.id));
  const W = 420;
  const x = (p: number) => 8 + (p / 0.9) * (W - 16);
  return (
    <div>
      <table className="survival">
        <thead>
          <tr>
            <th scope="col">Habit</th>
            <th scope="col">
              <span className="survival-key">
                <svg width="14" height="14" aria-hidden="true">
                  <circle className="gauge-tape" cx="7" cy="7" r="4.6" />
                </svg>{' '}
                on tape
                <svg width="14" height="14" aria-hidden="true">
                  <circle className="gauge-expect" cx="7" cy="7" r="5.4" />
                </svg>{' '}
                next match
                <svg width="8" height="14" aria-hidden="true">
                  <line className="gauge-normal" x1="4" x2="4" y1="0" y2="14" />
                </svg>{' '}
                everyone else
              </span>
            </th>
            <th scope="col">Left</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ name, s }) => (
            <tr key={name} title={`${number(s.claims)} habits checked. 95% range ${percent(s.low)} to ${percent(s.high)}.`}>
              <th scope="row">{name}</th>
              <td>
                <svg
                  viewBox={`0 0 ${W} 20`}
                  role="img"
                  aria-label={`Tape ${percent(s.sheet)}, next match ${percent(s.next)}, everyone else ${percent(s.normal)}`}
                >
                  <line className="gauge-axis" x1={x(0)} x2={x(0.9)} y1="10" y2="10" />
                  <line className="survival-run" x1={x(s.sheet)} x2={x(s.next)} y1="10" y2="10" />
                  <line className="gauge-normal" x1={x(s.normal)} x2={x(s.normal)} y1="2" y2="18" />
                  <circle className="gauge-tape" cx={x(s.sheet)} cy="10" r="5" />
                  <circle className="gauge-expect" cx={x(s.next)} cy="10" r="6" />
                </svg>
              </td>
              <td>
                <strong>{percent(s.survives)}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!all && (
        <button type="button" className="text more" onClick={() => setAll(true)}>
          {known.length - rows.length} more kinds of habits
        </button>
      )}
    </div>
  );
}

interface BarsProps {
  title: string;
  rows: [name: string, share: number][];
  /** the row it is about */
  mark: string;
  show?: (share: number) => string;
}

/** Shares as bars, for a few numbers that only make sense next to each other. */
function Bars({ title, rows, mark, show = percent }: BarsProps) {
  const top = Math.max(...rows.map(([, share]) => share));
  return (
    <table className="bars">
      <caption className="quiet">{title}</caption>
      <tbody>
        {rows.map(([name, share]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>
              <span className={`bar${name === mark ? ' ours' : ''}`} style={{ width: `${(share / top) * 100}%` }} />
            </td>
            <td>
              <strong>{show(share)}</strong>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Saving = Pick<RouteRecord, 'usual' | 'promised' | 'kept'> & { name: string };

function RouteTable({ routes }: { routes: Saving[] }) {
  const W = 420;
  const x = (p: number) => 8 + (p / 0.7) * (W - 16);
  return (
    <table className="survival routes">
      <thead>
        <tr>
          <th scope="col">Way in</th>
          <th scope="col">
            <span className="survival-key">
              <svg width="8" height="14" aria-hidden="true">
                <line className="gauge-normal" x1="4" x2="4" y1="0" y2="14" />
              </svg>{' '}
              as teams go
              <svg width="14" height="14" aria-hidden="true">
                <circle className="promised" cx="7" cy="7" r="4.6" />
              </svg>{' '}
              promised
              <svg width="14" height="14" aria-hidden="true">
                <circle className="kept" cx="7" cy="7" r="5.4" />
              </svg>{' '}
              later matches
            </span>
          </th>
          <th scope="col">Saved</th>
        </tr>
      </thead>
      <tbody>
        {routes.map((r) => (
          <tr key={r.name}>
            <th scope="row">{r.name}</th>
            <td>
              <svg
                viewBox={`0 0 ${W} 20`}
                role="img"
                aria-label={`Usual ${percent(r.usual)}, promised ${percent(r.promised)}, kept ${percent(r.kept)}`}
              >
                <line className="gauge-axis" x1={x(0)} x2={x(0.7)} y1="10" y2="10" />
                <line className="saved-run" x1={x(r.usual)} x2={x(r.kept)} y1="10" y2="10" />
                <line className="gauge-normal" x1={x(r.usual)} x2={x(r.usual)} y1="2" y2="18" />
                <circle className="kept" cx={x(r.kept)} cy="10" r="6" />
                <circle className="promised" cx={x(r.promised)} cy="10" r="4.6" />
              </svg>
            </td>
            <td>
              <strong>{Math.round((r.usual - r.kept) * 100)}</strong> points
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
