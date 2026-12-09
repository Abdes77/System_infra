// The rule of the start from the copy, over many random copies and answers (T13AS11; design 2.5,
// 2.11; permissions §5.3): no row reaches a query client unless its id came back `same` (and is
// shown at the version the index carried, as its own entry stored it) or `changed` (and is
// shown as the row the server returned), always from an entry whose type digest equals the one
// `device.open` answered, of this tenant, under the answer's versions. Over a store on an
// in-memory IndexedDB (fake-indexeddb); a fixed seed makes every round repeatable.
import type { RecordRow } from '@erp/records/model';
import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { labelsKey, listKey, ME_KEY, recordKey } from '../../src/data/keys.ts';
import {
  bootDevice,
  type DeviceMe,
  type DeviceOpenAnswer,
  type EntryKind,
  type IndexItem,
  importDeviceKey,
  openDeviceStore,
  wipeAllDeviceCopies,
} from '../../src/index.ts';
import { meOf, row } from '../data/helpers.tsx';
import { rawKey } from './fake-idb.ts';

const TENANT = 't1';
const PROFILE = 't1:u1';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const TYPES = ['task', 'note', 'deal'];
const IDS = Array.from({ length: 10 }, (_, n) => `r${n}`);
const ROUNDS = 60;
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

/** A small repeatable random source (mulberry32). */
function randomOf(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T,>(list: readonly T[]): T => list[int(list.length)] as T;
  const chance = (p: number) => next() < p;
  const some = <T,>(list: readonly T[], p: number) => list.filter(() => chance(p));
  return { int, pick, chance, some };
}

interface Seed {
  key: QueryKey;
  kind: EntryKind;
  typeId: string;
  value: unknown;
  items: IndexItem[];
  digest: string;
  versions: typeof V;
}

const digestOf = (typeId: string, n: number) => `d-${typeId}-${n}`;
const idOf = (typeId: string, id: string) => `${typeId}:${id}`;
const rowOf = (typeId: string, id: string, version: number, title: string): RecordRow => ({
  ...row(id, { title }, version),
  typeId,
});
const listOf = (rows: RecordRow[]) => ({ pages: [{ rows, nextCursor: null }], pageParams: [null] });

/** One random past visit: entries of several kinds, types, digests and versions, some odd. */
function visit(r: ReturnType<typeof randomOf>): Seed[] {
  const seeds: Seed[] = [];
  const count = 4 + r.int(9);
  for (let n = 0; n < count; n++) {
    const typeId = r.pick(TYPES);
    const digest = digestOf(typeId, r.chance(0.8) ? 1 : 2);
    // Some entries were stored under other versions: the start never shows them.
    const versions = r.chance(0.1) ? { ...V, permissionsVersion: 2 } : V;
    const rowsOf = (ids: string[]) =>
      ids.map((id) => rowOf(typeId, id, 1 + r.int(3), `${typeId} ${id} of entry ${n}`));
    const kind = r.pick(['list', 'record', 'labels'] as const);
    if (kind === 'record') {
      const [stored] = rowsOf([r.pick(IDS)]) as [RecordRow];
      // Odd: an entry of another tenant's key, or a record whose id is not its key's.
      const tenant = r.chance(0.1) ? 't9' : TENANT;
      const keyId = r.chance(0.1) ? r.pick(IDS) : stored.id;
      seeds.push({
        key: recordKey(tenant, typeId, keyId),
        kind,
        typeId,
        value: stored,
        items: [{ t: typeId, i: stored.id, v: stored.version }],
        digest,
        versions,
      });
    } else if (kind === 'list') {
      const rows = rowsOf([...new Set(r.some(IDS, 0.4))]);
      seeds.push({
        key: listKey(TENANT, { typeId, limit: 10 + n }),
        // Odd: a list stored as the kind of a record.
        kind: r.chance(0.1) ? 'record' : 'list',
        typeId,
        value: listOf(rows),
        items: rows.map((x) => ({ t: typeId, i: x.id, v: x.version })),
        digest,
        versions,
      });
    } else {
      const ids = [...new Set(r.some(IDS, 0.4))];
      if (ids.length === 0) continue;
      seeds.push({
        key: labelsKey(TENANT, typeId, ids),
        kind,
        typeId,
        value: Object.fromEntries(ids.map((id) => [id, `${typeId} label ${id} of entry ${n}`])),
        items: ids.map((id) => ({ t: typeId, i: id, v: 1 + r.int(3) })),
        digest,
        versions,
      });
    }
  }
  return seeds;
}

/** A random answer of `device.open` for the index the visit wrote. */
function answerFor(
  r: ReturnType<typeof randomOf>,
  raw: string,
  index: IndexItem[],
): DeviceOpenAnswer {
  const types = TYPES.filter(() => r.chance(0.85)).map((typeId) => ({
    typeId,
    digest: digestOf(typeId, r.chance(0.8) ? 1 : 2),
    offDevice: [],
  }));
  const same = new Map<string, string[]>();
  const changed: RecordRow[] = [];
  for (const item of index) {
    const roll = r.int(10);
    if (roll < 5) same.set(item.t, [...(same.get(item.t) ?? []), item.i]);
    else if (roll < 7) {
      changed.push(rowOf(item.t, item.i, item.v + 1 + r.int(2), `changed ${item.t} ${item.i}`));
    }
    // Otherwise the id did not come back (deleted, or out of the user's reach).
  }
  // Now and then an id the index never held comes back changed: it shows only where an entry
  // holds it.
  if (r.chance(0.3)) changed.push(rowOf(r.pick(TYPES), r.pick(IDS), 7, 'changed elsewhere'));
  return {
    mode: 'device',
    storeId: STORE_ID,
    key: raw,
    fresh: false,
    me: ME,
    types,
    same: [...same].map(([typeId, ids]) => ({ typeId, ids })),
    changed,
    checkedAt: '2026-12-08T00:00:00.000Z',
  } as DeviceOpenAnswer;
}

/** A few real `setImmediate` turns, for IndexedDB work already under way. */
async function turns(n = 20): Promise<void> {
  for (let k = 0; k < n; k++) await new Promise<void>((resolve) => setImmediate(resolve));
}

let idle: (() => void)[] = [];

beforeEach(async () => {
  await wipeAllDeviceCopies();
  idle = [];
  vi.stubGlobal('requestIdleCallback', (run: () => void) => {
    idle.push(run);
    return idle.length;
  });
  vi.stubGlobal('cancelIdleCallback', () => undefined);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await wipeAllDeviceCopies();
});

it('shows no row whose id did not come back same at its stored version, or changed as returned, under an equal digest', async () => {
  let shownSame = 0;
  let shownChanged = 0;
  let refused = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const r = randomOf(0x13a0 + round);
    const where = `round ${round}`;
    await wipeAllDeviceCopies();

    // A past visit, sealed into the profile as the writer stores it.
    const { raw } = rawKey();
    const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
    await store.setProfile({ storeId: STORE_ID, branding: null });
    const seeds = new Map<string, Seed>();
    for (const seed of visit(r)) {
      const wrote = await store.put(seed.key, seed.kind, seed.typeId, seed.value, {
        ...seed.versions,
        items: seed.items,
        digest: seed.digest,
      });
      expect(wrote, where).toBe(true);
      seeds.set(JSON.stringify(seed.key), seed);
    }
    const all = [...seeds.values()];
    await store.writeLastScreen({ path: '/p/x', keys: r.some(all, 0.5).map((s) => [...s.key]) });
    const index = await store.writeIndex();
    const sent = new Map(index.map((item) => [idOf(item.t, item.i), item.v]));

    // The next start, with a random answer.
    const confirmed = answerFor(r, raw, index);
    const boot = await bootDevice({ open: async () => confirmed });
    expect(boot, where).not.toBeNull();
    if (!boot) continue;
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } },
    });
    boot.hydrate(client);
    for (const run of idle.splice(0)) run();
    // The store runs one operation at a time: once this one answers, the restore has run.
    await boot.store.lastScreen();
    await turns();

    const digests = new Map(confirmed.types.map((t) => [t.typeId, t.digest]));
    const same = new Set(confirmed.same.flatMap((s) => s.ids.map((id) => idOf(s.typeId, id))));
    const changed = new Map(confirmed.changed.map((x) => [idOf(x.typeId, x.id), x]));

    for (const query of client.getQueryCache().getAll()) {
      const data = query.state.data;
      if (JSON.stringify(query.queryKey) === JSON.stringify(ME_KEY)) {
        expect(data, where).toEqual(confirmed.me);
        continue;
      }
      // Every other key is the key of a stored entry that passed: this tenant, its own kind,
      // the answer's versions and an equal digest.
      const seed = seeds.get(JSON.stringify(query.queryKey));
      expect(seed, `${where}: ${JSON.stringify(query.queryKey)} was never stored`).toBeDefined();
      if (!seed) continue;
      const [, tenant, typeId, part] = seed.key as unknown[];
      expect([tenant, part, seed.versions], where).toEqual([TENANT, seed.kind, V]);
      expect(digests.get(seed.typeId), where).toBe(seed.digest);
      expect(typeId, where).toBe(seed.typeId);

      const held = new Map(seed.items.map((item) => [item.i, item.v]));
      const storedRows =
        seed.kind === 'list'
          ? ((seed.value as ReturnType<typeof listOf>).pages[0]?.rows ?? [])
          : seed.kind === 'record'
            ? [seed.value as RecordRow]
            : [];
      const storedRow = (id: string) => storedRows.find((x) => x.id === id);
      const shown: RecordRow[] =
        seed.kind === 'list'
          ? (data as ReturnType<typeof listOf>).pages.flatMap((p) => p.rows)
          : seed.kind === 'record'
            ? [data as RecordRow]
            : [];

      for (const x of shown) {
        const id = idOf(seed.typeId, x.id);
        const fresh = changed.get(id);
        if (fresh) {
          expect(x, `${where}: ${id}`).toEqual(fresh);
          shownChanged += 1;
          continue;
        }
        expect(same.has(id), `${where}: ${id} did not come back same`).toBe(true);
        expect(sent.get(id), `${where}: ${id}`).toBe(x.version);
        expect(held.get(x.id), `${where}: ${id}`).toBe(x.version);
        expect(x, `${where}: ${id}`).toEqual(storedRow(x.id));
        shownSame += 1;
      }
      if (seed.kind === 'labels') {
        for (const [labelled, label] of Object.entries(data as Record<string, string>)) {
          const id = idOf(seed.typeId, labelled);
          expect(changed.has(id), `${where}: label of changed ${id}`).toBe(false);
          expect(same.has(id), `${where}: label of ${id}`).toBe(true);
          expect(sent.get(id), `${where}: ${id}`).toBe(held.get(labelled));
          expect(label, where).toBe((seed.value as Record<string, string>)[labelled]);
          shownSame += 1;
        }
      }
    }
    // And every stored row that met the rule was not refused for nothing: count the refusals of
    // the visit, so the rounds are known to exercise both sides.
    for (const seed of all) {
      if (client.getQueryState(seed.key)?.data === undefined) refused += 1;
    }
    await boot.wipe();
  }
  expect(shownSame).toBeGreaterThan(50);
  expect(shownChanged).toBeGreaterThan(20);
  expect(refused).toBeGreaterThan(20);
}, 120_000);
