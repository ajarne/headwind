import { useState } from 'react';
import type { ByHand, FirstKills, HabitRecord, OperatorReport, Side, TrackRecord } from '../data/types';
import type { Expected, Outlook } from '../engine/picks';
import { idOf } from '../map/pins';
import { Sign } from '../map/symbols';
import { agentName, clock, count, day, forecast, inRounds, inShort, list, percent } from './format';
import { Gauge, GaugeKey } from './Gauge';
import { comparison, counted, trust, whereabouts } from './outlook';
import { PlaceTable } from './PlaceTable';
import { Tape } from './Tape';

/** From this chance on a setup is listed without being asked for, and from that one on at all. */
const SHOWN = 0.2;
const LEAST = 0.05;

interface Props {
  title: string;
  /** their rounds on file; undefined if there are none */
  side: Side | undefined;
  setups: Expected[];
  outlook: Outlook;
  /** how forecasts for this side came true: before any pick is known, and for teams that brought the agent */
  record: Pick<HabitRecord, 'forecast'> | undefined;
  given: (HabitRecord & { byHand: ByHand }) | undefined;
  posts: TrackRecord['habits']['post'] | undefined;
  /** what an Operator does to the first kill, over all teams */
  duels?: FirstKills | undefined;
  picked: string | null;
  onPick: (id: string | null) => void;
  playing: number | null;
  onPlay: (round: number) => void;
  operator?: OperatorReport | null;
  /** the map shows where Operators look */
  lines?: boolean;
  onLines?: (on: boolean) => void;
  /** put a round with a setup next to one without */
  onCompare?: (() => void) | undefined;
}

/** What to expect from this opponent, agent by agent, with the evidence one click away. */
export function Setups(props: Props) {
  const { title, side, setups, outlook, operator, picked, onCompare } = props;
  const [all, setAll] = useState(false);
  const worth = setups.filter((s) => s.chance >= LEAST);
  const listed = all ? worth : worth.filter((s) => s.chance >= SHOWN || idOf(s) === picked);
  const groups = [...new Set(listed.map((s) => s.agent))].map((agent) => ({
    agent,
    rows: listed.filter((s) => s.agent === agent),
  }));
  return (
    <section aria-labelledby="setups">
      <h2 id="setups">{title}</h2>
      {groups.length ? <GaugeKey tape={side !== undefined} /> : <p>No habit on file that is worth preparing for.</p>}
      {groups.map(({ agent, rows }) => (
        <Group key={agent} {...props} agent={agent} rows={rows} />
      ))}
      {worth.length > listed.length && (
        <button type="button" className="text more" onClick={() => setAll(true)}>
          {count(worth.length - listed.length, 'less likely one')}
        </button>
      )}
      {operator && <Operator {...props} report={operator} outlook={outlook} />}
      {side && (
        <p className="quiet source">
          From {count(side.rounds.length, 'round')} in {count(side.matches.length, 'match', 'matches')}, the last on{' '}
          {day(side.matches.at(-1)!.date)}.{' '}
          {onCompare && (
            <button type="button" className="text" onClick={onCompare}>
              Compare a round with and one without
            </button>
          )}
        </p>
      )}
    </section>
  );
}

function Group({ agent, rows, ...props }: Props & { agent: string; rows: Expected[] }) {
  const { outlook, side, picked, onPick } = props;
  const own = rows.flatMap((s) => s.own ?? []);
  const who = [...new Map(own.map((s) => [s.player, s.now])).entries()].slice(0, 2);
  return (
    <div className="group">
      <h3>
        {agentName(agent)} <span>{list(who.map(([name, now]) => (now ? `${name} (now ${now})` : name)))}</span>
        <span className="brought">
          {outlook.picks.includes(agent) ? 'if they bring it' : `${forecast(rows[0]!.brought)} likely to be there`}
        </span>
      </h3>
      {!own.length && side && (
        <p className="quiet">{agentName(agent)} is not on their tape here. This is what other teams do with that agent.</p>
      )}
      <ol className="warnings">
        {rows.map((s) => (
          <Row
            key={idOf(s)}
            {...props}
            setup={s}
            open={picked === idOf(s)}
            onToggle={() => onPick(picked === idOf(s) ? null : idOf(s))}
          />
        ))}
      </ol>
    </div>
  );
}

function Row({
  setup: s,
  side,
  outlook,
  record,
  given,
  open,
  onToggle,
  playing,
  onPlay,
}: Props & { setup: Expected; open: boolean; onToggle: () => void }) {
  return (
    <li className={open ? 'open' : undefined}>
      <button type="button" className="warning" aria-expanded={open} onClick={onToggle}>
        <span className="sign">
          <Sign kind={s.kind} />
        </span>
        <span className="what">
          <strong>{s.label}</strong>
          <span>
            {whereabouts(s)}
            {comparison(s)}
          </span>
        </span>
        <Gauge tape={s.tape} normal={s.usual} expect={s.chance} />
        <span className="chance">{forecast(s.chance)}</span>
      </button>
      {open && (
        <div className="evidence">
          <p>
            <Why setup={s} locked={outlook.picks.includes(s.agent)} />{' '}
            {s.own && trust(outlook.picks.includes(s.agent) ? given : record, s.chance)}{' '}
            {s.own?.now && handOver(s, given?.byHand)}
          </p>
          {s.own && side && (
            <Tape side={side} hits={s.own.seen} playing={playing} onPlay={onPlay} what={`${s.label} ${whereabouts(s)}`} />
          )}
        </div>
      )}
    </li>
  );
}

/** A setup belongs to a player. What is left of it when that player has moved on? */
function handOver(s: Expected, left: ByHand | undefined): string {
  if (!s.own?.now || !left?.same || !left.other) return '';
  return `${s.own.player} plays for ${s.own.now} now. With somebody else on the agent, ${percent(left.other.survives)} of such a habit is left instead of ${percent(left.same.survives)}.`;
}

/** Where the number comes from. */
function Why({ setup: s, locked }: { setup: Expected; locked: boolean }) {
  const agent = agentName(s.agent);
  const sure = locked
    ? `Expect it ${inRounds(s.chance)}.`
    : `If they bring ${agent}, expect it ${inRounds(s.given)}; not knowing that, ${inShort(s.chance)}.`;
  if (!s.own) return `Other teams with ${agent} do this in ${percent(s.normal)} of their rounds here. ${sure}`;
  return [
    `On tape in ${counted(s.own)} with ${agent}.`,
    s.kind === 'smoke' ? '' : `${s.spot < s.own.hits ? `${s.spot} of them` : 'Always'} at this very spot.`,
    sure,
    `Other teams with ${agent}: ${percent(s.normal)}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

function Operator({ report: o, posts, duels, outlook, lines, onLines }: Props & { report: OperatorReport }) {
  const expect = o.ahead[outlook.ahead]!;
  const holders = o.holders
    .filter((h) => h.name && h.rounds >= Math.max(2, o.hits * 0.2))
    .map((h) => (h.now ? `${h.name} (now ${h.now})` : h.name));
  const left = posts?.survival;
  return (
    <div className="group">
      <h3>
        Operator <span>{list(holders)}</span>
      </h3>
      <div className="warning still">
        <span className="sign">
          <Sign kind="operator" />
        </span>
        <span className="what">
          <strong>In hand</strong>
          <span>when they can buy everything</span>
        </span>
        <Gauge tape={o.hits / o.rounds} normal={o.normal} expect={expect} />
        <span className="chance">{forecast(expect)}</span>
      </div>
      <p className="evidence">
        {duels &&
          `With an Operator defenders have the first kill in ${percent(duels.with.first)} of rounds, without in ${percent(duels.without.first)}. `}
        Clear more than one angle. The holder often changes position between matches
        {left && ` (${percent(Math.max(0, left.survives))} of a favourite post is left in the next one)`}.
        {onLines && (
          <>
            {' '}
            <button type="button" className="text" aria-pressed={lines} onClick={() => onLines(!lines)}>
              {lines ? 'Back to the storm map' : 'Show where Operators look on this map'}
            </button>
          </>
        )}
      </p>
      {o.posts.length > 0 && (
        <details className="operator-posts">
          <summary>Compare early Operator positions</summary>
          <p>
            Where their holder spent the most time from {clock(5)} to {clock(12)}. Each round counts once, on full buys with a
            tracked Operator. Only their most common posts are shown.
          </p>
          <PlaceTable what="Early Operator positions" rows={o.posts.map((p) => ({ ...p, name: p.zone }))} ahead={outlook.ahead} />
          <p className="quiet">
            If other teams hold the same angle just as often, plan for the map. The sight lines on the map include all teams.
          </p>
        </details>
      )}
    </div>
  );
}
