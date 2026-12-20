import { useMemo } from 'react';
import { bestRoute, type RouteCost } from '../engine/call';
import { whereabouts } from './outlook';
import { fallback, joint } from '../engine/joint';
import { resilient } from '../engine/flex';
import type { Ground } from '../engine/ground';
import type { Expected } from '../engine/picks';
import type { Walk } from '../engine/planner';
import { clock } from './format';

interface Props {
  ground: Ground;
  times: { seconds: number; walks: Walk[] }[];
  timing: number;
  selected: Expected;
  setups: Expected[];
  routes: RouteCost[];
  changeTime: (index: number) => void;
}

const points = (v: number) => (v / 100).toFixed(2);
export function TimingCheck({ ground, times, timing, selected, setups, routes, changeTime }: Props) {
  const seconds = times[timing]!.seconds;
  const {
    offer: next,
    risk,
    recovered,
    original,
    floor,
  } = useMemo(
    () => resilient(ground, times, timing, setups, selected, routes),
    [times, timing, ground, setups, selected, routes],
  );
  const combined = useMemo(() => {
    if (!next || floor === null || !risk || risk.checked < 2) return null;
    const test = joint(ground, times, timing, setups, selected, next);
    const failed = test.margin < 100 || !test.stable;
    const alternate = failed ? fallback(ground, times, timing, setups, selected, next) : null;
    const witness = test.margin < 100 ? test.worst : test.loss;
    const active = witness?.active
      .map((i) => test.tested[i]!)
      .map((s) => s.label + ' ' + whereabouts(s))
      .join(', ');
    return { ...test, failed, alternate, active };
  }, [ground, times, timing, setups, selected, next, floor, risk]);
  const worst = risk?.worst;
  const example = worst && worst.margin < 100 ? worst : risk?.switchSite;
  const zero = bestRoute(routes, 0),
    full = bestRoute(routes, 100);
  if (!times[timing + 1]) return null;
  const rejected = !!example || !!combined?.failed;
  const target = rejected ? combined?.alternate : next;
  return (
    <details
      className="lab-delay"
      onToggle={(e) => {
        if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' });
      }}
    >
      <summary>
        Would a later target help?
        <strong>
          {' '}
          {target ? (
            <>
              Try {clock(target.seconds)} · {target.site}
            </>
          ) : (
            <>Keep {clock(seconds)}</>
          )}
        </strong>
      </summary>
      {next ? (
        <>
          <p>
            <b>
              {rejected ? 'Test a delay of' : 'Give the route'} {next.seconds - seconds}
              {rejected ? ' ' : ' more '}
              {next.seconds - seconds === 1 ? 'second' : 'seconds'}.
            </b>{' '}
            At {clock(next.seconds)}, {next.site} costs at least {points(next.margin)} points less than the best call at{' '}
            {clock(seconds)}, at every {selected.label} rate, with other setups fixed.
          </p>
          {recovered && original && (
            <p className="lab-caution">
              <b>
                Why skip {original.site} at {clock(original.seconds)}?
              </b>{' '}
              It looked best with the other rates fixed, but failed a second setup test. This target passed that check.
            </p>
          )}
          <table aria-label="Best route cost with and without the selected setup">
            <thead>
              <tr>
                <th>Target</th>
                <th>Absent</th>
                <th>Present</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{clock(seconds)}</th>
                <td>
                  {zero.site} · {points(zero.absent)}
                </td>
                <td>
                  {full.site} · {points(full.present)}
                </td>
              </tr>
              <tr>
                <th scope="row">{clock(next.seconds)}</th>
                <td>
                  {next.site} · {points(next.route.absent)}
                </td>
                <td>
                  {next.site} · {points(next.route.present)}
                </td>
              </tr>
            </tbody>
          </table>
          {example ? (
            <p className="lab-caution">
              <b>
                Keep {clock(seconds)}. Check {example.other.label} {whereabouts(example.other)}.
              </b>{' '}
              With that setup {example.present ? 'present' : 'absent'} and {selected.label} {whereabouts(selected)}{' '}
              {example.main ? 'present' : 'absent'},{' '}
              {example.margin < 100 ? (
                <>
                  {next.site} at {clock(next.seconds)}{' '}
                  {example.margin === 0
                    ? 'ties'
                    : example.margin < 0
                      ? `costs ${points(-example.margin)} points more than`
                      : `saves only ${points(example.margin)} points over`}{' '}
                  {example.current} at {clock(seconds)}.
                </>
              ) : (
                <>
                  {example.leader}{' '}
                  {example.gap === 0 ? 'wins the tie' : `costs ${points(example.gap)} points less than ${next.site}`} at{' '}
                  {clock(next.seconds)}.
                </>
              )}
            </p>
          ) : (
            worst && (
              <p>
                <b>One setup at a time.</b> The same site still leads and saves at least {points(floor!)} points when we vary one
                other setup.
              </p>
            )
          )}
          {combined &&
            (combined.failed ? (
              <div className="lab-overlap">
                <p className="lab-caution">
                  <b>Overlapping setups can undo this call.</b>{' '}
                  {combined.active ? 'Try only ' + combined.active + ' present.' : 'Try every tested setup absent.'}{' '}
                  {combined.margin < 100
                    ? next.site +
                      ' at ' +
                      clock(next.seconds) +
                      (combined.margin < 0
                        ? ' costs ' + points(-combined.margin) + ' more points than '
                        : combined.margin === 0
                          ? ' ties '
                          : ' saves just ' + points(combined.margin) + ' points against ') +
                      combined.worst.site +
                      ' at ' +
                      clock(seconds) +
                      '.'
                    : combined.loss!.site +
                      (combined.loss!.margin === 0
                        ? ' wins the tie'
                        : ' beats ' + next.site + ' by ' + points(-combined.loss!.margin) + ' points') +
                      ' at ' +
                      clock(next.seconds) +
                      '.'}{' '}
                  This tests extreme combinations, even ones a lineup may rule out.
                </p>
                {combined.alternate ? (
                  <p>
                    <b>Safer target</b>{' '}
                    <button
                      className="text"
                      type="button"
                      onClick={() => changeTime(times.findIndex((t) => t.seconds === combined.alternate!.seconds))}
                    >
                      Try {combined.alternate.site} at {clock(combined.alternate.seconds)}
                    </button>{' '}
                    saves at least {points(combined.alternate.margin)} points in both checks.
                  </p>
                ) : (
                  <p>
                    <b>Keep {clock(seconds)} if overlap matters.</b> No later target passed both checks.
                  </p>
                )}
              </div>
            ) : (
              <p>
                <b>Overlap check passed.</b> Even when all {combined.n} tested setups vary together between absent and certain,{' '}
                {next.site} stays first and saves at least {points(Math.min(floor!, combined.margin))} points.
              </p>
            ))}
          <button type="button" className="text" onClick={() => changeTime(times.findIndex((t) => t.seconds === next.seconds))}>
            {rejected ? 'Inspect rejected route' : 'See'} {next.site} at {clock(next.seconds)}
          </button>
        </>
      ) : (
        <p>
          <b>Keep {clock(seconds)} for this drill.</b> No tested path within five seconds saves a full point and stays first
          across every {selected.label} rate.
        </p>
      )}
      <p>
        We check up to five seconds later, one second at a time. The same site must lead with and without this setup and save at
        least one point in both cases. Costs vary linearly between them. A path can reach the site early and wait. Allow for
        rotations and time to plant separately.
        {risk && risk.checked > 0 && (
          <>
            {' '}
            We also test {risk.checked} other {risk.checked === 1 ? 'setup' : 'setups'} rated at least 25%, one at a time, absent
            or certain. We favour the largest minimum saving, then the shorter delay. These extremes are stress tests.
          </>
        )}
      </p>
    </details>
  );
}
