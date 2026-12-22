// Writing the device copy (docs/design/part-13.md 2.4, 2.6, 2.10, 4.1; Q13.8): follows a query
// cache and writes, sealed, the successful answers design 2.4 allows on a device, with the
// versions and the type digest they were taken under, and rewrites the sealed index with them.
// Never written: a totals answer or any other key, anything of a preview client, a value of an
// `offDevice` field, anything of a type the server did not list, anything while the versions are
// unknown, a value put in the cache by hand (`setQueryData`: optimistic rows, a rollback, a
// hydrate), an answer that did not come from the server (part 21: a read without a connection), and
// records of a type while a change of it is pending. A refused or failed write is
// swallowed: the copy is an optimisation and never breaks the page.
import type { Query, QueryCacheNotifyEvent, QueryClient, QueryKey } from '@tanstack/react-query';
import { answeredByServer, offlineOf } from '../data/cache.ts';
import { DEVICE_CAP_BYTES, type EntryKind, type IndexItem } from './format.ts';
import type { DeviceStore } from './store.ts';

/** Writes are flushed at most this often (trailing). */
export const PERSIST_INTERVAL_MS = 2000;
/** A list is written only when its first page has at most this many rows (design 2.4). */
export const DEVICE_LIST_MAX_ROWS = 100;

/** What `persistQueries` asks of its caller at each answer and each flush. */
export interface PersistRules {
  /** The versions of the current `me`; null writes nothing. */
  versions(): { permissionsVersion: number; configVersion: number } | null;
  /** From device.open's `types`; null for a type it did not list (nothing of it is written). */
  type(typeId: string): { digest: string; offDevice: readonly string[] } | null;
  /** True for a client whose requests carry the preview header: nothing is written. */
  preview: boolean;
  /** False stops writing (the feature or the mode went away). */
  enabled(): boolean;
}

type Versions = { permissionsVersion: number; configVersion: number };

/** What a query key is, for the copy. */
type Shape =
  | { kind: 'me' | 'config'; typeId: null }
  | { kind: 'list' | 'record' | 'labels'; typeId: string };

/** A key whose fetch settled with success, waiting for the next flush. */
interface Mark {
  queryKey: QueryKey;
  shape: Shape;
  data: unknown;
  versions: Versions;
}

/** What this page last wrote under a key. */
interface Written {
  source: unknown;
  stamp: string;
  items: string;
}

interface Row {
  id: string;
  version: number;
  values?: Record<string, unknown>;
  [k: string]: unknown;
}

interface Page {
  rows: Row[];
  nextCursor?: string | null;
  [k: string]: unknown;
}

function shapeOf(key: QueryKey): Shape | null {
  if (key.length === 1 && key[0] === 'me') return { kind: 'me', typeId: null };
  if (key.length === 1 && key[0] === 'config') return { kind: 'config', typeId: null };
  if (key.length !== 5 || key[0] !== 'records') return null;
  const [, tenantId, typeId, part, arg] = key;
  if (typeof tenantId !== 'string' || typeof typeId !== 'string') return null;
  if (part === 'list' && typeof arg === 'object' && arg !== null && !Array.isArray(arg)) {
    return { kind: 'list', typeId };
  }
  if (part === 'record' && typeof arg === 'string') return { kind: 'record', typeId };
  if (part === 'labels' && Array.isArray(arg)) return { kind: 'labels', typeId };
  // Totals and every other key: never written.
  return null;
}

function isRow(value: unknown): value is Row {
  if (typeof value !== 'object' || value === null) return false;
  const { id, version } = value as Record<string, unknown>;
  return typeof id === 'string' && Number.isInteger(version) && (version as number) >= 0;
}

function isPage(value: unknown): value is Page {
  if (typeof value !== 'object' || value === null) return false;
  const { rows } = value as Record<string, unknown>;
  return Array.isArray(rows) && rows.every(isRow);
}

/** The row without the values of `off` (the row is stored without them). */
export function stripRow(row: Row, off: readonly string[]): Row {
  const values = row.values;
  if (off.length === 0 || typeof values !== 'object' || values === null) return row;
  const kept: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(values)) {
    if (!off.includes(field)) kept[field] = value;
  }
  return { ...row, values: kept };
}

/** The `source` of a written key whose query left the cache (no data object is held for it). */
const RELEASED = Symbol('released');

const sameVersions = (a: Versions, b: Versions) =>
  a.permissionsVersion === b.permissionsVersion && a.configVersion === b.configVersion;

/** The value to store, its items and what it was taken from; null when it is not written. */
interface Entry {
  kind: EntryKind;
  value: unknown;
  items: IndexItem[];
  /** The object whose identity says "unchanged since the last write". */
  source: unknown;
}

/**
 * Follows `client`'s query cache and writes, sealed into `store`, the successful answers design
 * 2.4 allows. Returns the function that stops it.
 */
export function persistQueries(
  client: QueryClient,
  store: DeviceStore,
  rules: PersistRules,
): () => void {
  if (rules.preview) return () => {};
  const cache = client.getQueryCache();
  const marks = new Map<string, Mark>();
  /** The data each key holds from its last successful fetch (not a value put there by hand). */
  const fetched = new Map<string, unknown>();
  const written = new Map<string, Written>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> = Promise.resolve();
  let stopped = false;

  /** The types a pending change touches; `'*'` when one does not name its type. */
  const pendingTypes = (): Set<string> => {
    const types = new Set<string>();
    if (client.isMutating() === 0) return types;
    for (const mutation of client.getMutationCache().getAll()) {
      if (mutation.state.status !== 'pending') continue;
      const variables = mutation.state.variables as { typeId?: unknown } | undefined;
      types.add(typeof variables?.typeId === 'string' ? variables.typeId : '*');
    }
    return types;
  };
  const blocked = (shape: Shape, pending: Set<string>) =>
    shape.typeId !== null && (pending.has('*') || pending.has(shape.typeId));

  /** The version of each id of `typeId` that a fetched list or record of this cache holds. */
  const knownVersions = (tenantId: string, typeId: string): Map<string, number | null> => {
    const known = new Map<string, number | null>();
    const note = (row: Row) => {
      const held = known.get(row.id);
      known.set(row.id, held === undefined || held === row.version ? row.version : null);
    };
    for (const query of cache.findAll({ queryKey: ['records', tenantId, typeId] })) {
      const data = query.state.data;
      if (data === undefined || fetched.get(query.queryHash) !== data) continue;
      const shape = shapeOf(query.queryKey);
      if (shape?.kind === 'record' && isRow(data)) note(data);
      if (shape?.kind === 'list') {
        const pages = (data as { pages?: unknown }).pages;
        if (Array.isArray(pages))
          for (const page of pages) if (isPage(page)) page.rows.forEach(note);
      }
    }
    return known;
  };

  /** What `mark` writes, or null when its answer is not written at all. */
  const entryOf = (mark: Mark, off: readonly string[]): Entry | null => {
    const { shape, data, queryKey } = mark;
    switch (shape.kind) {
      case 'me':
      case 'config':
        return data === undefined
          ? null
          : { kind: shape.kind, value: data, items: [], source: data };
      case 'record': {
        if (!isRow(data)) return null;
        return {
          kind: 'record',
          value: stripRow(data, off),
          items: [{ t: shape.typeId, i: data.id, v: data.version }],
          source: data,
        };
      }
      case 'list': {
        const { pages, pageParams } = (data ?? {}) as { pages?: unknown; pageParams?: unknown };
        if (!Array.isArray(pages) || !Array.isArray(pageParams) || pages.length === 0) return null;
        const first = pages[0];
        // A longer first page is not written at all: a cut page would show a wrong list and cursor.
        if (!isPage(first) || first.rows.length > DEVICE_LIST_MAX_ROWS) return null;
        return {
          kind: 'list',
          value: {
            pages: [{ ...first, rows: first.rows.map((row) => stripRow(row, off)) }],
            pageParams: [pageParams[0]],
          },
          items: first.rows.map((row) => ({ t: shape.typeId, i: row.id, v: row.version })),
          source: first,
        };
      }
      case 'labels': {
        // A label may be made of a tagged field's value, which the browser cannot tell apart.
        if (off.length > 0) return null;
        if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
        const known = knownVersions(String(queryKey[1]), shape.typeId);
        const value: Record<string, string> = {};
        const items: IndexItem[] = [];
        for (const [id, label] of Object.entries(data as Record<string, unknown>)) {
          const version = known.get(id);
          if (typeof version !== 'number' || typeof label !== 'string') continue;
          value[id] = label;
          items.push({ t: shape.typeId, i: id, v: version });
        }
        return items.length === 0 ? null : { kind: 'labels', value, items, source: data };
      }
    }
  };

  const flush = async () => {
    const batch = [...marks.entries()];
    marks.clear();
    if (stopped || batch.length === 0 || !rules.enabled()) return;
    const versions = rules.versions();
    if (!versions) return;
    const pending = pendingTypes();
    const puts: { hash: string; mark: Mark; entry: Entry; digest: string | null; stamp: string }[] =
      [];
    const touches: QueryKey[] = [];
    const drops: { hash: string; key: QueryKey }[] = [];
    for (const [hash, mark] of batch) {
      // Taken under other versions, or replaced by hand since: the next fetch marks it again.
      if (!sameVersions(mark.versions, versions) || blocked(mark.shape, pending)) continue;
      const query = cache.get(hash);
      if (!query || query.state.data !== mark.data) continue;
      const type = mark.shape.typeId === null ? null : rules.type(mark.shape.typeId);
      if (mark.shape.typeId !== null && !type) continue;
      const entry = entryOf(mark, type?.offDevice ?? []);
      if (!entry) {
        // An answer that is not written leaves no older one of this page behind. With offline use
        // a record the server no longer has, and a list too long to write, leave none of an
        // earlier start either: a read without a connection would bring back what is gone.
        const outdated =
          offlineOf(client) !== undefined && (mark.data === null || mark.shape.kind === 'list');
        if (written.has(hash) || outdated) drops.push({ hash, key: mark.queryKey });
        continue;
      }
      const digest = type?.digest ?? null;
      const stamp = JSON.stringify([versions.permissionsVersion, versions.configVersion, digest]);
      const last = written.get(hash);
      if (last && last.source === entry.source && last.stamp === stamp) {
        touches.push(mark.queryKey);
        continue;
      }
      puts.push({ hash, mark, entry, digest, stamp });
    }
    if (puts.length === 0 && touches.length === 0 && drops.length === 0) return;

    // Stopped, switched off or under new versions while this flush runs: nothing more is written
    // (the caller may be dropping the copy right now; a later write would outlive that).
    const goneAway = () => {
      if (stopped || !rules.enabled()) return true;
      const now = rules.versions();
      return !now || !sameVersions(now, versions);
    };
    let changed = false;
    for (const { hash, mark, entry, digest, stamp } of puts) {
      if (goneAway()) break;
      const items = JSON.stringify(entry.items);
      try {
        const wrote = await store.put(mark.queryKey, entry.kind, mark.shape.typeId, entry.value, {
          ...versions,
          items: entry.items,
          digest,
        });
        if (wrote) {
          if (written.get(hash)?.items !== items) changed = true;
          written.set(hash, { source: entry.source, stamp, items });
        } else {
          // Too large: the store removed the older entry of this key.
          written.delete(hash);
          changed = true;
        }
      } catch {
        written.delete(hash);
      }
    }
    if (drops.length > 0 && !goneAway()) {
      try {
        await store.drop(drops.map((d) => d.key));
        changed = true;
      } catch {
        // swallowed: the copy is an optimisation
      }
      for (const { hash } of drops) written.delete(hash);
    }
    if (touches.length > 0 && !goneAway()) {
      try {
        await store.touch(touches);
      } catch {
        // swallowed: the copy is an optimisation
      }
    }
    try {
      // Evicted first, so that the index lists only what is still stored.
      const profile = await store.profile();
      if (profile && profile.bytes > DEVICE_CAP_BYTES) changed = true;
      await store.evict();
      if (changed) await store.writeIndex();
    } catch {
      // swallowed: the copy is an optimisation
    }
  };

  const schedule = () => {
    if (timer !== null || stopped) return;
    timer = setTimeout(() => {
      timer = null;
      running = running.then(flush).catch(() => undefined);
    }, PERSIST_INTERVAL_MS);
  };

  const onEvent = (event: QueryCacheNotifyEvent) => {
    const query: Query = event.query;
    const hash = query.queryHash;
    if (event.type === 'removed') {
      marks.delete(hash);
      fetched.delete(hash);
      // Its data can never come back as the same object: let it go, keep only the items.
      const last = written.get(hash);
      if (last) written.set(hash, { ...last, source: RELEASED });
      return;
    }
    if (event.type !== 'updated') return;
    const action = event.action;
    if (action.type !== 'success') return;
    // A value put there by hand (`setQueryData`) is never written as such.
    if (action.manual) {
      marks.delete(hash);
      return;
    }
    const { status, fetchStatus, data } = query.state;
    if (status !== 'success' || fetchStatus !== 'idle') return;
    if (!answeredByServer(query)) return;
    fetched.set(hash, data);
    const shape = shapeOf(query.queryKey);
    if (!shape) return;
    const versions = rules.versions();
    if (!versions || !rules.enabled()) return;
    if (blocked(shape, pendingTypes())) {
      marks.delete(hash);
      return;
    }
    marks.set(hash, { queryKey: query.queryKey, shape, data, versions: { ...versions } });
    schedule();
  };

  const unsubscribe = cache.subscribe(onEvent);
  return () => {
    stopped = true;
    unsubscribe();
    if (timer !== null) clearTimeout(timer);
    timer = null;
    marks.clear();
  };
}
