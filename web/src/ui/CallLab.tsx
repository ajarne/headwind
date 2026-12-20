import { useEffect, useMemo, useRef, useState } from 'react';
import { inspection, matchesHarbour, reviewFile } from '../data/harbourReview';
import { worstMiss, bands, bestRoute, priceRoute, readReview, revise, score, sharedClocks, type Card } from '../engine/call';
import { directions, type Step } from '../engine/legs';
import type { Expected, Outlook } from '../engine/picks';
import type { Walk } from '../engine/planner';
import type { Match } from '../state/useMatch';
import { useNotes } from '../state/useNotes';
import { agentName, clock, mapName, NUMBERS } from './format';
import { HORIZONS, whereabouts } from './outlook';
import { TimingCheck } from './TimingCheck';
import { RouteMap } from './RouteMap';

interface Props {
  match: Match;
  team: string;
  rounds: number;
  outlook: Outlook;
  setups: Expected[];
  choices: Expected[];
  initial: number;
  walks: Walk[][];
  size: number;
  practice: boolean;
  exit: () => void;
  apply: (site: number, arrive: number) => void;
  brief: (site: number, arrive: number) => void;
}
const named = (s: Expected) => `${agentName(s.agent)} · ${s.label} ${whereabouts(s)}`;

const instruction = (s: Step) =>
  clock(s.at) + ' ' + s.text + (s.hold ? ' (hold ' + String(s.hold) + 's)' : '') + (s.loud ? ' (loud)' : '');

export function CallLab(props: Props) {
  const { match, team, size, choices, exit, practice } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [which, choose] = useState(Math.max(0, props.initial));
  const [timing, setTiming] = useState(0);
  const [carry, setCarry] = useState<number | null>(null);
  const timeChoice = useRef<HTMLSelectElement>(null);
  const retime = (index: number, setting: number | null) => {
    setCarry(setting);
    setTiming(index);
    if (setting !== null) {
      timeChoice.current?.focus({ preventScroll: true });
      dialog.current?.scrollTo({ top: 0 });
    }
  };
  const times = useMemo(() => sharedClocks(props.walks).filter((t) => Number.isInteger(t.seconds)), [props.walks]);
  const current = times[timing];
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog className="drill lab" ref={dialog} onCancel={exit} aria-labelledby="lab-title">
      <header>
        <div>
          <p>
            {team} on {mapName(match.map)} · {NUMBERS[size]} together{practice && ' · Practice league'}
          </p>
          <h2 id="lab-title">When does the call change?</h2>
        </div>
        <button type="button" className="close-drill" aria-label="Close call test" onClick={exit}>
          ×
        </button>
      </header>
      {current ? (
        <>
          <div className="lab-fields">
            <label>
              Setup to test
              <select
                value={which}
                onChange={(e) => {
                  setCarry(null);
                  choose(Number(e.target.value));
                }}
              >
                {choices.map((s, i) => (
                  <option key={i} value={i}>
                    {named(s)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Reach any site by
              <select ref={timeChoice} value={timing} onChange={(e) => retime(Number(e.target.value), null)}>
                {times.map((t, i) => (
                  <option key={i} value={i}>
                    {clock(t.seconds)}
                    {i === 0 ? ' · Fastest shared time' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Decision
            key={`${which}-${timing}`}
            {...props}
            times={times}
            timing={timing}
            carry={carry}
            retime={retime}
            selected={choices[which]!}
            paths={current.walks}
            seconds={current.seconds}
          />
        </>
      ) : (
        <p className="lab-fields">These sites have no common arrival time. Compare them on the forecast page.</p>
      )}
    </dialog>
  );
}

function saveCard(card: Card) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(card, null, 2) + '\n'], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'practice.headwind.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function Decision({
  match,
  team,
  size,
  rounds,
  outlook,
  selected,
  paths,
  times,
  timing,
  carry,
  retime,
  seconds,
  setups,
  apply,
  brief,
  practice,
}: Props & {
  selected: Expected;
  paths: Walk[];
  seconds: number;
  times: ReturnType<typeof sharedClocks>;
  timing: number;
  carry: number | null;
  retime: (i: number, p: number) => void;
}) {
  const { ground } = match;
  const routes = useMemo(
    () => paths.map((walk, i) => priceRoute(ground, walk, ground.meta.sites[i]!.site, setups, selected)),
    [ground, paths, setups, selected],
  );
  const spans = useMemo(() => bands(routes), [routes]);
  const forecastPct = Math.min(99, Math.round(100 * selected.chance));
  const [back, setBack] = useState<number | null>(null);
  const [chance, setChance] = useState(carry ?? forecastPct);
  const [note, setNote] = useState('');
  const [notes, setNotes] = useNotes(match.id);
  const [feedback, report] = useState('');
  const [review, tell] = useState('');
  const [reviewed, markReviewed] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const best = bestRoute(routes, chance);
  const miss = worstMiss(routes, best);
  const site = routes.indexOf(best);
  const ranked = routes.map((r) => r.absent * (100 - chance) + r.present * chance).sort((a, b) => a - b);
  const margin = (ranked[1]! - ranked[0]!) / 10000;
  const count = selected.brought === 1 ? selected.own!.rounds : rounds;
  const setup = named(selected);
  const band = spans.find((s) => s.site === best.site)!;
  const from = band.from,
    to = band.to;
  const effect = routes
    .flatMap((r) =>
      r.present === r.absent
        ? []
        : [
            `${r.present - r.absent === 3000 ? 'on the way to' : 'near'} ${r.site} (+${(((r.present - r.absent) * chance) / 10000).toFixed(2)})`,
          ],
    )
    .join(', ');
  const steps = useMemo(() => directions(ground, paths[site]!.path, best.site), [best, ground, paths, site]);
  const coverage = useMemo(
    () =>
      spans.map(({ site: target, from: lo, to: hi }) => {
        const path = paths[routes.findIndex((r) => r.site === target)]!.path;
        const steps = directions(ground, path, target).map(instruction);
        return (lo === hi ? String(lo) : `${lo}–${hi}`) + '% · ' + target + ' · ' + steps.join(' → ');
      }),
    [spans, ground, paths, routes],
  );
  const lineup = outlook.picks.length ? ' with ' + outlook.picks.map(agentName).join(', ') : '';
  const call = `Attack · ${clock(seconds)} on ${best.site} · ${NUMBERS[size]} together · ${setup} at ${chance}% (${chance === forecastPct ? 'forecast' : `scenario, forecast ${forecastPct}%`}) · ${HORIZONS[outlook.ahead]}${lineup}. ${steps.map(instruction).join(' → ')}.${note.trim() ? ' ' + note.trim() : ''}`;
  const plan = [
    `Pre-round · ${clock(seconds)} · ${NUMBERS[size]} together · ${HORIZONS[outlook.ahead]}${lineup}`,
    `${setup} · forecast ${forecastPct}% · call ${best.site} at ${chance}%`,
    ...coverage,
    ...(note.trim() ? ['Analyst · ' + note.trim()] : []),
  ].join('\n');
  const contains = (text: string) => ('\n' + notes + '\n').includes('\n' + text + '\n');
  const stored = contains(call) && !feedback.startsWith('Storage');
  const covered = contains(plan) && !feedback.startsWith('Storage');
  const save = (text: string, message: string) => {
    const ok = setNotes(contains(text) ? notes : [notes, text].filter(Boolean).join('\n'));
    report(ok ? message : 'Storage is off. Print or copy the briefing before leaving this page.');
  };
  const change = (target: number, returnTo: number | null = null) => {
    latest.current++;
    setBack(returnTo);
    setChance(target);
    report('');
    tell(
      reviewed
        ? `Reviewed routes. Testing ${bestRoute(routes, target).site} at ${target}%.${note ? ' Analyst note kept.' : ''}`
        : '',
    );
  };
  const rehearse = () => change(back ?? miss.p, back === null ? chance : null);
  const makeCard = (): Card => {
    if (!practice) throw new Error('Review files are available only in the practice league.');
    return {
      version: 1,
      practice: true,
      team,
      map: mapName(match.map),
      setup,
      hits: selected.own!.hits,
      rounds: count,
      forecastPct,
      chancePct: chance,
      routes,
      call: best.site,
      note,
    };
  };
  const receive = async (doc: File) => {
    const seq = ++latest.current;
    markReviewed(false);
    try {
      if (doc.size > 16384) throw new Error('Choose a Headwind practice card under 16 KB.');
      const text = await doc.text();
      if (latest.current !== seq) return;
      const card = readReview(text, revise(makeCard(), forecastPct, ''));
      setBack(null);
      setChance(card.chancePct);
      setNote(card.note);
      markReviewed(true);
      report('');
      tell(`Checked against these routes. Call ${card.call} at ${card.chancePct}%.`);
    } catch (error) {
      if (latest.current === seq) tell(error instanceof Error ? error.message : 'This file could not be opened.');
    }
  };
  return (
    <>
      <div className="lab-grid">
        <div className="lab-board">
          <div className="lab-choice" aria-live="polite">
            <div className="site-badge">{best.site}</div>
            <div>
              <h3>
                Call {best.site} at {clock(seconds)}
              </h3>
              <p>{from === 0 && to === 100 ? 'This call holds at every setting.' : `Lowest cost from ${from}% to ${to}%.`}</p>
            </div>
          </div>
          <RouteMap {...{ match, walks: paths, best: site, setup: selected, percent: chance }} />
          <p className="lab-legend">
            <span>Call {best.site}</span>
            <span>Alternative</span>
            <span>{selected.label}</span>
          </p>
          <ol className="lab-legs">
            {steps.map((s, i) => (
              <li key={i}>
                <time>{clock(s.at)}</time> {s.text}
                {s.hold > 0 && ` · hold ${s.hold}s`}
                {s.loud && ' · loud'}
              </li>
            ))}
          </ol>
        </div>
        <div className="lab-risk">
          <div className="lab-pct">
            <label htmlFor="assume">Assumed setup rate</label>
            <strong>{chance}%</strong>
          </div>
          <p className="quiet">
            {selected.own!.hits} of {count} rounds{' '}
            {selected.brought === 1 ? 'with ' + agentName(selected.agent) : 'across all lineups'}. Forecast <b>{forecastPct}%</b>.
          </p>
          <input
            id="assume"
            type="range"
            min="0"
            max="100"
            step="1"
            value={chance}
            aria-valuetext={`${chance} percent, call ${best.site}`}
            onChange={(e) => change(Number(e.target.value))}
          />
          <div className="lab-band" aria-hidden="true">
            {spans.map((s) => (
              <div key={s.site} data-active={s === band} style={{ flex: s.to - s.from + 1 }}>
                {s.to - s.from >= 10 ? s.site : ''}
              </div>
            ))}
          </div>
          <div className="lab-presets">
            <button type="button" onClick={() => change(0)}>
              Absent
            </button>
            <button type="button" onClick={() => change(forecastPct)}>
              Forecast {forecastPct}%
            </button>
            <button type="button" onClick={() => change(100)}>
              Present
            </button>
          </div>
          <p className="lab-explain">
            {spans.length > 1 ? 'Test either side of the switch.' : 'No single change in this rate moves the call.'}
          </p>
          <div className="lab-thresholds">
            {spans.slice(1).map((s, i) => (
              <div key={s.site}>
                {[s.from - 1, s.from].map((p, j) => (
                  <button type="button" key={p} onClick={() => change(p)}>
                    {p}% · {spans[i + j]!.site}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <table aria-label="Route cost at this setup rate">
            <thead>
              <tr>
                <th>Site</th>
                <th>Contact</th>
                <th>Utility</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((r) => (
                <tr key={r.site} data-picked={r === best}>
                  <th scope="row">{r.site}</th>
                  <td>{(r.contact / 100).toFixed(2)}%</td>
                  <td>+{score({ ...r, absent: r.absent - r.contact, present: r.present - r.contact }, chance)}</td>
                  <td>{score(r, chance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="quiet">
            <strong>{selected.label}</strong>
            {effect ? ` counts ${effect}.` : ' adds no cost on these routes.'}{' '}
            {margin < 2 ? 'Close call. Rehearse both.' : 'Lower cost is better.'}
          </p>
          {(miss.extra > 0 || back !== null) && (
            <div className="lab-miss">
              <div aria-live="polite">
                {miss.extra ? (
                  <>
                    <b>Worst case for {best.site}</b>
                    <br />
                    At {miss.p}%, {miss.site} saves {(miss.extra / 100).toFixed(2)} points.
                  </>
                ) : (
                  <b>No route beats {best.site} at any rate.</b>
                )}
              </div>
              <button type="button" onClick={rehearse}>
                {back !== null ? `Back to ${back}%` : `Test ${miss.p}%`}
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="lab-foot">
        <div className="lab-tools">
          <button type="button" className="action" disabled={stored} onClick={() => save(call, 'Call added to your briefing.')}>
            {stored ? 'In briefing' : 'Add to briefing'}
          </button>
          {spans.length > 1 && (
            <button
              className="lab-cover"
              type="button"
              disabled={covered}
              onClick={() => save(plan, `Added ${spans.length} calls with setup ranges and timed directions.`)}
            >
              {covered ? 'All calls saved' : spans.length === 2 ? 'Add both calls' : `Add all ${spans.length} calls`}
            </button>
          )}
          <button type="button" className="text" onClick={() => apply(site, seconds)}>
            Show route on map
          </button>
          <button type="button" className="text" onClick={() => brief(site, seconds)}>
            Open briefing
          </button>
          {practice && (
            <button type="button" className="lab-export" onClick={() => saveCard(makeCard())}>
              Export for WebStorm
            </button>
          )}
        </div>
        {feedback && <p role="status">{feedback}</p>}
        <TimingCheck {...{ ground, times, timing, selected, setups, routes }} changeTime={(index) => retime(index, chance)} />
        <details>
          <summary>How the call is tested</summary>
          <p>
            The main plan can arrive at different times on each site. This exercise compares one fixed path per site at the same
            clock, starting with the fastest time all sites can reach. Your assumptions stay in this exercise. Show route selects
            that path on the forecast map.
          </p>
          <p>
            Cost is a planning score. It cannot predict a win. Contact is the risk of meeting the first fight on this path. Add 30
            points for a device or wall crossed and 10 for utility near a site, weighted by the setup rate. These are judgement
            calls. Other setups stay at their forecast and count from 25%. The selected setup alone varies continuously. We test
            every whole percentage, rounding the fixed costs to hundredths of a point. Exact ties favour the first site listed.
            Worst case shows the largest extra cost of keeping this call as the selected rate varies. Every route is priced on a
            straight line, so the largest gap occurs at 0% or 100%. Choose which route to rehearse before the round. Adding all
            calls saves every winning range with its directions.
          </p>
        </details>
        {practice && (
          <details className="lab-review">
            <summary>Review a practice card in WebStorm</summary>
            <p>
              Export the card. With the Headwind Call Check plugin installed, open it in WebStorm, edit <code>chancePct</code> and
              check <code>call</code> with the inspection. Add a one-line <code>note</code> for the team. Load the reviewed card
              here at the same settings. Only fictional practice cards can be exchanged.
            </p>
            <input
              ref={file}
              type="file"
              hidden
              accept=".json,application/json"
              aria-label="Reviewed practice file"
              onChange={(e) => {
                const doc = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (doc) void receive(doc);
              }}
            />
            <button type="button" className="text" onClick={() => file.current?.click()}>
              Load reviewed card
            </button>
            {matchesHarbour(revise(makeCard(), forecastPct, '')) && (
              <>
                <p>
                  <b>Try it without installing.</b> The wire estimate drops from 58% to 20%. The stale card still calls A.
                  Headwind checks both cards against the routes above.
                  {typeof window !== 'undefined' && window.location.protocol !== 'file:' && (
                    <>
                      {' '}
                      <a href="./webstorm.html" target="_blank" rel="noopener noreferrer">
                        Replay the WebStorm edits and inspect the reports ↗
                      </a>
                    </>
                  )}
                </p>
                <p>
                  <b>Recorded WebStorm inspection · line 25</b> <q>{inspection}</q>
                </p>
                <div className="lab-tools">
                  <button type="button" className="text" onClick={() => void receive(reviewFile('changed'))}>
                    Try stale card · 20% A
                  </button>
                  <button type="button" className="text" onClick={() => void receive(reviewFile('corrected'))}>
                    Try fixed card · 20% B
                  </button>
                </div>
              </>
            )}
            {review && <p role="status">{review}</p>}
            {reviewed && chance !== forecastPct && (
              <p>
                <button
                  type="button"
                  className="text"
                  onClick={() => {
                    latest.current++;
                    const restored = revise(makeCard(), forecastPct, note);
                    setBack(null);
                    setChance(restored.chancePct);
                    report('');
                    tell(
                      `Forecast restored. Call ${restored.call} at ${restored.chancePct}%.${note ? ' Analyst note kept.' : ''}`,
                    );
                  }}
                >
                  Restore forecast · {forecastPct}% {bestRoute(routes, forecastPct).site}
                </button>{' '}
                This browser shortcut matches the WebStorm action and keeps the note.
              </p>
            )}
            {note && (
              <p>
                <b>Analyst note</b> {note}
              </p>
            )}
          </details>
        )}
      </div>
    </>
  );
}
