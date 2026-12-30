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

  it('store-seen: the cursor stands beside the token and goes with another one', () => {
    const { data, storage } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    expect(store.seen()).toBeNull();
    store.see('early');
    expect(data.size).toBe(0);
    store.write('a.b');
    store.see('c_-1');
    expect(data.get(entry)).toBe('{"v":1,"token":"a.b","seen":"c_-1"}');
    expect([store.read(), store.seen()]).toEqual(['a.b', 'c_-1']);
    store.write('c.d', store.seen());
    expect(data.get(entry)).toBe('{"v":1,"token":"c.d","seen":"c_-1"}');
    store.write('e.f');
    expect(data.get(entry)).toBe('{"v":1,"token":"e.f"}');
    expect(store.seen()).toBeNull();
  });

  it('store-seen: goes to the token another tab stored, and the same cursor is written once', () => {
    const { data, storage } = memoryStorage();
    const writes: string[] = [];
    const store = createTokenStore({
      storage: {
        ...storage,
        setItem: (k, v) => {
          writes.push(v);
          storage.setItem(k, v);
        },
      },
      origin,
      key,
    });
    store.write('a.b');
    store.see('c0');
    // The other tab has renewed the same session: what was seen goes on with its token.
    const other = createTokenStore({ storage, origin, key });
    other.write('other.tab', other.seen());
    store.see('c1');
    store.see('c1');
    expect(data.get(entry)).toBe('{"v":1,"token":"other.tab","seen":"c1"}');
    expect(writes).toHaveLength(3);
  });

  it('store-seen: goes to no conversation another tab has begun, until this page takes its token', () => {
    const { data, storage } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    store.write('a.b');
    store.see('c1');
    const other = createTokenStore({ storage, origin, key });
    other.write('other.tab');
    store.see('c2');
    expect(data.get(entry)).toBe('{"v":1,"token":"other.tab"}');
    other.see('d1');
    store.see('c3');
    expect(data.get(entry)).toBe('{"v":1,"token":"other.tab","seen":"d1"}');
    store.write('other.tab', store.seen());
    store.see('d2');
    expect(data.get(entry)).toBe('{"v":1,"token":"other.tab","seen":"d2"}');
  });

  it('store-seen: a new conversation knows nothing of the one before it, whose entry another tab kept', () => {
    const { data, storage } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    store.write('a.b');
    store.see('c1');
    store.write('new.one');
    // Another tab goes on with the conversation of before.
    createTokenStore({ storage, origin, key }).write('a.b', 'c1');
    store.see('n1');
    expect(data.get(entry)).toBe('{"v":1,"token":"a.b","seen":"c1"}');
  });
  it('store-seen: a place this page only listed is none it showed, and one it knows again', () => {
    const { data, storage } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    store.write('a.b');
    store.see('c1', false);
    expect(data.get(entry)).toBe('{"v":1,"token":"a.b"}');
    // Renewed and shown further by another tab between two looks of this one.
    createTokenStore({ storage, origin, key }).write('other.tab', 'c1');
    store.see('c2');
    expect(data.get(entry)).toBe('{"v":1,"token":"other.tab","seen":"c2"}');
  });

  it('store-seen: a session another tab renewed is known at the next look, and its place is written after the other tab read on', () => {
    const { data, storage } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    store.write('a.b');
    store.see('c1');
    const other = createTokenStore({ storage, origin, key });
    other.write('other.tab', 'c1');
    // This page is behind and has nothing new; the other one then shows what came.
    store.see('c1', false);
    other.see('c2');
    store.see('c3');
    expect(data.get(entry)).toBe('{"v":1,"token":"other.tab","seen":"c3"}');
  });

  it('store-seen: 200 characters are kept, and what is no cursor changes nothing', () => {
    const { data, storage } = memoryStorage();
    const store = createTokenStore({ storage, origin, key });
    store.write('a.b');
    store.see('s'.repeat(200));
    expect(store.seen()).toBe('s'.repeat(200));
    const kept = data.get(entry);
    for (const bad of ['', 's'.repeat(201), 'a b', '<b>', 'c1\n', 'a.b', 'é']) {
      store.see(bad);
      expect(data.get(entry), bad).toBe(kept);
    }
    store.write('a.b', '<b>');
    expect(data.get(entry)).toBe('{"v":1,"token":"a.b"}');
  });

  it('store-seen: with a storage that throws both live in memory', () => {
    const { storage } = memoryStorage(['get', 'set', 'remove']);
    const store = createTokenStore({ storage, origin, key });
    store.write('a.b');
    store.see('c1');
    expect([store.read(), store.seen()]).toEqual(['a.b', 'c1']);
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
    // The storage counts again, also for what another tab writes there.
    createTokenStore({ storage, origin, key }).write('tab.4');
    expect(store.read()).toBe('tab.4');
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
