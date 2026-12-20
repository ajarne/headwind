import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Index, RoundInfo, Station, TrackRecord } from '../data/types';
import { drills } from '../engine/drill';
import { CallLab } from '../ui/CallLab';
import { DrillRoom } from '../ui/DrillRoom';
import { LIKELY } from '../engine/hazards';
import { expectations, type Outlook } from '../engine/picks';
import type { Walk } from '../engine/planner';
import { spanWire, type Wire } from '../engine/wires';
import { Chart } from '../map/Chart';
import type { MapHandle } from '../map/MapView';
import { idOf, isFloor, usePins, type Watched } from '../map/pins';
import { Reading } from '../map/Reading';
import { ViewKeys } from '../map/ViewKeys';
import { shots, type Shot } from '../scene/lines';
import type { Field } from '../scene/storm';
import type { Walks } from '../scene/walks';
import type { Link } from '../state/link';
import { useClock } from '../state/useClock';
import type { Match } from '../state/useMatch';
import { usePlan } from '../state/usePlan';
import { useReport } from '../state/useReport';
import { useWide } from '../state/useWide';
import { useWireTest } from '../state/useWireTest';
import { Catch } from '../ui/Catch';
import { ClockBar, type Flag } from '../ui/ClockBar';
import { FlightPlan } from '../ui/FlightPlan';
import { clock as show, day, mapName, forecast } from '../ui/format';
import { Hindcast } from '../ui/Hindcast';
import { LaneTable } from '../ui/LaneTable';
import { MatchPicker } from '../ui/MatchPicker';
import { climate, headline, highlights } from '../ui/outlook';
import { Picks } from '../ui/Picks';
import { attackScript, defenceScript } from '../ui/script';
import { Setups } from '../ui/Setups';
import { STATIONS, WhereTheyGo, Wires } from '../ui/TheirAttack';

// the 3D code is most of the download; the words need not wait for it
const MapView = lazy(() => import('../map/MapView').then((m) => ({ default: m.MapView })));

/** Opening frame: late enough for the picture to have settled, early enough for the storm to be on. */
const OPENING = 13;
/** Setups drawn on the map: the likeliest, as far as they are worth the space. */
const FLAGS = { most: 7, least: 0.2 };

interface Props {
  match: Match;
  index: Index;
  record: TrackRecord | null;
  link: Link;
  go: (change: Partial<Link>) => void;
  team: string;
}

/** One opponent on one map: the weather on the right, what to make of it on the left. */
export function Board({ match, index, record, link, go, team }: Props) {
  const { ground, opponent } = match;
  const { meta } = ground;
  const attacking = link.side === 'attack';
  const defence = attacking ? opponent?.meta.dfn : undefined;
  const attack = attacking ? undefined : opponent?.meta.atk;
  const side = defence ?? attack;
  const tape = attacking ? opponent?.dfn : opponent?.atk;

  const clock = useClock(OPENING);
  const [picked, setPicked] = useState<string | null>(null);
  const [lab, setLab] = useState(false);
  const [focusSetup, setFocusSetup] = useState<string | null>(null);
  const [room, setRoom] = useState(false);
  const [wire, setWire] = useState<Wire | null>(null);
  const [tooWide, setTooWide] = useState(false);
  const [playing, setPlaying] = useState<number | null>(null);
  const [zone, setZone] = useState<number | null>(null);
  const [point, setPoint] = useState<{ x: number; y: number; px: number; py: number } | null>(null);
  const [layers, setLayers] = useState({ storm: true, people: true });
  const [field, setField] = useState<Field>('contact');
  const view = useRef<MapHandle>(null);

  // another match or side is another story: forget what was picked in the last one
  const scope = `${match.id} ${link.team} ${link.side} ${link.ahead} ${link.picks.join()}`;
  const [seen, setSeen] = useState(scope);
  if (seen !== scope) {
    setSeen(scope);
    setLab(false);
    setRoom(false);
    setPicked(null);
    setWire(null);
    setPlaying(null);
    setZone(null);
    setField('contact');
  }
  const { run } = clock;
  useEffect(() => run(0, OPENING, 4.5), [match.id, run]);
  useEffect(() => {
    if (!tooWide) return;
    const gone = setTimeout(() => setTooWide(false), 5000);
    return () => clearTimeout(gone);
  }, [tooWide]);
  useEffect(() => {
    if (playing === null) return;
    const leave = (e: KeyboardEvent) => e.key === 'Escape' && setPlaying(null);
    addEventListener('keydown', leave);
    return () => removeEventListener('keydown', leave);
  }, [playing]);

  // --- what to expect from them ---
  const { ahead, picks } = link;
  const outlook = useMemo<Outlook>(() => ({ ahead, picks }), [ahead, picks]);
  const agents = opponent?.meta.agents ?? null;
  const setups = useMemo(() => expectations(meta, attacking, side, agents, outlook), [meta, attacking, side, agents, outlook]);
  const choices = useMemo(() => (side && tape ? drills(side, attacking, setups) : []), [side, tape, attacking, setups]);
  const top = useMemo(() => highlights(setups), [setups]);
  const opening = headline(team, meta.name, attacking, side ? opponent!.meta.age : null, setups);

  // --- the map ---
  const size = attacking ? link.size : 0;
  const together = useCallback((p: number) => ground.together(p, size), [ground, size]);
  const said = useMemo(() => climate(meta, together), [meta, together]);

  // --- our way in ---
  const plan = usePlan(match, setups, { site: link.site, arrive: link.arrive, size }, attacking);
  const targets = setups.filter((s) => s.own && s.chance >= LIKELY);
  const { way, site } = plan;
  const walk = way?.walk ?? null;

  // --- our lines ---
  const test = useWireTest(ground, attack, tape, wire);
  const stations = useMemo(
    () => (attacking || playing !== null ? [] : meta.stations.slice(0, STATIONS).map((s) => s.line)),
    [attacking, meta, playing],
  );

  // --- the spoken report ---
  const { line, start, stop } = useReport();
  const goOnAir = () => {
    setPicked(null);
    setPlaying(null);
    setWire(null);
    setField('contact');
    const way = walk && { site: meta.sites[site]!.site, walk, usual: plan.way!.usual, size };
    start(attacking ? attackScript(ground, team, top, said, way) : defenceScript(meta, team, top, said));
  };
  useEffect(() => {
    if (line) run(...line.run, Math.max(2.5, (line.run[1] - line.run[0]) / 4.5));
  }, [line, run]);
  useEffect(() => {
    if (!line) return;
    const leave = (e: KeyboardEvent) => e.key === 'Escape' && stop();
    addEventListener('keydown', leave);
    return () => removeEventListener('keydown', leave);
  }, [line, stop]);

  // --- what the map shows: the report, a round being replayed, or the plan ---
  const live = line !== null;
  const pointed = line ? (line.setup ? idOf(line.setup) : null) : picked;
  const strung = line ? (line.wire ?? null) : wire;
  const planned = attacking && playing === null && (!line || line.route) ? walk : null;
  // on the air the way in is drawn as the clock runs
  const drawn = useMemo(
    () => (planned && live ? planned.path.slice(0, Math.max(2, Math.ceil(clock.second * 2) + 1)) : (planned?.path ?? null)),
    [planned, live, clock.second],
  );
  const flagged = useMemo(
    () => setups.filter((s, i) => (i < FLAGS.most && s.chance >= FLAGS.least) || idOf(s) === pointed),
    [setups, pointed],
  );
  const watched = useMemo<Watched | null>(() => {
    if (playing === null || !side || !tape) return null;
    const round = side.rounds[playing]!;
    return {
      data: tape,
      index: playing,
      round,
      match: side.matches[round.match]!,
      from: attacking ? 5 : 0,
      kinds: index.kinds,
    };
  }, [playing, side, tape, attacking, index]);
  const now = Math.floor(clock.second);
  const thrown = useMemo<Shot[]>(() => {
    if (!watched)
      return shots(
        flagged.filter((s) => s.chance >= LIKELY || idOf(s) === pointed),
        meta.width,
        meta.height,
      );
    const used = watched.round.gear.filter(([, , , at]) => at <= now);
    const aimed = used.flatMap(([ability, x, y, , turn]) => {
      const kind = index.kinds[ability]!;
      const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
      return ['trap', 'eye', 'stall'].includes(kind) ? [] : [{ kind, x, y, aim: [cos, sin] as [number, number], chance: 1 }];
    });
    return shots(aimed, meta.width, meta.height);
  }, [watched, flagged, pointed, meta, now, index]);
  const people = useMemo<Walks[]>(() => {
    if (!layers.people || watched) return [];
    if (tape && side) {
      const only = pointed ? setups.find((s) => idOf(s) === pointed)?.own?.seen : undefined;
      const [from, to] = attacking ? [5, 10] : [0, 5];
      return [{ data: tape, rounds: side.rounds.length, players: 10, from, to, side: 'theirs', only }];
    }
    const data = attacking ? ground.defenders : ground.attackers;
    const rounds = Math.min(ground.defences, ground.attacks);
    return [{ data, rounds, players: 5, from: 0, to: 5, side: 'theirs' }];
  }, [layers.people, watched, tape, side, attacking, pointed, setups, ground]);
  const replay = useMemo(() => watched && { data: watched.data, round: watched.index }, [watched]);

  const onPlay = (round: number) => {
    if (playing === round) return setPlaying(null);
    setPlaying(round);
    run(0, Math.min(99, (side!.rounds[round]!.first ?? 60) + 12), 4);
  };
  const onPick = (id: string | null) => {
    setPicked(id);
    setPlaying(null);
    // nothing has been thrown yet when the barrier drops, so look a little later
    if (id && clock.second < 4) clock.seek(OPENING);
  };

  const lit = useMemo(() => line?.zones ?? (zone === null ? [] : [zone]), [line, zone]);
  const pins = usePins({
    ground,
    setups: flagged,
    picked: pointed,
    onPick,
    lit,
    site: planned ? site : -1,
    walk: planned,
    wire: strung,
    test: live ? null : test,
    stations,
    onWire: setWire,
    watched,
    view,
  });
  const flags = useFlags(planned, meta.sites[site]!.site, watched?.round ?? null);
  const wide = useWide();
  const inset = useMemo(
    () =>
      wide
        ? { left: live ? 0 : Math.min(innerWidth * 0.44, 640), top: live ? 0 : 56, bottom: live ? 210 : 96 }
        : { left: 0, top: 28, bottom: 0 }, // the view buttons
    [wide, live],
  );
  const label = `Map of ${mapName(meta.name)} at ${show(clock.second)}. Every number on it is also in the tables and lists beside it.`;
  const string = ({ x, y }: { x: number; y: number }) => {
    const line = spanWire(x, y, isFloor(ground));
    setTooWide(!line);
    if (line) setWire(line);
  };
  const flat = (
    <Chart
      ground={ground}
      relief={match.relief}
      second={Math.floor(clock.second)}
      size={size}
      route={drawn}
      theirs={flagged.map((s) => ({ x: s.x, y: s.y, text: forecast(s.chance).slice(0, -1) }))}
      label={label}
    />
  );

  return (
    <>
      <div className={live ? 'stage on-air' : 'stage'}>
        <Catch instead={<div className="map map-failed">{flat}</div>}>
          <Suspense fallback={<div className="map" />}>
            <MapView
              handle={view}
              ground={ground}
              relief={match.relief}
              second={clock.second}
              storm={layers.storm && !watched ? 1 : 0}
              field={field}
              size={size}
              walks={people}
              shots={thrown}
              route={drawn}
              wire={strung}
              stations={stations}
              replay={replay}
              pins={pins}
              inset={inset}
              onPoint={setPoint}
              onTap={attacking ? undefined : string}
              label={label}
              fallback={flat}
            >
              <Reading ground={ground} point={watched ? null : point} second={clock.second} size={size} field={field} />
              {!watched && !live && (
                <ViewKeys
                  attacking={attacking}
                  view={view}
                  layers={layers}
                  onLayers={setLayers}
                  field={field}
                  people={
                    side
                      ? `${team} in ${side.rounds.length} rounds at once`
                      : `Where ${attacking ? 'defenders' : 'attackers'} usually are`
                  }
                />
              )}
            </MapView>
          </Suspense>
        </Catch>
        {tooWide && !watched && (
          <p className="now-playing" role="status">
            No wire fits here, it spans at most 15 m. Tap a narrower passage.
          </p>
        )}
        {watched && (
          <p className="now-playing" role="status">
            Round {watched.round.n} against {watched.match.vs}, {day(watched.match.date)}. {team}{' '}
            {watched.round.won ? 'won' : 'lost'} it.
            <button type="button" className="text" onClick={() => setPlaying(null)}>
              Back to the forecast
            </button>
          </p>
        )}
        {line && (
          <div className="caption-bar">
            <p aria-live="polite">{line.text}</p>
            <button type="button" onClick={stop}>
              End the report
            </button>
          </div>
        )}
        <ClockBar
          clock={clock}
          firstFight={meta.firstFight}
          flags={flags}
          caption={`Bars: when first fights break out on ${mapName(meta.name)}.`}
        />
      </div>
      <div className="story" hidden={live && wide}>
        <MatchPicker index={index} link={link} go={go} age={side && opponent?.meta.age} />
        <h1>{opening.text}</h1>
        <p className="lede">{opening.detail}</p>
        <div className="story-actions">
          {attacking && targets.length > 0 && (
            <button
              className="open-lab"
              type="button"
              title="Compare sites at one arrival time"
              disabled={!plan.walks}
              onClick={() => {
                stop();
                clock.seek(clock.second);
                setFocusSetup(null);
                setLab(true);
              }}
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              >
                <path d="M10 18v-5Q10 10 3 4m7 9Q10 10 17 4M3 10V4h6M11 4h6v6" />
              </svg>
              Test the call
            </button>
          )}
          {lab && attacking && side && targets.length > 0 && plan.walks && (
            <CallLab
              key={`${scope}|${size}`}
              match={match}
              team={team}
              rounds={side.rounds.length}
              outlook={outlook}
              setups={setups}
              choices={targets}
              initial={targets.findIndex((t) => idOf(t) === focusSetup)}
              walks={plan.walks}
              size={size}
              practice={index.practice}
              exit={() => setLab(false)}
              brief={(site, arrive) => go({ page: 'briefing', site, arrive })}
              apply={(s, t) => {
                setPlaying(null);
                setPicked(null);
                setLab(false);
                clock.seek(t);
                go({ site: s, arrive: t });
              }}
            />
          )}
          {choices.length > 0 && (
            <button
              className="open-drill"
              type="button"
              onClick={() => {
                stop();
                clock.seek(clock.second);
                setRoom(true);
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
              >
                <rect x="1.5" y="3" width="17" height="14" rx="1" />
                <path d="M10 3V17M4 13L7 7M13 7L16 13" />
              </svg>
              Compare two rounds
            </button>
          )}
          <PlayReport onPlay={goOnAir} />
        </div>
        {room && side && tape && choices.length > 0 && (
          <DrillRoom
            {...{ match, team, side, tape, choices }}
            practice={index.practice}
            defending={attacking}
            initial={picked}
            testCall={
              attacking && plan.walks
                ? (s) => {
                    setRoom(false);
                    setFocusSetup(idOf(s));
                    setLab(true);
                  }
                : undefined
            }
            exit={() => setRoom(false)}
            watch={(i) => {
              setRoom(false);
              setPicked(null);
              if (playing !== i) onPlay(i);
              else run(0, 30, 4);
            }}
            brief={() => go({ page: 'briefing' })}
          />
        )}
        <Picks agents={agents} all={meta.lineups} outlook={outlook} onPicks={(next) => go({ picks: next })} />
        <Setups
          title={attacking ? 'What they set up' : 'What their attack opens with'}
          {...{ side, setups, outlook, picked, onPick, playing, onPlay }}
          record={attacking ? record?.habits.any.product : record?.habits.any.attack}
          given={record?.habits[attacking ? 'setup' : 'opening']}
          posts={record?.habits.post}
          operator={defence?.operator}
          lines={field === 'operator'}
          onLines={(on) => setField(on ? 'operator' : 'contact')}
        />
        {attacking ? (
          <>
            <FlightPlan
              team={team}
              ground={ground}
              plan={plan}
              size={size}
              tape={side !== undefined}
              onSite={(s) => go({ site: s })}
              onArrive={(arrive) => go({ site, arrive })}
              second={clock.second}
              onSecond={clock.seek}
            />
            <section aria-labelledby="hours">
              <h2 id="hours">The map, the same against everyone</h2>
              <p>{said.text}</p>
              <LaneTable
                meta={meta}
                together={together}
                size={size}
                second={clock.second}
                onSecond={clock.seek}
                onZone={setZone}
              />
            </section>
          </>
        ) : (
          <>
            <Wires
              {...{ team, meta, wire, test, playing, onPlay }}
              report={attack}
              onStation={(s: Station) => setWire([...s.line] as Wire)}
            />
            {attack && <WhereTheyGo team={team} report={attack} ahead={ahead} record={record?.habits.site} />}
          </>
        )}
        {side?.check && (
          <Hindcast team={team} side={side} check={side.check} record={record?.habits[attacking ? 'setup' : 'opening']} />
        )}
        <footer className="game-notice">
          Headwind is an independent fan project. Riot Games does not endorse Headwind. The views here are independent of Riot
          Games and everyone involved in making or managing its games. Riot Games and its properties are trademarks or registered
          trademarks of Riot Games, Inc.
        </footer>
      </div>
    </>
  );
}

function PlayReport({ onPlay }: { onPlay: () => void }) {
  return (
    <button type="button" className="play-report" onClick={onPlay}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
        <path d="M8 4.8v14.4L19.5 12z" />
      </svg>
      Play the weather report
    </button>
  );
}

/** Marks on the round clock: our arrival, or what happened in the round that is being replayed. */
function useFlags(walk: Walk | null, site: string, round: RoundInfo | null): Flag[] {
  return useMemo(() => {
    if (!round) return walk ? [{ at: walk.arrive, text: `On ${site}`, tone: 'ours' }] : [];
    const flags: Flag[] = [];
    if (round.first !== null) flags.push({ at: round.first, text: 'First shot', tone: 'plain' });
    if (round.plant) flags.push({ at: Math.min(99, round.plant[0]), text: 'Plant', tone: 'plain' });
    return flags;
  }, [walk, site, round]);
}
