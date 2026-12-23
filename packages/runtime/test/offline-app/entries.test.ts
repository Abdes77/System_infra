// The re-check of the device copy's entries on a device with offline use (T21CS13a,
// docs/design/part-21.md 2.2, 2.5; permissions §5.5): an `active` answer renews the window of
// everything the device keeps, so the rows of T13A's entries are asked about with the working sets',
// and none the server did not confirm is shown without a connection afterwards.
import type { RecordRow } from '@erp/records/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { labelsKey, listKey, recordKey } from '../../src/data/keys.ts';
import { bootOffline } from '../../src/device/boot-offline.ts';
import {
  createRuntimeQueryClient,
  type DeviceStore,
  loadGrant,
  type OfflineCheckAnswer,
} from '../../src/index.ts';
import {
  type OfflineApi,
  type OfflineBinding,
  startOffline,
} from '../../src/offline-app/binding.ts';
import { createReadSource } from '../../src/offline-app/source.ts';
import { rawStores } from '../device/fake-idb.ts';
import { fakeConnection, idle, watchCrypto } from '../tabs-fakes.ts';
import {
  DAY,
  download,
  ended,
  enrol,
  freshBrowser,
  MINUTE,
  meOf,
  NOW,
  nameOf,
  openCopy,
  type Profile,
  row,
  TYPE,
  VERSIONS,
} from './support.ts';

watchCrypto();

const A: Profile = { tenantId: 'ten', userId: 'user-a' };
const NAME = nameOf(A);
const LIST = listKey(A.tenantId, { typeId: TYPE });
const RECORD = recordKey(A.tenantId, TYPE, 'r2');
const LABELS = labelsKey(A.tenantId, TYPE, ['r1', 'r2']);
const item = (id: string, v = 1) => ({ t: TYPE, i: id, v });

type CheckInput = Parameters<NonNullable<OfflineApi['offline']>['check']>[0];

/** What the server has now; a record that is not here is gone, or another user's. */
let rows: Map<string, RecordRow>;
let type: { typeId: string; digest: string; offDevice: string[] } | null;
let checks: CheckInput['items'][];
let session: Profile;
/** Runs while the answer about the copy's rows is on its way. */
let onCheck: () => unknown;
let store: DeviceStore;
let deviceKey: CryptoKey;
let opened: OfflineBinding[];

async function check({ items }: CheckInput): Promise<OfflineCheckAnswer> {
  checks.push(items);
  await onCheck();
  const answer: OfflineCheckAnswer = {
    grant: {
      state: 'active',
      reason: null,
      until: new Date(Date.now() + 3 * DAY).toISOString(),
      maxDays: 3,
    },
    ...VERSIONS,
    types: type ? [type] : [],
    same: [],
    changed: [],
    checkedAt: new Date().toISOString(),
  };
  for (const { typeId, id, version } of type ? items : []) {
    const now = rows.get(id);
    if (now?.version === version) answer.same.push({ typeId, ids: [id] });
    else if (now) answer.changed.push(structuredClone(now));
  }
  return answer;
}

/** The binding of an open page; the connection goes once it did its first re-check. */
async function openPage(): Promise<OfflineBinding> {
  const binding = await startOffline({
    api: {
      records: {},
      me: { get: async () => ({ tenant: { id: session.tenantId }, user: { id: session.userId } }) },
      offline: { check },
    } as unknown as OfflineApi,
    client: () => undefined,
    connection: fakeConnection('online'),
    profile: A,
    offlineKey: (await loadGrant(NAME))?.key as CryptoKey,
    onAuth: () => {},
    onRefresh: () => {},
  });
  opened.push(binding);
  await idle();
  return binding;
}

const windowEnd = async () => Date.parse((await loadGrant(NAME))?.stamp.until ?? '');

/** The rows an answer of the device shows, as `id version name`. */
const shown = (value: unknown): string[] => {
  const list = (value as { pages?: { rows: RecordRow[] }[] })?.pages?.[0]?.rows;
  return (list ?? [value as RecordRow]).map((r) => `${r.id} ${r.version} ${r.values.name}`);
};

beforeEach(async () => {
  await freshBrowser();
  rows = new Map(['r1', 'r2'].map((id) => [id, row(id, { name: id })]));
  type = { typeId: TYPE, digest: 'd1', offDevice: [] };
  checks = [];
  session = A;
  onCheck = () => undefined;
  opened = [];
  ({ deviceKey } = await enrol(A));
  store = await openCopy(A, deviceKey);
  const plain = { ...VERSIONS, items: [], digest: null };
  const typed = { ...VERSIONS, digest: 'd1' };
  const [r1, r2] = [...rows.values()] as [RecordRow, RecordRow];
  await store.put(['me'], 'me', null, meOf(A), plain);
  const page = { pages: [{ rows: [r1, r2], nextCursor: null }], pageParams: [null] };
  await store.put(LIST, 'list', TYPE, page, { ...typed, items: [item('r1'), item('r2')] });
  await store.put(RECORD, 'record', TYPE, r2, { ...typed, items: [item('r2')] });
  const labels = { r1: 'one', r2: 'two' };
  await store.put(LABELS, 'labels', TYPE, labels, { ...typed, items: [item('r1'), item('r2')] });
  await store.writeLastScreen({ path: '/', keys: [['me'], [...LIST]] });
  await store.writeIndex();
});

afterEach(async () => {
  for (const binding of opened) await binding.stop();
  await idle();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('a record the user no longer reads is not shown after a re-check, by an open page or a new start', async () => {
  const { source, recheckAll } = await openPage();
  expect(checks.at(-1)).toEqual([
    { typeId: TYPE, id: 'r1', version: 1 },
    { typeId: TYPE, id: 'r2', version: 1 },
  ]);
  expect(shown(await source.stored(LIST))).toEqual(['r1 1 r1', 'r2 1 r2']);

  // Given to a colleague: no answer names it any more.
  rows.delete('r2');
  vi.setSystemTime(NOW + DAY);
  await ended(recheckAll());
  expect(await windowEnd()).toBeGreaterThanOrEqual(NOW + 4 * DAY);
  expect(shown(await source.stored(LIST))).toEqual(['r1 1 r1']);
  expect(await source.stored(RECORD)).toBeUndefined();
  expect(await source.stored(LABELS)).toEqual({ r1: 'one' });

  const boot = await bootOffline(Date.now());
  const client = createRuntimeQueryClient();
  boot?.hydrate(client);
  expect(shown(client.getQueryData(LIST))).toEqual(['r1 1 r1']);
  client.clear();
});

it('a changed record is shown as the server has it, without the values of an off-device field', async () => {
  const { source, recheckAll } = await openPage();
  type = { typeId: TYPE, digest: 'd1', offDevice: ['secret'] };
  rows.set('r2', row('r2', { name: 'new', secret: 'x' }, 2));
  await ended(recheckAll());
  expect(shown(await source.stored(LIST))).toEqual(['r1 1 r1', 'r2 2 new']);
  expect(JSON.stringify(await source.stored(RECORD))).not.toContain('secret');
  expect(shown(await source.stored(RECORD))).toEqual(['r2 2 new']);
  // A label may be made of the field.
  expect(await source.stored(LABELS)).toBeUndefined();
  // Asked next with the version it has now.
  await ended(recheckAll());
  expect(checks.at(-1)).toContainEqual({ typeId: TYPE, id: 'r2', version: 2 });
});

it.each([
  ['is not readable any more', null],
  ['has other fields', { typeId: TYPE, digest: 'd2', offDevice: [] }],
])('the entries of a type that %s go', async (_name, now) => {
  const { source, recheckAll } = await openPage();
  type = now;
  await ended(recheckAll());
  for (const key of [LIST, RECORD, LABELS]) expect(await source.stored(key)).toBeUndefined();
  expect(await store.read(['me'])).not.toBeNull();
});

it('an entry that is as the server has it is not written again', async () => {
  const { recheckAll } = await openPage();
  const put = vi.spyOn(IDBObjectStore.prototype, 'put');
  await ended(recheckAll());
  expect(put.mock.contexts.map((s) => (s as IDBObjectStore).name)).not.toContain('entries');
});

it('an answer the page stored while the check was on its way is left alone', async () => {
  const { source, recheckAll } = await openPage();
  rows.set('r2', row('r2', { name: 'new' }, 2));
  onCheck = async () => {
    // The first question has no items: the entries are read after it.
    if (checks.at(-1)?.length === 0) return;
    onCheck = () => undefined;
    vi.setSystemTime(Date.now() + MINUTE);
    const versions = { ...VERSIONS, digest: 'd1', items: [item('r2', 3)] };
    await store.put(RECORD, 'record', TYPE, row('r2', { name: 'newest' }, 3), versions);
  };
  await ended(recheckAll());
  expect(shown(await source.stored(RECORD))).toEqual(['r2 3 newest']);
});

it('the older of two rows two tabs stored at once goes with the newer', async () => {
  const { source, recheckAll } = await openPage();
  const key = recordKey(A.tenantId, TYPE, 'r9');
  const r9 = row('r9', { name: 'r9' });
  const other = await openCopy(A, deviceKey);
  const versions = { ...VERSIONS, digest: 'd1', items: [item('r9')] };
  // Each has read what is stored before the other wrote: two rows of one key.
  await Promise.all([store, other].map((tab) => tab.put(key, 'record', TYPE, r9, versions)));
  const count = async () => (await rawStores()).entries?.length;
  expect(await count()).toBe(6);
  await ended(recheckAll());
  expect(await source.stored(key)).toBeUndefined();
  expect(await count()).toBe(4);
});

it('a read under way when offline use ends answers nothing', async () => {
  const rowsOf = vi.fn(async () => [row('r1', { name: 'r1' })]);
  const device = await createReadSource({
    profile: A,
    now: Date.now,
    recordTypes: () => [],
    workingSets: { rows: rowsOf },
    onChange: () => {},
  });
  expect(shown(await device.source.stored(LIST))).toHaveLength(2);
  expect(await device.source.workingSet(TYPE)).toHaveLength(1);
  const reads = [device.source.stored(LIST), device.source.workingSet(TYPE)];
  device.shut(true);
  expect(await Promise.all(reads)).toEqual([undefined, null]);
  device.stop();
});

it('somebody else’s session changes no entry and renews nothing', async () => {
  const { source, recheckAll } = await openPage();
  const { until } = (await loadGrant(NAME))?.stamp ?? {};
  session = { tenantId: 'ten', userId: 'user-b' };
  rows.clear();
  vi.setSystemTime(NOW + DAY);
  await expect(ended(recheckAll())).rejects.toMatchObject({ code: 'OFFLINE' });
  expect(shown(await source.stored(LIST))).toEqual(['r1 1 r1', 'r2 1 r2']);
  expect((await loadGrant(NAME))?.stamp.until).toBe(until);
});

it('a write that fails renews nothing: the next re-check asks again', async () => {
  const { recheckAll } = await openPage();
  const before = (await loadGrant(NAME))?.stamp;
  rows.delete('r2');
  vi.setSystemTime(NOW + DAY);
  const real = IDBObjectStore.prototype.delete;
  const refused = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (
    this: IDBObjectStore,
    ...args: Parameters<typeof real>
  ) {
    if (this.name === 'entries') throw new DOMException('no', 'UnknownError');
    return real.apply(this, args);
  });
  await expect(ended(recheckAll())).rejects.toThrow('no');
  expect((await loadGrant(NAME))?.stamp.until).toBe(before?.until);
  refused.mockRestore();
  await ended(recheckAll());
  expect(await windowEnd()).toBeGreaterThanOrEqual(NOW + 4 * DAY);
  expect(await store.read(RECORD)).toBeNull();
});

it('beside a working set each keeps its own rows', async () => {
  const sets = await download(A, deviceKey, [row('r1', { name: 'r1' })]);
  const binding = await startOffline({
    api: {
      records: {},
      me: { get: async () => ({ tenant: { id: A.tenantId }, user: { id: A.userId } }) },
      offline: { check },
    } as unknown as OfflineApi,
    client: () => undefined,
    connection: fakeConnection('online'),
    profile: A,
    offlineKey: (await loadGrant(NAME))?.key as CryptoKey,
    workingSets: sets,
    onAuth: () => {},
    onRefresh: () => {},
  });
  opened.push(binding);
  rows.set('r2', row('r2', { name: 'new' }, 2));
  await ended(binding.recheckAll());
  // `r2` is in a list of the copy only: the check of the copy does not bring it into the set.
  expect((await sets.rows(TYPE))?.map((r) => r.id)).toEqual(['r1']);
  expect(shown(await binding.source.stored(LIST))).toEqual(['r1 1 r1', 'r2 2 new']);
});
