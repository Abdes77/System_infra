// Starting from the device copy (T13AS06, docs/design/part-13.md 2.5, 2.9 to 2.12, 4.1; Q13.9,
// Q13.10, Q13.12): `bootDevice`, `hydrate`, `attach` and `RuntimeDataProvider`'s `device`, over a
// store on an in-memory IndexedDB (fake-indexeddb). Timers are fake except `setImmediate`, which
// fake-indexeddb schedules with.
import type { TenantContract } from '@erp/api-contract';
import type { RecordRow } from '@erp/records/model';
import type { ContractRouterClient } from '@orpc/contract';
import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { labelsKey, listKey, ME_KEY, recordKey } from '../../src/data/keys.ts';
import {
  BOOT_DEADLINE_MS,
  BOOT_HYDRATE_MS,
  BOOT_OPEN_TIMEOUT_MS,
  type BootDeviceOptions,
  bootDevice,
  bootWithoutCopy,
  createRuntimeQueryClient,
  DEVICE_INDEX_AAD,
  type DeviceBoot,
  type DeviceMe,
  type DeviceOpenAnswer,
  type DeviceProfileRow,
  type DeviceStore,
  type EntryKind,
  type IndexItem,
  importDeviceKey,
  LAST_SCREEN_SETTLE_MS,
  openDeviceStore,
  PERSIST_INTERVAL_MS,
  POLL_MS,
  RuntimeDataProvider,
  unseal,
  wipeAllDeviceCopies,
} from '../../src/index.ts';
import { deferred, FakeApiError, fakeApi, meOf, Probe, row, titles } from '../data/helpers.tsx';
import { putRaw, rawKey, rawRows } from './fake-idb.ts';

const TENANT = 't1';
const PROFILE = 't1:u1';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const NEW_STORE_ID = 'BBBBBBBBBBBBBBBBBBBBBB';
const TASK = 'task';
const NOTE = 'note';
const GONE = 'gone';
const DIGEST = 'digest-task-0001';
const BRANDING = { name: 'Acme', logoUrl: null, colors: { primary: '#123456' } };
const V = { permissionsVersion: 1, configVersion: 1 };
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
const CONFIG_KEY = ['config'];
const CONFIG = { pages: ['home'], marker: 'stored-config' };

const typed = (typeId: string, r: RecordRow): RecordRow => ({ ...r, typeId });
const itemsOf = (rows: RecordRow[]): IndexItem[] =>
  rows.map((r) => ({ t: r.typeId, i: r.id, v: r.version }));
const listValue = (rows: RecordRow[]) => ({
  pages: [{ rows, nextCursor: null }],
  pageParams: [null],
});

interface SeedEntry {
  key: QueryKey;
  kind: EntryKind;
  typeId: string | null;
  value: unknown;
  items?: IndexItem[];
  digest?: string | null;
}

interface Seeded {
  raw: string;
  store: DeviceStore;
  index: IndexItem[];
}

/** Stores `entries` (all under `V`), the last screen `screen` and the index, as a past visit did. */
async function seed(entries: SeedEntry[], screen: QueryKey[] = []): Promise<Seeded> {
  const { raw } = rawKey();
  const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
  await store.setProfile({ storeId: STORE_ID, branding: BRANDING });
  for (const e of entries) {
    const digest = e.digest === undefined ? (e.typeId === null ? null : DIGEST) : e.digest;
    const wrote = await store.put(e.key, e.kind, e.typeId, e.value, {
      ...V,
      items: e.items ?? [],
      digest,
    });
    expect(wrote).toBe(true);
  }
  await store.writeLastScreen({ path: '/p/home', keys: screen.map((k) => [...k]) });
  const index = await store.writeIndex();
  // The next start comes a minute after the last stored time (the store's stamps run ahead of a
  // fake clock that stands still).
  const stamps = (await store.load()).flatMap((e) => [
    Date.parse(e.storedAt),
    Date.parse(e.usedAt),
  ]);
  vi.setSystemTime(Math.max(Date.now(), ...stamps) + 60_000);
  return { raw, store, index };
}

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

/** Real `setImmediate` turns until `cond` holds (bounded by real time). */
async function until(cond: () => boolean, ms = 10_000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond() && performance.now() < end) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** Retries `check` (an async read) until it holds or real time runs out. */
async function eventually(check: () => Promise<boolean>, ms = 10_000): Promise<void> {
  const end = performance.now() + ms;
  while (!(await check()) && performance.now() < end) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

/** Follows a promise so a test can ask whether it settled. */
function follow<T>(promise: Promise<T>) {
  const state: { done: boolean; value: T | undefined } = { done: false, value: undefined };
  void promise.then((value) => {
    state.done = true;
    state.value = value;
  });
  return state;
}

/** A few real `setImmediate` turns, for IndexedDB work already under way. */
async function turns(n = 20): Promise<void> {
  for (let k = 0; k < n; k++) await new Promise<void>((resolve) => setImmediate(resolve));
}

let idleQueue: (() => void)[];
let mounted: { root: Root; host: HTMLElement } | null;

beforeEach(async () => {
  await wipeAllDeviceCopies();
  idleQueue = [];
  mounted = null;
  vi.stubGlobal('requestIdleCallback', (run: () => void) => {
    idleQueue.push(run);
    return idleQueue.length;
  });
  vi.stubGlobal('cancelIdleCallback', () => undefined);
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});

afterEach(async () => {
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await turns();
});

describe('bootDevice takes api.device.open', () => {
  it('accepts the contract client of device.open', () => {
    type Takes =
      ContractRouterClient<TenantContract>['device']['open'] extends BootDeviceOptions['open']
        ? true
        : false;
    const takes: Takes = true;
    expect(takes).toBe(true);
  });
});

describe('the start', () => {
  const simple = (): SeedEntry[] => {
    const a = row('a', { title: 'A' });
    return [
      {
        key: listKey(TENANT, { typeId: TASK }),
        kind: 'list',
        typeId: TASK,
        value: listValue([a]),
        items: itemsOf([a]),
      },
    ];
  };

  it('gives null without asking the server when there is no profile', async () => {
    const open = vi.fn();
    expect(await bootDevice({ open })).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the most recently used profile and drops the others', async () => {
    await putRaw('profiles', [
      {
        profile: 't1:u9',
        storeId: NEW_STORE_ID,
        format: 1,
        createdAt: '2000-01-01T00:00:00.000Z',
        usedAt: '2000-01-01T00:00:00.000Z',
        bytes: 0,
        index: null,
        lastScreen: null,
        branding: null,
      } satisfies DeviceProfileRow,
    ]);
    const { raw } = await seed(simple());
    const open = vi.fn(async () => answer(raw));
    const boot = await bootDevice({ open });
    expect(boot).not.toBeNull();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ storeId: STORE_ID }));
    const { profiles } = await rawRows();
    expect((profiles as DeviceProfileRow[]).map((p) => p.profile)).toEqual([PROFILE]);
  });

  it('wipes a profile of another format and gives null without asking the server', async () => {
    await seed(simple());
    const [profile] = (await rawRows()).profiles as DeviceProfileRow[];
    await putRaw('profiles', [{ ...profile, format: 99 }]);
    const open = vi.fn();
    expect(await bootDevice({ open })).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('unseals and sets nothing before device.open answered', async () => {
    const { raw } = await seed(simple(), [listKey(TENANT, { typeId: TASK })]);
    const decrypt = vi.spyOn(crypto.subtle, 'decrypt');
    const pending = deferred<DeviceOpenAnswer>();
    const open = vi.fn((_input: Parameters<BootDeviceOptions['open']>[0]) => pending.promise);
    const booting = follow(bootDevice({ open }));
    await until(() => open.mock.calls.length > 0);
    await turns();
    expect(booting.done).toBe(false);
    expect(decrypt).not.toHaveBeenCalled();
    // The index goes to the server sealed, as it is stored.
    const sent = open.mock.calls[0]?.[0];
    expect(sent?.storeId).toBe(STORE_ID);
    expect(sent?.index?.data).not.toContain('task');

    pending.resolve(answer(raw, { same: [{ typeId: TASK, ids: ['a'] }] }));
    await until(() => booting.done);
    const boot = booting.value as DeviceBoot;
    expect(boot).not.toBeNull();
    const client = new QueryClient();
    boot.hydrate(client);
    expect(client.getQueryData(listKey(TENANT, { typeId: TASK }))).toBeDefined();
  });

  it('gives null at the time-out of an open that never settles, and keeps the profile', async () => {
    await seed(simple());
    const open = vi.fn(() => new Promise<DeviceOpenAnswer>(() => undefined));
    const start = Date.now();
    const booting = follow(bootDevice({ open }));
    await until(() => open.mock.calls.length > 0);
    await vi.advanceTimersByTimeAsync(BOOT_OPEN_TIMEOUT_MS);
    await until(() => booting.done);
    expect(booting.done).toBe(true);
    expect(booting.value).toBeNull();
    expect(Date.now() - start).toBeLessThanOrEqual(BOOT_DEADLINE_MS);
    const { profiles, entries } = await rawRows();
    expect(profiles).toHaveLength(1);
    expect(entries).toHaveLength(1);
  });

  const keep: [string, () => unknown][] = [
    ['a network error (an open that throws)', () => new TypeError('fetch failed')],
    [
      'a 503 answer',
      () => Object.assign(new Error('unavailable'), { code: 'SERVICE_UNAVAILABLE', status: 503 }),
    ],
    ['TENANT_LOCKED', () => new FakeApiError('TENANT_LOCKED')],
    // By the code alone: the workspace is being moved or restored, and comes back.
    ['TENANT_MOVING', () => new FakeApiError('TENANT_MOVING', { retryAfterSeconds: 30 })],
  ];
  it.each(keep)('gives null and keeps the profile on %s', async (_name, error) => {
    await seed(simple());
    const open = vi.fn(async () => {
      throw error();
    });
    expect(await bootDevice({ open })).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
    const { profiles, entries } = await rawRows();
    expect(profiles).toHaveLength(1);
    expect(entries).toHaveLength(1);
  });

  const wipe: [string, () => unknown][] = [
    ['FORBIDDEN', () => new FakeApiError('FORBIDDEN')],
    ['NOT_FOUND', () => new FakeApiError('NOT_FOUND')],
    ['VALIDATION', () => new FakeApiError('VALIDATION', { issues: [{ code: 'index_too_large' }] })],
    ['UNAUTHENTICATED', () => new FakeApiError('UNAUTHENTICATED')],
    ['NETWORK_NOT_ALLOWED', () => new FakeApiError('NETWORK_NOT_ALLOWED')],
  ];
  it.each(wipe)('wipes the entries and gives null on %s', async (_name, error) => {
    await seed(simple());
    const open = vi.fn(async () => {
      throw error();
    });
    expect(await bootDevice({ open })).toBeNull();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('gives null without crypto.subtle, and keeps the profile', async () => {
    await seed(simple());
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    const open = vi.fn();
    const booting = follow(bootDevice({ open }));
    await until(() => booting.done);
    expect(booting.done).toBe(true);
    expect(booting.value).toBeNull();
    vi.unstubAllGlobals();
    const { profiles, entries } = await rawRows();
    expect(profiles).toHaveLength(1);
    expect(entries).toHaveLength(1);
  });

  it('gives null when Web Crypto refuses the key', async () => {
    const { raw } = await seed(simple());
    vi.spyOn(crypto.subtle, 'importKey').mockRejectedValue(new Error('no'));
    const open = vi.fn(async () => answer(raw));
    expect(await bootDevice({ open })).toBeNull();
  });

  it('gives null within the deadline when the database never opens', async () => {
    vi.resetModules();
    // A fresh module graph: no connection to `erp-device` is held yet.
    const fresh = await import('../../src/device/boot.ts');
    vi.spyOn(indexedDB, 'open').mockImplementation(() => ({}) as IDBOpenDBRequest);
    const open = vi.fn();
    const booting = follow(fresh.bootDevice({ open }));
    await vi.advanceTimersByTimeAsync(BOOT_DEADLINE_MS - 1);
    await turns();
    expect(booting.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await until(() => booting.done);
    expect(booting.done).toBe(true);
    expect(booting.value).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('gives null within the deadline whatever the start waits for', async () => {
    const { raw } = await seed(simple());
    const open = vi.fn(async () => answer(raw));
    vi.spyOn(crypto.subtle, 'importKey').mockImplementation(() => new Promise(() => undefined));
    const booting = follow(bootDevice({ open, deadlineMs: 500 }));
    await until(() => open.mock.calls.length > 0);
    await vi.advanceTimersByTimeAsync(500);
    await until(() => booting.done);
    expect(booting.value).toBeNull();
  });

  it('wipes every copy in mode memory', async () => {
    await putRaw('profiles', [
      {
        profile: 't1:u9',
        storeId: NEW_STORE_ID,
        format: 1,
        createdAt: '2000-01-01T00:00:00.000Z',
        usedAt: '2000-01-01T00:00:00.000Z',
        bytes: 0,
        index: null,
        lastScreen: null,
        branding: null,
      } satisfies DeviceProfileRow,
    ]);
    await seed(simple());
    const open = vi.fn(async () =>
      answer(null, { mode: 'memory', storeId: null, fresh: true, types: [] }),
    );
    expect(await bootDevice({ open })).toBeNull();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('wipes the profile of another user and starts that user afresh', async () => {
    const { raw } = await seed(simple(), [listKey(TENANT, { typeId: TASK })]);
    const other = { ...ME, user: { ...ME.user, id: 'u2' } };
    const open = vi.fn(async () =>
      answer(raw, { me: other, storeId: NEW_STORE_ID, same: [{ typeId: TASK, ids: ['a'] }] }),
    );
    const boot = await bootDevice({ open });
    expect(boot).not.toBeNull();
    expect(boot?.me.user.id).toBe('u2');
    const { profiles, entries } = await rawRows();
    expect(entries).toEqual([]);
    expect((profiles as DeviceProfileRow[]).map((p) => [p.profile, p.storeId])).toEqual([
      ['t1:u2', NEW_STORE_ID],
    ]);
    const client = new QueryClient();
    boot?.hydrate(client);
    await turns();
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ).toEqual([[...ME_KEY]]);
  });

  it('wipes the entries on fresh and keeps the profile under the new store id', async () => {
    const { raw } = await seed(simple(), [listKey(TENANT, { typeId: TASK })]);
    const open = vi.fn(async () =>
      answer(raw, { fresh: true, storeId: NEW_STORE_ID, same: [{ typeId: TASK, ids: ['a'] }] }),
    );
    const boot = await bootDevice({ open });
    expect(boot).not.toBeNull();
    expect(boot?.branding).toEqual(BRANDING);
    const { profiles, entries } = await rawRows();
    expect(entries).toEqual([]);
    expect((profiles as DeviceProfileRow[]).map((p) => [p.profile, p.storeId])).toEqual([
      [PROFILE, NEW_STORE_ID],
    ]);
    const client = new QueryClient();
    boot?.hydrate(client);
    vi.advanceTimersByTime(1000);
    for (const run of idleQueue) run();
    await turns();
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ).toEqual([[...ME_KEY]]);
  });
});

describe('hydrate', () => {
  const a = row('a', { title: 'A' });
  const b = row('b', { title: 'B' });
  const b2 = row('b', { title: 'B2' }, 2);
  const c = row('c', { title: 'C' });
  const e1 = row('e', { title: 'E1' });
  const e2 = row('e', { title: 'E2' }, 2);
  const x = row('x', { title: 'X' });
  const n = typed(NOTE, row('n', { title: 'N' }));
  const g = typed(GONE, row('g', { title: 'G' }));

  const LIST = listKey(TENANT, { typeId: TASK });
  const LIST_50 = listKey(TENANT, { typeId: TASK, limit: 50 });
  const REC_A = recordKey(TENANT, TASK, 'a');
  const REC_E = recordKey(TENANT, TASK, 'e');
  const REC_X = recordKey(TENANT, TASK, 'x');
  const LABELS = labelsKey(TENANT, TASK, ['a', 'b']);
  const NOTES = listKey(TENANT, { typeId: NOTE });
  const REC_G = recordKey(TENANT, GONE, 'g');
  const screenKeys = [ME_KEY, CONFIG_KEY, LIST, REC_A, LABELS];
  const restKeys = [LIST_50, REC_E, REC_X, NOTES, REC_G];
  const k = (key: QueryKey) => JSON.stringify(key);

  async function scenario() {
    const seeded = await seed(
      [
        { key: ME_KEY, kind: 'me', typeId: null, value: ME },
        { key: CONFIG_KEY, kind: 'config', typeId: null, value: CONFIG },
        {
          key: LIST,
          kind: 'list',
          typeId: TASK,
          value: listValue([a, b, c]),
          items: itemsOf([a, b, c]),
        },
        { key: REC_A, kind: 'record', typeId: TASK, value: a, items: itemsOf([a]) },
        {
          key: LABELS,
          kind: 'labels',
          typeId: TASK,
          value: { a: 'A', b: 'B' },
          items: itemsOf([a, b]),
        },
        {
          key: LIST_50,
          kind: 'list',
          typeId: TASK,
          value: listValue([a, e1]),
          items: itemsOf([a, e1]),
        },
        { key: REC_E, kind: 'record', typeId: TASK, value: e2, items: itemsOf([e2]) },
        { key: REC_X, kind: 'record', typeId: TASK, value: x, items: itemsOf([x]) },
        {
          key: NOTES,
          kind: 'list',
          typeId: NOTE,
          value: listValue([n]),
          items: itemsOf([n]),
          digest: 'note-old',
        },
        { key: REC_G, kind: 'record', typeId: GONE, value: g, items: itemsOf([g]) },
      ],
      screenKeys,
    );
    // The index carries one version per id, the lowest: `e` at 1.
    expect(seeded.index.find((item) => item.i === 'e')?.v).toBe(1);
    const storedAt = new Map((await seeded.store.load()).map((e) => [k(e.queryKey), e.storedAt]));
    const confirmed = answer(seeded.raw, {
      types: [
        { typeId: TASK, digest: DIGEST, offDevice: [] },
        { typeId: NOTE, digest: 'note-new', offDevice: [] },
      ],
      same: [
        { typeId: TASK, ids: ['a', 'e'] },
        { typeId: NOTE, ids: ['n'] },
      ],
      changed: [b2],
    });
    const boot = await bootDevice({ open: async () => confirmed });
    if (!boot) throw new Error('no boot');
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } },
    });
    const order: string[] = [];
    const setQueryData = client.setQueryData.bind(client);
    vi.spyOn(client, 'setQueryData').mockImplementation(((key: QueryKey, ...rest: unknown[]) => {
      order.push(k(key));
      return (setQueryData as (...args: unknown[]) => unknown)(key, ...rest);
    }) as never);
    return { seeded, boot, client, order, storedAt };
  }

  async function restored(client: QueryClient) {
    expect(idleQueue).toHaveLength(1);
    for (const run of idleQueue.splice(0)) run();
    await until(() => client.getQueryData(LIST_50) !== undefined);
    await turns();
  }

  const ids = (data: unknown) =>
    ((data as { pages: { rows: RecordRow[] }[] }).pages[0]?.rows ?? []).map((r) => [
      r.id,
      r.version,
      r.values.title,
    ]);

  it('sets me and the last screen first, the other entries only when idle', async () => {
    const { boot, client, order } = await scenario();
    boot.hydrate(client);
    expect(client.getQueryData(ME_KEY)).toEqual(ME);
    expect(order).toEqual([k(ME_KEY), k(LIST), k(REC_A), k(LABELS)]);
    for (const key of restKeys) expect(client.getQueryData(key)).toBeUndefined();

    await restored(client);
    expect(order).toEqual([k(ME_KEY), k(LIST), k(REC_A), k(LABELS), k(LIST_50)]);
  });

  it('keeps only same ids, replaces changed rows and removes dropped ids', async () => {
    const { boot, client } = await scenario();
    boot.hydrate(client);
    // b changed: the returned row; c dropped: gone from the list.
    expect(ids(client.getQueryData(LIST))).toEqual([
      ['a', 1, 'A'],
      ['b', 2, 'B2'],
    ]);
    expect(client.getQueryData(REC_A)).toEqual(a);
    // Labels: only same ids stay.
    expect(client.getQueryData(LABELS)).toEqual({ a: 'A' });
  });

  it('does not keep a row whose entry holds another version than the index carried', async () => {
    const { boot, client } = await scenario();
    boot.hydrate(client);
    await restored(client);
    // `e` came back same at version 1: the list holding it at 1 shows it, the record at 2 does not.
    expect(ids(client.getQueryData(LIST_50))).toEqual([
      ['a', 1, 'A'],
      ['e', 1, 'E1'],
    ]);
    expect(client.getQueryData(REC_E)).toBeUndefined();
    // `x` did not come back at all.
    expect(client.getQueryData(REC_X)).toBeUndefined();
  });

  it('drops whole an entry of a changed digest or of a type not listed', async () => {
    const { boot, client, seeded } = await scenario();
    boot.hydrate(client);
    await restored(client);
    expect(client.getQueryData(NOTES)).toBeUndefined();
    expect(client.getQueryData(REC_G)).toBeUndefined();
    // Entries that show nothing are deleted from the copy too.
    const gone = new Set([k(NOTES), k(REC_G), k(REC_E), k(REC_X)]);
    await eventually(async () => {
      const left = (await seeded.store.load()).map((e) => k(e.queryKey));
      return left.every((key) => !gone.has(key));
    });
    const left = (await seeded.store.load()).map((e) => k(e.queryKey)).sort();
    expect(left).toEqual(
      [k(ME_KEY), k(CONFIG_KEY), k(LIST), k(REC_A), k(LABELS), k(LIST_50)].sort(),
    );
  });

  it('sets nothing outside same and changed', async () => {
    const { boot, client } = await scenario();
    boot.hydrate(client);
    await restored(client);
    const allowed = new Set([`${TASK}:a`, `${TASK}:e`, `${TASK}:b`, `${NOTE}:n`]);
    const changedVersion = new Map([[`${TASK}:b`, 2]]);
    let seen = 0;
    for (const query of client.getQueryCache().getAll()) {
      const [root, , typeId, part] = query.queryKey as unknown[];
      if (root !== 'records') continue;
      const data = query.state.data;
      const shown: { id: string; version?: number }[] =
        part === 'list'
          ? (data as { pages: { rows: RecordRow[] }[] }).pages.flatMap((p) => p.rows)
          : part === 'record'
            ? [data as RecordRow]
            : Object.keys(data as Record<string, string>).map((id) => ({ id }));
      for (const r of shown) {
        const id = `${String(typeId)}:${r.id}`;
        expect(allowed.has(id), id).toBe(true);
        if (changedVersion.has(id)) expect(r.version).toBe(changedVersion.get(id));
        seen += 1;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('marks each entry with the time it was stored', async () => {
    const { boot, client, storedAt } = await scenario();
    boot.hydrate(client);
    await restored(client);
    for (const key of [LIST, REC_A, LABELS, LIST_50]) {
      const at = storedAt.get(k(key));
      expect(at).toBeDefined();
      expect(client.getQueryState(key)?.dataUpdatedAt).toBe(Date.parse(at as string));
      // Older than now: every visible query is read again at once.
      expect(client.getQueryCache().find({ queryKey: key })?.isStaleByTime(0)).toBe(true);
    }
  });

  it('hydrates a client once and leaves keys that already hold data', async () => {
    const { boot, client, order } = await scenario();
    client.setQueryData(REC_A, { ...a, values: { title: 'live' } });
    order.length = 0;
    boot.hydrate(client);
    boot.hydrate(client);
    expect(order).toEqual([k(ME_KEY), k(LIST), k(LABELS)]);
    expect((client.getQueryData(REC_A) as RecordRow).values.title).toBe('live');
  });

  it('shows the copy at the start only: a client made later gets nothing of it', async () => {
    const { boot, client, order } = await scenario();
    // A second client within the start (React's strict mode makes two) is served too.
    const twin = new QueryClient();
    vi.setSystemTime(Date.now() + BOOT_HYDRATE_MS);
    boot.hydrate(twin);
    expect(twin.getQueryData(LIST)).toBeDefined();
    idleQueue.length = 0;

    // Later (the provider mounted again, perhaps after another sign-in): neither `me` nor a row.
    vi.setSystemTime(Date.now() + 1);
    boot.hydrate(client);
    expect(order).toEqual([]);
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(idleQueue).toHaveLength(0);
    await turns();
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('restores nothing more once the start is over, nor after the clock was set back', async () => {
    const { boot, client } = await scenario();
    boot.hydrate(client);
    expect(client.getQueryData(LIST)).toBeDefined();
    // The browser was never idle within the start: the other entries stay where they are.
    vi.setSystemTime(Date.now() + BOOT_HYDRATE_MS + 1);
    for (const run of idleQueue.splice(0)) run();
    await turns();
    for (const key of restKeys) expect(client.getQueryData(key)).toBeUndefined();

    const again = await scenario();
    vi.setSystemTime(Date.now() - 1000);
    again.boot.hydrate(again.client);
    expect(again.client.getQueryCache().getAll()).toEqual([]);
  });
});

describe('the configuration', () => {
  async function bootWith(me: DeviceMe, storedMe: DeviceMe = ME, config: unknown = CONFIG) {
    const a = row('a', { title: 'A' });
    const { raw } = await seed(
      [
        { key: ME_KEY, kind: 'me', typeId: null, value: storedMe },
        { key: CONFIG_KEY, kind: 'config', typeId: null, value: config },
        {
          key: listKey(TENANT, { typeId: TASK }),
          kind: 'list',
          typeId: TASK,
          value: listValue([a]),
          items: itemsOf([a]),
        },
      ],
      [ME_KEY, CONFIG_KEY, listKey(TENANT, { typeId: TASK })],
    );
    const boot = await bootDevice({
      open: async () => answer(raw, { me, same: [{ typeId: TASK, ids: ['a'] }] }),
    });
    if (!boot) throw new Error('no boot');
    return boot;
  }

  it('is reused when both versions and the features are equal', async () => {
    const boot = await bootWith(ME);
    expect(boot.config).toEqual(CONFIG);
    expect(boot.branding).toEqual(BRANDING);
  });

  it('is not reused under another configVersion', async () => {
    expect((await bootWith({ ...ME, configVersion: 2 })).config).toBeNull();
  });

  it('is not reused under another permissionsVersion', async () => {
    expect((await bootWith({ ...ME, permissionsVersion: 2 })).config).toBeNull();
  });

  it('is not reused when the features changed', async () => {
    const more = { ...ME, features: [...ME.features, 'records.csv'] };
    expect((await bootWith(more)).config).toBeNull();
    const fewer = { ...ME, features: ['device.copy'] };
    expect((await bootWith(ME, fewer)).config).toBeNull();
  });

  // T09BS04 (design part 9, 2.36): the stored configuration holds the views resolved for the
  // user's held roles and features. With `views.core` switched off, or another role held (a new
  // `permissionsVersion`), the stored views are not given again; the next `config` answer is.
  it('keeps the views it was stored with only under the same features and versions', async () => {
    const keyed: DeviceMe = { ...ME, features: [...ME.features, 'views.core'] };
    const withViews = {
      ...CONFIG,
      views: [{ id: 'v1', key: 'open', name: { en: 'Open' }, typeId: TASK, columns: ['title'] }],
    };
    expect((await bootWith(keyed, keyed, withViews)).config).toEqual(withViews);
    expect((await bootWith(ME, keyed, withViews)).config).toBeNull();
    expect(
      (await bootWith({ ...keyed, permissionsVersion: 2 }, keyed, withViews)).config,
    ).toBeNull();
  });
});

describe('RuntimeDataProvider with a boot', () => {
  const a = row('a', { title: 'A' });
  const b = row('b', { title: 'B' });
  const LIST = listKey(TENANT, { typeId: TASK });

  async function bootList(): Promise<DeviceBoot> {
    const { raw } = await seed(
      [{ key: LIST, kind: 'list', typeId: TASK, value: listValue([a, b]), items: itemsOf([a, b]) }],
      [LIST],
    );
    const boot = await bootDevice({
      open: async () => answer(raw, { same: [{ typeId: TASK, ids: ['a', 'b'] }] }),
    });
    if (!boot) throw new Error('no boot');
    return boot;
  }

  async function mount(node: ReactNode): Promise<Root> {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    mounted = { root, host };
    await act(async () => root.render(node));
    return root;
  }

  it('renders the hydrated rows before the records request resolves, and makes it at once', async () => {
    window.history.pushState(null, '', '/p/tasks?view=1');
    const boot = await bootList();
    const stops: ReturnType<typeof vi.fn>[] = [];
    const attach = boot.attach.bind(boot);
    boot.attach = vi.fn((client: QueryClient) => {
      const stop = vi.fn(attach(client));
      stops.push(stop);
      return stop;
    });
    const hydrate = vi.spyOn(boot, 'hydrate');
    const fake = fakeApi([]);
    fake.me.mockImplementation(async () => ({ ...meOf(), features: ME.features }));
    const listed = deferred<{ rows: RecordRow[]; nextCursor: string | null }>();
    fake.list.mockImplementation(() => listed.promise);
    const client = createRuntimeQueryClient();

    await mount(
      <RuntimeDataProvider
        api={fake.api}
        queryClient={client}
        device={boot}
        fallback={<p>loading me</p>}
      >
        <Probe />
      </RuntimeDataProvider>,
    );
    expect(titles()).toEqual(['A', 'B']);
    expect(fake.list).toHaveBeenCalledTimes(1);
    expect(hydrate).toHaveBeenCalledTimes(1);
    expect(boot.attach).toHaveBeenCalledTimes(1);

    // The page settles: the last screen is written with the keys it used.
    await act(async () => {
      listed.resolve({ rows: [a, b], nextCursor: null });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LAST_SCREEN_SETTLE_MS);
    });
    let screen: Awaited<ReturnType<DeviceStore['lastScreen']>> = null;
    await eventually(async () => {
      screen = await boot.store.lastScreen();
      return screen?.path === '/p/tasks?view=1';
    });
    const written = screen as unknown as { path: string; keys: unknown[][] };
    expect(written.path).toBe('/p/tasks?view=1');
    const keys = written.keys.map((key) => JSON.stringify(key));
    expect(keys).toContain(JSON.stringify(LIST));
    expect(keys).toContain(JSON.stringify(ME_KEY));
    expect(keys).toContain(JSON.stringify(CONFIG_KEY));

    const { root, host } = mounted as { root: Root; host: HTMLElement };
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
    expect(stops).toHaveLength(1);
    expect(stops[0]).toHaveBeenCalledTimes(1);
  });

  it('starts attach when the boot appears after mount', async () => {
    const boot = await bootList();
    const attach = vi.spyOn(boot, 'attach');
    const hydrate = vi.spyOn(boot, 'hydrate');
    const fake = fakeApi([a, b]);
    fake.me.mockImplementation(async () => ({ ...meOf(), features: ME.features }));
    const client = createRuntimeQueryClient();
    const root = await mount(
      <RuntimeDataProvider api={fake.api} queryClient={client} fallback={<p>loading me</p>}>
        <Probe />
      </RuntimeDataProvider>,
    );
    expect(attach).not.toHaveBeenCalled();
    await act(async () =>
      root.render(
        <RuntimeDataProvider
          api={fake.api}
          queryClient={client}
          device={boot}
          fallback={<p>loading me</p>}
        >
          <Probe />
        </RuntimeDataProvider>,
      ),
    );
    expect(attach).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledWith(client);
    // Hydrating happens only before the first render.
    expect(hydrate).not.toHaveBeenCalled();
  });

  /** `device.open` as the server answers it when nothing changed: every id of the index is same. */
  const unchanged =
    (raw: string, over: Partial<DeviceOpenAnswer> = {}): BootDeviceOptions['open'] =>
    async ({ index }) => {
      if (!index) return answer(raw, { fresh: true, ...over });
      const opened = (await unseal(await importDeviceKey(raw), index, DEVICE_INDEX_AAD)) as {
        items: IndexItem[];
      };
      const ids = opened.items.filter((item) => item.t === TASK).map((item) => item.i);
      return answer(raw, { same: [{ typeId: TASK, ids }], ...over });
    };

  it('writes what the page fetched, and the next start shows that screen first', async () => {
    window.history.pushState(null, '', '/p/tasks');
    const { raw } = await seed(
      [{ key: LIST, kind: 'list', typeId: TASK, value: listValue([a, b]), items: itemsOf([a, b]) }],
      [LIST],
    );
    const boot = await bootDevice({ open: unchanged(raw) });
    if (!boot) throw new Error('no boot');
    // Since the last visit `b` changed and `c` came.
    const b2 = row('b', { title: 'B2' }, 2);
    const c = row('c', { title: 'C' });
    const fake = fakeApi([a, b2, c]);
    fake.me.mockImplementation(async () => ({ ...meOf(), features: ME.features }));
    await mount(
      <RuntimeDataProvider api={fake.api} device={boot} fallback={<p>loading me</p>}>
        <Probe />
      </RuntimeDataProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LAST_SCREEN_SETTLE_MS);
    });
    expect(titles()).toEqual(['A', 'B2', 'C']);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
    });
    // The answers are in the copy, and the index names them at their versions.
    const versions = async () => {
      const profile = await boot.store.profile();
      if (!profile?.index) return [];
      const opened = (await unseal(
        await importDeviceKey(raw),
        profile.index,
        DEVICE_INDEX_AAD,
      )) as { items: IndexItem[] };
      return opened.items.map((item) => `${item.i}@${item.v}`).sort();
    };
    await eventually(async () => (await versions()).join() === 'a@1,b@2,c@1');
    expect(await versions()).toEqual(['a@1', 'b@2', 'c@1']);
    await eventually(async () => (await boot.store.lastScreen())?.path === '/p/tasks');

    const { root, host } = mounted as { root: Root; host: HTMLElement };
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
    await turns();

    // The next start: the stored `me` and that list come with the last screen, before idle.
    vi.setSystemTime(Date.now() + 60_000);
    const next = await bootDevice({ open: unchanged(raw) });
    if (!next) throw new Error('no boot');
    const client = new QueryClient();
    next.hydrate(client);
    const shown = client.getQueryData(LIST) as { pages: { rows: RecordRow[] }[] } | undefined;
    expect(shown?.pages[0]?.rows.map((r) => [r.id, r.version, r.values.title])).toEqual([
      ['a', 1, 'A'],
      ['b', 2, 'B2'],
      ['c', 1, 'C'],
    ]);
  });

  it('writes nothing while the client holds another user or lacks the feature', async () => {
    window.history.pushState(null, '', '/p/other');
    const boot = await bootList();
    const before = await rawRows();
    const fetched = listKey(TENANT, { typeId: TASK, limit: 5 });
    for (const me of [
      { ...ME, user: { ...ME.user, id: 'u2' } },
      { ...ME, features: ['core'] },
    ]) {
      const client = createRuntimeQueryClient();
      client.setQueryData(ME_KEY, me);
      const stop = boot.attach(client);
      await client.fetchQuery({ queryKey: fetched, queryFn: async () => listValue([a]) });
      await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS + LAST_SCREEN_SETTLE_MS);
      await turns();
      stop();
      client.clear();
    }
    expect((await rawRows()).entries).toEqual(before.entries);
    // The other user's page is not recorded as this profile's last screen either.
    expect((await boot.store.lastScreen())?.path).toBe('/p/home');
  });
});

describe('a start without a stored copy', () => {
  const a = row('a', { title: 'A' });
  const LIST = listKey(TENANT, { typeId: TASK });

  it('opens the profile of the answer with nothing to hydrate, and attach writes into it', async () => {
    const { raw } = rawKey();
    const boot = await bootWithoutCopy(answer(raw, { fresh: true }));
    if (!boot) throw new Error('no boot');
    expect(boot.me).toEqual(ME);
    expect(boot.config).toBeNull();
    expect(boot.branding).toBeNull();
    const { profiles, entries } = await rawRows();
    expect(entries).toEqual([]);
    expect((profiles as DeviceProfileRow[]).map((p) => [p.profile, p.storeId, p.index])).toEqual([
      [PROFILE, STORE_ID, null],
    ]);

    const client = createRuntimeQueryClient();
    boot.hydrate(client);
    expect(idleQueue).toHaveLength(0);
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ).toEqual([[...ME_KEY]]);
    const stop = boot.attach(client);
    await client.fetchQuery({ queryKey: LIST, queryFn: async () => listValue([a]) });
    await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
    await eventually(async () => (await rawRows()).entries.length === 1);
    expect((await boot.store.load()).map((e) => e.queryKey)).toEqual([[...LIST]]);
    stop();
    client.clear();
  });

  it('keeps what the same store id holds, empties another store id, drops other profiles', async () => {
    await putRaw('profiles', [
      {
        profile: 't1:u9',
        storeId: NEW_STORE_ID,
        format: 1,
        createdAt: '2000-01-01T00:00:00.000Z',
        usedAt: '2000-01-01T00:00:00.000Z',
        bytes: 0,
        index: null,
        lastScreen: null,
        branding: null,
      } satisfies DeviceProfileRow,
    ]);
    const { raw } = await seed([
      { key: LIST, kind: 'list', typeId: TASK, value: listValue([a]), items: itemsOf([a]) },
    ]);
    // A start that timed out left the profile for the next one: this session's own copy stays.
    const boot = await bootWithoutCopy(answer(raw, { fresh: true }));
    expect(boot?.branding).toEqual(BRANDING);
    let stored = await rawRows();
    expect((stored.profiles as DeviceProfileRow[]).map((p) => p.profile)).toEqual([PROFILE]);
    expect(stored.entries).toHaveLength(1);
    // Nothing of it is shown before a start re-checked it.
    const client = new QueryClient();
    boot?.hydrate(client);
    for (const run of idleQueue.splice(0)) run();
    await turns();
    expect(client.getQueryData(LIST)).toBeUndefined();

    // Another session's store id: its entries go.
    const other = await bootWithoutCopy(answer(raw, { fresh: true, storeId: NEW_STORE_ID }));
    expect(other).not.toBeNull();
    stored = await rawRows();
    expect((stored.profiles as DeviceProfileRow[]).map((p) => [p.profile, p.storeId])).toEqual([
      [PROFILE, NEW_STORE_ID],
    ]);
    expect(stored.entries).toEqual([]);
  });

  it('wipes every copy and gives null in mode memory', async () => {
    await seed([
      { key: LIST, kind: 'list', typeId: TASK, value: listValue([a]), items: itemsOf([a]) },
    ]);
    const memory = answer(null, { mode: 'memory', storeId: null, fresh: true, types: [] });
    expect(await bootWithoutCopy(memory)).toBeNull();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('gives null, and never throws, when Web Crypto is missing or refuses the key', async () => {
    const { raw } = rawKey();
    vi.spyOn(crypto.subtle, 'importKey').mockRejectedValue(new Error('no'));
    expect(await bootWithoutCopy(answer(raw, { fresh: true }))).toBeNull();
    expect(await bootWithoutCopy(answer('not-a-key', { fresh: true }))).toBeNull();
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    expect(await bootWithoutCopy(answer(raw, { fresh: true }))).toBeNull();
    vi.unstubAllGlobals();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });
});

describe('the first screen from the copy (T13AS08)', () => {
  const a = row('a', { title: 'A' });
  const LIST = listKey(TENANT, { typeId: TASK });

  async function bootScreen(screen: QueryKey[]): Promise<DeviceBoot> {
    const { raw } = await seed(
      [{ key: LIST, kind: 'list', typeId: TASK, value: listValue([a]), items: itemsOf([a]) }],
      screen,
    );
    const boot = await bootDevice({
      open: async () => answer(raw, { same: [{ typeId: TASK, ids: ['a'] }] }),
    });
    if (!boot) throw new Error('no boot');
    return boot;
  }

  it('is drawn once a component reads a hydrated key of the last screen', async () => {
    const boot = await bootScreen([LIST]);
    const drawn = follow(boot.drawn());
    const client = createRuntimeQueryClient();
    boot.hydrate(client);
    await turns();
    expect(drawn.done).toBe(false);
    const fake = fakeApi([a]);
    fake.me.mockImplementation(async () => ({ ...meOf(), features: ME.features }));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    mounted = { root, host };
    await act(async () =>
      root.render(
        <RuntimeDataProvider api={fake.api} queryClient={client} device={boot}>
          <Probe />
        </RuntimeDataProvider>,
      ),
    );
    await turns();
    expect(drawn.done).toBe(true);
    expect(titles()).toEqual(['A']);
    // The confirmed `me` is not read again on mount, but at the next poll.
    expect(fake.me).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });
    expect(fake.me).toHaveBeenCalled();
  });

  it('counts the hydrated me as fresh from the answer, not from the hydrate', async () => {
    const boot = await bootScreen([LIST]);
    // A client made 20 seconds after `device.open` answered (the provider mounted again).
    await vi.advanceTimersByTimeAsync(20_000);
    const client = createRuntimeQueryClient();
    boot.hydrate(client);
    expect(client.getQueryData(ME_KEY)).toEqual(boot.me);
    // 31 seconds after the answer the confirmed `me` is old: a component that mounts reads it.
    await vi.advanceTimersByTimeAsync(11_000);
    const fake = fakeApi([a]);
    fake.me.mockImplementation(async () => ({ ...meOf(), features: ME.features }));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    mounted = { root, host };
    await act(async () =>
      root.render(
        <RuntimeDataProvider api={fake.api} queryClient={client} device={boot}>
          <Probe />
        </RuntimeDataProvider>,
      ),
    );
    await turns();
    expect(fake.me).toHaveBeenCalledTimes(1);
  });

  it('is drawn at once when nothing was hydrated, and at the latest after the deadline', async () => {
    const empty = await bootScreen([]);
    const now = follow(empty.drawn());
    empty.hydrate(createRuntimeQueryClient());
    await turns();
    expect(now.done).toBe(true);

    await wipeAllDeviceCopies();
    const never = await bootScreen([LIST]);
    never.hydrate(createRuntimeQueryClient());
    const late = follow(never.drawn());
    await turns();
    expect(late.done).toBe(false);
    await vi.advanceTimersByTimeAsync(BOOT_DEADLINE_MS);
    await turns();
    expect(late.done).toBe(true);
  });
});
