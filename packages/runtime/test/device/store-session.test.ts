// A device copy belongs to one session (T21CS09e, docs/design/part-13.md 2.2, 2.9; part 21, 2.15).
// The same user signs in again in another tab: the profile keeps its name and gets another store id
// and key. A page of the session before, still open, goes on writing with its own key; it must not
// damage the newer copy, or that copy would not open at the next start without a connection.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bootOffline,
  type DeviceStore,
  enrollDevice,
  forgetGrant,
  importDeviceKey,
  openDeviceStore,
  wipeAllDeviceCopies,
  wrapDeviceKey,
} from '../../src/index.ts';
import { rawKey, rawRows } from './fake-idb.ts';

const PROFILE = 't1:u1';
const V = { permissionsVersion: 1, configVersion: 1 };
const versions = { ...V, items: [], digest: null };
const ME = {
  user: { id: 'u1' },
  tenant: { id: 't1' },
  features: ['device.copy'],
  support: null,
  ...V,
};

/** The page of a session: its key, and its copy of `me` and of one more entry. */
async function visit(storeId: string): Promise<{ raw: string; store: DeviceStore }> {
  const { raw } = rawKey();
  const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
  await store.setProfile({ storeId, branding: null });
  await store.put(['me'], 'me', null, ME, versions);
  await store.put(['config'], 'config', null, storeId, versions);
  await store.writeLastScreen({ path: '/', keys: [['me'], ['config']] });
  await store.writeIndex();
  return { raw, store };
}

beforeEach(async () => {
  await wipeAllDeviceCopies();
  await forgetGrant(PROFILE);
});
afterEach(() => vi.restoreAllMocks());

describe('the page of an earlier session', () => {
  it('writes and deletes nothing of the copy of a later one, which still starts offline', async () => {
    const old = await visit('session-1');
    const answer = {
      deviceId: 'd1',
      until: new Date(Date.now() + 86_400_000).toISOString(),
      maxDays: 3,
    };
    await enrollDevice({ offline: { enroll: async () => answer } }, 'Phone', ME, old.raw);
    const later = await visit('session-2');
    await wrapDeviceKey(PROFILE, later.raw);
    const before = await rawRows();

    // What a page that is open does by itself: writing answers, the last screen and the index.
    expect(await old.store.put(['config'], 'config', null, 'old', versions)).toBe(false);
    expect(await old.store.put(['other'], 'config', null, 'old', versions)).toBe(false);
    await old.store.touch([['me']]);
    await old.store.writeLastScreen({ path: '/old', keys: [['me']] });
    expect(await old.store.writeIndex()).toEqual([]);
    await old.store.evict(0);
    await old.store.drop([['me']]);
    await old.store.dropVersions({ permissionsVersion: 2, configVersion: 2 });
    await old.store.setBranding({ name: 'Old', logoUrl: null, colors: {} });
    // It cannot open them, and leaves them.
    expect(await old.store.load()).toEqual([]);
    expect(await old.store.load('lastScreen')).toEqual([]);
    expect(await old.store.read(['me'])).toBeNull();

    expect(await rawRows()).toEqual(before);
    expect(await bootOffline(Date.now())).toMatchObject({ offline: true, config: 'session-2' });
    // A wipe is a wipe whoever asks (design 2.9): the safe side.
    await old.store.wipe();
    expect((await rawRows()).entries).toEqual([]);
  });

  it('writes again once it took the profile over', async () => {
    const old = await visit('session-1');
    await visit('session-2');
    await old.store.setProfile({ storeId: 'session-1', branding: null });
    expect(await old.store.put(['config'], 'config', null, 'mine', versions)).toBe(true);
    expect((await old.store.load()).map((entry) => entry.value)).toEqual(['mine']);
  });
});

describe('a key nobody confirmed (keepUnopened)', () => {
  it('leaves what it does not open where it is', async () => {
    const { raw } = await visit('session-1');
    const before = await rawRows();
    const wrong = await openDeviceStore(PROFILE, await importDeviceKey(rawKey().raw), {
      keepUnopened: true,
    });
    expect(await wrong.read(['me'])).toBeNull();
    expect(await wrong.load('lastScreen')).toEqual([]);
    expect(await rawRows()).toEqual(before);
    const right = await openDeviceStore(PROFILE, await importDeviceKey(raw), {
      keepUnopened: true,
    });
    expect((await right.read(['me']))?.value).toEqual(ME);
  });
});
