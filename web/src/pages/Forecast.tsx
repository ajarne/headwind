import type { Index, TrackRecord } from '../data/types';
import type { Link } from '../state/link';
import { useMatch } from '../state/useMatch';
import { mapName } from '../ui/format';
import { Trouble } from '../ui/Trouble';
import { Board } from './Board';

interface Props {
  index: Index;
  record: TrackRecord | null;
  link: Link;
  go: (change: Partial<Link>) => void;
}

export function Forecast({ index, record, link, go }: Props) {
  const { team, map, value, fresh, error, retry } = useMatch(index, link);
  return (
    <main className="forecast" aria-busy={!fresh}>
      {error ? (
        <Trouble what={`The forecast for ${mapName(map)} did not load.`} error={error} retry={retry} />
      ) : value ? (
        <Board match={value} {...{ index, record, link, go }} team={team.name} />
      ) : (
        <p className="loading">Reading the tape of {team.name}</p>
      )}
    </main>
  );
}
