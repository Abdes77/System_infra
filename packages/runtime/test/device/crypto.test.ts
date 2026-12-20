// Sealing of the device copy (T13AS04, docs/design/part-13.md 2.3, 4.1): AES-GCM with a key that
// is not extractable, a random 12-byte IV, the 128-bit tag at the end, additional data bound to
// a context; `unseal` answers null, never a throw, for anything that does not open or parse.
import { describe, expect, it } from 'vitest';
import { fromBase64url, toBase64url } from '../../src/device/crypto.ts';
import {
  DEVICE_ENTRY_AAD,
  DEVICE_INDEX_AAD,
  importDeviceKey,
  seal,
  unseal,
} from '../../src/index.ts';
import { rawKey } from './fake-idb.ts';

describe('importDeviceKey', () => {
  it('imports 32 bytes of base64url as a key that cannot be exported', async () => {
    const key = await importDeviceKey(rawKey().raw);
    expect(key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    expect(key.extractable).toBe(false);
    expect([...key.usages].sort()).toEqual(['decrypt', 'encrypt']);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });

  it('refuses other lengths and text that is not canonical base64url', async () => {
    const short = toBase64url(new Uint8Array(16));
    await expect(importDeviceKey(short)).rejects.toThrow(/32 bytes/);
    const raw = rawKey().raw;
    await expect(importDeviceKey(`${raw}=`)).rejects.toThrow();
    await expect(importDeviceKey(raw.replace(/./, '+'))).rejects.toThrow();
    await expect(importDeviceKey('')).rejects.toThrow();
  });
});

describe('base64url', () => {
  it('round-trips bytes and refuses padding, stray characters and unused bits', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(33));
    expect(fromBase64url(toBase64url(bytes))).toEqual(bytes);
    expect(fromBase64url('AA==')).toBeNull();
    expect(fromBase64url('A/')).toBeNull();
    expect(fromBase64url('AB')).toBeNull();
    expect(fromBase64url('A')).toBeNull();
    expect(fromBase64url(42)).toBeNull();
  });
});

describe('seal and unseal', () => {
  it('round-trips JSON with a fresh 12-byte IV and a 16-byte tag', async () => {
    const key = await importDeviceKey(rawKey().raw);
    const value = { a: 'secret marker', n: [1, 2, 3], nested: { x: null } };
    const one = await seal(key, value);
    const two = await seal(key, value);
    expect(fromBase64url(one.iv)?.length).toBe(12);
    expect(one.iv).not.toBe(two.iv);
    const plainLength = new TextEncoder().encode(JSON.stringify(value)).length;
    expect(fromBase64url(one.data)?.length).toBe(plainLength + 16);
    expect(JSON.stringify(one)).not.toContain('secret marker');
    expect(await unseal(key, one)).toEqual(value);
    expect(await unseal(key, two, DEVICE_ENTRY_AAD)).toEqual(value);
  });

  it('binds the value to its context', async () => {
    const key = await importDeviceKey(rawKey().raw);
    const sealed = await seal(key, { v: 1, items: [] }, DEVICE_INDEX_AAD);
    expect(await unseal(key, sealed, DEVICE_INDEX_AAD)).toEqual({ v: 1, items: [] });
    expect(await unseal(key, sealed)).toBeNull();
    const entry = await seal(key, 'x', `${DEVICE_ENTRY_AAD}|t:u|handle-a`);
    expect(await unseal(key, entry, `${DEVICE_ENTRY_AAD}|t:u|handle-b`)).toBeNull();
  });

  it('answers null for another key, a changed byte and anything malformed', async () => {
    const key = await importDeviceKey(rawKey().raw);
    const other = await importDeviceKey(rawKey().raw);
    const sealed = await seal(key, { hello: 'world' });
    expect(await unseal(other, sealed)).toBeNull();
    const data = fromBase64url(sealed.data) as Uint8Array;
    data[0] = (data[0] ?? 0) ^ 1;
    expect(await unseal(key, { iv: sealed.iv, data: toBase64url(data) })).toBeNull();
    expect(await unseal(key, { iv: 'AAAA', data: sealed.data })).toBeNull();
    expect(await unseal(key, { iv: sealed.iv, data: 'AAAA' })).toBeNull();
    expect(await unseal(key, null as never)).toBeNull();
    expect(await unseal(key, { iv: 3, data: [] } as never)).toBeNull();
  });

  it('refuses a value without a JSON form', async () => {
    const key = await importDeviceKey(rawKey().raw);
    await expect(seal(key, undefined)).rejects.toThrow(TypeError);
  });
});
