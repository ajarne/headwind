import type { Tally } from '../data/types';
import { forecast, percent } from './format';

type Place = Tally & { name: string; ahead: number[] };

/** Counts alongside the rates, so two rounds cannot look like twenty. */
export function PlaceTable({ what, rows, ahead }: { what: string; rows: Place[]; ahead: number }) {
  return (
    <table className="place-table" aria-label={what}>
      <thead>
        <tr>
          <th scope="col">Place</th>
          <th scope="col">Tape</th>
          <th scope="col">Others</th>
          <th scope="col">Expect</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name}>
            <th scope="row">{row.name}</th>
            <td>
              {percent(row.hits / row.rounds)}{' '}
              <span className="quiet">
                ({row.hits}/{row.rounds})
              </span>
            </td>
            <td>{percent(row.normal)}</td>
            <td>{forecast(row.ahead[ahead]!)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
