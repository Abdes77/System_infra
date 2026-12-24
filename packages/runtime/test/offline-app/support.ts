// What the offline cases of design 5.2 share (T21CS12a): an enrolled device on an in-memory
// IndexedDB with its device copy, working set and queue, the page's connection as a test turns it,
// and waits that end when a thing happened, not after a time. The profile and the ids are made up.
import type { RecordRow } from '@erp/records/model';
import { vi } from 'vitest';
import {
  createOfflineQueue,
  createWorkingSets,
  DEVICE_DB,
  enrollDevice,
  idbQueueStorage,
  importDeviceKey,
  openDeviceStore,
  type QueueChange,
  type WorkingSets,
} from '../../src/index.ts';
import { rawKey } from '../device/fake-idb.ts';
import { cryptoTurn } from '../tabs-fakes.ts';

export const TYPE = 'deal';
export const NOW = Date.UTC(2026, 11, 22, 9, 0, 0);
export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
export const VERSIONS = { permissionsVersion: 1, configVersion: 1 };

export interface Profile {
  tenantId: string;
  userId: string;
}
export const nameOf = ({ tenantId, userId }: Profile) => `${tenantId}:${userId}`;

export const meOf = ({ tenantId, userId }: Profile, name = 'Somebody') => ({
  user: { id: userId, email: 'a@example.test', name },
  tenant: { id: tenantId, name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {},
  features: ['core', 'device.copy', 'offline.use'],
  ...VERSIONS,
  billingAlert: null,
  locked: false,
  support: null,
});

export const row = (id: string, values: RecordRow['values'], version = 1): RecordRow => ({
  id,
  typeId: TYPE,
  ownerId: 'colleague',
  createdAt: new Date(NOW - DAY).toISOString(),
  createdBy: 'colleague',
  updatedAt: new Date(NOW - DAY).toISOString(),
  updatedBy: 'colleague',
  version,
  values,
});

/** An empty browser, its clock at `NOW`; timers are fake except those IndexedDB runs on. */
export async function freshBrowser(): Promise<void> {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DEVICE_DB);
    request.onsuccess = resolve;
    request.onerror = reject;
  });
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    now: NOW,
  });
}

/** Lets everything but the clock go on until `check` holds; with `tick` the clock goes on too. */
export async function until(
  check: () => boolean | Promise<boolean>,
  what: string,
  tick = 1,
): Promise<void> {
  for (let i = 0; i < 3_000; i += 1) {
    if (await check()) return;
    await cryptoTurn();
    if (tick > 0) await vi.advanceTimersByTimeAsync(tick);
  }
  throw new Error(`never: ${what}`);
}

/** What `promise` came to, while everything goes on, the clock too: locks and messages take a tick. */
export async function ended<T>(promise: Promise<T>): Promise<T> {
  let over = false;
  const mark = () => {
    over = true;
  };
  promise.then(mark, mark);
  await until(() => over, 'the promise settled');
  return promise;
}

/** Enrols `who` on this device, as the device page will; the window ends `days` days from now. */
export async function enrol(who: Profile, { label = 'Phone', days = 3 } = {}) {
  const { raw } = rawKey();
  const until = new Date(Date.now() + days * DAY).toISOString();
  const enroll = async () => ({ deviceId: `device-${who.userId}`, until, maxDays: days });
  const grant = await enrollDevice({ offline: { enroll } }, label, meOf(who), raw);
  return { key: grant.key, deviceKey: await importDeviceKey(raw) };
}

/** The profile's row of T13A's copy, and its store. */
export async function openCopy(who: Profile, deviceKey: CryptoKey) {
  const store = await openDeviceStore(nameOf(who), deviceKey);
  await store.setProfile({ storeId: 'AAAAAAAAAAAAAAAAAAAAAA', branding: null });
  return store;
}

/** The working set of `TYPE` as a download stores it: `rows` are what `records.list` answers. */
export async function download(
  who: Profile,
  deviceKey: CryptoKey,
  rows: RecordRow[],
  offDevice: string[] = [],
  filter: unknown = null,
): Promise<WorkingSets> {
  const list = async () => ({ rows: structuredClone(rows), nextCursor: null });
  const sets = createWorkingSets({
    api: { records: { list: list as never } },
    profile: nameOf(who),
    deviceKey,
    now: Date.now,
  });
  const policy = {
    eligible: true,
    workingSets: [{ typeId: TYPE, filter: filter as never, maxRows: 100 }],
  };
  const done = await sets.syncAll(policy, [{ typeId: TYPE, digest: 'd1', offDevice }]);
  if (done.downloaded.length !== 1) throw new Error('the working set was not downloaded');
  return sets;
}

/** The stored queue of `who`, opened with the offline key. */
export const storedItems = (who: Profile, key: CryptoKey) =>
  idbQueueStorage({ profile: nameOf(who), key }).load();

/** Puts changes into the stored queue of `who` while no page is open. */
export async function queueUp(who: Profile, key: CryptoKey, ...changes: QueueChange[]) {
  const queue = await createOfflineQueue({
    storage: idbQueueStorage({ profile: nameOf(who), key }),
    profile: who,
    newId: () => crypto.randomUUID(),
    now: Date.now,
  });
  for (const change of changes) await queue.enqueue(change);
  return queue.items();
}
