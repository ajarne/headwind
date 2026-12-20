import { useEffect, useMemo, useRef, useState } from 'react';
import type { Side } from '../data/types';
import { LIKELY } from '../engine/hazards';
import { response, type Drill } from '../engine/drill';
import { position } from '../scene/walks';
import { useClock } from '../state/useClock';
import type { Match } from '../state/useMatch';
import { useNotes } from '../state/useNotes';
import { agentName, clock, day, forecast, mapName, percent } from './format';
import { whereabouts } from './outlook';
import { diagram } from './RouteMap';
import { idOf } from '../map/pins';

interface Props {
  match: Match;
  team: string;
  side: Side;
  tape: Uint8Array;
  defending: boolean;
  practice: boolean;
  choices: Drill[];
  initial: string | null;
  testCall?: (s: Drill['setup']) => void;
  exit: () => void;
  watch: (i: number) => void;
  brief: () => void;
}

export function DrillRoom(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { match, team, exit, choices, initial, practice, defending } = props;
  const [id, choose] = useState(initial);
  const current = choices.find((d) => idOf(d.setup) === id) ?? choices[0]!;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="drill-title" className="drill" onCancel={exit}>
      <header>
        <div>
          <p>
            {team} {defending ? 'defending' : 'attacking'} on {mapName(match.map)}
            {practice && ' · Practice league'}
          </p>
          <h2 id="drill-title">The habit and the exception</h2>
        </div>
        <button type="button" className="close-drill" onClick={exit} aria-label="Close drill">
          ×
        </button>
      </header>
      <div className="drill-strip">
        <select aria-label="Setup to rehearse" value={idOf(current.setup)} onChange={(e) => choose(e.target.value)}>
          {choices.map(({ setup: s }) => (
            <option key={idOf(s)} value={idOf(s)}>
              {agentName(s.agent)} · {s.label} {whereabouts(s)}
            </option>
          ))}
        </select>
        <div className="drill-rates">
          <span>
            Tape <strong>{percent(current.setup.tape!)}</strong>
          </span>
          <span>
            Other teams <strong>{percent(current.setup.usual)}</strong>
          </span>
          <span>
            Expect <strong>{forecast(current.setup.chance)}</strong>
          </span>
        </div>
      </div>
      <Cut key={idOf(current.setup)} {...props} {...current} />
    </dialog>
  );
}

function Cut({ setup: s, pair, match, team, side, tape, defending, watch, brief, testCall }: Props & Drill) {
  const time = useClock(8);
  const [notes, setNotes] = useNotes(match.id);
  const [feedback, report] = useState('');
  const [act, wait] = response(s);
  const call =
    (defending ? 'Attack' : 'Defence') +
    ' · ' +
    s.label +
    ' ' +
    whereabouts(s) +
    ' — ' +
    act +
    ' If absent, ' +
    wait[0]!.toLowerCase() +
    wait.slice(1);
  const saved = !feedback.startsWith('Storage') && notes.split('\n').includes(call);
  const n = s.brought === 1 ? s.own!.rounds : side.rounds.length;
  const [began, begin] = useState(false);
  const start = () => {
    time.run(!began || time.second >= 30 ? 0 : time.second, 30, 2, true);
    begin(true);
  };
  return (
    <>
      <p className="drill-sample">
        {s.own!.hits} of {n} {s.brought === 1 ? `rounds with ${agentName(s.agent)}` : 'rounds across all lineups'} on tape. They
        brought {agentName(s.agent)} in both rounds{pair.together ? ' of the same match' : ' from different matches'}.
      </p>
      <div className="twins">
        {[pair.yes, pair.no].map((i, col) => {
          const r = side.rounds[i]!;
          const game = side.matches[r.match]!;
          const from = defending ? 5 : 0;
          const player = from + game.players.slice(from, from + 5).findIndex(([, agent]) => agent === s.agent);
          return (
            <figure key={i}>
              <div className="cut-title">
                <strong>{col === 0 ? 'With setup' : 'Without setup'}</strong>
                <button type="button" className="text" onClick={() => watch(i)}>
                  Open round {r.n}
                </button>
              </div>
              <MiniMap {...{ match, tape, from, player }} casts={r.gear} row={i} second={time.second} drill={s} hit={!col} />
              <figcaption>
                {game.players[player]![0]} vs {game.vs} · {day(game.date)}
                {r.first !== null && r.first <= 99 && <span>First contact {clock(r.first)}</span>}
              </figcaption>
            </figure>
          );
        })}
      </div>
      <div className="sync">
        <button type="button" className="action" onClick={time.playing ? () => time.seek(time.second) : start}>
          {time.playing ? 'Pause' : began && time.second < 30 ? 'Resume' : 'Play both'}
        </button>
        <time>{clock(time.second)}</time>
        <input
          aria-label="Both round clocks"
          type="range"
          min="0"
          max="30"
          step="0.5"
          value={time.second}
          aria-valuetext={clock(time.second)}
          onChange={(e) => {
            begin(true);
            time.seek(e.target.valueAsNumber);
          }}
        />
        <div className="legend">
          <span>● {team}</span>
          <span>◆ Rival</span>
          <span>◎ {agentName(s.agent)}</span>
        </div>
      </div>
      <p className="drill-key">
        Crosshairs mark the usual {['trap', 'eye', 'stall'].includes(s.kind) ? 'setup spot' : 'cast area'}. Squares show recorded
        uses of this ability up to the clock, wherever cast.
      </p>
      <div className="drill-call">
        <div>
          <h3>Rehearse both calls</h3>
          <p>
            <strong>If seen</strong> {act}
          </p>
          <p>
            <strong>If absent</strong> {wait}
          </p>
        </div>
        <div>
          <button
            type="button"
            className="action"
            disabled={saved}
            onClick={() => {
              const stored = setNotes(
                saved || notes.split('\n').includes(call) ? notes : [notes, call].filter(Boolean).join('\n'),
              );
              report(stored ? 'Saved in this browser.' : 'Storage is off. Copy the calls before closing.');
            }}
          >
            {saved ? 'In briefing' : 'Add to briefing'}
          </button>
          {testCall && s.chance >= LIKELY && (
            <button type="button" className="text" onClick={() => testCall(s)}>
              Test this setup
            </button>
          )}
          <button type="button" className="text" onClick={brief}>
            Open briefing
          </button>
          {feedback && <span role="status">{feedback}</span>}
        </div>
      </div>
    </>
  );
}

interface MapProps {
  match: Match;
  tape: Uint8Array;
  from: number;
  row: number;
  player: number;
  second: number;
  drill: Drill['setup'];
  hit: boolean;
  casts: Side['rounds'][number]['gear'];
}

/** One scale and orientation for both halves. Follow the agent and leave four seconds of movement behind every player. */
function MiniMap({ match, tape, from, row, player, second, drill, hit, casts }: MapProps) {
  const { meta, turns } = match.ground;
  const turn = `rotate(${turns * 90})`;
  const { at, view } = useMemo(() => diagram(match.ground), [match.ground]);
  return (
    <svg
      className="drill-map"
      viewBox={view}
      role="img"
      aria-label={`${agentName(drill.agent)} and both teams at ${clock(second)}, ${hit ? 'with' : 'without'} the setup in this round`}
    >
      <g transform={turn}>
        <image href={match.relief} width={meta.width} height={meta.height} preserveAspectRatio="none" />
        <g transform={`translate(${drill.x},${drill.y})`} stroke={hit ? 'var(--theirs)' : 'var(--soft)'} strokeWidth=".7">
          <circle r="5" fill={hit ? '#b3263a1a' : 'none'} strokeDasharray={hit ? undefined : '1.4 1'} />
          <path d="M-7 0H-3M3 0H7M0 -7V-3M0 3V7" />
        </g>
      </g>
      <g transform={turn}>
        {casts.map(([ability, x, y, when], i) =>
          ability === drill.ability && when <= second ? (
            <rect key={i} x={x - 1.6} y={y - 1.6} width={3.2} height={3.2} fill="var(--theirs)" stroke="white" strokeWidth=".5" />
          ) : null,
        )}
      </g>
      {meta.sites.map((s) => {
        const [a, b] = at(s.x, s.y);
        return (
          <text key={s.site} x={a} y={b + 2} textAnchor="middle">
            {s.site}
          </text>
        );
      })}
      <g transform={turn}>
        {Array.from({ length: 10 }, (_, i) => i)
          .sort((a, b) => Number(a === player) - Number(b === player))
          .map((i) => {
            const tracked = i >= from && i < from + 5;
            const color = tracked ? 'var(--theirs)' : 'var(--ours)';
            const base = (row * 10 + i) * 200;
            const p = position(tape, base, second);
            if (!p) return null;
            const trail = Array.from({ length: 9 }, (_, j) => position(tape, base, second - (8 - j) / 2)?.join(','))
              .filter(Boolean)
              .join(' ');
            return (
              <g key={i} fill={color} stroke="white" strokeWidth=".45">
                <polyline points={trail} stroke={color} strokeOpacity=".7" fill="none" strokeWidth=".85" />
                <g transform={`translate(${p.join(',')})`}>
                  {i === player && (
                    <>
                      <circle r="3.6" fill="white" />
                      <circle r="3.3" stroke={color} fill="none" strokeWidth=".75" />
                    </>
                  )}
                  {tracked ? <circle r="1.85" /> : <path d="M0 -2.35L2.35 0 0 2.35 -2.35 0Z" />}
                </g>
              </g>
            );
          })}
      </g>
    </svg>
  );
}
