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
//
// `createWorksetFreshness` keeps the sets correct while online and is the one path that renews the
// window (2.5, 2.6, 2.8; Q21.43); `workset-schedule.ts` says when it runs.
//
// The re-check. `recheckAll` sends every stored id with its version to `offline.check`, in slices,
// one call at a time, and at least one call; the rows of T13A's entries too (`entries.ts`), because
// the window it renews is theirs as well. What the server does not give back leaves the store,
// what it gives back changed replaces the row, and a set whose type changed (its digest or its
// off-device fields) is deleted before it is downloaded again: its rows may hold what the user no
// longer sees (permissions §5.3). Only after all of it is stored does an `active` answer renew the
// window. Any other grant ends the freshness here and goes to the wipe rules (`onGrant`).
// Nothing an answer brought is stored, and no grant is applied, before the server said that the
// session still is this profile's (`session`): the browser's cookie may be somebody else's by now.
// A set is of the `permissionsVersion` it was downloaded under; another one wipes every set (2.16).
//
// The feed. `onFeedAnswer` checks the ids an answer lists, and downloads again what it cannot list.
//
// Checks run one after another, and so do downloads. A check is asked while a download runs, so a
// revocation is heard then too; only what it stores waits for a download of the same type, and the
// checks behind it with it. Every call has a time limit, so none holds up the others for good.
import type { TenantContract } from '@erp/api-contract';
import type { Scope } from '@erp/records/expr';
import type { RecordRow, RecordTypeDef } from '@erp/records/model';
import type { ContractRouterClient } from '@orpc/contract';
import { OfflineError } from '../data/errors.ts';
import { answerNamesSubject, type FeedAnswer } from '../data/feed.ts';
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
import { filterHolds } from '../offline/local.ts';
import type { QueueProfile } from '../offline/queue.ts';
import { copiedItems, copyOf, patchCopy } from './entries.ts';
import { loadGrant, type OfflineCheckAnswer, saveStamp } from './grant.ts';

type Client = ContractRouterClient<TenantContract>;

/** The most rows `records.list` is asked for at once. */
const PAGE_ROWS = 200;
/** How long one page of a download may take: one that hangs would hold up everything behind it. */
const PAGE_TIMEOUT_MS = 60_000;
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
  /** The user's `permissionsVersion` at the download. */
  permissionsVersion?: number;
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

/** What a download is told by whoever asks for it for a signed-in user. */
export interface DownloadGuard {
  /** The rights the download runs under, noted in the manifest. */
  permissionsVersion?: number | undefined;
  /**
   * Asked once the rows have come and before they are stored; a rejection drops them: the browser's
   * session may be somebody else's by now (a sign-in in another tab).
   */
  confirm: () => Promise<void>;
}

export interface WorkingSets {
  /**
   * Makes the device hold what `policy` says (nothing is done unless it is `eligible`): deletes
   * every type that is no longer in the policy or in `types`, and downloads each set that has no
   * manifest or whose type digest, off-device fields or rule changed. One type's failure does not
   * stop the others.
   */
  syncAll(
    policy: WorkingSetPolicy,
    types: readonly WorkingSetType[],
    guard?: DownloadGuard,
  ): Promise<WorkingSetSync>;
  /** Downloads one set and replaces the type's rows. Rejects, and keeps the old rows, on failure. */
  syncType(set: WorkingSet, type: WorkingSetType, guard?: DownloadGuard): Promise<void>;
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
  /**
   * Deletes the type's set; with `unless`, only a set that is not of its digest and off-device
   * fields. True when it deleted one.
   */
  remove(typeId: string, unless?: WorkingSetType): Promise<boolean>;
  /**
   * What was called before writes nothing afterwards, and a page being asked for is given up;
   * resolves once the last write has ended.
   */
  cancel(): Promise<void>;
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
  /** Grows with every `wipe` and `cancel`; work of an earlier one writes nothing. */
  let wipes = 0;
  /** The pages being asked for. */
  const asking = new Set<AbortController>();
  /** The writes under way. */
  const writing = new Set<Promise<unknown>>();
  function written<T>(write: Promise<T>): Promise<T> {
    writing.add(write);
    const over = () => void writing.delete(write);
    write.then(over, over);
    return write;
  }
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
    const write = transact(db, [WORKSETS_STORE, ROWS_STORE], 'readwrite', async (tx) => {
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
    return written(write);
  }

  /** Deletes a type's set; true when there was one. */
  async function removeSet(typeId: string, since: number): Promise<boolean> {
    const db = await deviceDatabase();
    const write = transact(db, [WORKSETS_STORE, ROWS_STORE], 'readwrite', async (tx) => {
      if (wipes !== since) return false;
      const sets = tx.objectStore(WORKSETS_STORE);
      const held = await req(sets.count([profile, typeId]));
      await req(sets.delete([profile, typeId]));
      await req(tx.objectStore(ROWS_STORE).delete(ofType(typeId)));
      return held > 0;
    });
    return written(write);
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

  /** One page of a download; rejects after `PAGE_TIMEOUT_MS` and when `cancel` gives it up. */
  async function askPage(input: Parameters<WorkingSetApi['records']['list']>[0]) {
    const abort = new AbortController();
    const { signal } = abort;
    const timer = setTimeout(
      () => abort.abort(new DOMException('timeout', 'TimeoutError')),
      PAGE_TIMEOUT_MS,
    );
    asking.add(abort);
    const over = new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    try {
      return await Promise.race([api.records.list(input, { signal }), over]);
    } finally {
      clearTimeout(timer);
      asking.delete(abort);
    }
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
      const page: Awaited<ReturnType<WorkingSetApi['records']['list']>> = await askPage({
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
    guard: DownloadGuard | undefined,
  ): Promise<boolean> {
    if (set.typeId !== type.typeId) throw new TypeError('syncType: the set and the type differ.');
    const ruleDigest = await ruleDigestOf(set);
    const at = new Date(now()).toISOString();
    const rows = await download(set, type, since);
    if (!rows) return false;
    await guard?.confirm();
    return writeTurn(async () => {
      if (wipes !== since) return false;
      const head = {
        digest: type.digest,
        ruleDigest,
        offDevice: sortedFields(type.offDevice),
        ...(guard?.permissionsVersion === undefined
          ? {}
          : { permissionsVersion: guard.permissionsVersion }),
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
    async syncAll(policy, types, guard) {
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
            return same ? false : replaceSet(set, type, since, guard);
          });
          if (wrote) done.downloaded.push(set.typeId);
        } catch {
          done.failed.push(set.typeId);
        }
      }
      return done;
    },

    async syncType(set, type, guard) {
      const since = wipes;
      await typeTurn(set.typeId, () => replaceSet(set, type, since, guard));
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

    remove(typeId, unless) {
      const since = wipes;
      return typeTurn(typeId, async () => {
        const held = unless ? await manifestOf(typeId) : null;
        if (unless && held && sameType(held, unless)) return false;
        return removeSet(typeId, since);
      });
    },

    async cancel() {
      wipes++;
      for (const abort of asking) abort.abort();
      await Promise.allSettled([...writing]);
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

// ---------- freshness ----------

/** The feed downloads a type again at most once in this long. */
export const WORKSET_RESYNC_MIN_MS = 5 * 60_000;
/** Without the change feed everything stored is re-checked this often. */
export const WORKSET_RECHECK_MS = 30 * 60_000;
/** Every set is downloaded again this often. */
export const WORKSET_DOWNLOAD_MS = 24 * 3_600_000;

/** The most items and record types one `offline.check` takes. */
const CHECK_ITEMS = 500;
const CHECK_TYPES = 20;
/** How long one check may take; a slice is a long answer on a weak connection. */
const CHECK_TIMEOUT_MS = 60_000;
/** The feed subject that says a device of this user was revoked. */
const DEVICE_SUBJECT = 'offline.device';

type CheckInput = Parameters<ContractRouterClient<TenantContract>['offline']['check']>[0];
type CheckItem = CheckInput['items'][number];

/** The grant as `offline.check` answers it. */
export type OfflineGrantAnswer = OfflineCheckAnswer['grant'];

/** What an answer of the change feed says of the records; also this device's own changes. */
export type FeedNews = Pick<FeedAnswer, 'all' | 'reset' | 'types' | 'subjects'>;

/** What a re-check came to: the server's grant (null: the device has none) and the types. */
export interface CheckedSets {
  grant: OfflineGrantAnswer | null;
  types: readonly WorkingSetType[];
}

export interface WorksetFreshnessOptions {
  /** `offline.check`, given up after `ms`; without it nothing is ever asked. */
  check: ((input: CheckInput, ms: number) => Promise<OfflineCheckAnswer>) | undefined;
  profile: QueueProfile;
  sets: WorkingSets | undefined;
  policy: (() => Promise<WorkingSetPolicy>) | undefined;
  /** Epoch milliseconds. */
  now: () => number;
  scope: () => Scope;
  /** The configuration's record type, by which a set's filter reads a row. */
  typeOf: (typeId: string) => RecordTypeDef | null;
  /** This page knows that the session is another tenant's or user's than the profile's. */
  somebodyElse: () => boolean;
  /**
   * Asks the server who the session is: the `permissionsVersion` of the profile's user; rejects for
   * anybody else. Asked after an answer came, before anything of it is stored, wiped or renewed.
   */
  session: () => Promise<number | undefined>;
  /** Deletes the working sets of this profile: its user's rights changed (2.16). */
  wipe: () => Promise<void>;
  /** The window was renewed. */
  onRenewed: () => Promise<void>;
  /** The server answered a grant that is not `active`. */
  onGrant: (grant: OfflineGrantAnswer) => void;
}

export interface WorksetFreshness {
  /**
   * Re-checks every stored row and renews the window on an `active` answer; a set whose type
   * changed is downloaded again. Rejects, and renews nothing, when a check or a write fails.
   */
  recheckAll(): Promise<CheckedSets>;
  /** Brings the sets up to date with an answer of the tenant's change feed; never rejects. */
  onFeedAnswer(answer: FeedNews): Promise<void>;
  /**
   * Asks for the device's grant alone; one that is not `active` goes to `onGrant` before this
   * resolves. Rejects without an answer for this profile, and without a grant on this device.
   */
  askGrant(): Promise<void>;
  /** Re-checks and downloads at once, also after a grant that was not `active`. */
  syncNow(): Promise<WorkingSetSync>;
  /** `recheckAll`, then what the policy asks for and what is due again; a failure is owed. */
  update(): Promise<WorkingSetSync>;
  /** From now on every set is due for a download. */
  wantAll(): void;
  /** Notes that a re-check and a download are due that could not run, or failed. */
  owe(): void;
  owed(): boolean;
  /** Nothing runs by itself: it stopped, or the server answered a grant that is not `active`. */
  resting(): boolean;
  /** Offline use ends on this device: nothing runs by itself, and no download stores its rows. */
  rest(): void;
  /**
   * An answer names the user's `permissionsVersion`. When a set was downloaded under another one:
   * with `sure` (the server's `me` for this profile) the sets go at once, and either way everything
   * is re-checked and downloaded again.
   */
  sawRights(permissionsVersion: number | undefined, sure: boolean): Promise<void>;
  /** Ends all of it; resolves once nothing more is written. */
  stop(): Promise<void>;
}

const noop = (): void => {};

/** Runs what it is given one after another. */
function turns(): <T>(work: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const run = last.then(work);
    last = run.then(noop, noop);
    return run;
  };
}

/** `items` in the slices one check takes; one empty slice for none. */
function slicesOf(items: readonly CheckItem[]): CheckItem[][] {
  let slice: CheckItem[] = [];
  let types = new Set<string>();
  const slices = [slice];
  for (const item of items) {
    const full = slice.length >= CHECK_ITEMS;
    if (full || (!types.has(item.typeId) && types.size >= CHECK_TYPES)) {
      slice = [];
      types = new Set();
      slices.push(slice);
    }
    slice.push(item);
    types.add(item.typeId);
  }
  return slices;
}

export function createWorksetFreshness(options: WorksetFreshnessOptions): WorksetFreshness {
  const { sets, now, profile } = options;
  const name = `${profile.tenantId}:${profile.userId}`;
  const none = (): WorkingSetSync => ({ downloaded: [], deleted: [], failed: [] });

  let stopped = false;
  /** The server answered a grant that is not `active`: nothing runs by itself any more. */
  let refused = false;
  /** Grows with each end of offline use: an `active` answer asked for before it renews nothing. */
  let ends = 0;
  /** A re-check and a download are due that could not run, or failed. */
  let owed = false;
  /** The `permissionsVersion` of the last answer of a check that was this profile's. */
  let rights: number | undefined;
  /** The one everything here follows: nothing is to be done when it is seen again. */
  let settled: number | undefined;
  /** A re-check renewed the window from here. */
  let renewed = false;
  /** A change of the rights is being carried out. */
  let moving = false;
  /** When a download of every set, and of one type, was last wanted. */
  let allWantedAt = Number.NEGATIVE_INFINITY;
  const wantedAt = new Map<string, number>();
  /** When a download of the type last began here. */
  const beganAt = new Map<string, number>();
  /** The types being downloaded, stored before or not; the feed's changes follow the download. */
  let arriving: readonly string[] = [];
  /** The policy as last read. */
  let policy: WorkingSetPolicy | null = null;

  const checks = turns();
  const downloads = turns();
  /** The write of the stamp under way. */
  let stamping: Promise<unknown> = Promise.resolve();
  /** Downloads the feed wants before their five minutes are over, by type id. */
  const postponed = new Map<string, ReturnType<typeof setTimeout>>();

  /** Throws once this must neither ask nor write: it stopped, or somebody else is signed in. */
  function alive(): void {
    if (stopped || options.somebodyElse()) throw new OfflineError();
  }

  const wantedSince = (typeId: string): number =>
    Math.max(allWantedAt, wantedAt.get(typeId) ?? Number.NEGATIVE_INFINITY);

  async function readPolicy(): Promise<WorkingSetPolicy | null> {
    alive();
    const read = (await options.policy?.()) ?? null;
    // Somebody else's would delete this profile's sets.
    if (read) await options.session();
    alive();
    policy = read;
    return policy;
  }

  // ---------- the user's rights ----------

  /** Whether a set was downloaded under another `permissionsVersion` than `now`. */
  async function holdsOldRights(now: number): Promise<boolean> {
    for (const typeId of (await sets?.typeIds()) ?? []) {
      const under = (await sets?.manifest(typeId))?.permissionsVersion;
      if (under !== undefined && under !== now) return true;
    }
    return false;
  }

  async function dropSets(): Promise<void> {
    alive();
    // A download under way read its rows under the old rights.
    await sets?.cancel();
    await options.wipe();
  }

  async function sawRights(seen: number | undefined, sure: boolean): Promise<void> {
    if (seen === undefined || seen === settled || moving || stopped || refused) return;
    moving = true;
    try {
      const old = await holdsOldRights(seen);
      // Another tab may have re-checked under them already.
      const stamp = (await loadGrant(name))?.stamp.permissionsVersion;
      if (stopped || refused) return;
      if (old && sure) await dropSets();
      if (sure || !old) settled = seen;
      if (old || (renewed && stamp !== seen)) void update().catch(noop);
    } catch {
      owed = true;
    } finally {
      moving = false;
    }
  }

  /** What a download beginning now is told: it stores its rows only for this profile's session. */
  function guard(): DownloadGuard {
    const under = rights;
    return {
      permissionsVersion: under,
      async confirm() {
        const now = await options.session();
        alive();
        if (now === undefined || now === under) return;
        // Read under other rights than its manifest would say.
        void sawRights(now, true);
        throw new OfflineError();
      },
    };
  }

  const setOf = (from: WorkingSetPolicy | null, typeId: string): WorkingSet | undefined =>
    from?.eligible ? from.workingSets.find((set) => set.typeId === typeId) : undefined;

  function clearPostponed(): void {
    for (const timer of postponed.values()) clearTimeout(timer);
    postponed.clear();
  }

  // ---------- the check ----------

  interface Checked {
    /** The last answer; null without a grant on this device. */
    answer: OfflineCheckAnswer | null;
    /** The types whose set went and is downloaded again. */
    stale: Set<string>;
    /** The user's rights changed: only a whole re-check renews the stamp. */
    moved: boolean;
  }

  /** An id the server answered neither as the same nor with its row is gone for this user. */
  async function apply(
    answer: OfflineCheckAnswer,
    asked: readonly CheckItem[],
    stale: Set<string>,
    loading: readonly string[],
  ): Promise<void> {
    if (!sets) return;
    for (const typeId of new Set(asked.map((item) => item.typeId))) {
      const type = answer.types.find((t) => t.typeId === typeId);
      // A type the user no longer reads is deleted whole, below.
      if (!type) continue;
      const versions = new Map(
        asked.filter((item) => item.typeId === typeId).map((item) => [item.id, item.version]),
      );
      const gone = new Set(versions.keys());
      for (const same of answer.same) {
        if (same.typeId === typeId) for (const id of same.ids) gone.delete(id);
      }
      const changed: RecordRow[] = [];
      for (const row of answer.changed as RecordRow[]) {
        const version = row.typeId === typeId ? versions.get(row.id) : undefined;
        if (version === undefined) continue;
        gone.delete(row.id);
        if (version > 0 || belongs(row)) changed.push(row);
        // The download under way may have read the row while it still belonged to the set.
        else if (loading.includes(typeId)) gone.add(row.id);
      }
      if (changed.length === 0 && gone.size === 0) continue;
      alive();
      if (await sets.replaceRows(typeId, changed, [...gone], type)) continue;
      // Not applied: what the set still holds is not what the server answered.
      alive();
      if (await sets.remove(typeId)) stale.add(typeId);
    }
  }

  /** Whether a row the device did not have belongs to its type's set. */
  function belongs(row: RecordRow): boolean {
    const set = setOf(policy, row.typeId);
    if (!set) return false;
    if (set.filter === null) return true;
    const type = options.typeOf(row.typeId);
    return type !== null && filterHolds(set.filter, row, options.scope(), type);
  }

  /**
   * Checks `items` and stores what the server answered; then deletes the sets of `typeIds` whose
   * type changed. Answers the last answer (null without a grant on this device) and the types that
   * need a download. With `copied` the entries of the device copy are checked as well. Rejects when a
   * check or a write fails, and stores nothing when the session is not this profile's. Under other
   * rights than a set was downloaded with, every set goes and is to be downloaded again. `loading`:
   * the types that were being downloaded when the versions of `items` were read.
   */
  async function check(
    items: readonly CheckItem[],
    typeIds: readonly string[],
    loading: readonly string[] = [],
    copied = false,
  ): Promise<Checked> {
    const stale = new Set<string>();
    const ask = options.check;
    const grant = ask ? await loadGrant(name) : null;
    if (!ask || !grant) return { answer: null, stale, moved: false };
    const heard: { slice: CheckItem[]; answer: OfflineCheckAnswer }[] = [];
    const heardOfCopy: OfflineCheckAnswer[] = [];
    let answer: OfflineCheckAnswer | null = null;
    for (const slice of slicesOf(items)) {
      alive();
      answer = await ask({ deviceId: grant.deviceId, items: slice }, CHECK_TIMEOUT_MS);
      if (answer.grant.state !== 'active') break;
      heard.push({ slice, answer });
    }
    const copy = copied && answer?.grant.state === 'active' ? await copyOf(name, answer) : null;
    const inCopy = copy ? copiedItems(copy) : [];
    if (inCopy.length > 0) {
      for (const slice of slicesOf(inCopy)) {
        alive();
        answer = await ask({ deviceId: grant.deviceId, items: slice }, CHECK_TIMEOUT_MS);
        if (answer.grant.state !== 'active') break;
        heardOfCopy.push(answer);
      }
    }
    if (!answer) return { answer, stale, moved: false };
    // One question for all of it: the answers may be another user's (a sign-in in another tab).
    const seen = await options.session();
    alive();
    if (answer.grant.state !== 'active') {
      // Of a device that enrolled again meanwhile it says nothing.
      if ((await loadGrant(name))?.deviceId !== grant.deviceId) throw new OfflineError();
      alive();
      refuse(answer.grant);
      return { answer, stale, moved: false };
    }
    const { permissionsVersion } = answer;
    const answers = [...heard.map((h) => h.answer), ...heardOfCopy];
    const versions = [...answers.map((a) => a.permissionsVersion), seen];
    if (versions.some((v) => v !== undefined && v !== permissionsVersion)) {
      // The rights changed between the answers: they do not belong together. Asked again later.
      if (seen !== undefined && (await holdsOldRights(seen))) await dropSets();
      owed = true;
      throw new OfflineError();
    }
    rights = permissionsVersion;
    if (copy) await patchCopy(copy, answer.types, heardOfCopy, alive);
    if (await holdsOldRights(permissionsVersion)) {
      await dropSets();
      const stale = new Set(answer.types.map((type) => type.typeId));
      return { answer, stale, moved: true };
    }
    const moved = renewed && grant.stamp.permissionsVersion !== permissionsVersion;
    for (const { slice, answer: part } of heard) await apply(part, slice, stale, loading);
    for (const typeId of typeIds) {
      const type = answer.types.find((t) => t.typeId === typeId);
      alive();
      if ((await sets?.remove(typeId, type)) && type) stale.add(typeId);
    }
    return { answer, stale, moved };
  }

  function rest(): void {
    refused = true;
    ends += 1;
    owed = false;
    clearPostponed();
    void sets?.cancel();
  }

  /** The end of offline use as the server sees it: what is stored is for the wipe rules. */
  function refuse(grant: OfflineGrantAnswer): void {
    rest();
    options.onGrant(grant);
  }

  /** Every stored row with its version; a set that does not open has none. */
  async function storedItems(typeIds: readonly string[]): Promise<CheckItem[]> {
    const items: CheckItem[] = [];
    for (const typeId of typeIds) {
      const manifest = await sets?.manifest(typeId);
      for (const { id, version } of manifest?.ids ?? []) items.push({ typeId, id, version });
    }
    return items;
  }

  /** A re-check asked for that has not begun: whoever asks now gets the same one. */
  let waiting: Promise<CheckedSets> | null = null;

  function recheckAll(): Promise<CheckedSets> {
    if (waiting) return waiting;
    const checked = checks(async () => {
      waiting = null;
      alive();
      const before = ends;
      const typeIds = (await sets?.typeIds()) ?? [];
      const { answer, stale } = await check(await storedItems(typeIds), typeIds, [], true);
      if (answer?.grant.state !== 'active') return { answer, stale };
      for (const typeId of typeIds) {
        alive();
        if (!stale.has(typeId)) await sets?.stampChecked(typeId, answer.checkedAt);
      }
      alive();
      if (ends !== before) throw new OfflineError();
      const saved = saveStamp(name, answer, now());
      stamping = saved;
      // Another tab ended offline use meanwhile: nothing may be downloaded after its wipe.
      if (!(await saved)) throw new Error('The grant of this device went while it was checked.');
      if (ends !== before) throw new OfflineError();
      refused = false;
      renewed = true;
      settled = answer.permissionsVersion;
      await options.onRenewed();
      return { answer, stale };
    });
    waiting = checked.then(async ({ answer, stale }) => {
      const types = answer?.types ?? [];
      await replace(stale, types);
      return { grant: answer?.grant ?? null, types };
    });
    return waiting;
  }

  // ---------- the download ----------

  /** Downloads one set; a failure is owed. */
  async function download(set: WorkingSet, type: WorkingSetType): Promise<boolean> {
    if (stopped || refused || options.somebodyElse()) return false;
    beganAt.set(set.typeId, now());
    // A set whose type changed was deleted before: what the feed names now is not lost.
    arriving = [set.typeId];
    try {
      await sets?.syncType(set, type, guard());
      return true;
    } catch {
      owed = true;
      return false;
    } finally {
      arriving = [];
    }
  }

  /** Downloads the sets a check deleted because their type changed. */
  async function replace(stale: Set<string>, types: readonly WorkingSetType[]): Promise<void> {
    if (stale.size === 0 || refused) return;
    await downloads(async () => {
      const from = await readPolicy();
      for (const type of types) {
        const set = stale.has(type.typeId) ? setOf(from, type.typeId) : undefined;
        if (set) await download(set, type);
      }
    }).catch(() => {
      owed = true;
    });
  }

  /** What the policy asks for: new and changed sets, then those that are due again. */
  async function downloadDue(types: readonly WorkingSetType[]): Promise<WorkingSetSync> {
    const from = await readPolicy();
    if (!sets || !from?.eligible || refused) return none();
    alive();
    arriving = from.workingSets.map((set) => set.typeId);
    const done = await sets.syncAll(from, types, guard()).finally(() => {
      arriving = [];
    });
    for (const type of types) {
      const { typeId } = type;
      const set = setOf(from, typeId);
      if (!set || done.downloaded.includes(typeId) || done.failed.includes(typeId)) continue;
      const manifest = await sets.manifest(typeId);
      if (!manifest) continue;
      const last = Date.parse(manifest.downloadedAt);
      if (last >= wantedSince(typeId) && now() - last < WORKSET_DOWNLOAD_MS) continue;
      done[(await download(set, type)) ? 'downloaded' : 'failed'].push(typeId);
    }
    if (done.failed.length > 0) owed = true;
    return done;
  }

  async function update(): Promise<WorkingSetSync> {
    owed = false;
    try {
      const { grant, types } = await recheckAll();
      if (grant?.state !== 'active') return none();
      return await downloads(() => downloadDue(types));
    } catch (error) {
      owed = !refused;
      throw error;
    }
  }

  // ---------- the feed ----------

  /**
   * Downloads a type the feed could not list row by row, unless a download began after that was
   * heard; within five minutes of the last one it waits for that mark.
   */
  async function resync(typeId: string, type: WorkingSetType): Promise<void> {
    await downloads(async () => {
      if (stopped || refused || postponed.has(typeId)) return;
      const manifest = await sets?.manifest(typeId);
      if (!manifest) return;
      const stored = Date.parse(manifest.downloadedAt);
      if (stored > wantedSince(typeId)) return;
      const age = now() - Math.max(stored, beganAt.get(typeId) ?? stored);
      if (age >= 0 && age < WORKSET_RESYNC_MIN_MS) {
        if (stopped || refused) return;
        const timer = setTimeout(() => {
          postponed.delete(typeId);
          // What the type was five minutes ago does not say which values may be stored now.
          void checkNamed(new Map(), [typeId])
            .then((types) => resyncAll(types, new Set([typeId])))
            .catch(() => missed([typeId], now()));
        }, WORKSET_RESYNC_MIN_MS - age);
        postponed.set(typeId, timer);
        return;
      }
      const set = setOf(policy ?? (await readPolicy()), typeId);
      if (set) await download(set, type);
    });
  }

  async function resyncAll(
    types: readonly WorkingSetType[],
    typeIds: ReadonlySet<string>,
  ): Promise<void> {
    for (const type of types) if (typeIds.has(type.typeId)) await resync(type.typeId, type);
  }

  /** The feed does not say it again: the next download brings what these types missed. */
  function missed(typeIds: readonly string[], heardAt: number): void {
    for (const typeId of typeIds) wantedAt.set(typeId, heardAt);
    if (!refused) owed = true;
  }

  async function onFeedAnswer(answer: FeedNews): Promise<void> {
    if (!options.check || stopped || refused) return;
    const everything = answer.all || answer.reset;
    const named = new Map<string, Set<string>>();
    const again = new Set<string>();
    for (const { typeId, ids, partial } of answer.types) {
      named.set(typeId, new Set([...(named.get(typeId) ?? []), ...ids]));
      if (partial) again.add(typeId);
    }
    const heardAt = now();
    let known: string[] = [];
    try {
      let all: Promise<CheckedSets> | null = null;
      if (answerNamesSubject(answer, DEVICE_SUBJECT)) {
        all = recheckAll();
        // Handled where it is awaited below.
        all.catch(noop);
      }
      const stored = (await sets?.typeIds()) ?? [];
      const kept = [...new Set([...stored, ...arriving])];
      known = kept.filter((typeId) => everything || named.has(typeId));
      if (everything) for (const typeId of known) again.add(typeId);
      for (const typeId of known) if (again.has(typeId)) wantedAt.set(typeId, heardAt);
      let types = (await all)?.types ?? [];
      if (known.length === 0 || refused) return;
      if (!everything) types = await checkNamed(named, known);
      await resyncAll(types, new Set(known.filter((typeId) => again.has(typeId))));
    } catch {
      missed(known, heardAt);
    }
  }

  /** Checks the ids the feed names of the stored types: known ones by version, others as new. */
  async function checkNamed(
    named: ReadonlyMap<string, ReadonlySet<string>>,
    typeIds: readonly string[],
  ): Promise<readonly WorkingSetType[]> {
    const { answer, stale, moved } = await checks(async () => {
      if (refused) return { answer: null, stale: new Set<string>(), moved: false };
      if (!policy) await readPolicy();
      const loading = arriving;
      const versions = new Map<string, number>();
      for (const { typeId, id, version } of await storedItems(typeIds)) {
        versions.set(`${typeId} ${id}`, version);
      }
      const items = typeIds.flatMap((typeId) =>
        [...(named.get(typeId) ?? [])].map((id) => ({
          typeId,
          id,
          version: versions.get(`${typeId} ${id}`) ?? 0,
        })),
      );
      return check(items, typeIds, loading);
    });
    const types = answer?.types ?? [];
    await replace(stale, types);
    if (moved) {
      await recheckAll().catch(() => {
        owed = true;
      });
    }
    return types;
  }

  return {
    recheckAll,
    onFeedAnswer,
    update,

    async askGrant() {
      const { answer, moved } = await check([], []);
      if (!answer) throw new OfflineError();
      if (moved) void update().catch(noop);
    },

    syncNow() {
      refused = false;
      return update();
    },

    wantAll() {
      allWantedAt = now();
    },

    owe() {
      owed = true;
    },

    owed: () => owed,
    resting: () => stopped || refused,
    rest,
    sawRights,

    async stop() {
      stopped = true;
      clearPostponed();
      await Promise.allSettled([stamping, sets?.cancel()]);
    },
  };
}
