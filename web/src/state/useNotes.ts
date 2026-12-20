import { useState } from 'react';

// A private window can allow reads but refuse writes. Keep the latest text
// across screen changes in this tab, including an explicit empty note.
const temporary = new Map<string, string>();

/** Notes stay in this browser only. Private windows may refuse storage; then they last as long as the page. */
export function useNotes(key: string): [string, (text: string) => boolean, boolean] {
  const name = `headwind notes ${key}`;
  const [state, setState] = useState(() => ({ name, text: read(name) }));
  if (state.name !== name) setState({ name, text: read(name) });
  return [
    state.text,
    (text) => {
      setState({ name, text });
      try {
        if (text) localStorage.setItem(name, text);
        else localStorage.removeItem(name);
        temporary.delete(name);
        return true;
      } catch {
        temporary.set(name, text);
        return false;
      }
    },
    temporary.has(name),
  ];
}

function read(name: string): string {
  if (temporary.has(name)) return temporary.get(name)!;
  try {
    return localStorage.getItem(name) ?? '';
  } catch {
    return '';
  }
}
