import type { AttackReport, HabitRecord, MapMeta, Station } from '../data/types';
import type { Wire } from '../engine/wires';
import { Sign } from '../map/symbols';
import type { WireTest } from '../state/useWireTest';
import { clock, count, forecast, percent } from './format';
import { Gauge } from './Gauge';
import { PlaceTable } from './PlaceTable';
import { Tape } from './Tape';

/** Lines offered in the table and drawn on the map. */
export const STATIONS = 5;

/** Points by which they have to differ from other teams before it is worth a sentence. */
const REMARKABLE = 0.08;

/** Early positions, sites and timing in three sentences: the part of their tape that hardly counts. */
export function WhereTheyGo({
  team,
  report,
  ahead,
  record,
}: {
  team: string;
  report: AttackReport;
  ahead: number;
  record: HabitRecord | undefined;
}) {
  const { arrive, arriveNormal, early, sites } = report;
  const [spot] = early.filter((e) => !/spawn/i.test(e.zone) && e.ahead[ahead]! - e.normal >= REMARKABLE);
  const likely = [...sites].sort((a, b) => b.ahead[ahead]! - a.ahead[ahead]!);
  return (
    <section aria-labelledby="sites">
      <h2 id="sites">Where they go</h2>
      {likely.length ? (
        <>
          <p>
            Do not stack because of old tape.
            {record?.survival && ` Only ${percent(record.survival.survives)} of a favourite site's edge is left a match later.`}
          </p>
          <PlaceTable what="Site choices" rows={likely.map((s) => ({ ...s, name: s.site }))} ahead={ahead} />
          <p className="quiet">
            We count attacks with a known target and show each site they hit on tape. Each estimate stands alone, so the shares
            may not add up to 100%.
          </p>
        </>
      ) : (
        <p>No attack on file with a known target.</p>
      )}
      {spot && (
        <p>
          More than other teams they show up at {spot.zone} in the first ten seconds: expect somebody there in{' '}
          {forecast(spot.ahead[ahead]!)} of rounds, {percent(spot.normal)} is normal.
        </p>
      )}
      {arrive && arriveNormal && (
        <p>
          Half of the recorded arrivals for {team} fall between {clock(arrive[0])} and {clock(arrive[2])}. For everyone else it is{' '}
          {clock(arriveNormal[0])} to {clock(arriveNormal[2])}.
        </p>
      )}
    </section>
  );
}

interface WiresProps {
  team: string;
  meta: MapMeta;
  /** their attacks, if there is tape of them here */
  report: AttackReport | undefined;
  wire: Wire | null;
  /** how that line does, null without one */
  test: WireTest | null;
  onStation: (station: Station) => void;
  playing: number | null;
  onPlay: (round: number) => void;
}

/** Where a tripwire would notice an attack before the first shot. */
export function Wires({ team, meta, report, wire, test, onStation, playing, onPlay }: WiresProps) {
  const listed = meta.stations.some((s) => same(s.line, wire));
  return (
    <section aria-labelledby="wires">
      <h2 id="wires">Where to listen for them</h2>
      <p>
        The passages where a wire or sensor notices most attacks before the first shot, among those where defenders can be before
        the barrier drops. Pick one, or tap any passage on the map to string your own. The lead time is the median. Site shares
        count only detected attacks with a known target.
      </p>
      <table className="stations">
        <thead>
          <tr>
            <th scope="col">Line</th>
            <th scope="col">Notices</th>
            <th scope="col">Before they arrive</th>
            <th scope="col">Then they go</th>
          </tr>
        </thead>
        <tbody>
          {meta.stations.slice(0, STATIONS).map((s) => (
            <tr key={s.line.join()} data-picked={same(s.line, wire) || undefined}>
              <th scope="row">
                <button type="button" aria-pressed={same(s.line, wire)} onClick={() => onStation(s)}>
                  {s.name}
                </button>
              </th>
              <td>{percent(s.catches)} of attacks</td>
              <td>{s.lead === null ? 'unclear' : `${Math.round(s.lead)} s`}</td>
              <td>
                {Object.entries(s.sites)
                  .sort((a, b) => b[1] - a[1])
                  .map(([site, p]) => `${site} ${percent(p)}`)
                  .join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {wire && test && report && (
        <div className="evidence ours">
          <div className="warning still">
            <span className="sign">
              <Sign kind="trap" />
            </span>
            <span className="what">
              <strong>{listed ? 'Suggested line' : 'Your line'}</strong>
              <span>{test.place}</span>
            </span>
            <Gauge tape={test.hits / test.rounds} normal={test.normal} expect={test.expect} />
            <span className="chance">{forecast(test.expect)}</span>
          </div>
          <p>
            {!test.inTime && 'You have to push out there after the barrier drops. '}
            It would have noticed <strong>{test.hits}</strong> of the last {count(test.rounds, 'attack')} of {team}
            {test.lead !== null && `, typically ${Math.round(test.lead)} s before the first shot where one was recorded`}. Against
            everyone it is {percent(test.normal)}. How often a line goes off depends on the map and hardly on the team, so the
            forecast stays close to that.
          </p>
          <Tape side={report} hits={test.caught} playing={playing} onPlay={onPlay} what="noticed by your line" />
        </div>
      )}
      {wire && !report && (
        <p>There is no tape of {team} attacking here, so there is nothing to test your line on. The table counts everybody.</p>
      )}
    </section>
  );
}

const same = (a: Wire, b: Wire | null) => !!b && a.every((v, i) => Math.abs(v - b[i]!) < 0.01);
