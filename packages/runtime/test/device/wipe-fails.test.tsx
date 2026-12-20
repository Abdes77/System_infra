// Every wipe trigger of design 2.9 empties the copy also when IndexedDB throws (T13AS11): the
// write transaction of a wipe or drop is refused (`InvalidStateError`, as on a connection the
// browser closed) or one of its requests fails, and the store deletes the whole database instead.
// Over an in-memory IndexedDB (fake-indexeddb); real timers.
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME_KEY, recordKey } from '../../src/data/keys.ts';
import {
  bootDevice,
  bootWithoutCopy,
  type DeviceBoot,
  type DeviceMe,
  type DeviceOpenAnswer,
  type DeviceProfileRow,
  importDeviceKey,
  listDeviceProfiles,
  openDeviceStore,
  wipeAllDeviceCopies,
} from '../../src/index.ts';
import { meOf, row } from '../data/helpers.tsx';
import { putRaw, rawKey, rawRows } from './fake-idb.ts';

const TENANT = 't1';
const PROFILE = 't1:u1';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const TASK = 'task';
const DIGEST = 'digest-task-0001';
const V1 = { permissionsVersion: 1, configVersion: 1 };
const ME: DeviceMe = {
  ...meOf(),
  grants: {
    customize: false,
    manageMembers: false,
    'config.edit.pages': false,
    'config.edit.data': false,
    'config.edit.workflows': false,
    'config.edit.roles': false,
    'config.publish': false,
  },
  features: ['core', 'device.copy'],
};
const meWith = (over: Partial<DeviceMe>): DeviceMe => ({ ...ME, ...over });

function answer(raw: string | null, over: Partial<DeviceOpenAnswer> = {}): DeviceOpenAnswer {
  return {
    mode: 'device',
    storeId: STORE_ID,
    key: raw,
    fresh: false,
    me: ME,
    types: [{ typeId: TASK, digest: DIGEST, offDevice: [] }],
    same: [],
    changed: [],
    checkedAt: '2026-12-08T00:00:00.000Z',
    ...over,
  } as DeviceOpenAnswer;
}

/** Stores the profile `name` with two record entries and an index, as a past visit did. */
async function seed(name = PROFILE): Promise<string> {
  const { raw } = rawKey();
  const store = await openDeviceStore(name, await importDeviceKey(raw));
  await store.setProfile({ storeId: STORE_ID, branding: null });
  for (const id of ['a', 'b']) {
    const r = { ...row(id, { title: `Marker ${id}` }), typeId: TASK };
    const wrote = await store.put(recordKey(TENANT, TASK, id), 'record', TASK, r, {
      ...V1,
      items: [{ t: TASK, i: id, v: r.version }],
      digest: DIGEST,
    });
    expect(wrote).toBe(true);
  }
  await store.writeIndex();
  return raw;
}

/** How IndexedDB fails from now on, until `restore`. */
type Failure = 'transaction' | 'request';

/**
 * From now on IndexedDB refuses every write transaction (`transaction`), or fails every delete
 * and clear request inside one (`request`); reads keep working, so a start reaches its trigger.
 */
function failWrites(how: Failure): () => void {
  if (how === 'transaction') {
    const real = IDBDatabase.prototype.transaction;
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...args: Parameters<typeof real>
    ) {
      if (args[1] === 'readwrite') {
        throw new DOMException('The connection is closing.', 'InvalidStateError');
      }
      return real.apply(this, args);
    });
    return () => spy.mockRestore();
  }
  const refuse = () => {
    throw new DOMException('The quota was exceeded.', 'QuotaExceededError');
  };
  const spies = [
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(refuse),
    vi.spyOn(IDBObjectStore.prototype, 'clear').mockImplementation(refuse),
    vi.spyOn(IDBCursor.prototype, 'delete').mockImplementation(refuse),
  ];
  return () => {
    for (const spy of spies) spy.mockRestore();
  };
}

/** The copy holds nothing: no profile row and no entry (read once IndexedDB works again). */
async function expectEmpty(): Promise<void> {
  expect(await listDeviceProfiles()).toEqual([]);
  expect(await rawRows()).toEqual({ profiles: [], entries: [] });
}

/** A running boot of `t1:u1` over a seeded profile. */
async function running(): Promise<DeviceBoot> {
  const raw = await seed();
  const boot = await bootDevice({ open: async () => answer(raw) });
  if (!boot) throw new Error('no boot');
  expect((await rawRows()).entries).toHaveLength(2);
  return boot;
}

beforeEach(async () => {
  await wipeAllDeviceCopies();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await wipeAllDeviceCopies();
});

for (const how of ['transaction', 'request'] as const) {
  describe(`every wipe trigger empties the copy when IndexedDB fails the ${how}`, () => {
    it('sign-out, a refused session and mode memory (wipeAllDeviceCopies): every profile', async () => {
      await seed(PROFILE);
      await seed('t2:u2');
      expect((await rawRows()).profiles).toHaveLength(2);
      const restore = failWrites(how);
      await wipeAllDeviceCopies();
      restore();
      await expectEmpty();
    });

    it('a refusal of device.open at the start', async () => {
      await seed();
      const restore = failWrites(how);
      const refusal = Object.assign(new Error('UNAUTHENTICATED'), {
        code: 'UNAUTHENTICATED',
        status: 401,
      });
      const boot = await bootDevice({
        open: async () => {
          throw refusal;
        },
      });
      restore();
      expect(boot).toBeNull();
      await expectEmpty();
    });

    it('fresh: true at the start', async () => {
      const raw = await seed();
      const restore = failWrites(how);
      const boot = await bootDevice({ open: async () => answer(raw, { fresh: true }) });
      restore();
      // The profile could not be made again on the failing database: today's start.
      expect(boot).toBeNull();
      await expectEmpty();
    });

    it('mode memory at the start and in the background start', async () => {
      await seed();
      let restore = failWrites(how);
      const memory = answer(null, { mode: 'memory', storeId: null, fresh: true });
      expect(await bootDevice({ open: async () => memory })).toBeNull();
      restore();
      await expectEmpty();

      await seed();
      restore = failWrites(how);
      expect(await bootWithoutCopy(memory)).toBeNull();
      restore();
      await expectEmpty();
    });

    // Review of T13AS11: the start without a copy to show (a time-out or a failed `device.open`
    // left the profile) finds entries of another session; they go here too.
    it('a profile of another session at the background start', async () => {
      await seed();
      const restore = failWrites(how);
      const fresh = answer(rawKey().raw, { fresh: true, storeId: 'BBBBBBBBBBBBBBBBBBBBBB' });
      expect(await bootWithoutCopy(fresh)).toBeNull();
      restore();
      await expectEmpty();
    });

    it('another user at the start', async () => {
      const raw = await seed();
      const restore = failWrites(how);
      const other = meWith({ user: { ...ME.user, id: 'u2' } });
      expect(await bootDevice({ open: async () => answer(raw, { me: other }) })).toBeNull();
      restore();
      await expectEmpty();
    });

    it('another format at the start', async () => {
      await seed();
      const [stored] = (await rawRows()).profiles as DeviceProfileRow[];
      await putRaw('profiles', [{ ...stored, format: 99 }]);
      const restore = failWrites(how);
      let asked = 0;
      const boot = await bootDevice({
        open: async () => {
          asked += 1;
          return answer(null);
        },
      });
      restore();
      expect([boot, asked]).toEqual([null, 0]);
      await expectEmpty();
    });

    it('new versions at the start: the old entries go, here with everything', async () => {
      const raw = await seed();
      const restore = failWrites(how);
      const boot = await bootDevice({
        open: async () => answer(raw, { me: meWith({ permissionsVersion: 2 }) }),
      });
      restore();
      expect(boot).toBeNull();
      await expectEmpty();
    });

    it('while the app runs: a me without device.copy, of another user, or under new versions', async () => {
      for (const next of [
        meWith({ features: ['core'] }),
        meWith({ support: { staffId: 's1', expiresAt: '2026-12-09T00:00:00.000Z' } }),
        meWith({ user: { ...ME.user, id: 'u2' } }),
        meWith({ configVersion: 2 }),
      ]) {
        const boot = await running();
        const client = new QueryClient();
        client.setQueryData(ME_KEY, ME);
        const stop = boot.attach(client);
        const restore = failWrites(how);
        await boot.follow(next);
        restore();
        stop();
        await expectEmpty();
      }
    });

    it('the wipe of a running boot (sign-out, a refused session, memory at a re-check)', async () => {
      const boot = await running();
      const restore = failWrites(how);
      await boot.wipe();
      restore();
      expect(boot.wiped).toBe(true);
      await expectEmpty();
    });
  });
}
