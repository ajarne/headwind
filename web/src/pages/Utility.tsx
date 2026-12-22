import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Index, Kind, TrackRecord } from '../data/types';
import { answer, gearOf, gun, SHOWS, WATCH, type GunAnswer, type Question, type Spot } from '../engine/used';
import type { MapHandle, Pin } from '../map/MapView';
import { HeatReading } from '../map/Reading';
import { replayed, Ring, sitePins, zonePins, type Watched } from '../map/pins';
import { Sign } from '../map/symbols';
import { GUN_SCALE, HeatKeys } from '../map/ViewKeys';
import { shots } from '../scene/lines';
import { ALL, type Walks } from '../scene/walks';
import { format, type Link } from '../state/link';
import { useClock } from '../state/useClock';
import { useMatch, type Match } from '../state/useMatch';
import { useWide } from '../state/useWide';
import { Asking } from '../ui/Asking';
import { Catch } from '../ui/Catch';
import { ClockBar, type Flag } from '../ui/ClockBar';
import { agentName, clock as show, count, day, list, mapName, percent } from '../ui/format';
import { finding, firstKills, gunFinding, moment, naming, share, where } from '../ui/spots';
import { Tape } from '../ui/Tape';
import { Trouble } from '../ui/Trouble';

const MapView = lazy(() => import('../map/MapView').then((m) => ({ default: m.MapView })));

interface Props {
  index: Index;
  record: TrackRecord | null;
  link: Link;
  go: (change: Partial<Link>) => void;
}

/** What they placed, threw and shot in every round on file, where and how often. Counts, no forecast. */
export function Utility({ index, record, link, go }: Props) {
  const { team, map, value, fresh, error, retry } = useMatch(index, link);
  const from = link.side === 'attack' ? 5 : 0;
  const key = from ? 'dfn' : 'atk';
  const side = value?.opponent?.meta[key];
  return (
    <main className="forecast utility" aria-busy={!fresh}>
      {error ? (
        <Trouble what={`The tape of ${team.name} on ${mapName(map)} did not load.`} error={error} retry={retry} />
      ) : !value ? (
        <p className="loading">Reading the tape of {team.name}</p>
      ) : side && value.opponent![key] && value.opponent!.used[key] ? (
        <Used
          key={`${value.id} ${key}`}
          {...{ index, record, link, go, from, side }}
          match={value}
          team={team.name}
          tape={value.opponent![key]}
          used={value.opponent!.used[key]}
        />
      ) : (
        <div className="story alone">
          <Asking {...{ index, link, go }} />
          <h1>
            No tape of {team.name} {from ? 'defending' : 'attacking'} {mapName(map)}.
          </h1>
          <p className="lede">
            Fewer than twelve rounds are on file. Choose another map; the list says how many rounds there are.
          </p>
        </div>
      )}
    </main>
  );
}

/** Spots drawn on the map, and listed before one asks for more. */
const MOST = { map: 8, list: 10 };
/** By then whoever has an Operator stands where it is needed, in seconds after the barrier drops. */
const SETTLED = 9;
/** Holders with fewer rounds than this share are only mentioned. */
const REGULAR = 0.15;

interface UsedProps extends Props {
  match: Match;
  team: string;
  side: NonNullable<NonNullable<Match['opponent']>['meta']['dfn']> | NonNullable<NonNullable<Match['opponent']>['meta']['atk']>;
  tape: Uint8Array;
  used: NonNullable<NonNullable<Match['opponent']>['used']['dfn']>;
  from: number;
}

function Used({ index, record, link, go, match, team, side, tape, used, from }: UsedProps) {
  const { ground } = match;
  const { meta } = ground;
  const { ask } = link;
  const [picked, setPicked] = useState<string | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const [layers, setLayers] = useState({ heat: true, marks: true, kills: true });
  const [point, setPoint] = useState<{ x: number; y: number; px: number; py: number } | null>(null);
  const view = useRef<MapHandle>(null);
  const guns = ask.show === 'operator' || ask.show === 'odin';
  /** the moment to open with: all marks at once, or the holders where they have settled */
  const home = guns ? SETTLED : ALL;
  const clock = useClock(home);
  const { run, seek, toggle } = clock;
  /** nobody has touched the clock yet: everything on the tape is on the map at once */
  const [still, setStill] = useState(true);
  const rest = useCallback(() => {
    setStill(true);
    seek(home);
  }, [home, seek]);
  useEffect(rest, [rest]);
  const byHand = {
    ...clock,
    seek: (second: number) => {
      setStill(false);
      seek(second);
    },
    toggle: () => {
      setStill(false);
      toggle();
    },
  };
  const result = useMemo(
    () => (guns ? gun(ground, side, used, tape, from, ask) : answer(ground, index.abilities, side, used, from, ask)),
    [guns, ground, side, used, tape, from, ask, index],
  );
  const said = guns ? gunFinding(result as GunAnswer, ask.show as 'operator' | 'odin', WATCH) : finding(result, ask.show);
  const { spots } = result;
  const field = useMemo(() => (guns ? result.heat.map((v) => Math.min(255, v * GUN_SCALE)) : result.heat), [guns, result]);
  // another question: what was picked may not be in the answer any more
  const chosen = spots.find((s) => s.id === picked) ?? null;

  useEffect(() => {
    if (playing === null) return;
    const leave = (e: KeyboardEvent) => e.key === 'Escape' && stop();
    const stop = () => {
      setPlaying(null);
      rest();
    };
    addEventListener('keydown', leave);
    return () => removeEventListener('keydown', leave);
  }, [playing, rest]);

  const watched = useMemo<Watched | null>(() => {
    if (playing === null) return null;
    const round = side.rounds[playing]!;
    const gear = gearOf(index.abilities, used, playing);
    return { data: tape, index: playing, round, match: side.matches[round.match]!, from, gear };
  }, [playing, side, tape, from, index, used]);
  const onPlay = (round: number) => {
    if (playing === round) {
      setPlaying(null);
      rest();
      return;
    }
    setPlaying(round);
    run(0, Math.min(99, (side.rounds[round]!.first ?? 60) + 12), 4);
  };

  // one spot picked: only its marks and only its rounds on the map
  const marks = useMemo(() => {
    if (watched || !layers.marks || guns) return [];
    if (!chosen) return result.marks;
    const inside = new Set(chosen.hits);
    return result.marks.filter(
      (m) => inside.has(m.round) && ground.zoneName(ground.spotAt(m.x, m.y)) && Math.hypot(m.x - chosen.x, m.y - chosen.y) < 12,
    );
  }, [watched, layers.marks, guns, chosen, result, ground]);
  // at first all kills with an Operator are on the map; once the clock runs each one comes when it happened
  const until = still ? Infinity : Math.floor(clock.second);
  // walls as lines, and the direction of whatever is picked; or whom the holders have killed, from where to where
  const lines = useMemo(() => {
    if (guns) {
      const inside = chosen && new Set(chosen.hits);
      const kills = watched || !layers.kills ? [] : (result as GunAnswer).kills;
      return kills
        .filter((k) => k.second <= until && (!inside || inside.has(k.round)))
        .map(({ line, opens }) => ({ line, wall: false, strength: opens ? 1 : 0.4 }));
    }
    const drawn = watched ? [] : spots.filter((s, i) => s.aim && (s.id === picked || (s.kind === 'wall' && i < MOST.map)));
    return shots(
      drawn.map((s) => ({ kind: s.kind as Kind, x: s.x, y: s.y, aim: s.aim!, chance: s.hits.length / s.of.length })),
      meta.width,
      meta.height,
    );
  }, [watched, spots, picked, meta, guns, layers.kills, until, chosen, result]);
  const people = useMemo<Walks[]>(() => {
    if (!guns || watched || !layers.marks) return [];
    const { holder } = result as GunAnswer;
    const only = chosen?.hits ?? result.rounds.filter((r) => holder[r] !== 255);
    return [{ data: tape, rounds: side.rounds.length, players: 10, from, to: from + 5, side: 'theirs', only, who: holder }];
  }, [guns, watched, layers.marks, result, chosen, tape, side, from]);
  const replay = useMemo(() => watched && { data: watched.data, round: watched.index }, [watched]);

  const pins = useMemo<Pin[]>(() => {
    if (watched) return [...sitePins(meta), ...replayed(watched)];
    const onMap = spots.filter((s, i) => i < MOST.map || s.id === picked);
    return [
      ...sitePins(meta),
      ...onMap.map((s, i): Pin => ({
        id: `spot ${s.id}`,
        x: s.x,
        y: s.y,
        rank: (s.id === picked ? 0.5 : 1) + i * 0.01,
        hold: 'flag',
        node: (
          <button
            type="button"
            className="setup"
            tabIndex={-1}
            aria-pressed={s.id === picked}
            title={`${naming(s)}: ${s.hits.length} of ${s.of.length} rounds`}
            onClick={() => setPicked(s.id === picked ? null : s.id)}
          >
            <Ring share={s.hits.length / s.of.length} />
            <Sign kind={s.kind} size={17} />
          </button>
        ),
      })),
      ...zonePins(meta, []),
    ];
  }, [watched, spots, picked, meta]);

  const bars = useMemo(() => {
    const per = new Array<number>(100).fill(0);
    if (guns) {
      for (const s of (result as GunAnswer).holders.flatMap((h) => h.rounds.map((r) => side.rounds[r]!.first)))
        if (s !== null && s < 100) per[s]!++;
      return per;
    }
    for (const m of result.marks) if (m.second >= 0 && m.second < 100) per[m.second]!++;
    return per;
  }, [guns, result, side]);
  const flags = useMemo<Flag[]>(() => {
    if (!watched) return [];
    const { first, plant } = watched.round;
    return [
      ...(first === null ? [] : [{ at: first, text: 'First shot', tone: 'plain' as const }]),
      ...(plant ? [{ at: Math.min(99, plant[0]), text: 'Plant', tone: 'plain' as const }] : []),
    ];
  }, [watched]);
  const wide = useWide();
  const inset = useMemo(
    () => (wide ? { left: Math.min(innerWidth * 0.44, 640), top: 56, bottom: 96 } : { left: 0, top: 28, bottom: 0 }),
    [wide],
  );
  const label = `Map of ${mapName(meta.name)}: ${said.text} Everything on it is also in the list beside it.`;
  const flat = <img className="chart" src={match.relief} alt={label} />;
  const listed = all ? spots : spots.slice(0, MOST.list);
  const last = side.matches.at(-1)!;

  return (
    <>
      <div className="stage">
        <Catch instead={<div className="map map-failed">{flat}</div>}>
          <Suspense fallback={<div className="map" />}>
            <MapView
              handle={view}
              ground={ground}
              relief={match.relief}
              second={clock.second}
              storm={layers.heat && !watched ? 1 : 0}
              field={field}
              size={0}
              walks={people}
              marks={marks}
              shots={lines}
              replay={replay}
              pins={pins}
              inset={inset}
              onPoint={setPoint}
              label={label}
              fallback={flat}
            >
              <HeatReading ground={ground} point={watched ? null : point} answer={result} gun={guns} />
              {!watched && (
                <HeatKeys
                  view={view}
                  layers={layers}
                  onLayers={setLayers}
                  heat={
                    guns
                      ? `${ask.show === 'odin' ? 'Odin' : 'Operator'} rounds with the holder within 4 m by ${show(WATCH)}, in %`
                      : 'Rounds with one within 4 m, in %'
                  }
                  marks={guns ? 'Holders, all rounds at once' : 'Each one of them'}
                  kills={ask.show === 'operator' && (result as GunAnswer).kills.length ? 'Kills with it' : undefined}
                  streaks={guns}
                />
              )}
            </MapView>
          </Suspense>
        </Catch>
        {watched && (
          <p className="now-playing" role="status">
            Round {watched.round.n} against {watched.match.vs}, {day(watched.match.date)}. {team}{' '}
            {watched.round.won ? 'won' : 'lost'} it.
            <button
              type="button"
              className="text"
              onClick={() => {
                setPlaying(null);
                rest();
              }}
            >
              Back to all rounds
            </button>
          </p>
        )}
        <ClockBar clock={byHand} bars={bars} flags={flags} whole={!watched && !guns && clock.second >= ALL && 'All'}>
          {guns
            ? 'Bars: first shots in these rounds. Run the clock to follow the holder through all of them.'
            : 'Bars: when they use it. Run the clock to see all rounds at once.'}
        </ClockBar>
      </div>
      <div className="story">
        <Asking {...{ index, link, go, side, from }} />
        <Shows ask={ask} go={go} />
        <h1>{said.text}</h1>
        <p className="lede">{said.detail}</p>
        {guns && <Holders {...{ side, playing, onPlay }} answer={result as GunAnswer} />}
        {ask.show === 'operator' && result.any > 0 && (
          <FirstKills answer={result as GunAnswer} record={record?.firstKill} defending={from === 5} />
        )}
        {spots.length > 0 && (
          <p className="quiet spots-key">
            {guns ? 'Where the holder stands from 1:35 on.' : 'Rounds with it, of those with the agent.'} Bars: match by match,
            the latest on the right.
          </p>
        )}
        <ol className="warnings spots">
          {listed.map((s) => (
            <Row
              key={s.id}
              spot={s}
              open={s.id === picked}
              onToggle={() => {
                setPicked(s.id === picked ? null : s.id);
                if (playing !== null) {
                  setPlaying(null);
                  rest();
                }
              }}
              {...{ side, playing, onPlay }}
              among={result.rounds}
            />
          ))}
        </ol>
        {spots.length > listed.length && (
          <button type="button" className="text more" onClick={() => setAll(true)}>
            {count(spots.length - listed.length, 'more place')}
          </button>
        )}
        <p className="quiet source">
          Counted from {count(result.rounds.length, 'round')} up to {day(last.date)}.{' '}
          {!guns &&
            'What is placed is shown where it stands. Of everything thrown or shot the feed only says where the player stood, so that is what the map shows.'}{' '}
          <a href={format({ ...link, page: 'forecast' })}>What to expect next time</a>
        </p>
      </div>
    </>
  );
}

/** The kinds of things to look at. */
function Shows({ ask, go }: { ask: Question; go: Props['go'] }) {
  return (
    <div className="shows" role="group" aria-label="What to show">
      {SHOWS.map(({ id, name, sign }) => (
        <button
          key={id}
          type="button"
          aria-pressed={ask.show === id}
          onClick={() =>
            go({ ask: { ...ask, show: id, only: '', ...(id === 'operator' || id === 'odin' ? { when: 'any' } : {}) } })
          }
        >
          <Sign kind={sign} size={16} />
          {name}
        </button>
      ))}
    </div>
  );
}

interface RowProps {
  spot: Spot;
  open: boolean;
  onToggle: () => void;
  side: UsedProps['side'];
  among: number[];
  playing: number | null;
  onPlay: (round: number) => void;
}

function Row({ spot: s, open, onToggle, side, among, playing, onPlay }: RowProps) {
  const gone = s.usual === null ? '' : `, other teams ${percent(s.usual)}`;
  return (
    <li className={open ? 'open' : undefined}>
      <button type="button" className="warning spot" aria-expanded={open} onClick={onToggle}>
        <span className="sign">
          <Sign kind={s.kind} />
        </span>
        <span className="what">
          <strong>{s.label || s.zone}</strong>
          <span>{s.label ? `${agentName(s.agent)}, ${where(s)}` : list(s.who.slice(0, 2))}</span>
        </span>
        <Trend spot={s} side={side} among={among} />
        <span className="chance">
          {s.hits.length}
          <span> of {s.of.length}</span>
        </span>
      </button>
      {open && (
        <div className="evidence">
          <p>
            {share(s)} of rounds{s.agent ? ` with ${agentName(s.agent)}` : ' with one'}
            {gone}. {s.label && `By ${list(s.who.slice(0, 3))}, usually ${moment(s.second)}.`}
          </p>
          <Tape side={side} hits={s.hits} among={among} playing={playing} onPlay={onPlay} what={naming(s)} />
        </div>
      )}
    </li>
  );
}

/** Match by match, oldest first: in what share of rounds? An outline where the agent or the gun was not there. */
function Trend({ spot: s, side, among }: Pick<RowProps, 'side' | 'among'> & { spot: Spot }) {
  const hits = new Set(s.hits);
  const inside = new Set(among.map((r) => side.rounds[r]!.match));
  return (
    <span className="trend" aria-hidden="true">
      {side.matches.map((m, i) => {
        if (!inside.has(i)) return null;
        const rounds = s.of.filter((r) => side.rounds[r]!.match === i);
        const share = rounds.filter((r) => hits.has(r)).length / rounds.length;
        return (
          <span
            key={`${m.date} ${m.vs}`}
            className={rounds.length ? undefined : 'absent'}
            title={`${m.vs}, ${day(m.date)}: ${rounds.length ? percent(share) : 'without'}`}
          >
            {share > 0 && <span style={{ height: `${Math.max(share * 100, 6)}%` }} />}
          </span>
        );
      })}
    </span>
  );
}

/** How the rounds with an Operator began, and what the arrows on the map are. */
function FirstKills(props: { answer: GunAnswer; record: TrackRecord['firstKill'] | undefined; defending: boolean }) {
  const { kills } = props.answer;
  const opened = kills.filter((k) => k.opens).length;
  return (
    <div className="first-kills">
      <h3>First kills</h3>
      <p>{firstKills(props.answer, props.record, props.defending)}</p>
      {kills.length > 0 && (
        <p className="quiet">
          Arrows on the map: {kills.length === 1 ? 'its only kill' : `all ${kills.length} kills with it`}, from the holder to the
          one who fell. {opened > 0 && `${opened} of them, the strong ones, opened the round.`}
        </p>
      )}
    </div>
  );
}

/** Who had the gun, match by match: does it stay in the same hands? */
function Holders({
  answer: a,
  side,
  playing,
  onPlay,
}: {
  answer: GunAnswer;
  side: UsedProps['side'];
  playing: number | null;
  onPlay: (round: number) => void;
}) {
  const regular = a.holders.filter((h) => h.rounds.length >= a.any * REGULAR).slice(0, 4);
  return (
    <div className="holders">
      {regular.map((h) => (
        <div key={h.name}>
          <h3>
            {h.name}{' '}
            <span>
              {agentName(h.agent)}, {count(h.rounds.length, 'round')}
            </span>
          </h3>
          <Tape strip side={side} hits={h.rounds} among={a.rounds} playing={playing} onPlay={onPlay} what={`with ${h.name}`} />
        </div>
      ))}
    </div>
  );
}
