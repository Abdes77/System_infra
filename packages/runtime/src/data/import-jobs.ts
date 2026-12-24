// The imports of a file that run on the server (`records.importStart`, `importStatus`,
// `importCancel`; docs/design/part-06.md 2.11), followed by the runtime and not by the dialog that
// started them: `CsvTransfer.jobs`. At most one import per record type, only those the user started
// in this page; after a reload nothing is known of them, while they run on.
//
// What is known of an import is an entry of the runtime's query client under `importJobKey`
// (tenant, user, type), written by hand and never observed. So everything that empties the client
// empties it too, and nothing else holds a copy: the reader below follows the client's cache, and an
// entry that is gone stops its reading and drops the answer on its way.
import type { CsvImportJob, CsvImportJobs } from '@erp/blocks';
import { newId } from '@erp/db/id';
import { type QueryClient, replaceEqualDeep } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { markFresh } from './cache.ts';
import { errorCodeOf, RuntimeDataError, toDataError } from './errors.ts';
import { IMPORT_JOBS_KEY, importJobKey, importJobsPrefix, typeKey } from './keys.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

/** The pace of reading: every 2 seconds, and every 10 from two minutes after the start. */
export const IMPORT_READ_MS = 2_000;
export const IMPORT_READ_SLOW_MS = 10_000;
export const IMPORT_SLOW_AFTER_MS = 120_000;

type ImportApi = Required<
  Pick<RuntimeApi['records'], 'importStart' | 'importStatus' | 'importCancel'>
>;

/** What the cache holds for one type. */
interface Entry {
  /** The import as last read; null while the first one of the type is being started. */
  job: CsvImportJob | null;
  /** When the server took the import of `job`, in milliseconds. */
  startedAt: number;
  /** The mark of the start under way; its answer is taken only while the mark is still here. */
  starting: string | null;
}

/** The reading of one running import. */
interface Reader {
  importId: string;
  stop: AbortController;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: boolean;
  /** Read again as soon as the read under way ends. */
  again: boolean;
  /** Not before this time: the wait a `RATE_LIMITED` named. */
  notBefore: number;
}

const runs = (job: CsvImportJob | null | undefined): job is CsvImportJob =>
  job?.status === 'queued' || job?.status === 'running';

/** The wait a `RATE_LIMITED` names, in milliseconds; 0 for any other error. */
function namedWait(error: unknown): number {
  if (errorCodeOf(error) !== 'RATE_LIMITED') return 0;
  const seconds = (error as { data?: { retryAfterSeconds?: unknown } | null }).data
    ?.retryAfterSeconds;
  return typeof seconds === 'number' && Number.isFinite(seconds) ? seconds * 1000 : 0;
}

/** After an import wrote: the type's totals are asked anew and its queries are read again. */
export function refreshImported(client: QueryClient, tenantId: string, typeId: string): void {
  markFresh(client, tenantId, typeId);
  void client.invalidateQueries({ queryKey: typeKey(tenantId, typeId) });
}

export interface ImportJobsAccess {
  jobs: CsvImportJobs;
  /** Reads every running import of this tenant and user until the returned function is called. */
  follow(): () => void;
}

export function createImportJobs({
  records,
  client,
  tenantId,
  userId,
}: {
  records: ImportApi;
  client: QueryClient;
  tenantId: string;
  userId: string;
}): ImportJobsAccess {
  const cache = client.getQueryCache();
  const keyOf = (typeId: string) => importJobKey(tenantId, userId, typeId);
  const entryOf = (typeId: string) => client.getQueryData<Entry>(keyOf(typeId));

  /** Stores `entry`; equal parts keep their identity, and an equal entry changes nothing. */
  function put(typeId: string, entry: Entry): void {
    // Unobserved entries are dropped after five minutes unless they say otherwise.
    const query = cache.build<Entry>(client, {
      queryKey: keyOf(typeId),
      gcTime: Number.POSITIVE_INFINITY,
    });
    const next = replaceEqualDeep(query.state.data, entry);
    if (next !== query.state.data) query.setData(next, { manual: true });
  }
  const forget = (typeId: string) => client.removeQueries({ queryKey: keyOf(typeId), exact: true });

  /** Calls `changed` with the type of every entry of this tenant and user that changed or went. */
  const watch = (changed: (typeId: string) => void) =>
    cache.subscribe((event) => {
      if (event.type !== 'updated' && event.type !== 'removed') return;
      const [root, tenant, user, typeId] = event.query.queryKey;
      if (root !== IMPORT_JOBS_KEY || tenant !== tenantId || user !== userId) return;
      if (typeof typeId === 'string') changed(typeId);
    });

  const readers = new Map<string, Reader>();

  async function read(typeId: string, reader: Reader): Promise<void> {
    reader.inFlight = true;
    reader.again = false;
    let change: Partial<CsvImportJob>;
    try {
      const { status, rows, done, created, updated, failed, errors } = await records.importStatus(
        { importId: reader.importId },
        { signal: reader.stop.signal },
      );
      change = { status, rows, done, created, updated, failed, errors };
    } catch (error) {
      reader.notBefore = Date.now() + namedWait(error);
      // `NOT_FOUND`: the server no longer knows the import, so no later read can tell more.
      change = errorCodeOf(error) === 'NOT_FOUND' ? { status: 'failed' } : { unreachable: true };
    }
    reader.inFlight = false;
    const held = entryOf(typeId);
    // Emptied, forgotten or left meanwhile: a late answer writes nothing.
    if (readers.get(typeId) !== reader || !held?.job) return;
    const { unreachable: _before, ...known } = held.job;
    const job: CsvImportJob = { ...known, ...change };
    put(typeId, { ...held, job });
    if (runs(job)) plan(typeId, reader);
    else refreshImported(client, tenantId, typeId);
  }

  /** Reads now, or when the pace and a named wait allow it; never in a hidden tab. */
  function plan(typeId: string, reader: Reader, now = reader.again): void {
    if (reader.timer !== null) clearTimeout(reader.timer);
    reader.timer = null;
    if (document.visibilityState === 'hidden') return;
    const age = Date.now() - (entryOf(typeId)?.startedAt ?? 0);
    const pace = age < IMPORT_SLOW_AFTER_MS ? IMPORT_READ_MS : IMPORT_READ_SLOW_MS;
    const wait = Math.max(now ? 0 : pace, reader.notBefore - Date.now());
    if (wait <= 0) void read(typeId, reader);
    else reader.timer = setTimeout(() => void read(typeId, reader), wait);
  }

  /** Reads as soon as possible: one request at a time, so after the one under way. */
  function hurry(typeId: string, reader: Reader): void {
    if (reader.inFlight) reader.again = true;
    else plan(typeId, reader, true);
  }

  function drop(typeId: string, reader: Reader): void {
    readers.delete(typeId);
    if (reader.timer !== null) clearTimeout(reader.timer);
    reader.stop.abort();
  }

  /** Brings the reading of a type in line with its entry. */
  function align(typeId: string): void {
    const job = entryOf(typeId)?.job;
    const reader = readers.get(typeId);
    if (reader && runs(job) && job.importId === reader.importId) return;
    if (reader) drop(typeId, reader);
    if (!runs(job)) return;
    const next: Reader = {
      importId: job.importId,
      stop: new AbortController(),
      timer: null,
      inFlight: false,
      again: false,
      notBefore: 0,
    };
    readers.set(typeId, next);
    plan(typeId, next, true);
  }

  return {
    follow() {
      const unwatch = watch(align);
      const onVisibility = () => {
        for (const [typeId, reader] of readers) {
          if (document.visibilityState !== 'hidden') hurry(typeId, reader);
          else plan(typeId, reader);
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      // Those that ran when the provider was last here (the same client, a new API object).
      for (const { queryKey } of cache.findAll({ queryKey: importJobsPrefix(tenantId, userId) })) {
        align(queryKey[3] as string);
      }
      return () => {
        unwatch();
        document.removeEventListener('visibilitychange', onVisibility);
        for (const [typeId, reader] of readers) drop(typeId, reader);
      };
    },
    jobs: {
      async start({ typeId, mode, csv }) {
        const before = entryOf(typeId);
        if (before?.starting || runs(before?.job)) {
          throw new RuntimeDataError('IMPORT_RUNNING', 'An import of this type is running');
        }
        const mark = newId();
        put(typeId, { startedAt: 0, job: null, ...before, starting: mark });
        /** The entry, while it still waits for this start. */
        const waiting = () => {
          const held = entryOf(typeId);
          return held?.starting === mark ? held : undefined;
        };
        try {
          const { importId, rows } = await records.importStart({ typeId, mode, csv });
          const job: CsvImportJob = {
            importId,
            typeId,
            status: 'queued',
            rows,
            done: 0,
            created: 0,
            updated: 0,
            failed: 0,
            errors: [],
          };
          // Emptied meanwhile: the import runs on, and nothing is kept of it here.
          if (waiting()) put(typeId, { job, startedAt: Date.now(), starting: null });
          return job;
        } catch (error) {
          const held = waiting();
          if (held?.job) put(typeId, { ...held, starting: null });
          else if (held) forget(typeId);
          throw toDataError(error);
        }
      },
      async cancel(typeId) {
        const job = entryOf(typeId)?.job;
        if (!runs(job)) return;
        try {
          await records.importCancel({ importId: job.importId });
        } catch (error) {
          throw toDataError(error);
        } finally {
          // The answer has only a status: the counts, and whether `done` was faster, are read.
          const reader = readers.get(typeId);
          if (reader?.importId === job.importId) hurry(typeId, reader);
        }
      },
      dismiss(typeId) {
        const held = entryOf(typeId);
        if (!held || runs(held.job)) return;
        if (held.starting) put(typeId, { ...held, job: null });
        else forget(typeId);
      },
      current: (typeId) => entryOf(typeId)?.job ?? null,
      subscribe: (listener) => watch(() => listener()),
    },
  };
}

/**
 * The imports of the signed-in user, followed while the caller is mounted; undefined without the
 * feature (`offered`), before `me` is known, or with a client that lacks one of the three calls.
 * The memo hangs on `api`: an oRPC client answers each property read with a new proxy.
 */
export function useImportJobs({
  api,
  client,
  offered,
  tenantId,
  userId,
}: {
  api: RuntimeApi;
  client: QueryClient;
  offered: boolean;
  tenantId: string | undefined;
  userId: string | undefined;
}): CsvImportJobs | undefined {
  const access = useMemo(() => {
    const { records } = api;
    if (!offered || !tenantId || !userId) return undefined;
    if (!records.importStart || !records.importStatus || !records.importCancel) return undefined;
    return createImportJobs({ records: records as ImportApi, client, tenantId, userId });
  }, [api, client, offered, tenantId, userId]);
  // `clearClient` runs for another tenant or `permissionsVersion`, not for another user alone.
  useEffect(() => {
    if (!tenantId || !userId) return;
    client.removeQueries({
      queryKey: [IMPORT_JOBS_KEY],
      predicate: ({ queryKey }) => queryKey[1] !== tenantId || queryKey[2] !== userId,
    });
  }, [client, tenantId, userId]);
  useEffect(() => access?.follow(), [access]);
  return access?.jobs;
}
