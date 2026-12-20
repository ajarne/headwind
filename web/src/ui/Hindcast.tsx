import type { Check, HabitRecord, Side } from '../data/types';
import { agentName, count, day, forecast, list, percent, points } from './format';
import { phrase } from './outlook';

interface Props {
  team: string;
  side: Side;
  check: Check;
  /** how the same comparison went over all later matches */
  record: Pick<HabitRecord, 'n' | 'miss'> | undefined;
}

/** The forecast one would have had before their latest match here, next to what they then did. Misses included. */
export function Hindcast({ team, side, check, record }: Props) {
  const last = side.matches.at(-1)!;
  const calls = check.calls.filter((c) => c.said >= 0.15).slice(0, 7);
  const surprises = check.agents.filter((a) => a.came && a.said < 0.5).map((a) => agentName(a.agent));
  const absent = check.agents.filter((a) => !a.came && a.said >= 0.5).map((a) => agentName(a.agent));
  // The wall's source zone is in the old forecast. Its current coverage could
  // depend on the very match we are grading, so do not borrow it from side.setups.
  if (!calls.length) return null;
  return (
    <section aria-labelledby="hindcast">
      <h2 id="hindcast">How it would have gone last time</h2>
      <p>
        {day(last.date)} against {last.vs}, {count(check.rounds, 'round')}. Made from earlier matches and the agents they brought.
        {(surprises.length > 0 || absent.length > 0) &&
          ` ${[surprises.length && `${list(surprises)} came as a surprise`, absent.length && `${list(absent)} stayed at home`]
            .filter(Boolean)
            .join(', ')}.`}
      </p>
      <table className="hindcast">
        <thead>
          <tr>
            <th scope="col">{team}</th>
            <th scope="col">Tape said</th>
            <th scope="col">Headwind said</th>
            <th scope="col">It came in</th>
          </tr>
        </thead>
        <tbody>
          {calls.map((c) => (
            <tr key={`${c.ability} ${c.zone}`}>
              <th scope="row">{phrase(c).replace(/^an? /, '')}</th>
              <td>{percent(c.hits / c.rounds)}</td>
              <td>{forecast(c.said)}</td>
              <td>
                <span className="rounds" aria-hidden="true">
                  {Array.from({ length: check.rounds }, (_, i) => (
                    <i key={i} className={i < c.came ? 'hit' : undefined} />
                  ))}
                </span>{' '}
                {c.came} of {check.rounds}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {record && (
        <p className="quiet">
          One match proves little. Over {record.n.toLocaleString('en-US')} rows like these, Headwind missed by{' '}
          {points(record.miss.forecast)} points on average and the tape by {points(record.miss.sheet)}. With exactly the right
          chances it would still be {points(record.miss.luck)}.
        </p>
      )}
    </section>
  );
}
