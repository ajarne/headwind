import { expect, test } from 'vitest';
import { keyFrom, nameOf, newKey, seal, unseal } from '../../src/data/seal';

const file = new TextEncoder().encode('ten players, twice a second');

test('a sealed file opens with its key and with no other', async () => {
  const key = await keyFrom(newKey());
  const sealed = await seal(key, file);
  expect(new Uint8Array(await unseal(key, sealed.buffer))).toEqual(file);
  expect(new TextDecoder('latin1').decode(sealed)).not.toContain('players');
  await expect(unseal(await keyFrom(newKey()), sealed.buffer)).rejects.toThrow(DOMException);
});

test('a sealed file that was changed on the way does not open', async () => {
  const key = await keyFrom(newKey());
  const sealed = await seal(key, file);
  sealed[20]! ^= 1;
  await expect(unseal(key, sealed.buffer)).rejects.toThrow(DOMException);
});

test('the same file never looks the same twice', async () => {
  const key = await keyFrom(newKey());
  expect(await seal(key, file)).not.toEqual(await seal(key, file));
});

test('a key can stand in an address, and nonsense is no key', async () => {
  for (let i = 0; i < 50; i++) expect(newKey()).toMatch(/^[\w-]{22}$/);
  for (const text of ['', 'short', 'what is this?', `${newKey()}abcd`]) await expect(keyFrom(text)).rejects.toThrow(DOMException);
});

test('a sealed file lies under a name that says nothing, and only the key finds it', async () => {
  const text = newKey();
  const key = await keyFrom(text);
  const name = await nameOf(key, 'teams/81/lotus.hw');
  expect(name).toMatch(/^[0-9a-f]{32}\.bin$/);
  expect(await nameOf(await keyFrom(text), 'teams/81/lotus.hw')).toBe(name);
  expect(await nameOf(key, 'teams/81/haven.hw')).not.toBe(name);
  expect(await nameOf(await keyFrom(newKey()), 'teams/81/lotus.hw')).not.toBe(name);
  // the index is the file a wrong key has to fail on, so everybody finds it
  expect(await nameOf(key, 'index.json')).toBe('index.bin');
});
