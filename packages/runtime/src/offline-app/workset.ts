// The working sets of an enrolled device (docs/design/part-21.md 2.7, 3.2, 4.3; Q21.42): for each
// working set of `offline.policy`, the newest `maxRows` records of the type that the user may read,
// downloaded through `records.list` under the user's own rights, without the values of off-device
// fields, and sealed under the device key: chunks of rows in the store `rows`, one manifest per
// type in `worksets`, each bound to its profile, type and chunk by its additional data. Readable at
// rest: profile names, type ids, chunk numbers and sizes.
//
// Everything is sealed outside a transaction (a transaction ends while Web Crypto works), and one
// transaction writes a type's chunks together with its manifest: a reader never sees half a type.
// A failed download writes nothing. The work of one type runs one call after another, so a change
// applied during a download lands on what the download stored; writes run one at a time, because
// each takes its room under the cap from what the others left. `wipe` waits for neither: what was
// called before it writes nothing afterwards. Nothing here logs.
import type { TenantContract } from '@erp/api-contract';
import type { RecordRow } from '@erp/records/model';
import type { ContractRouterClient } from '@orpc/contract';
import { seal, toBase64url, unseal } from '../device/crypto.ts';
import {
  OFFLINE_ROWS_CAP_BYTES,
  OFFLINE_WORKSET_CHUNK_ROWS,
  offlineRowsAad,
  offlineWorksetAad,
  ROWS_STORE,
  type RowsChunkRow,
  type Sealed,
  WORKSETS_STORE,
  type WorksetRow,
} from '../device/format.ts';
import { req, transact, walk } from '../device/idb.ts';
import { stripRow } from '../device/persist.ts';
import { deviceDatabase } from '../device/store.ts';

type Client = ContractRouterClient<TenantContract>;

/** The most rows `records.list` is asked for at once. */
const PAGE_ROWS = 200;
/** How often a change is applied again when another tab wrote the type in between. */
const WRITE_TRIES = 5;

/** The calls of the tenant API the working sets use. */
export interface WorkingSetApi {
  records: Pick<Client['records'], 'list'>;
  /** The re-checks that keep the sets fresh ask it; the download does not. */
  offline?: Pick<Client['offline'], 'check'>;
}

/** The answer of `offline.policy`, as far as the working sets read it. */
export type WorkingSetPolicy = Pick<
  Awaited<ReturnType<Client['offline']['policy']>>,
  'eligible' | 'workingSets'
>;
export type WorkingSet = WorkingSetPolicy['workingSets'][number];
/** A type as `offline.check` and `device.open` answer it. */
export type WorkingSetType = Awaited<ReturnType<Client['offline']['check']>>['types'][number];

/** What a type's sealed manifest holds. Times are UTC ISO. */
export interface WorkingSetManifest {
  /** The type's digest at the download. */
  digest: string;
  /** SHA-256 of the set's `filter` and `maxRows` at the download. */
  ruleDigest: string;
  /** The type's off-device fields at the download, sorted: the type digest does not cover them. */
  offDevice: string[];
  downloadedAt: string;
  checkedAt: string;
  /** How many chunks the type has in `rows`. */
  chunks: number;
  maxRows: number;
  /** How many rows were left out, the oldest first, to stay within the cap. */
  cut: number;
  /** The rows kept, newest change first, each with the chunk that holds it. */
  ids: { id: string; version: number; updatedAt: string; chunk: number }[];
}

/** What one `syncAll` did, by type id. */
export interface WorkingSetSync {
  downloaded: string[];
  deleted: string[];
  /** Types whose download, write or deletion failed; what they held before is still there. */
  failed: string[];
}

export interface WorkingSetsOptions {
  api: WorkingSetApi;
  /** `<tenant id>:<user id>`. */
  profile: string;
  /** The device key (`unwrapDeviceKey`). */
  deviceKey: CryptoKey;
  /** Epoch milliseconds. */
  now: () => number;
  /** The most bytes the profile's working sets keep; default `OFFLINE_ROWS_CAP_BYTES`. */
  capBytes?: number;
}

export interface WorkingSets {
  /**
   * Makes the device hold what `policy` says (nothing is done unless it is `eligible`): deletes
   * every type that is no longer in the policy or in `types`, and downloads each set that has no
   * manifest or whose type digest, off-device fields or rule changed. One type's failure does not
   * stop the others.
   */
  syncAll(policy: WorkingSetPolicy, types: readonly WorkingSetType[]): Promise<WorkingSetSync>;
  /** Downloads one set and replaces the type's rows. Rejects, and keeps the old rows, on failure. */
  syncType(set: WorkingSet, type: WorkingSetType): Promise<void>;
  /** The type's rows, newest change first; null when the device keeps no set of the type. */
  rows(typeId: string): Promise<RecordRow[] | null>;
  manifest(typeId: string): Promise<WorkingSetManifest | null>;
  typeIds(): Promise<string[]>;
  /** The sealed bytes of the profile's chunks and manifests. */
  bytes(): Promise<number>;
  /**
   * Puts `changed` (rows of the type; new ids are added) into the type's set and takes `dropped`
   * out, then trims to `maxRows` and the cap, the oldest first. A row older than the version kept
   * is ignored: a download overtook it. False, and nothing written, without a set of `type.digest`
   * and `type.offDevice`: such a set is downloaded again, not patched.
   */
  replaceRows(
    typeId: string,
    changed: readonly RecordRow[],
    dropped: readonly string[],
    type: WorkingSetType,
  ): Promise<boolean>;
  /** Notes in the type's manifest that its rows were checked at `at` (UTC ISO). */
  stampChecked(typeId: string, at: string): Promise<void>;
  /** Deletes every working set of this profile. */
  wipe(): Promise<void>;
}

/** A type's stored rows, as one transaction read them. */
interface HeldSet {
  row: WorksetRow;
  chunks: Map<number, RowsChunkRow>;
  manifest: WorkingSetManifest;
}

/** What one transaction writes for a type. */
interface SetWrite {
  manifest: Sealed;
  chunks: Map<number, Sealed>;
  /** The chunks to delete first; `'all'`: every one the type has. */
  removes: Iterable<number> | 'all';
}

type Entry = WorkingSetManifest['ids'][number];

const sealedBytes = (sealed: Sealed): number => sealed.iv.length + sealed.data.length;

const sameSealed = (a: Sealed, b: Sealed): boolean => a.iv === b.iv && a.data === b.data;

const newestFirst = (a: Entry, b: Entry): number =>
  Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

const entryOf = (row: RecordRow, chunk: number): Entry => ({
  id: row.id,
  version: row.version,
  updatedAt: row.updatedAt,
  chunk,
});

/** The row as it is stored: without the values of `off` (T13A's rule). */
const stripped = (row: RecordRow, off: readonly string[]): RecordRow =>
  stripRow(row as unknown as Parameters<typeof stripRow>[0], off) as unknown as RecordRow;

const sortedFields = (fields: readonly string[]): string[] => [...new Set(fields)].sort();

/** Whether the type is still as it was at the download: its digest and its off-device fields. */
function sameType(held: WorkingSetManifest, type: WorkingSetType): boolean {
  const off = sortedFields(type.offDevice);
  return (
    held.digest === type.digest &&
    held.offDevice.length === off.length &&
    held.offDevice.every((field, at) => field === off[at])
  );
}

/** About how many bytes `value` takes inside a sealed list: its JSON and a comma, as base64. */
const sealedShare = (value: unknown): number =>
  Math.ceil(((new TextEncoder().encode(JSON.stringify(value)).length + 1) * 4) / 3);

function isManifest(value: unknown): value is WorkingSetManifest {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.digest === 'string' &&
    typeof v.ruleDigest === 'string' &&
    Array.isArray(v.offDevice) &&
    typeof v.downloadedAt === 'string' &&
    typeof v.checkedAt === 'string' &&
    Number.isInteger(v.chunks) &&
    Number.isInteger(v.maxRows) &&
    Number.isInteger(v.cut) &&
    Array.isArray(v.ids)
  );
}

/**
 * The same text however the keys of a JSON value are ordered. The imports rules keep
 * `@erp/workflow`'s `canonicalJson` out of this package.
 */
function canonicalText(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}

async function ruleDigestOf(set: WorkingSet): Promise<string> {
  const text = canonicalText({ filter: set.filter, maxRows: set.maxRows });
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toBase64url(new Uint8Array(hash));
}

export function createWorkingSets(options: WorkingSetsOptions): WorkingSets {
  const { api, profile, deviceKey, now, capBytes = OFFLINE_ROWS_CAP_BYTES } = options;
  if (profile === '') throw new TypeError('createWorkingSets: the profile name is empty.');
  /** Grows with every `wipe`; work of an earlier one writes nothing. */
  let wipes = 0;
  const tails = new Map<string, Promise<void>>();

  /** Runs `work` after everything called before it under the same key. */
  function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
    const run = (tails.get(key) ?? Promise.resolve()).then(work);
    const tail = run.then(
      () => {},
      () => {},
    );
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run;
  }

  const TYPE_TURN = 'type:';
  const typeTurn = <T>(typeId: string, work: () => Promise<T>) =>
    inTurn(`${TYPE_TURN}${typeId}`, work);
  const writeTurn = <T>(work: () => Promise<T>) => inTurn('write', work);

  const ofProfile = () => IDBKeyRange.bound([profile], [profile, []]);
  const ofType = (typeId: string) => IDBKeyRange.bound([profile, typeId], [profile, typeId, []]);

  const sealRows = (typeId: string, chunk: number, rows: RecordRow[]) =>
    seal(deviceKey, rows, offlineRowsAad(profile, typeId, chunk));
  const sealManifest = (typeId: string, manifest: WorkingSetManifest) =>
    seal(deviceKey, manifest, offlineWorksetAad(profile, typeId));

  async function openManifest(row: WorksetRow): Promise<WorkingSetManifest | null> {
    const value = await unseal(deviceKey, row.sealed, offlineWorksetAad(profile, row.typeId));
    return isManifest(value) ? value : null;
  }

  async function openRows(row: RowsChunkRow): Promise<RecordRow[] | null> {
    const aad = offlineRowsAad(profile, row.typeId, row.chunk);
    const value = await unseal(deviceKey, row.sealed, aad);
    return Array.isArray(value) ? (value as RecordRow[]) : null;
  }

  async function readSet(typeId: string): Promise<HeldSet | null> {
    const db = await deviceDatabase();
    const read = await transact(db, [WORKSETS_STORE, ROWS_STORE], 'readonly', async (tx) => {
      const sets = tx.objectStore(WORKSETS_STORE);
      const row = await req<WorksetRow | undefined>(sets.get([profile, typeId]));
      const rows = tx.objectStore(ROWS_STORE);
      return { row, chunks: await req<RowsChunkRow[]>(rows.getAll(ofType(typeId))) };
    });
    if (!read.row) return null;
    const manifest = await openManifest(read.row);
    if (!manifest) return null;
    return {
      row: read.row,
      chunks: new Map(read.chunks.map((chunk) => [chunk.chunk, chunk])),
      manifest,
    };
  }

  /**
   * One transaction: the type's chunks and its manifest. False, and nothing written, after a wipe
   * or when `expected` is no longer the stored manifest.
   */
  async function writeSet(
    typeId: string,
    since: number,
    change: SetWrite,
    expected?: Sealed,
  ): Promise<boolean> {
    const db = await deviceDatabase();
    return transact(db, [WORKSETS_STORE, ROWS_STORE], 'readwrite', async (tx) => {
      if (wipes !== since) return false;
      const sets = tx.objectStore(WORKSETS_STORE);
      if (expected) {
        const held = await req<WorksetRow | undefined>(sets.get([profile, typeId]));
        if (!held || !sameSealed(held.sealed, expected)) return false;
      }
      const rows = tx.objectStore(ROWS_STORE);
      if (change.removes === 'all') await req(rows.delete(ofType(typeId)));
      else {
        for (const chunk of change.removes) await req(rows.delete([profile, typeId, chunk]));
      }
      for (const [chunk, sealed] of change.chunks) {
        const row: RowsChunkRow = { profile, typeId, chunk, sealed, bytes: sealedBytes(sealed) };
        await req(rows.put(row));
      }
      const { manifest } = change;
      const row: WorksetRow = { profile, typeId, sealed: manifest, bytes: sealedBytes(manifest) };
      await req(sets.put(row));
      return true;
    });
  }

  /** Deletes a type's set; true when there was one. */
  async function removeSet(typeId: string, since: number): Promise<boolean> {
    const db = await deviceDatabase();
    return transact(db, [WORKSETS_STORE, ROWS_STORE], 'readwrite', async (tx) => {
      if (wipes !== since) return false;
      const sets = tx.objectStore(WORKSETS_STORE);
      const held = await req(sets.count([profile, typeId]));
      await req(sets.delete([profile, typeId]));
      await req(tx.objectStore(ROWS_STORE).delete(ofType(typeId)));
      return held > 0;
    });
  }

  /** The sealed bytes of the profile's rows in both stores, those of type `except` left out. */
  async function bytesOfSets(except: string | null): Promise<number> {
    const db = await deviceDatabase();
    return transact(db, [WORKSETS_STORE, ROWS_STORE], 'readonly', async (tx) => {
      let total = 0;
      for (const store of [WORKSETS_STORE, ROWS_STORE]) {
        await walk(tx.objectStore(store).openCursor(ofProfile()), (cursor) => {
          const row = cursor.value as WorksetRow | RowsChunkRow;
          if (row.typeId !== except) total += row.bytes;
          return undefined;
        });
      }
      return total;
    });
  }

  async function storedTypeIds(): Promise<string[]> {
    const db = await deviceDatabase();
    const keys = await transact(db, [WORKSETS_STORE], 'readonly', (tx) =>
      req(tx.objectStore(WORKSETS_STORE).getAllKeys(ofProfile())),
    );
    return keys.map((key) => (key as [string, string])[1]);
  }

  /** The rows the set names, up to `maxRows`, off-device values removed; null after a wipe. */
  async function download(
    set: WorkingSet,
    type: WorkingSetType,
    since: number,
  ): Promise<RecordRow[] | null> {
    const rows: RecordRow[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      if (wipes !== since) return null;
      const page: Awaited<ReturnType<WorkingSetApi['records']['list']>> = await api.records.list({
        typeId: set.typeId,
        ...(set.filter === null ? {} : { filter: set.filter }),
        sort: [{ field: 'updatedAt', dir: 'desc' }],
        limit: PAGE_ROWS,
        ...(cursor === null ? {} : { cursor }),
      });
      for (const row of page.rows) {
        if (rows.length >= set.maxRows) break;
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        rows.push(stripped(row, type.offDevice));
      }
      cursor = page.nextCursor;
    } while (cursor !== null && rows.length < set.maxRows);
    return rows;
  }

  /**
   * Seals the newest of `rows` that fit into `budget`, in chunks, with their manifest; null when
   * not even a manifest without rows fits.
   */
  async function fit(
    typeId: string,
    rows: RecordRow[],
    head: Omit<WorkingSetManifest, 'chunks' | 'cut' | 'ids'>,
    budget: number,
  ): Promise<{ manifest: Sealed; chunks: Map<number, Sealed> } | null> {
    /** Full chunks are the same however many rows are kept, so each is sealed once. */
    const full: Sealed[] = [];
    async function lay(keep: number) {
      const chunks = new Map<number, Sealed>();
      const ids: Entry[] = [];
      let bytes = 0;
      for (let chunk = 0; chunk * OFFLINE_WORKSET_CHUNK_ROWS < keep; chunk++) {
        const from = chunk * OFFLINE_WORKSET_CHUNK_ROWS;
        const part = rows.slice(from, Math.min(keep, from + OFFLINE_WORKSET_CHUNK_ROWS));
        const whole = part.length === OFFLINE_WORKSET_CHUNK_ROWS;
        const sealed = (whole ? full[chunk] : undefined) ?? (await sealRows(typeId, chunk, part));
        if (whole) full[chunk] = sealed;
        chunks.set(chunk, sealed);
        bytes += sealedBytes(sealed);
        ids.push(...part.map((row) => entryOf(row, chunk)));
      }
      const cut = rows.length - keep;
      const manifest = await sealManifest(typeId, { ...head, chunks: chunks.size, cut, ids });
      return { manifest, chunks, bytes: bytes + sealedBytes(manifest) };
    }
    const all = await lay(rows.length);
    if (all.bytes <= budget) return all;
    let best: Awaited<ReturnType<typeof lay>> | null = null;
    let low = 0;
    let high = rows.length - 1;
    while (low <= high) {
      const keep = Math.floor((low + high) / 2);
      const laid = await lay(keep);
      if (laid.bytes <= budget) {
        best = laid;
        low = keep + 1;
      } else high = keep - 1;
    }
    return best;
  }

  /** Downloads a set and replaces the type's rows; true when it wrote them. */
  async function replaceSet(
    set: WorkingSet,
    type: WorkingSetType,
    since: number,
  ): Promise<boolean> {
    if (set.typeId !== type.typeId) throw new TypeError('syncType: the set and the type differ.');
    const ruleDigest = await ruleDigestOf(set);
    const at = new Date(now()).toISOString();
    const rows = await download(set, type, since);
    if (!rows) return false;
    return writeTurn(async () => {
      if (wipes !== since) return false;
      const head = {
        digest: type.digest,
        ruleDigest,
        offDevice: sortedFields(type.offDevice),
        downloadedAt: at,
        checkedAt: at,
        maxRows: set.maxRows,
      };
      const budget = capBytes - (await bytesOfSets(set.typeId));
      const laid = await fit(set.typeId, rows, head, budget);
      if (!laid) {
        await removeSet(set.typeId, since);
        return false;
      }
      return writeSet(set.typeId, since, { ...laid, removes: 'all' });
    });
  }

  /**
   * What `replaceRows` writes over `held`: the touched chunks and the manifest. Null when the
   * change cannot be applied (a chunk does not open) or nothing at all fits under the cap.
   */
  async function patch(
    typeId: string,
    held: HeldSet,
    changed: readonly RecordRow[],
    dropped: readonly string[],
    off: readonly string[],
    budget: number,
  ): Promise<SetWrite | null> {
    const { manifest } = held;
    const entries = new Map(manifest.ids.map((entry) => [entry.id, entry]));
    const touched = new Set<number>();
    for (const id of dropped) {
      const entry = entries.get(id);
      if (entry) touched.add(entry.chunk);
      entries.delete(id);
    }
    const gone = new Set(dropped);
    const incoming = new Map<string, RecordRow>();
    for (const row of changed) {
      if (row.typeId !== typeId || gone.has(row.id)) continue;
      const known = entries.get(row.id);
      if (known && row.version < known.version) continue;
      incoming.set(row.id, stripped(row, off));
      // A new id gets its chunk below, once it is known to be among the newest.
      const chunk = known?.chunk ?? -1;
      if (chunk >= 0) touched.add(chunk);
      entries.set(row.id, entryOf(row, chunk));
    }
    const order = [...entries.values()].sort(newestFirst);
    for (const entry of order.splice(manifest.maxRows)) {
      if (entry.chunk >= 0) touched.add(entry.chunk);
    }

    const counts = new Map<number, number>([...held.chunks.keys()].map((chunk) => [chunk, 0]));
    for (const { chunk } of order) {
      if (chunk >= 0) counts.set(chunk, (counts.get(chunk) ?? 0) + 1);
    }
    let next = Math.max(-1, ...counts.keys()) + 1;
    for (const [at, entry] of order.entries()) {
      if (entry.chunk >= 0) continue;
      let chunk = [...counts].find(([, count]) => count < OFFLINE_WORKSET_CHUNK_ROWS)?.[0];
      if (chunk === undefined) chunk = next++;
      counts.set(chunk, (counts.get(chunk) ?? 0) + 1);
      order[at] = { ...entry, chunk };
      touched.add(chunk);
    }

    const sizes = new Map([...held.chunks].map(([chunk, row]) => [chunk, row.bytes]));
    const puts = new Map<number, Sealed>();
    const removes = new Set<number>();
    const opened = new Map<number, Map<string, RecordRow>>();

    /** The rows chunk `chunk` held before this change, by id. */
    async function before(chunk: number): Promise<Map<string, RecordRow> | null> {
      let rows = opened.get(chunk);
      if (!rows) {
        const row = held.chunks.get(chunk);
        const read = row ? await openRows(row) : [];
        if (!read) return null;
        rows = new Map(read.map((r) => [r.id, r]));
        opened.set(chunk, rows);
      }
      return rows;
    }

    /** Seals what `order` now puts into `chunk`; false when an older row of it is missing. */
    async function reseal(chunk: number): Promise<boolean> {
      const rows: RecordRow[] = [];
      for (const entry of order) {
        if (entry.chunk !== chunk) continue;
        const row = incoming.get(entry.id) ?? (await before(chunk))?.get(entry.id);
        if (!row) return false;
        rows.push(row);
      }
      if (rows.length === 0) {
        puts.delete(chunk);
        sizes.delete(chunk);
        if (held.chunks.has(chunk)) removes.add(chunk);
        return true;
      }
      const sealed = await sealRows(typeId, chunk, rows);
      puts.set(chunk, sealed);
      sizes.set(chunk, sealedBytes(sealed));
      return true;
    }

    for (const chunk of touched) if (!(await reseal(chunk))) return null;
    let cut = manifest.cut;
    for (;;) {
      const chunks = sizes.size;
      const sealed = await sealManifest(typeId, { ...manifest, chunks, cut, ids: order });
      let total = sealedBytes(sealed);
      for (const bytes of sizes.values()) total += bytes;
      if (total <= budget) return { manifest: sealed, chunks: puts, removes };
      if (order.length === 0) return null;
      // The oldest go, by their own sizes: one large old row must not cost many newer ones.
      const lost = new Set<number>();
      for (let over = total - budget; over > 0; ) {
        const entry = order.pop();
        if (!entry) break;
        const row = incoming.get(entry.id) ?? (await before(entry.chunk))?.get(entry.id);
        if (!row) return null;
        over -= sealedShare(row) + sealedShare(entry);
        lost.add(entry.chunk);
        cut++;
      }
      for (const chunk of lost) if (!(await reseal(chunk))) return null;
    }
  }

  /** Applies a change to a stored set, again while another tab writes it in between. */
  function change(
    typeId: string,
    compute: (held: HeldSet) => Promise<SetWrite | null>,
  ): Promise<boolean> {
    const since = wipes;
    return typeTurn(typeId, () =>
      writeTurn(async () => {
        for (let attempt = 0; attempt < WRITE_TRIES; attempt++) {
          if (wipes !== since) return false;
          const held = await readSet(typeId);
          if (!held) return false;
          const write = await compute(held);
          if (!write) return false;
          if (await writeSet(typeId, since, write, held.row.sealed)) return true;
        }
        return false;
      }),
    );
  }

  async function manifestOf(typeId: string): Promise<WorkingSetManifest | null> {
    const db = await deviceDatabase();
    const row = await transact(db, [WORKSETS_STORE], 'readonly', (tx) =>
      req<WorksetRow | undefined>(tx.objectStore(WORKSETS_STORE).get([profile, typeId])),
    );
    return row ? openManifest(row) : null;
  }

  return {
    async syncAll(policy, types) {
      const done: WorkingSetSync = { downloaded: [], deleted: [], failed: [] };
      if (!policy.eligible) return done;
      const since = wipes;
      const byId = new Map(types.map((type) => [type.typeId, type]));
      const wanted = new Set(
        policy.workingSets.map((set) => set.typeId).filter((typeId) => byId.has(typeId)),
      );
      // Deletions first: they free room under the cap. A type still being downloaded counts too.
      const running = [...tails.keys()]
        .filter((key) => key.startsWith(TYPE_TURN))
        .map((key) => key.slice(TYPE_TURN.length));
      for (const typeId of new Set([...running, ...(await storedTypeIds())])) {
        if (wanted.has(typeId)) continue;
        try {
          if (await typeTurn(typeId, () => removeSet(typeId, since))) done.deleted.push(typeId);
        } catch {
          done.failed.push(typeId);
        }
      }
      for (const set of policy.workingSets) {
        const type = byId.get(set.typeId);
        if (!type || wipes !== since) continue;
        try {
          const wrote = await typeTurn(set.typeId, async () => {
            const held = await manifestOf(set.typeId);
            const same =
              held !== null &&
              sameType(held, type) &&
              held.ruleDigest === (await ruleDigestOf(set));
            return same ? false : replaceSet(set, type, since);
          });
          if (wrote) done.downloaded.push(set.typeId);
        } catch {
          done.failed.push(set.typeId);
        }
      }
      return done;
    },

    async syncType(set, type) {
      const since = wipes;
      await typeTurn(set.typeId, () => replaceSet(set, type, since));
    },

    async rows(typeId) {
      const held = await readSet(typeId);
      if (!held) return null;
      const { manifest } = held;
      // Every row was cut: an empty list would say the type has no records.
      if (manifest.ids.length === 0 && manifest.cut > 0) return null;
      const byId = new Map<string, RecordRow>();
      for (const chunk of held.chunks.values()) {
        const rows = await openRows(chunk);
        if (!rows) return null;
        for (const row of rows) byId.set(row.id, row);
      }
      const all: RecordRow[] = [];
      for (const { id } of manifest.ids) {
        const row = byId.get(id);
        if (!row) return null;
        all.push(row);
      }
      return all;
    },

    manifest: manifestOf,
    typeIds: storedTypeIds,
    bytes: () => bytesOfSets(null),

    replaceRows(typeId, changed, dropped, type) {
      return change(typeId, async (held) => {
        if (type.typeId !== typeId || !sameType(held.manifest, type)) return null;
        const budget = capBytes - (await bytesOfSets(typeId));
        return patch(typeId, held, changed, dropped, type.offDevice, budget);
      });
    },

    async stampChecked(typeId, at) {
      await change(typeId, async (held) => ({
        manifest: await sealManifest(typeId, { ...held.manifest, checkedAt: at }),
        chunks: new Map(),
        removes: [],
      }));
    },

    async wipe() {
      wipes++;
      const db = await deviceDatabase();
      await transact(db, [WORKSETS_STORE, ROWS_STORE], 'readwrite', async (tx) => {
        await req(tx.objectStore(WORKSETS_STORE).delete(ofProfile()));
        await req(tx.objectStore(ROWS_STORE).delete(ofProfile()));
      });
    },
  };
}
