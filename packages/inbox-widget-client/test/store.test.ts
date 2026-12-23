// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { StoragePort } from '../src/ports.ts';
import { createTokenStore } from '../src/store.ts';

const origin = 'https://app.example.com';
const key = `wpk_${'a'.repeat(24)}`;
const entry = `vanyre-widget:${origin}:${key}`;

function memoryStorage(failing: ('get' | 'set' | 'remove')[] = []) {
  const data = new Map<string, string>();
  const fail = (op: 'get' | 'set' | 'remove') => {
    if (failing.includes(op)) throw new Error(`storage ${op}`);
  };
  const storage: StoragePort = {
    getItem: (k) => {
      fail('get');
      return data.get(k) ?? null;
    },
    setItem: (k, v) => {
      fail('set');
      data.set(k, v);
    },
    removeItem: (k) => {
      fail('remove');
      data.delete(k);
    },
  };
  return { data, storage, failing };
}

describe('token store', () => {
  it('store-scope: another API origin or another widget key has another entry', () => {
    const { data, storage } = memoryStorage();
    createTokenStore({ storage, origin, key }).write('a.b');
    const otherOrigin = createTokenStore({ storage, origin: 'https://other.example.com', key });
    const otherKey = createTokenStore({ storage, origin, key: `wpk_${'b'.repeat(24)}` });
    expect(otherOrigin.read()).toBeNull();
    expect(otherKey.read()).toBeNull();
    otherKey.write('c.d');
    otherOrigin.clear();
    expect([...data.keys()]).toEqual([entry, `vanyre-widget:${origin}:wpk_${'b'.repeat(24)}`]);
    expect(createTokenStore({ storage, origin, key }).read()).toBe('a.b');
  });

  it('store-token-only: the entry holds the version and the token, nothing else', () => {
    const { data, storage } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    store.write('abc_-.def');
    expect(data.get(entry)).toBe('{"v":1,"token":"abc_-.def"}');
    store.clear();
    expect(data.size).toBe(0);
    expect(store.read()).toBeNull();
  });

  it('store-token-only: reads what another tab wrote or removed', () => {
    const { storage } = memoryStorage();
    const one = createTokenStore({ storage, origin, key });
    const two = createTokenStore({ storage, origin, key });
    one.write('a.b');
    two.write('c.d');
    expect(one.read()).toBe('c.d');
    two.clear();
    expect(one.read()).toBeNull();
  });

  it.each([
    'no json',
    'null',
    '"a.b"',
    '{"token":"a.b"}',
    '{"v":2,"token":"a.b"}',
    '{"v":1}',
    '{"v":1,"token":""}',
    '{"v":1,"token":"a b"}',
    '{"v":1,"token":"a\\r\\nx:1"}',
    `{"v":1,"token":"${'a'.repeat(2001)}"}`,
  ])('store-broken: %s is cleared and read as null', (value) => {
    const { data, storage } = memoryStorage();
    data.set(entry, value);
    expect(createTokenStore({ storage, origin, key }).read()).toBeNull();
    expect(data.has(entry)).toBe(false);
  });

  it('store-broken: a storage that throws on every call keeps the token in memory', () => {
    const { storage } = memoryStorage(['get', 'set', 'remove']);
    const store = createTokenStore({ storage, origin, key });
    expect(store.read()).toBeNull();
    store.write('a.b');
    expect(store.read()).toBe('a.b');
    store.clear();
    expect(store.read()).toBeNull();
  });

  it('store-broken: a full storage does not bring an older token back', () => {
    const { data, storage, failing } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    store.write('old.1');
    failing.push('set', 'remove');
    store.write('new.2');
    expect(store.read()).toBe('new.2');
    store.clear();
    expect(store.read()).toBeNull();
    expect(data.has(entry)).toBe(true);
    failing.length = 0;
    store.write('next.3');
    expect(data.get(entry)).toBe('{"v":1,"token":"next.3"}');
  });

  it('store-broken: a storage that cannot be read gives the last known token', () => {
    const { storage, failing } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    store.write('a.b');
    failing.push('get');
    expect(store.read()).toBe('a.b');
  });

  it('store-broken: a value that is no token is not kept', () => {
    const { data, storage } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    store.write('a.b');
    store.write('not a token');
    expect(store.read()).toBeNull();
    expect(data.size).toBe(0);
  });
});
