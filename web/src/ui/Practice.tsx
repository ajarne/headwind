import { useState } from 'react';
import { enter } from '../data/key';
import type { Index } from '../data/types';

/** Says that these teams are made up, and lets those who have the key through to the real ones. It stands inside the form one
 * picks a match with, so it cannot be a form itself. */
export function Practice({ sealed }: Pick<Index, 'sealed'>) {
  const [key, setKey] = useState('');
  const open = () => {
    if (key.trim()) enter(key);
  };
  if (!sealed)
    return (
      <p className="practice">
        <strong>Practice league</strong> · Fictional teams and map. Real track record.
      </p>
    );
  return (
    <div className="practice">
      <p>
        Practice league: made-up teams on a made-up map, because real match data may not be published. The judges have a key to
        the real forecasts.
      </p>
      <input
        aria-label="Key to the real forecasts"
        placeholder="Key"
        autoComplete="off"
        spellCheck={false}
        value={key}
        onChange={(e) => setKey(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') open();
        }}
      />{' '}
      <button type="button" className="action" onClick={open}>
        Open
      </button>
      {sealed === 'wrong key' && <p role="alert">That key does not fit.</p>}
    </div>
  );
}
