import { useCallback, useMemo, type ReactNode } from 'react';
import type { Index, Side, TeamEntry } from '../data/types';
import { agentChances, expectations, type Expected, type Outlook } from '../engine/picks';
import { pivot } from '../engine/decide';
import { directions } from '../engine/legs';
import { Chart } from '../map/Chart';
import { Scale } from '../map/ViewKeys';
import { shots } from '../scene/lines';
import type { Link } from '../state/link';
import { useMatch, type Match } from '../state/useMatch';
import { useNotes } from '../state/useNotes';
import { usePlan, type Plan } from '../state/usePlan';
import { call, instead } from '../ui/Calls';
import { company, obstacles } from '../ui/FlightPlan';
import { agentName, clock, count, day, forecast, list, mapName, percent } from '../ui/format';
import { MatchPicker } from '../ui/MatchPicker';
import { caveats, climate, headline, HORIZONS, newest, phrase, type Headline } from '../ui/outlook';
import { STATIONS } from '../ui/TheirAttack';
import { Trouble } from '../ui/Trouble';

interface Props {
  index: Index;
  link: Link;
  go: (change: Partial<Link>) => void;
}

/** Two sheets of paper for the team room: how to attack them, how to defend against them. */
export function Briefing({ index, link, go }: Props) {
  const { team, map, value, fresh, error, retry } = useMatch(index, link);
  if (!value || error)
    return (
      <main className="briefing" aria-busy={!error && !fresh}>
        <MatchPicker index={index} link={{ ...link, side: 'attack' }} go={go} sides={false} />
        {error ? (
          <Trouble what={`The briefing for ${mapName(map)} did not load.`} error={error} retry={retry} />
        ) : (
          <p>Loading the briefing…</p>
        )}
      </main>
    );
  return <Ready {...{ index, team, link, go }} match={value} />;
}

function Ready({ index, team, link, go, match }: Props & { team: TeamEntry; match: Match }) {
  const about = terms(index, team, link, match);
  const theirs = useTheirs(match, match.opponent?.meta.dfn, link, team.name, true);
  const plan = usePlan(match, theirs.setups, link);
  return (
    <main className="briefing" aria-busy={!plan.way && !plan.error}>
      <div className="desk">
        <MatchPicker index={index} link={{ ...link, side: 'attack' }} go={go} sides={false} age={match.opponent?.meta.age} />
        <button
          type="button"
          className="text"
          onClick={() => {
            const notes = document.getElementById('notes');
            notes?.focus({ preventScroll: true });
            notes?.scrollIntoView({ block: 'center' });
          }}
        >
          Jump to our calls
        </button>
        <button type="button" className="action" onClick={() => print()} disabled={!plan.way}>
          Print or save as PDF
        </button>
        {plan.error && <Trouble what="The route did not load." error={plan.error} retry={plan.retry} />}
      </div>
      <AttackSheet {...{ match, team, link, theirs, plan }} terms={about} />
      <DefenceSheet {...{ match, team, link }} terms={about} />
    </main>
  );
}

/** What the forecast is for, and what to know before believing it. On paper nobody can look that up. */
function terms(index: Index, team: TeamEntry, link: Link, match: Match): string[] {
  const asked = link.picks.length ? `, if they bring ${list(link.picks.map(agentName))}` : '';
  return [
    `For a match ${HORIZONS[link.ahead]} after their latest, ${day(team.last)}${asked}.`,
    ...caveats(team, newest(index.teams), link.map, match.opponent?.meta.age),
  ];
}

interface Said {
  match: Match;
  team: TeamEntry;
  link: Link;
  terms: string[];
}

function Sheet({
  said,
  terms: [when, ...warnings],
  team,
  map,
  tape,
  calls = [],
  children,
}: {
  said: Headline;
  /** what to do about it */
  calls?: string[];
  terms: string[];
  team: string;
  map: string;
  tape: string;
  children: ReactNode;
}) {
  return (
    <article className="sheet">
      <header>
        <p>
          <strong>{mapName(map)}</strong> against <strong>{team}</strong>
        </p>
        <p className="quiet">{tape}</p>
      </header>
      <div className="lead">
        <h1>{said.text}</h1>
        {calls.length > 0 && (
          <p className="orders">
            {calls.map((text) => (
              <strong key={text}>{text} </strong>
            ))}
          </p>
        )}
        <p>{said.detail}</p>
        <p className="quiet">
          {when}
          {warnings.length > 0 && <strong> {warnings.join(' ')}</strong>}
        </p>
      </div>
      {children}
    </article>
  );
}

const tapeOf = (side: Side | undefined, what: string) =>
  side
    ? `Headwind briefing, from ${count(side.rounds.length, 'round')} they ${what} in ${count(side.matches.length, 'match', 'matches')}, the last on ${day(side.matches.at(-1)!.date)}`
    : `Headwind briefing, from the map’s own record: no tape of them here`;

/** Everything both sheets say about the opponent. */
function useTheirs(match: Match, side: Side | undefined, link: Link, team: string, attacking: boolean) {
  const { meta } = match.ground;
  const agents = match.opponent?.meta.agents ?? null;
  return useMemo(() => {
    const outlook: Outlook = { ahead: link.ahead, picks: link.picks };
    const setups = expectations(meta, attacking, side, agents, outlook);
    const said = headline(team, match.map, attacking, side ? match.opponent!.meta.age : null, setups);
    const five = [...agentChances(agents, meta.lineups, outlook)].sort((a, b) => b[1] - a[1]).filter(([, p]) => p >= 0.1);
    return { said, setups, listed: setups.filter((s) => s.chance >= 0.12).slice(0, 8), five: five.slice(0, 7) };
  }, [match, meta, side, agents, link.ahead, link.picks, team, attacking]);
}

const marks = (listed: Expected[]) => listed.map((s, i) => ({ x: s.x, y: s.y, text: String(i + 1) }));

/** Whose habit a setup was, if that player has left. Where the player went is said the first time only, to save paper. */
function gone(setups: Expected[]): string[] {
  const said = new Set<string>();
  return setups.map((s) => {
    if (!s.own?.now) return '';
    const again = said.has(s.own.player);
    said.add(s.own.player);
    return again ? ` (${s.own.player})` : ` (${s.own.player}, now ${s.own.now})`;
  });
}

function Numbered({ setups }: { setups: Expected[] }) {
  const left = gone(setups);
  return setups.length ? (
    <ol className="numbered">
      {setups.map((s, i) => (
        <li key={`${s.ability} ${s.zone}`}>
          <strong>{forecast(s.chance)}</strong> {phrase(s).replace(/^an? /, '')}
          {left[i] && <span className="quiet">{left[i]}</span>}
        </li>
      ))}
    </ol>
  ) : (
    <p>No habit on file that is worth preparing for.</p>
  );
}

/** Lines on the map and rows of the table go by letter: two lines may lie in the same place and notice the same share. */
const letter = (i: number) => String.fromCharCode(97 + i);

/** "Omen 98%, Sova 95%", or only the name if it is taken for granted. */
const named = ([agent, p]: readonly [string, number]) => `${agentName(agent)}${p < 1 ? ` ${forecast(p)}` : ''}`;

function AttackSheet({ match, team, link, terms, theirs, plan }: Said & { theirs: ReturnType<typeof useTheirs>; plan: Plan }) {
  const { ground, opponent } = match;
  const { meta } = ground;
  const side = opponent?.meta.dfn;
  const { said, listed, five } = theirs;
  const { ways, way, site } = plan;
  const turn = ways && pivot(ways, theirs.setups);
  const together = useCallback((p: number) => ground.together(p, link.size), [ground, link.size]);
  const weather = useMemo(() => climate(meta, together), [meta, together]);
  const name = meta.sites[site]!.site;
  const steps = way ? directions(ground, way.walk.path, name) : [];
  const second = way ? Math.round(way.walk.arrive / 2) : 15;
  const holder = side?.operator?.holders[0];

  return (
    <Sheet
      said={said}
      terms={terms}
      team={team.name}
      map={match.map}
      tape={tapeOf(side, 'defended')}
      calls={way ? [call(ground, way, name).go, ...(turn && turn.site !== site ? [instead(ground, ways, turn)] : [])] : []}
    >
      <figure>
        <Chart
          ground={ground}
          relief={match.relief}
          second={second}
          size={link.size}
          route={way?.walk.path}
          theirs={marks(listed)}
          shots={shots(listed, meta.width, meta.height)}
          label={`${mapName(match.map)} with the way in and ${count(listed.length, 'expected setup')}`}
        />
        <figcaption>
          The map at {clock(second)}: chance that the first fight hits you within 5 s, in %, {company(link.size)}
          <Scale field="contact" />
        </figcaption>
      </figure>
      <div className="points">
        <section>
          <h2>{side ? 'What they set up' : 'What teams usually set up'}</h2>
          <Numbered setups={listed} />
          {side?.operator && (
            <p>
              Operator in {forecast(side.operator.ahead[link.ahead]!)} of full buys
              {holder?.name && `, usually ${holder.name}${holder.now ? ` (now ${holder.now})` : ''}`}.
            </p>
          )}
        </section>
        <section>
          <h2>{opponent ? 'Who they bring' : 'Who teams bring here'}</h2>
          <p>{list(five.map(named))}.</p>
        </section>
        {way && (
          <section>
            <h2>The quiet way to {name}</h2>
            <ol className="calls">
              {steps.map((s) => (
                <li key={`${s.at} ${s.text}`}>
                  <strong>{clock(s.at)}</strong> {s.text}
                  {s.loud && ', loud'}
                  {s.hold > 0 && `, hold ${s.hold} s`}
                </li>
              ))}
            </ol>
            <p>
              <strong>{percent(way.walk.chance)}</strong> risk that the first fight finds you on the way
              {way.usual !== null && `, ${percent(way.usual)} on the usual ways`}. {obstacles(way)}
            </p>
          </section>
        )}
        <section>
          <h2>The map, against everyone</h2>
          <p>{weather.text}</p>
        </section>
      </div>
    </Sheet>
  );
}

function DefenceSheet({ match, team, link, terms }: Said) {
  const { ground, opponent } = match;
  const { meta } = ground;
  const side = opponent?.meta.atk;
  const { said, listed } = useTheirs(match, side, link, team.name, false);
  const stations = meta.stations.slice(0, STATIONS);
  const [notes, setNotes, temporary] = useNotes(match.map + '|' + team.id);
  const likely = side && [...side.sites].sort((a, b) => b.ahead[link.ahead]! - a.ahead[link.ahead]!);
  return (
    <Sheet said={said} terms={terms} team={team.name} map={match.map} tape={tapeOf(side, 'attacked')}>
      <div className="left">
        <figure>
          <Chart
            ground={ground}
            relief={match.relief}
            theirs={marks(listed)}
            shots={shots(listed, meta.width, meta.height)}
            wires={stations.map((s, i) => ({ line: s.line, text: letter(i) }))}
            label={`${mapName(match.map)} with ${stations.length} lines worth watching`}
          />
          <figcaption>
            Blue lines {letter(0)} to {letter(stations.length - 1)}: where a wire would notice attacks before the first shot
          </figcaption>
        </figure>
        <section className="notes">
          <h2>
            <label htmlFor="notes">Our calls</label>
          </h2>
          <textarea
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Write down what you agreed on. It prints with the sheet and stays on this computer."
            rows={notes.includes('Pre-round ·') ? 10 : 5}
          />
          {temporary && (
            <p className="temporary-note" role="status">
              Storage is off. Print or copy these calls before leaving this page.
            </p>
          )}
          {/* a text box prints only what is in view, a paragraph prints all of it */}
          <p className="on-paper">{notes}</p>
        </section>
      </div>
      <div className="points">
        <section>
          <h2>{side ? 'What they open with' : 'What teams usually open with'}</h2>
          <Numbered setups={listed} />
        </section>
        {side && !!likely?.length && (
          <section>
            <h2>Where they go</h2>
            <p>
              {list(likely.map((s) => `${s.site} ${forecast(s.ahead[link.ahead]!)}`))}. Hardly more than the odds of the map, so
              do not stack.
              {side.arrive && ` Half of recorded arrivals fall between ${clock(side.arrive[0])} and ${clock(side.arrive[2])}.`}
            </p>
          </section>
        )}
        <section>
          <h2>Where to listen</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Line</th>
                <th scope="col">Notices</th>
                <th scope="col">Early by</th>
                <th scope="col">Then they go</th>
              </tr>
            </thead>
            <tbody>
              {stations.map((s, i) => (
                <tr key={s.line.join()}>
                  <th scope="row">
                    <span className="key">{letter(i)}</span>
                    {s.name}
                  </th>
                  <td>{percent(s.catches)}</td>
                  <td>{s.lead === null ? 'unclear' : `${Math.round(s.lead)} s`}</td>
                  <td>
                    {Object.entries(s.sites)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 2)
                      .map(([site, p]) => `${site} ${percent(p)}`)
                      .join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </Sheet>
  );
}
