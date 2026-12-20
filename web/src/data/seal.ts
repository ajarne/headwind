/**
 * Match data may be shown to the jury, not published (DATA.md). So a built site carries the real forecasts encrypted, and the
 * key comes with the link the jury gets: `…/#/forecast?key=…`.
 *
 * A sealed file is twelve random bytes and then AES-GCM. The key is sixteen random bytes, spelled in letters that may stand
 * in an address. File names are sealed, too: `teams/81/lotus.hw` would say which team played which map.
 */
const FRESH = 12;

const spell = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const read = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const letters = (text: string) => new TextEncoder().encode(text);

export const newKey = () => spell(crypto.getRandomValues(new Uint8Array(16)));

export interface Key {
  /** opens the files */
  files: CryptoKey;
  /** tells under which name a file lies */
  names: CryptoKey;
}

/** Fails if the text cannot be a key. */
export async function keyFrom(text: string): Promise<Key> {
  const raw = read(text.trim());
  const [files, source] = await Promise.all([
    crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']),
    crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']),
  ]);
  const names = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: letters('headwind file names') },
    source,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign'],
  );
  return { files, names };
}

/** The one file that everybody can find. Whether it opens is how the page learns that a key fits. */
const INDEX = 'index.json';

/** Under which name a file lies among the sealed ones. */
export async function nameOf(key: Key, path: string): Promise<string> {
  if (path === INDEX) return 'index.bin';
  const sign = await crypto.subtle.sign('HMAC', key.names, letters(path));
  return `${Array.from(new Uint8Array(sign, 0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')}.bin`;
}

export async function seal(key: Key, file: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(FRESH));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key.files, file));
  const out = new Uint8Array(FRESH + body.length);
  out.set(iv);
  out.set(body, FRESH);
  return out;
}

/** Fails if the key does not fit or the file has been changed. */
export const unseal = (key: Key, sealed: ArrayBuffer) =>
  crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(sealed, 0, FRESH) }, key.files, new Uint8Array(sealed, FRESH));
