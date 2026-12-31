// The imports of a file that run on the server (`records.importStart`, `importStatus`,
// `importCancel`; docs/design/part-06.md 2.11), followed by the runtime and not by the dialog that
// started them: `CsvTransfer.jobs` (`use-import-jobs.ts`, which loads this module once a list shows
// its import button). At most one import per record type, only those the user started in this page;
// after a reload nothing is known of them, while they run on.
//
// What is known of an import is an entry of the runtime's query client under `importJobKey`
// (tenant, user, type), written by hand and never observed. So everything that empties the client
// empties it too, and nothing else holds a copy: the reader below follows the client's cache, and an
// entry that is gone stops its reading and drops the answer on its way. What it reads of the client
// it reads through the `OwnCache` of its user: once somebody else is signed in it finds nothing.
import type { CsvImportJob, CsvImportJobs } from '@erp/blocks';
import { newId } from '@erp/db/id';
import { replaceEqualDeep } from '@tanstack/react-query';
import { rereadType, watchImportJobs } from './cache.ts';
import { errorCodeOf, RuntimeDataError, toDataError } from './errors.ts';
import { importJobKey, importJobsPrefix, ME_KEY } from './keys.ts';
import type { ImportJobEntry, ImportJobsOf } from './use-import-jobs.ts';

/** The pace of reading: every 2 seconds, and every 10 from two minutes after the start. */
export const IMPORT_READ_MS = 2_000;
export const IMPORT_READ_SLOW_MS = 10_000;
export const IMPORT_SLOW_AFTER_MS = 120_000;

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

export interface ImportJobsAccess {
  /** What changes an import; what is known of one is read from the cache. */
  jobs: Pick<CsvImportJobs, 'start' | 'cancel' | 'dismiss'>;
  /** Reads every running import of this tenant and user until the returned function is called. */
  follow(): () => void;
}

export function createImportJobs({
  records,
  client,
  cache,
  tenantId,
  userId,
}: ImportJobsOf): ImportJobsAccess {
  const queries = client.getQueryCache();
  const keyOf = (typeId: string) => importJobKey(tenantId, userId, typeId);
  const entryOf = (typeId: string) => cache.getQueryData<ImportJobEntry>(keyOf(typeId));

  /** Stores `entry`; equal parts keep their identity, and an equal entry changes nothing. */
  function put(typeId: string, entry: ImportJobEntry): void {
    // Unobserved entries are dropped after five minutes unless they say otherwise.
    const query = queries.build<ImportJobEntry>(client, {
      queryKey: keyOf(typeId),
      gcTime: Number.POSITIVE_INFINITY,
    });
    const next = replaceEqualDeep(query.state.data, entry);
    if (next !== query.state.data) query.setData(next, { manual: true });
  }
  const forget = (typeId: string) => client.removeQueries({ queryKey: keyOf(typeId), exact: true });

  const readers = new Map<string, Reader>();

  /**
   * Reads who is signed in; false when that could not be read. The client is emptied before this
   * answers when it is somebody else.
   */
  async function readMe(): Promise<boolean> {
    const answers = () => client.getQueryState(ME_KEY)?.dataUpdateCount ?? 0;
    const before = answers();
    await client.refetchQueries({ queryKey: ME_KEY, exact: true });
    return answers() > before;
  }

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
      // `NOT_FOUND`: the server no longer knows the import, so no later read can tell more. It says
      // the same to somebody who signed in in another tab, whose cookie this read carried: who it
      // is comes first, before anything is shown or read again in their name.
      const gone = errorCodeOf(error) === 'NOT_FOUND' && cache.mine() && (await readMe());
      change = gone ? { status: 'failed' } : { unreachable: true };
    }
    reader.inFlight = false;
    const held = entryOf(typeId);
    // Emptied, forgotten or left meanwhile: a late answer writes nothing.
    if (readers.get(typeId) !== reader || !held?.job) return;
    const { unreachable: _before, ...known } = held.job;
    const job: CsvImportJob = { ...known, ...change };
    put(typeId, { ...held, job });
    if (runs(job)) plan(typeId, reader);
    else rereadType(client, cache, tenantId, typeId);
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
      const unwatch = watchImportJobs(client, tenantId, userId, align);
      const onVisibility = () => {
        for (const [typeId, reader] of readers) {
          if (document.visibilityState !== 'hidden') hurry(typeId, reader);
          else plan(typeId, reader);
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      // Those that ran when the provider was last here (the same client, a new API object).
      for (const { queryKey } of queries.findAll({
        queryKey: importJobsPrefix(tenantId, userId),
      })) {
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
    },
  };
}
