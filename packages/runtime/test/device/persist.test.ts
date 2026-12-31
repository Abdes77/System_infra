// Writing the device copy (T13AS05, docs/design/part-13.md 2.4, 2.6, 2.10, 4.1, 5.2 cases 6 and
// 7; Q13.8): `persistQueries` over a real query cache and a store on an in-memory IndexedDB
// (fake-indexeddb). Timers are fake except `setImmediate`, which fake-indexeddb schedules with.
import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  inboxLeadKey,
  inboxLeadsKey,
  inboxPrefix,
  inboxReplyKey,
  inboxTimelineKey,
  labelsKey,
  listKey,
  meetingsPrefix,
  orgUnitsKey,
  printEmailKey,
  printOutputKey,
  printPreviewKey,
  printTemplatesKey,
  recordKey,
  totalsKey,
} from '../../src/data/keys.ts';
import type { ListPage } from '../../src/data/optimistic.ts';
import {
  DEVICE_INDEX_AAD,
  DEVICE_LIST_MAX_ROWS,
  type DeviceStore,
  type IndexItem,
  importDeviceKey,
  openDeviceStore,
  PERSIST_INTERVAL_MS,
  type PersistRules,
  persistQueries,
  unseal,
  wipeAllDeviceCopies,
} from '../../src/index.ts';
import { rawKey, rawRows } from './fake-idb.ts';

const TENANT = '0190f400-0000-7000-8000-00000000000a';
const USER = '0190f400-0000-7000-8000-00000000000b';
const PROFILE = `${TENANT}:0190f400-0000-7000-8000-00000000000b`;
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const V = { permissionsVersion: 3, configVersion: 7 };
const DEAL = 'deal';
const NOTE = 'note';
const SECRET_FIELD = 'nationalId';
const MARKER = 'MARKER-6c1f-tagged-value';

interface Row {
  id: string;
  typeId: string;
  ownerId: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  version: number;
  values: Record<string, unknown>;
}

const row = (typeId: string, id: string, version = 1, values: Record<string, unknown> = {}) =>
  ({
    id,
    typeId,
    ownerId: 'u',
    createdAt: '2026-12-01T00:00:00.000Z',
    createdBy: 'u',
    updatedAt: '2026-12-01T00:00:00.000Z',
    updatedBy: 'u',
    version,
    values: { name: `Name ${id}`, ...values },
  }) satisfies Row;

const rows = (typeId: string, n: number, from = 0) =>
  Array.from({ length: n }, (_, k) => row(typeId, `${typeId}-${from + k}`));

let key: CryptoKey;
let raw: DeviceStore;
let store: DeviceStore;
let client: QueryClient;
let stop: () => void;
let calls: Record<string, unknown[][]>;
let inFlight: number;
let rules: PersistRules & { versionsNow: typeof V | null; types: Map<string, TypeRule> };

interface TypeRule {
  digest: string;
  offDevice: readonly string[];
}

/** The store with every call counted and every pending call followed. */
function spied(s: DeviceStore): DeviceStore {
  return new Proxy(s, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const name = String(prop);
        calls[name] = [...(calls[name] ?? []), args];
        const result = (value as (...a: unknown[]) => unknown).apply(target, args);
        if (result instanceof Promise) {
          inFlight += 1;
          const done = () => {
            inFlight -= 1;
          };
          result.then(done, done);
        }
        return result;
      };
    },
  });
}

const count = (name: string) => calls[name]?.length ?? 0;

function makeRules(): typeof rules {
  const r = {
    versionsNow: { ...V } as typeof V | null,
    types: new Map<string, TypeRule>([
      [DEAL, { digest: 'd-deal-0000000001', offDevice: [] }],
      [NOTE, { digest: 'd-note-0000000001', offDevice: [SECRET_FIELD] }],
    ]),
    preview: false,
    versions: () => r.versionsNow,
    type: (typeId: string) => r.types.get(typeId) ?? null,
    enabled: () => true,
  };
  return r;
}

/**
 * Waits (real `setImmediate` turns) until the store has no call running for a few turns. Sealing
 * runs on Node's thread pool, which takes longer when other test files run beside this one, so
 * the wait is bounded by real time (`performance.now`, not faked), not by a number of turns.
 */
async function idle(): Promise<void> {
  const until = performance.now() + 10_000;
  let quiet = 0;
  while (quiet < 5 && performance.now() < until) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    quiet = inFlight === 0 ? quiet + 1 : 0;
  }
}

/** Lets the interval pass and the flush finish. */
async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
  await idle();
}

function start(withRules: PersistRules = rules): void {
  stop = persistQueries(client, store, withRules);
}

const fetchRecord = (typeId: string, r: Row | null, id = r?.id ?? 'missing') =>
  client.fetchQuery({ queryKey: recordKey(TENANT, typeId, id), queryFn: async () => r });

function fetchList(typeId: string, pageRows: Row[][], pages = 1, filter: unknown = null) {
  return client.fetchInfiniteQuery({
    queryKey: listKey(TENANT, { typeId, ...(filter ? { filter } : {}) } as never),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<ListPage> => {
      const n = pageParam ? Number(pageParam) : 0;
      return {
        rows: (pageRows[n] ?? []) as ListPage['rows'],
        nextCursor: n + 1 < pageRows.length ? String(n + 1) : null,
      };
    },
    getNextPageParam: (last: ListPage) => last.nextCursor ?? undefined,
    pages,
  });
}

const fetchLabels = (typeId: string, labels: Record<string, string>) =>
  client.fetchQuery({
    queryKey: labelsKey(TENANT, typeId, Object.keys(labels)),
    queryFn: async () => labels,
  });

const fetchTotals = (typeId: string) =>
  client.fetchQuery({
    queryKey: totalsKey(TENANT, { typeId, measures: [{ op: 'count' }] } as never),
    queryFn: async () => ({
      groups: [{ key: null, values: { count: 987654321 } }],
      truncated: false,
    }),
  });

async function stored() {
  return store.load();
}

const storedKeys = async () => (await stored()).map((e) => JSON.stringify(e.queryKey)).sort();
const keyText = (k: QueryKey) => JSON.stringify(k);

beforeEach(async () => {
  await wipeAllDeviceCopies();
  key = await importDeviceKey(rawKey().raw);
  raw = await openDeviceStore(PROFILE, key);
  await raw.setProfile({ storeId: STORE_ID, branding: null });
  calls = {};
  inFlight = 0;
  store = spied(raw);
  rules = makeRules();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

afterEach(async () => {
  stop?.();
  vi.useRealTimers();
  await idle();
  client.clear();
  vi.restoreAllMocks();
});

describe('persistQueries: what is written', () => {
  it('T13A 6: a tagged field is in no stored entry and nowhere in the raw IndexedDB rows', async () => {
    start();
    const secret = row(NOTE, 'note-1', 2, { [SECRET_FIELD]: MARKER, body: 'plain text' });
    const other = row(NOTE, 'note-2', 1, { [SECRET_FIELD]: `${MARKER}-2` });
    await fetchList(NOTE, [[secret, other]]);
    await fetchRecord(NOTE, secret);
    await flush();

    const entries = await stored();
    expect(entries.map((e) => e.kind).sort()).toEqual(['list', 'record']);
    for (const entry of entries) {
      const text = JSON.stringify(entry.value);
      expect(text).not.toContain(SECRET_FIELD);
      expect(text).not.toContain(MARKER);
      expect(entry.digest).toBe('d-note-0000000001');
    }
    const record = entries.find((e) => e.kind === 'record')?.value as Row;
    expect(record.values).toEqual({ name: 'Name note-1', body: 'plain text' });
    const list = entries.find((e) => e.kind === 'list')?.value as { pages: ListPage[] };
    expect(list.pages[0]?.rows.map((r) => r.values)).toEqual([
      { name: 'Name note-1', body: 'plain text' },
      { name: 'Name note-2' },
    ]);
    // The cache keeps the full rows: only the copy goes without the field.
    expect(client.getQueryData<Row>(recordKey(TENANT, NOTE, 'note-1'))?.values[SECRET_FIELD]).toBe(
      MARKER,
    );
    const dump = JSON.stringify(await rawRows());
    expect(dump).not.toContain(MARKER);
    expect(dump).not.toContain(SECRET_FIELD);
  });

  it('T13A 7: a totals answer is never written, whatever else is', async () => {
    start();
    await fetchTotals(DEAL);
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await fetchList(DEAL, [rows(DEAL, 3)]);
    await fetchTotals(NOTE);
    await flush();

    const keys = await storedKeys();
    expect(keys).toHaveLength(2);
    expect(keys.some((k) => k.includes('totals'))).toBe(false);
    for (const [queryKey] of calls.put ?? []) {
      expect((queryKey as unknown[]).includes('totals')).toBe(false);
    }
    expect(JSON.stringify(await stored())).not.toContain('987654321');
  });

  it('nothing of the inbox and of the meetings is written, whatever else is', async () => {
    start();
    const message = { items: [{ row: row(DEAL, 'message-1', 1, { body: MARKER }) }] };
    const keys: QueryKey[] = [
      [...inboxLeadsKey(TENANT, USER, {}), 'newest'],
      [...inboxLeadsKey(TENANT, USER, { unreadOnly: true }), 'pages'],
      [...inboxTimelineKey(TENANT, USER, 'lead-1'), 'newest'],
      [...inboxTimelineKey(TENANT, USER, 'lead-1'), 'pages'],
      [...inboxLeadKey(TENANT, USER, 'lead-1'), 'row'],
      [...inboxLeadKey(TENANT, USER, 'lead-1'), 'conversations'],
      [...inboxReplyKey(TENANT, USER), 'conversation-1'],
      [...inboxPrefix(TENANT, USER), 'files', 'message-1'],
      [...meetingsPrefix(TENANT), 'upcoming'],
    ];
    for (const queryKey of keys)
      await client.fetchQuery({
        queryKey,
        // The entry `row` holds a record as `records` does: only its key keeps it from the device.
        queryFn: async () =>
          queryKey.at(-1) === 'row' ? row(DEAL, 'lead-1', 1, { body: MARKER }) : message,
      });
    // As a write puts it there, without a read.
    client.setQueryData([...inboxTimelineKey(TENANT, USER, 'lead-2'), 'pages'], message);
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await flush();

    expect(await storedKeys()).toEqual([keyText(recordKey(TENANT, DEAL, 'deal-1'))]);
    for (const [queryKey] of calls.put ?? []) {
      expect(['inbox', 'meetings']).not.toContain((queryKey as unknown[])[0]);
    }
    expect(JSON.stringify(await rawRows())).not.toContain(MARKER);
  });

  it('nothing of print.* is written: no template, document, e-mail or made file', async () => {
    start();
    const input = { pageId: 'page-1', recordId: 'deal-1', lang: 'en', timeZone: 'UTC' };
    // One id is a record type the server listed: the first word of the key decides, not the type.
    const answers: [QueryKey, unknown][] = [
      [printTemplatesKey(TENANT, DEAL), { templates: [{ pageId: 'page-1', title: MARKER }] }],
      [printPreviewKey(TENANT, input), { html: MARKER, title: MARKER }],
      [printEmailKey(TENANT, input), { subject: MARKER, html: MARKER, text: MARKER }],
      [printEmailKey(TENANT, { ...input, recordId: null }), { subject: MARKER }],
      [printOutputKey(TENANT, 'output-1'), { id: 'output-1', title: MARKER, version: 1 }],
    ];
    for (const [queryKey, answer] of answers) {
      await client.fetchQuery({ queryKey, queryFn: async () => answer });
    }
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await flush();

    // The record beside them is: the copy was at work.
    expect(await storedKeys()).toEqual([keyText(recordKey(TENANT, DEAL, 'deal-1'))]);
    expect((calls.put ?? []).map(([queryKey]) => (queryKey as unknown[])[0])).toEqual(['records']);
    expect(JSON.stringify(await rawRows())).not.toContain(MARKER);
  });

  it('the units of the workspace are never written, whatever else is', async () => {
    start();
    await client.fetchQuery({
      queryKey: orgUnitsKey(TENANT),
      queryFn: async () => [{ id: 'unit-1', parentId: null, name: { en: MARKER }, version: 1 }],
    });
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await flush();

    expect(await storedKeys()).toEqual([keyText(recordKey(TENANT, DEAL, 'deal-1'))]);
    const dump = JSON.stringify([await stored(), await rawRows(), calls.put]);
    expect(dump).not.toContain(MARKER);
    expect(dump).not.toContain('orgUnits');
  });

  it('writes me and config with null type, no items and the versions at the flush', async () => {
    start();
    const me = { userId: 'u', permissionsVersion: 3, configVersion: 7 };
    const config = { configVersion: 7, config: { pages: [] } };
    await client.fetchQuery({ queryKey: ['me'], queryFn: async () => me });
    await client.fetchQuery({ queryKey: ['config'], queryFn: async () => config });
    await flush();

    const entries = await stored();
    const byKind = new Map(entries.map((e) => [e.kind, e]));
    expect(byKind.get('me')).toMatchObject({
      queryKey: ['me'],
      typeId: null,
      value: me,
      items: [],
      digest: null,
      ...V,
    });
    expect(byKind.get('config')).toMatchObject({
      queryKey: ['config'],
      typeId: null,
      value: config,
      items: [],
      digest: null,
      ...V,
    });
  });

  it('writes a record with its row as the item and the type digest; a null answer is not written', async () => {
    start();
    await fetchRecord(DEAL, row(DEAL, 'deal-1', 4));
    await fetchRecord(DEAL, null, 'deal-gone');
    await flush();

    const entries = await stored();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      queryKey: [...recordKey(TENANT, DEAL, 'deal-1')],
      kind: 'record',
      typeId: DEAL,
      items: [{ t: DEAL, i: 'deal-1', v: 4 }],
      digest: 'd-deal-0000000001',
      ...V,
    });
  });

  it('writes a list of 100 rows with its first page only, and no list whose first page has 150', async () => {
    start();
    const first = rows(DEAL, DEVICE_LIST_MAX_ROWS);
    const second = rows(DEAL, 20, 500);
    await fetchList(DEAL, [first, second], 2);
    await fetchList(DEAL, [rows(DEAL, 150, 1000)], 1, { field: 'name', op: 'eq', value: 'x' });
    expect(
      client.getQueryData<{ pages: unknown[] }>(listKey(TENANT, { typeId: DEAL }))?.pages,
    ).toHaveLength(2);
    await flush();

    const entries = await stored();
    expect(entries).toHaveLength(1);
    const entry = entries[0];
    expect(entry?.queryKey).toEqual([...listKey(TENANT, { typeId: DEAL })]);
    expect(entry?.kind).toBe('list');
    const value = entry?.value as { pages: ListPage[]; pageParams: unknown[] };
    expect(value.pages).toHaveLength(1);
    expect(value.pageParams).toHaveLength(1);
    expect(value.pages[0]?.rows).toHaveLength(DEVICE_LIST_MAX_ROWS);
    expect(value.pages[0]?.nextCursor).toBe('1');
    expect(entry?.items).toEqual(first.map((r) => ({ t: DEAL, i: r.id, v: r.version })));
    expect(JSON.stringify(entries)).not.toContain('deal-1000');
  });

  it('labels keep only the ids whose version a fetched list or record of the type holds', async () => {
    start();
    await fetchList(DEAL, [[row(DEAL, 'a', 2), row(DEAL, 'b', 3)]]);
    await fetchRecord(DEAL, row(DEAL, 'c', 5));
    await fetchLabels(DEAL, { a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta' });
    // None known: nothing of it is written.
    await fetchLabels(NOTE, { x: 'Ex' });
    await flush();

    const labels = (await stored()).filter((e) => e.kind === 'labels');
    expect(labels).toHaveLength(1);
    expect(labels[0]?.value).toEqual({ a: 'Alpha', b: 'Beta', c: 'Gamma' });
    expect(labels[0]?.items).toEqual([
      { t: DEAL, i: 'a', v: 2 },
      { t: DEAL, i: 'b', v: 3 },
      { t: DEAL, i: 'c', v: 5 },
    ]);
  });

  it('labels of ids known only from a value put there by hand are not written', async () => {
    start();
    client.setQueryData(recordKey(TENANT, DEAL, 'a'), row(DEAL, 'a', 2));
    await fetchLabels(DEAL, { a: 'Alpha' });
    await flush();
    expect(await stored()).toEqual([]);
  });

  it('the index written after a flush lists exactly the items of the stored entries', async () => {
    start();
    await client.fetchQuery({ queryKey: ['me'], queryFn: async () => ({ userId: 'u' }) });
    await fetchList(DEAL, [[row(DEAL, 'a', 2), row(DEAL, 'b', 3)]]);
    await fetchRecord(DEAL, row(DEAL, 'z', 9));
    await fetchRecord(NOTE, row(NOTE, 'n', 1));
    await fetchLabels(DEAL, { a: 'Alpha', z: 'Zed' });
    await flush();
    expect(count('writeIndex')).toBe(1);

    const entries = await stored();
    const fromEntries = new Map<string, IndexItem>();
    for (const e of entries) for (const it of e.items) fromEntries.set(`${it.t}/${it.i}`, it);
    const profile = await store.profile();
    const index = (await unseal(key, profile?.index ?? { iv: '', data: '' }, DEVICE_INDEX_AAD)) as {
      items: IndexItem[];
    };
    const sort = (items: IndexItem[]) =>
      [...items].sort((x, y) => `${x.t}/${x.i}`.localeCompare(`${y.t}/${y.i}`));
    expect(sort(index.items)).toEqual(sort([...fromEntries.values()]));
    expect(index.items).toHaveLength(4);
  });
});

describe('persistQueries: when nothing is written', () => {
  it('a preview client writes nothing', async () => {
    start({ ...rules, preview: true });
    await client.fetchQuery({ queryKey: ['me'], queryFn: async () => ({ userId: 'u' }) });
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await fetchList(DEAL, [rows(DEAL, 2)]);
    await flush();
    expect(count('put')).toBe(0);
    expect(count('writeIndex')).toBe(0);
    expect((await rawRows()).entries).toEqual([]);
  });

  it('a type that rules.type does not know writes nothing of it', async () => {
    rules.types.delete(DEAL);
    start();
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await fetchList(DEAL, [rows(DEAL, 2)]);
    await fetchLabels(DEAL, { 'deal-1': 'One' });
    await fetchRecord(NOTE, row(NOTE, 'note-1'));
    await flush();
    const entries = await stored();
    expect(entries.map((e) => e.typeId)).toEqual([NOTE]);
    for (const [, , typeId] of calls.put ?? []) expect(typeId).not.toBe(DEAL);
  });

  it('versions() null writes nothing', async () => {
    rules.versionsNow = null;
    start();
    await client.fetchQuery({ queryKey: ['me'], queryFn: async () => ({ userId: 'u' }) });
    await client.fetchQuery({ queryKey: ['config'], queryFn: async () => ({}) });
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await flush();
    expect(count('put')).toBe(0);
    expect((await rawRows()).entries).toEqual([]);
  });

  it('enabled() false writes nothing', async () => {
    start({ ...rules, enabled: () => false });
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await flush();
    expect(count('put')).toBe(0);
  });

  it('an answer taken under other versions than those at the flush is not written', async () => {
    start();
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    rules.versionsNow = { permissionsVersion: 4, configVersion: 7 };
    await flush();
    expect(count('put')).toBe(0);
    await fetchRecord(DEAL, row(DEAL, 'deal-1', 2));
    await flush();
    expect((await stored()).map((e) => e.permissionsVersion)).toEqual([4]);
  });

  it('an optimistic setQueryData row is not written; the fetched answer stays', async () => {
    start();
    // A value only ever put there by hand.
    client.setQueryData(recordKey(TENANT, DEAL, 'hand'), row(DEAL, 'hand'));
    client.setQueryData(listKey(TENANT, { typeId: NOTE }), {
      pages: [{ rows: [row(NOTE, 'n')], nextCursor: null }],
      pageParams: [undefined],
    });
    await fetchRecord(DEAL, row(DEAL, 'deal-1', 1));
    // Fetched, then changed by hand before the flush: the hand-made value is not written.
    await fetchRecord(DEAL, row(DEAL, 'deal-2', 1));
    client.setQueryData(recordKey(TENANT, DEAL, 'deal-2'), row(DEAL, 'deal-2', 2));
    await flush();
    expect(await storedKeys()).toEqual([keyText(recordKey(TENANT, DEAL, 'deal-1'))]);

    // Written, then changed by hand: the copy keeps the fetched version.
    client.setQueryData(recordKey(TENANT, DEAL, 'deal-1'), row(DEAL, 'deal-1', 2));
    await flush();
    const entries = await stored();
    expect(entries.map((e) => e.items)).toEqual([[{ t: DEAL, i: 'deal-1', v: 1 }]]);
    expect(count('put')).toBe(1);
  });

  it('nothing of a type is written while a change of it is pending; it is after the refetch', async () => {
    start();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const mutation = client.getMutationCache().build(client, {
      mutationFn: async (_v: { typeId: string }) => {
        await gate;
        return null;
      },
    });
    const done = mutation.execute({ typeId: DEAL });
    await vi.advanceTimersByTimeAsync(0);
    expect(client.isMutating()).toBe(1);

    await fetchRecord(DEAL, row(DEAL, 'deal-1', 1));
    await fetchList(DEAL, [rows(DEAL, 2)]);
    await fetchRecord(NOTE, row(NOTE, 'note-1'));
    await flush();
    expect((await stored()).map((e) => e.typeId)).toEqual([NOTE]);

    // A fetch that settled before the change began is not written while it is pending either.
    release();
    await done;
    expect(client.isMutating()).toBe(0);
    const mutation2 = client.getMutationCache().build(client, {
      mutationFn: () => new Promise<null>(() => {}),
    });
    await fetchRecord(DEAL, row(DEAL, 'deal-3', 1));
    void mutation2.execute({ typeId: DEAL });
    await vi.advanceTimersByTimeAsync(0);
    await flush();
    expect((await stored()).map((e) => e.typeId)).toEqual([NOTE]);
    client.getMutationCache().remove(mutation2);
    expect(client.isMutating()).toBe(0);

    // The refetch that settles it is written.
    await fetchRecord(DEAL, row(DEAL, 'deal-1', 2));
    await flush();
    const deal = (await stored()).filter((e) => e.typeId === DEAL);
    expect(deal.map((e) => e.items)).toEqual([[{ t: DEAL, i: 'deal-1', v: 2 }]]);
  });

  it('a refused or failed write is swallowed and later flushes still write', async () => {
    const put = vi.spyOn(raw, 'put').mockRejectedValueOnce(new Error('QuotaExceededError'));
    start();
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await flush();
    expect(put).toHaveBeenCalledTimes(1);
    expect(await stored()).toEqual([]);
    put.mockRestore();
    await fetchRecord(DEAL, row(DEAL, 'deal-1', 2));
    await flush();
    expect((await stored()).map((e) => e.items[0]?.v)).toEqual([2]);
  });

  it('an entry above 1 MB sealed is not written, and its older entry goes', async () => {
    start();
    await fetchRecord(DEAL, row(DEAL, 'big', 1));
    await flush();
    expect(await stored()).toHaveLength(1);
    await fetchRecord(DEAL, row(DEAL, 'big', 2, { blob: 'x'.repeat(1024 * 1024) }));
    await flush();
    expect(await stored()).toEqual([]);
    expect(count('writeIndex')).toBe(2);
  });

  it('a stop during a flush writes nothing more', async () => {
    const realPut = raw.put.bind(raw);
    vi.spyOn(raw, 'put').mockImplementation(async (...args) => {
      const wrote = await realPut(...args);
      stop();
      return wrote;
    });
    start();
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await fetchRecord(DEAL, row(DEAL, 'deal-2'));
    await fetchRecord(DEAL, row(DEAL, 'deal-3'));
    await flush();
    expect(count('put')).toBe(1);
    expect(await stored()).toHaveLength(1);
  });

  it('versions that change during a flush stop its further writes', async () => {
    const realPut = raw.put.bind(raw);
    vi.spyOn(raw, 'put').mockImplementation(async (...args) => {
      const wrote = await realPut(...args);
      rules.versionsNow = { permissionsVersion: 4, configVersion: 7 };
      return wrote;
    });
    start();
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    await fetchRecord(DEAL, row(DEAL, 'deal-2'));
    await flush();
    expect(count('put')).toBe(1);
    expect((await stored()).map((e) => e.permissionsVersion)).toEqual([3]);
  });

  it('after stop nothing more is written', async () => {
    start();
    await fetchRecord(DEAL, row(DEAL, 'deal-1'));
    stop();
    await flush();
    expect(count('put')).toBe(0);
  });
});

describe('persistQueries: timing and rewrites', () => {
  it('many answers within 2 seconds give one flush, on disk about 2 seconds after the first', async () => {
    start();
    await fetchRecord(DEAL, row(DEAL, 'r-0'));
    await vi.advanceTimersByTimeAsync(500);
    await fetchRecord(DEAL, row(DEAL, 'r-1'));
    await fetchList(DEAL, [rows(DEAL, 3)]);
    await vi.advanceTimersByTimeAsync(1000);
    await fetchRecord(DEAL, row(DEAL, 'r-2'));
    await fetchRecord(NOTE, row(NOTE, 'n-0'));
    await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS - 1500 - 1);
    await idle();
    expect(count('put')).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    await idle();
    expect(count('put')).toBe(5);
    expect(count('writeIndex')).toBe(1);
    expect(count('evict')).toBe(1);
    expect(await stored()).toHaveLength(5);

    // Nothing new: no further flush.
    await flush();
    expect(count('put')).toBe(5);
    expect(count('writeIndex')).toBe(1);
  });

  it('an unchanged answer only touches its entry and does not rewrite the index', async () => {
    start();
    await fetchRecord(DEAL, row(DEAL, 'deal-1', 1));
    await fetchList(DEAL, [rows(DEAL, 2)]);
    await flush();
    expect(count('put')).toBe(2);
    expect(count('writeIndex')).toBe(1);
    const before = await stored();

    // The same answers again: structural sharing keeps the same objects.
    await vi.advanceTimersByTimeAsync(5000);
    await fetchRecord(DEAL, row(DEAL, 'deal-1', 1));
    await fetchList(DEAL, [rows(DEAL, 2)]);
    await flush();
    expect(count('put')).toBe(2);
    expect(count('touch')).toBe(1);
    expect(calls.touch?.[0]?.[0]).toHaveLength(2);
    expect(count('writeIndex')).toBe(1);
    const after = await stored();
    for (const entry of after) {
      const old = before.find((e) => keyText(e.queryKey) === keyText(entry.queryKey));
      expect(entry.storedAt).toBe(old?.storedAt);
      expect(entry.usedAt > (old?.usedAt ?? '')).toBe(true);
    }
  });

  it('a changed answer with the same items is put again without rewriting the index', async () => {
    start();
    await fetchRecord(DEAL, row(DEAL, 'deal-1', 1, { stage: 'new' }));
    await flush();
    await fetchRecord(DEAL, row(DEAL, 'deal-1', 1, { stage: 'won' }));
    await flush();
    expect(count('put')).toBe(2);
    expect(count('writeIndex')).toBe(1);
    const [entry] = await stored();
    expect((entry?.value as Row | undefined)?.values.stage).toBe('won');
  });
});
