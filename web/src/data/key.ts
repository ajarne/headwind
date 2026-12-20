/** The key to the real forecasts of a published site (seal.ts): it arrives in the address and stays in this browser. */

const PLACE = 'headwind-key';
let held: string | null = null;

const asked = () => new URLSearchParams(location.hash.split('?')[1]);

/** The key, if there is one. It disappears from the address, so that nobody passes it on by accident. */
export function findKey(): string | null {
  const rest = asked();
  const key = rest.get('key');
  if (key) {
    rest.delete('key');
    history.replaceState(null, '', `${location.hash.split('?')[0]!}${rest.size ? `?${rest}` : ''}`);
    held = key;
    try {
      localStorage.setItem(PLACE, key);
    } catch {
      // no storage, so it counts for this visit only
    }
  }
  try {
    held ??= localStorage.getItem(PLACE);
  } catch {
    // the same
  }
  return held;
}

export function dropKey() {
  held = null;
  try {
    localStorage.removeItem(PLACE);
  } catch {
    // there was nothing to remove
  }
}

/** Use this key, the way a link with it does. */
export function enter(key: string) {
  location.hash = `#/forecast?key=${encodeURIComponent(key.trim())}`;
}

/** A link with a key may be opened in a page that is already there. Then everything starts again. */
export function awaitKey() {
  addEventListener('hashchange', () => {
    if (asked().has('key')) location.reload();
  });
}
