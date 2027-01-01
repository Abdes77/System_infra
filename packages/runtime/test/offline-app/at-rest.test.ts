// At rest (T21CS12a, docs/design/part-21.md 2.3, 3.2, 5.2 case T21C 9; Q21.51, Q21.54): after a visit
// whose answers `persistQueries` wrote, a download of a working set and changes made without a
// connection, no value of a record, of `me` or of what the user typed is readable in any store of
// `erp-device`. Every raw row is searched as it is, its sealed fields included, and every text and
// byte field again decoded from base64url: a value that were only encoded would be found.
import type { RecordsQuery } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { labelsOptions, listOptions, recordOptions } from '../../src/data/queries.ts';
import {
  createRuntimeQueryClient,
  type DeviceStore,
  importDeviceKey,
  openDeviceStore,
  PERSIST_INTERVAL_MS,
  persistQueries,
  type RuntimeApi,
  seal,
  type WorkingSets,
} from '../../src/index.ts';
import {
  type OfflineApi,
  type OfflineBinding,
  startOffline,
} from '../../src/offline-app/binding.ts';
import { rawKey, rawStores } from '../device/fake-idb.ts';
import { FakeChannel, FakeLocks, fakeConnection, idle, watchCrypto } from '../tabs-fakes.ts';
import {
  download,
  ended,
  enrol,
  freshBrowser,
  meOf,
  nameOf,
  openCopy,
  type Profile,
  row,
  storedItems,
  TYPE,
  until,
  VERSIONS,
} from './support.ts';

watchCrypto();

const A: Profile = { tenantId: 'ten', userId: 'user-a' };
/** In every value below; each value has a name of its own after it. */
const MARK = 'zqMARKERqz';
const m = (what: string) => `${MARK}-${what}`;
const TAGGED = 'nationalId';
const FILTER: RecordsQuery['filter'] = {
  v: 1,
  root: { op: 'eq', left: { field: 'name' }, right: { value: m('searched') } },
};

// ---------- the search ----------

/** Every text in `value`, at any depth, names of fields included; bytes as text. */
function textsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value instanceof ArrayBuffer) return textsOf(new Uint8Array(value));
  if (ArrayBuffer.isView(value)) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return [new TextDecoder('latin1').decode(bytes)];
  }
  if (typeof value !== 'object' || value === null) return [String(value)];
  if (value instanceof CryptoKey) return [JSON.stringify([value.type, value.algorithm])];
  const entries = value instanceof Map ? [...value] : Object.entries(value);
  return entries.flatMap(([name, held]) => [...textsOf(name), ...textsOf(held)]);
}

/** `text` read as base64 or base64url from each of the four places a group can begin. */
const decoded = (text: string): string[] =>
  [0, 1, 2, 3].map((from) => Buffer.from(text.slice(from), 'base64url').toString('latin1'));

/** The stores in which `mark` can be read, plain or decoded. */
function readableIn(stores: Record<string, unknown[]>, mark = MARK): string[] {
  return Object.entries(stores)
    .filter(([, rows]) =>
      rows
        .flatMap(textsOf)
        .some((text) => text.includes(mark) || decoded(text).some((t) => t.includes(mark))),
    )
    .map(([store]) => store);
}

// ---------- the visit ----------

let client: QueryClient;
let stops: (() => unknown)[];

/** The API a visit online reads: every value it answers holds a marker. */
const rows = [
  row('r1', { name: m('list-1'), tags: [m('nested')], [TAGGED]: m('tagged') }),
  row('r2', { name: m('list-2') }),
];
const online = {
  records: {
    list: async () => ({ rows: structuredClone(rows), nextCursor: null }),
    get: async () => row('r3', { name: m('record'), [TAGGED]: m('tagged') }),
    labels: async () => ({ p1: m('label') }),
  },
} as unknown as RuntimeApi;

async function visit(store: DeviceStore): Promise<void> {
  const person = row('p1', { name: m('person') });
  const people = { ...person, typeId: 'person' };
  const peopleApi = {
    records: { ...online.records, list: async () => ({ rows: [people], nextCursor: null }) },
  } as unknown as RuntimeApi;
  const types: Record<string, { digest: string; offDevice: string[] }> = {
    [TYPE]: { digest: 'd1', offDevice: [TAGGED] },
    person: { digest: 'd2', offDevice: [] },
  };
  stops.push(
    persistQueries(client, store, {
      versions: () => VERSIONS,
      type: (typeId) => types[typeId] ?? null,
      preview: false,
      enabled: () => true,
    }),
  );
  const { tenantId } = A;
  await client.fetchQuery({ queryKey: ['me'], queryFn: async () => meOf(A, m('me')) });
  await client.fetchQuery({ queryKey: ['config'], queryFn: async () => ({ text: m('config') }) });
  const query: RecordsQuery = { typeId: TYPE, filter: FILTER };
  await client.fetchInfiniteQuery(listOptions(online, tenantId, query));
  await client.fetchInfiniteQuery(listOptions(peopleApi, tenantId, { typeId: 'person' }));
  await client.fetchQuery(recordOptions(online, tenantId, TYPE, 'r3'));
  await client.fetchQuery(labelsOptions(online, tenantId, 'person', ['p1']));
  await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
  await idle();
  await store.writeLastScreen({ path: `/p/x?q=${m('searched')}`, keys: [['me'], ['config']] });
  await store.writeIndex();
}

/** Changes made without a connection; then one of them comes back as a conflict. */
async function work(offlineKey: CryptoKey, workingSets: WorkingSets): Promise<OfflineBinding> {
  const connection = fakeConnection('offline');
  const current = row('r1', { name: m('colleague') }, 2);
  const never = () => new Promise(() => {});
  const api = {
    records: {
      create: never,
      remove: never,
      get: never,
      update: async () => {
        const data = { current, fields: ['name'] };
        throw Object.assign(new Error(m('message')), { code: 'CONFLICT', status: 409, data });
      },
    },
    me: { get: async () => meOf(A) },
  } as unknown as OfflineApi;
  const binding = await startOffline({
    api,
    client: () => client,
    connection,
    profile: A,
    offlineKey,
    workingSets,
    locks: new FakeLocks(),
    channel: new FakeChannel(`erp.offline.${nameOf(A)}`),
    onAuth: () => {},
    onRefresh: () => {},
  });
  stops.push(() => binding.stop());
  const submitTo = (binding.writes as NonNullable<OfflineBinding['writes']>).submit;
  const submit = async (change: Parameters<OfflineBinding['queue']['enqueue']>[0]) =>
    expect(await ended(submitTo(change))).toMatchObject({ kind: 'queued' });
  await submit({
    kind: 'update',
    typeId: TYPE,
    recordId: 'r1',
    base: 1,
    values: { name: m('typed-update') },
  });
  await submit({
    kind: 'create',
    typeId: TYPE,
    recordId: m('id'),
    values: { name: m('typed-create'), tags: [m('typed-nested')] },
  });
  await submit({ kind: 'remove', typeId: TYPE, recordId: 'r2', base: 1 });
  connection.set('online');
  await until(() => binding.queue.counts().attention === 1, 'the update is a conflict');
  connection.set('offline');
  await idle();
  return binding;
}

beforeEach(async () => {
  await freshBrowser();
  FakeChannel.open.clear();
  client = createRuntimeQueryClient();
  stops = [];
});

afterEach(async () => {
  for (const stop of stops) await stop();
  client.clear();
  await idle();
  vi.useRealTimers();
});

it('T21C 9: a visit, a working set and queued changes leave no value readable in any store', async () => {
  const { key, deviceKey } = await enrol(A, { label: m('device') });
  const store = await openCopy(A, deviceKey);
  await visit(store);
  const sets = await download(A, deviceKey, rows, [TAGGED], FILTER);
  const binding = await work(key, sets);

  const stores = await rawStores();
  expect(Object.keys(stores).sort()).toEqual(
    ['entries', 'offline', 'profiles', 'queue', 'rows', 'worksets'].sort(),
  );
  for (const [name, held] of Object.entries(stores)) expect(held, name).not.toEqual([]);
  expect(readableIn(stores)).toEqual([]);
  // Nor is what a value is about: the ids of records and the names of fields.
  for (const known of ['typed', 'colleague', 'nested', 'updatedAt']) {
    expect(readableIn(stores, known), known).toEqual([]);
  }

  // The values are there all the same: under their keys each store opens to them.
  const copy = JSON.stringify(await (await openDeviceStore(nameOf(A), deviceKey)).load());
  for (const what of [
    'me',
    'config',
    'searched',
    'list-1',
    'nested',
    'person',
    'record',
    'label',
  ]) {
    expect(copy, what).toContain(m(what));
  }
  const set = JSON.stringify(await sets.rows(TYPE));
  for (const what of ['list-1', 'nested', 'list-2']) expect(set, what).toContain(m(what));
  const queue = JSON.stringify(await storedItems(A, key));
  for (const what of ['typed-update', 'typed-create', 'typed-nested', 'id', 'colleague']) {
    expect(queue, what).toContain(m(what));
  }
  expect(binding.queue.items().map((i) => [i.kind, i.state])).toEqual([
    ['update', 'conflict'],
    ['create', expect.any(String)],
    ['remove', expect.any(String)],
  ]);
  // The value of a tagged field is not on the device at all, not even sealed.
  expect(copy + set).not.toContain(m('tagged'));
  expect(copy + set).not.toContain(TAGGED);
});

it('T21C 9: the search finds a value that is stored plain, encoded or as bytes', async () => {
  const text = JSON.stringify({ name: m('x') });
  const bytes = new TextEncoder().encode(text);
  const { raw } = rawKey();
  const plain = {
    a: [{ sealed: { iv: 'x', data: text } }],
    b: [{ deep: [{ data: Buffer.from(text).toString('base64url') }] }],
    c: [{ data: `x${Buffer.from(text).toString('base64')}` }],
    d: [{ data: bytes.buffer }, {}],
    e: [{ [m('name')]: 1 }],
  };
  expect(readableIn(plain)).toEqual(['a', 'b', 'c', 'd', 'e']);
  const sealed = await seal(await importDeviceKey(raw), { name: m('x') }, 'aad');
  expect(readableIn({ f: [{ sealed }] })).toEqual([]);
});
