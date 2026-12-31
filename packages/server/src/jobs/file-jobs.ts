// The jobs of uploaded files (docs/design/part-03.md D13 and section 4.6; step T03S16). They
// decide whether bytes can ever be served, so they keep to a few rules:
//
// - The scanner is never called inside a transaction: `files.scan` reads the row in one short
//   read, asks `scanFile` outside any transaction, and writes the verdict in one change.
// - Only a verdict of the scanner makes an uploaded file `clean`; `pending` writes nothing and asks
//   again later with a growing, capped delay; a file still `scanning` 24 hours after `created_at`
//   that nobody holds is `failed`.
// - A file is held by a record, or by a module that took it (`files/take.ts`) and did not let it
//   go: `HELD` is the one place that says so. A held file never loses its bytes for want of a
//   verdict (review R6, S1): with no scanner, or one that says nothing, it stays `scanning`, so
//   nobody is served it, the sweep asks again once a day, and the sweep's run fails with the number
//   of such files, so staff see them among the failed jobs. When the scanner says it can never judge
//   the file (`cannotBeScanned`), it ends as `failed` with `UNCHECKABLE_DETAIL`: kept, not served,
//   not asked for again. Only a verdict against it, or its holder letting go, removes it.
// - Bytes leave the store in two orders, each safe against a record save that claims the file at
//   the same moment (a claim needs `deleted_at is null` and a status other than `infected` and
//   `failed`, T03S17):
//   - an `infected` or `failed` file can no longer be claimed or served, so its status is written
//     first, then the object is removed, then `deleted_at` is set. A run that stops in between
//     leaves a row the daily sweep finds again (`infected` or `failed`, `deleted_at is null`). A
//     file a module let go can be claimed, taken and served by nobody either, whatever its status,
//     and goes the same way;
//   - an unattached or long-detached file is still claimable, so `deleted_at` is set first (the
//     claim and the link are refused from then on), then the object is removed.
// - An upload link still works for 10 minutes, whatever became of its file: once the bytes are
//   removed it takes them again. So a file whose bytes went within an hour of `created_at`
//   (infected, or let go by a module) is looked at once more after that hour, when no link of it
//   works any more: the rule `last_look` removes the object again and moves `deleted_at` to now.
//   From then on nothing can put bytes under that id.
// - The sweep never touches a logo (`kind = 'attachment'` only) nor removes a held file (its rules
//   ask for no holder, or for `detached_at`: 30 days ago for a record's, at once for a module's).
//
// Both jobs keep stored bytes in order whatever the plan says, so they name the feature `core`.
import {
  type Change,
  commitChange,
  type Json,
  type OutboxEvent,
  type TenantWriteTx,
} from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  jobEvent,
} from '@erp/jobs';
import { UNCHECKABLE_DETAIL } from '@erp/records';
import { type ObjectRef, type ObjectStore, objectStore } from '../adapters/object-store.ts';
import { cannotBeScanned, type ScanResult, scanFile } from '../adapters/scan.ts';
import { FILES_SCAN_JOB } from '../procedures/files.ts';

export { FILES_SCAN_JOB };
export const FILES_SWEEP_JOB = 'files.sweep';
/** Once a day per tenant. */
export const FILES_SWEEP_EVERY_SECONDS = 86_400;

/** The delays between two questions to a scanner that answers `pending`; the last one repeats. */
export const SCAN_RETRY_SECONDS: readonly number[] = [5, 15, 60, 300];
/** A file still `scanning` this long after `created_at` is `failed`: 24 hours. */
export const SCAN_GIVE_UP_SECONDS = 24 * 60 * 60;
/** Files the sweep handles per page. */
export const FILES_SWEEP_PAGE = 200;
/** The work of one sweep run: well within the runner's time limit of 20 seconds. */
export const FILES_SWEEP_SLICE_MS = 15_000;
/** Objects removed at the same time. */
const REMOVE_CONCURRENCY = 8;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * SQL, true or false for every row: a record holds the file, or held it (its 30 days are the rule
 * `DETACHED`), or a module holds it outside any record and did not let it go (`files/take.ts`).
 */
const HELD = '(record_id is not null or (attached_at is not null and detached_at is null))';

/** The scanner a job asks; default `scanFile` with the active store. */
export type Scanner = (ref: ObjectRef) => Promise<ScanResult>;

export interface ScanJobOptions {
  /** The scanner; default `scanFile`. */
  scan?: Scanner;
  /** The store objects are removed from; default `objectStore()`. */
  store?: () => ObjectStore | null;
  /** The clock of the delays and of the 24 hours (tests); default the current time. */
  now?: () => Date;
}

export interface SweepJobOptions {
  /** The store objects are removed from; default `objectStore()`. */
  store?: () => ObjectStore | null;
  /** Files per page; default 200. */
  page?: number;
  /** The work of one run in milliseconds before it continues with `again`; default 15,000. */
  sliceMs?: number;
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
}

/** The file an event of `files.scan` names: `{ fileId }`. */
function fileOf(ctx: JobContext): string | null {
  const payload = ctx.event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { fileId } = payload as Record<string, unknown>;
  return typeof fileId === 'string' && UUID.test(fileId) ? fileId : null;
}

/**
 * The delay before the scanner is asked again, from the seconds since the file was given to it:
 * 5 s in the first 5 s, 15 s up to 20 s, 60 s up to 80 s, then 300 s. Each question that is
 * answered `pending` is so followed by a longer wait, up to the cap, without a counter in a row.
 */
export function scanDelaySeconds(elapsedSeconds: number): number {
  let passed = 0;
  for (const step of SCAN_RETRY_SECONDS) {
    if (elapsedSeconds < passed + step) return step;
    passed += step;
  }
  return SCAN_RETRY_SECONDS[SCAN_RETRY_SECONDS.length - 1] as number;
}

/** The active store, or an error: an object cannot be removed without one. */
function storeOf(options: { store?: () => ObjectStore | null }): ObjectStore {
  const store = (options.store ?? objectStore)();
  if (!store) throw new Error('files: no object store is configured');
  return store;
}

/** What `removeObjects` could not remove: the file ids, and the first error the store gave. */
interface RemoveFailures {
  failed: string[];
  error: unknown;
}

/**
 * Removes the objects of `fileIds` of the tenant, a few at a time; a missing one is no error.
 * Never rejects: an object the store failed to remove is answered in `failed`, so one object
 * that cannot be removed does not keep the others (or the sweep's later rules) from their turn.
 */
export async function removeObjects(
  store: Pick<ObjectStore, 'remove'>,
  tenantId: string,
  fileIds: readonly string[],
): Promise<RemoveFailures> {
  const out: RemoveFailures = { failed: [], error: undefined };
  let next = 0;
  const worker = async () => {
    while (next < fileIds.length) {
      const fileId = fileIds[next++] as string;
      try {
        await store.remove({ tenantId, fileId });
      } catch (error) {
        if (out.failed.length === 0) out.error = error;
        out.failed.push(fileId);
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(REMOVE_CONCURRENCY, fileIds.length) }, () => worker()),
  );
  return out;
}

/** A change of the files of this tenant, as the system actor of the run. */
function filesChange<T>(
  ctx: JobContext,
  action: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  audit: (result: T) => Json,
  events: (result: T) => OutboxEvent[],
  objectId: string = ctx.tenantId,
): Change<T> {
  return {
    actor: ctx.actor,
    action,
    object: { kind: 'file', id: objectId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit,
    events,
  };
}

/** `commitChange(ctx.db, …)`, refused once the run is cut off: the next run goes on. */
function commitOf(ctx: JobContext, label: string) {
  return <T>(change: Change<T>): Promise<T> => {
    if (ctx.signal.aborted) return Promise.reject(new Error(`${label}: run cut off`));
    return commitChange(ctx.db, change);
  };
}

/** Thrown inside the verdict change when the file is no longer `scanning`: nothing is written. */
class NotScanning extends Error {
  constructor() {
    super('files.scan: the file is no longer scanning');
    this.name = 'NotScanning';
  }
}

/** Sets `deleted_at` of the `infected` or `failed` files of `fileIds` whose bytes were removed. */
function bytesRemovedChange(
  ctx: JobContext,
  fileIds: string[],
  rule: string,
  objectId: string = ctx.tenantId,
): Change<string[]> {
  return filesChange(
    ctx,
    'file.bytes.remove',
    async (tx) =>
      (
        await tx.query<{ id: string }>(
          `update tenant.file_objects set deleted_at = now()
            where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
              and status in ('infected', 'failed') and deleted_at is null
            returning id::text as id`,
          [tx.tenantId, fileIds],
        )
      ).map((r) => r.id),
    (ids) => ({ rule, fileIds: ids }),
    (ids) => [{ topic: 'files.swept', payload: { rule, fileIds: ids } }],
    objectId,
  );
}

/**
 * The handler of `files.scan { fileId }` (design part 03, D13 and 4.6). A payload that names no
 * `scanning` attachment of this tenant ends at once. Otherwise the scanner is asked outside any
 * transaction:
 * - `clean` or `infected`: one `ctx.commit` (`file.scan`) sets the status, `scanned_at` and
 *   `scan_detail`, with the event `files.scanned { fileId, status }`; for `infected` the object is
 *   then removed and `deleted_at` set.
 * - `pending`: nothing is written and the run ends with `again` after `scanDelaySeconds`; a file
 *   still `scanning` 24 hours after `created_at` becomes `failed` the same way as `infected` when
 *   nobody holds it, and else stays as it is until the sweep asks for it again.
 * A run that writes a verdict ends without `again` (`ctx.commit` records the event done). A
 * second run of the same delivery finds the file no longer `scanning` and writes nothing.
 */
export async function scanUpload(
  ctx: JobContext,
  options: ScanJobOptions = {},
): Promise<JobResult> {
  const fileId = fileOf(ctx);
  if (!fileId) return;
  const [row] = await ctx.db.read((tx) =>
    tx.query<{ created_at: Date | string; held: boolean }>(
      `select created_at, ${HELD} as held from tenant.file_objects
        where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment'
          and status = 'scanning' and deleted_at is null`,
      [tx.tenantId, fileId],
    ),
  );
  if (!row) return;
  const ref: ObjectRef = { tenantId: ctx.tenantId, fileId };
  // Outside any transaction.
  const result = await (options.scan ?? ((r: ObjectRef) => scanFile(r)))(ref);
  let status: 'clean' | 'infected' | 'failed';
  let detail: string | null = result.detail ?? null;
  // Final for a held file. One nobody holds yet waits as before: it can still be claimed or taken.
  const uncheckable = row.held && cannotBeScanned(result);
  if (uncheckable) {
    status = 'failed';
    detail = UNCHECKABLE_DETAIL;
  } else if (result.verdict === 'pending') {
    const now = (options.now ?? (() => new Date()))().getTime();
    const created = new Date(row.created_at).getTime();
    if (now - created < SCAN_GIVE_UP_SECONDS * 1000) {
      // Asked again later; the delay grows with the time since the file was given to the scanner.
      const since = ctx.event ? ctx.event.createdAt.getTime() : created;
      return { again: { afterSeconds: scanDelaySeconds(Math.max(0, now - since) / 1000) } };
    }
    // Kept for its holder: the sweep asks for it again, once a day.
    if (row.held) return;
    status = 'failed';
    detail = detail ? `no verdict within 24 hours (${detail})` : 'no verdict within 24 hours';
  } else {
    status = result.verdict;
  }
  try {
    await ctx.commit(
      filesChange(
        ctx,
        'file.scan',
        async (tx) => {
          const rows = await tx.query(
            `update tenant.file_objects
                set status = $3, scanned_at = now(), scan_detail = $4
              where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment'
                and status = 'scanning' and deleted_at is null
                and ($3 <> 'failed' or ${HELD} = $5::boolean)
              returning id`,
            [tx.tenantId, fileId, status, detail, uncheckable],
          );
          // Settled by another run, claimed, taken or let go meanwhile: this change is rolled back.
          if (rows.length === 0) throw new NotScanning();
          return status;
        },
        (s) => ({ fileId, status: s, ...(detail ? { detail } : {}) }),
        (s) => [{ topic: 'files.scanned', payload: { fileId, status: s } }],
        fileId,
      ),
    );
  } catch (error) {
    if (error instanceof NotScanning) return;
    throw error;
  }
  if (status === 'clean' || uncheckable) return;
  // The status already keeps the file from being claimed or served; now its bytes go. When the
  // store fails, `deleted_at` stays null and the sweep's rule `bytes_left` removes them later.
  const removal = await removeObjects(storeOf(options), ctx.tenantId, [fileId]);
  if (removal.failed.length > 0) throw removal.error;
  await commitOf(ctx, FILES_SCAN_JOB)(bytesRemovedChange(ctx, [fileId], status, fileId));
}

/**
 * Ids of one page of the tenant's attachment files that `where` selects, oldest first, leaving
 * out `skip` (files this run already tried and could not finish).
 */
async function pageOf(
  ctx: JobContext,
  where: string,
  limit: number,
  skip: readonly string[] = [],
): Promise<string[]> {
  const rows = await ctx.db.read((tx) =>
    tx.query<{ id: string }>(
      `select id::text as id from tenant.file_objects
        where tenant_id = $1::uuid and kind = 'attachment' and (${where})
          and id <> all($3::uuid[])
        order by created_at, id limit $2`,
      [tx.tenantId, limit, [...skip]],
    ),
  );
  return rows.map((r) => r.id);
}

/** SQL, true once no upload link of the file works: 10 minutes from `created_at`, and room to spare. */
const LINK_ENDED = `created_at < now() - interval '1 hour'`;

// The rules of the sweep, in the order they run. Each `where` is fixed text of this file.
/** Uploads never completed within 24 hours (their link ended after 10 minutes). */
const EXPIRED = `status = 'uploading' and deleted_at is null
  and created_at < now() - interval '24 hours'`;
/**
 * Files without a verdict 24 hours after `created_at` that nobody holds. A held one stays
 * `scanning` (`UNSCANNED`), one a record let go of waits out the 30 days of `DETACHED`.
 */
const SCAN_TIMED_OUT = `status = 'scanning' and deleted_at is null and not ${HELD}
  and created_at < now() - interval '24 hours'`;
/** Held files that have had no verdict for 24 hours: staff are told. */
const UNSCANNED = `status = 'scanning' and deleted_at is null and ${HELD}
  and detached_at is null and created_at < now() - interval '24 hours'`;
/**
 * `infected` or `failed` files whose bytes may still be stored. `LINK_ENDED` keeps clear of an
 * upload link that still works, which could put bytes back. A file its
 * holder keeps because nobody can judge it is left out until the holder let it go, a record's until
 * 30 days after.
 */
const BYTES_LEFT = `status in ('infected', 'failed') and deleted_at is null
  and not (status = 'failed' and coalesce(scan_detail, '') = '${UNCHECKABLE_DETAIL}'
    and ${HELD}
    and (detached_at is null or detached_at >= now() - interval '30 days'))
  and ${LINK_ENDED}`;
/**
 * Files a module let go (`releaseFiles`), whatever their status: nobody can claim, take or serve
 * them again. A record's file never matches: a record that lets go of one stays named on its row.
 * They do not wait for the end of their upload link; `LAST_LOOK` comes back to those it may refill.
 */
const RELEASED = `deleted_at is null and record_id is null and attached_at is not null
  and detached_at is not null`;
/**
 * Files nobody claimed or took within 24 hours of `created_at`. `infected` and `failed` files are
 * left to `bytes_left` (bytes first, then `deleted_at`), so a store that fails to remove their
 * bytes never leaves `deleted_at` set on bytes that are still stored.
 */
const UNATTACHED = `status in ('scanning', 'clean') and deleted_at is null and record_id is null
  and attached_at is null and created_at < now() - interval '24 hours'`;
/**
 * Files a record let go of more than 30 days ago (`infected` and `failed`: see above). A file a
 * module let go is only `RELEASED`'s, however long ago: here `deleted_at` comes first, so bytes the
 * store fails to remove would stay for good.
 */
const DETACHED = `status in ('scanning', 'clean') and deleted_at is null and record_id is not null
  and detached_at is not null and detached_at < now() - interval '30 days'`;
/**
 * Files whose bytes were removed while an upload link of theirs may still have worked, once it has
 * ended. The look moves `deleted_at` past the hour, so each file is looked at once.
 */
const LAST_LOOK = `deleted_at is not null and deleted_at < created_at + interval '1 hour'
  and ${LINK_ENDED}`;
/**
 * Files `scanning` for more than an hour whose scan was not asked again within the hour (a lost
 * delivery). On a `scanning` row `scanned_at` is the time the sweep last asked again.
 */
const SCAN_LOST = `status = 'scanning' and deleted_at is null
  and created_at < now() - interval '1 hour'
  and (scanned_at is null or scanned_at < now() - interval '1 hour')`;

interface SweepPage {
  /** The files the page changed. */
  changed: number;
  /** False when the rule has nothing left. */
  more: boolean;
}

/** What a page of `limit` files read and changed says of the rule. */
const pageResult = (read: number, changed: number, limit: number): SweepPage => ({
  changed,
  more: changed > 0 && read >= limit,
});

/**
 * One page of the sweep's rule `rule`. A page re-reads its files under the rule inside its
 * change, so a file claimed or settled since the page was read is left alone, and a page can be
 * done again without harm.
 */
async function sweepPage(
  ctx: JobContext,
  rule: (typeof FILES_SWEEP_RULES)[number],
  store: ObjectStore,
  limit: number,
  failures: RemoveFailures,
): Promise<SweepPage> {
  const commit = commitOf(ctx, FILES_SWEEP_JOB);
  /** Removes the objects of `ids`; answers those removed and keeps the failures for the run. */
  const removeAll = async (ids: string[]): Promise<string[]> => {
    const { failed, error } = await removeObjects(store, ctx.tenantId, ids);
    if (failed.length === 0) return ids;
    if (failures.failed.length === 0) failures.error = error;
    failures.failed.push(...failed);
    return ids.filter((id) => !failed.includes(id));
  };
  const swept = (ids: string[]) => [{ topic: 'files.swept', payload: { rule, fileIds: ids } }];
  /** Sets `set` on the page's files still under `where`; resolves to the ids it changed. */
  const update = (where: string, set: string, ids: string[]) => (tx: TenantWriteTx) =>
    tx
      .query<{ id: string }>(
        `update tenant.file_objects set ${set}
          where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
            and (${where})
          returning id::text as id`,
        [tx.tenantId, ids],
      )
      .then((rows) => rows.map((r) => r.id));
  switch (rule) {
    case 'released':
    case 'last_look': {
      // Nobody can claim, take or serve these files: bytes first, then the row, as `bytes_left`.
      const where = rule === 'released' ? RELEASED : LAST_LOOK;
      const ids = await pageOf(ctx, where, limit, failures.failed);
      if (ids.length === 0) return { changed: 0, more: false };
      const removed = await removeAll(ids);
      const changed =
        removed.length === 0
          ? []
          : await commit(
              filesChange(
                ctx,
                'file.sweep.remove',
                update(where, 'deleted_at = now()', removed),
                (done) => ({ rule, fileIds: done }),
                swept,
              ),
            );
      return { changed: changed.length, more: ids.length >= limit };
    }
    case 'expired': {
      const ids = await pageOf(ctx, EXPIRED, limit);
      if (ids.length === 0) return { changed: 0, more: false };
      const changed = await commit(
        filesChange(
          ctx,
          'file.sweep.expire',
          update(EXPIRED, `status = 'failed'`, ids),
          (done) => ({ rule, fileIds: done }),
          swept,
        ),
      );
      return pageResult(ids.length, changed.length, limit);
    }
    case 'scan_timed_out': {
      const ids = await pageOf(ctx, SCAN_TIMED_OUT, limit);
      if (ids.length === 0) return { changed: 0, more: false };
      const changed = await commit(
        filesChange(
          ctx,
          'file.scan',
          update(
            SCAN_TIMED_OUT,
            `status = 'failed', scanned_at = now(), scan_detail = 'no verdict within 24 hours'`,
            ids,
          ),
          (done) => ({ rule, fileIds: done }),
          (done) => [
            ...swept(done),
            ...done.map((fileId) => ({
              topic: 'files.scanned',
              payload: { fileId, status: 'failed' },
            })),
          ],
        ),
      );
      return pageResult(ids.length, changed.length, limit);
    }
    case 'bytes_left': {
      // The status keeps these files from being claimed or served: bytes first, then the row.
      // A file whose object the store failed to remove keeps `deleted_at` null, so a later run
      // tries again; the next pages of this run leave it out, so the files after it still go.
      const ids = await pageOf(ctx, BYTES_LEFT, limit, failures.failed);
      if (ids.length === 0) return { changed: 0, more: false };
      const removed = await removeAll(ids);
      const changed =
        removed.length === 0 ? [] : await commit(bytesRemovedChange(ctx, removed, rule));
      return { changed: changed.length, more: ids.length >= limit };
    }
    case 'unattached':
    case 'detached': {
      // Still claimable: `deleted_at` first, so no claim or link follows, then the bytes.
      const where = rule === 'unattached' ? UNATTACHED : DETACHED;
      const ids = await pageOf(ctx, where, limit);
      if (ids.length === 0) return { changed: 0, more: false };
      const changed = await commit(
        filesChange(
          ctx,
          'file.sweep.remove',
          update(where, 'deleted_at = now()', ids),
          (done) => ({ rule, fileIds: done }),
          swept,
        ),
      );
      await removeAll(changed);
      return pageResult(ids.length, changed.length, limit);
    }
    case 'scan_lost': {
      const ids = await pageOf(ctx, SCAN_LOST, limit);
      if (ids.length === 0) return { changed: 0, more: false };
      const changed = await commit(
        filesChange(
          ctx,
          'file.sweep.rescan',
          update(SCAN_LOST, 'scanned_at = now()', ids),
          (done) => ({ rule, fileIds: done }),
          (done) => [...swept(done), ...done.map((fileId) => jobEvent(FILES_SCAN_JOB, { fileId }))],
        ),
      );
      return pageResult(ids.length, changed.length, limit);
    }
  }
}

/**
 * The rules of the sweep, in order: what a module let go first, so no other rule meets it, then
 * the statuses, so the byte rules see them.
 */
export const FILES_SWEEP_RULES = [
  'released',
  'expired',
  'scan_timed_out',
  'bytes_left',
  'unattached',
  'detached',
  'last_look',
  'scan_lost',
] as const;

/**
 * The handler of `files.sweep` (design part 03, 4.6), daily per tenant: uploads `uploading` for
 * more than 24 hours become `failed`; files still `scanning` 24 hours after `created_at` that
 * nobody holds become `failed` (event `files.scanned`); `infected` and `failed` files lose their
 * bytes, files a module let go at once whatever their status; attachment files nobody claimed or
 * took within 24 hours and files a record detached more than 30 days ago lose their
 * bytes (`deleted_at` set, the row stays); files that lost them within an hour of `created_at` lose
 * once more what their upload link may have put back; files `scanning` for more than an hour get a new
 * `files.scan` (at most once an hour each). Pages of 200, each one change with the event
 * `files.swept { rule, fileIds }`, committed with `commitChange(ctx.db, …)` for the reason given
 * at `applyLinkRules` (`record-jobs.ts`): after about 15 seconds of work, or once the run is cut
 * off, it ends with `again` and the next run goes on where the rows say. A second run finds
 * nothing left to do. Without an object store nothing was ever uploaded, and it ends at once.
 * Held files without a verdict for 24 hours are kept, asked for again (`scan_lost`), and fail
 * the run at its end with their number, so staff find them among the failed jobs.
 * An object the store fails to remove does not stop the sweep: every rule still runs, and the
 * run then fails with the store's error (an `infected` or `failed` file keeps `deleted_at` null,
 * so a later run removes its bytes).
 */
export async function sweepFiles(
  ctx: JobContext,
  options: SweepJobOptions = {},
): Promise<JobResult> {
  const store = (options.store ?? objectStore)();
  if (!store) return;
  const page = options.page ?? FILES_SWEEP_PAGE;
  const sliceMs = options.sliceMs ?? FILES_SWEEP_SLICE_MS;
  const clock = options.clock ?? Date.now;
  const started = clock();
  let longestPage = 0;
  let worked = false;
  const failures: RemoveFailures = { failed: [], error: undefined };
  for (const rule of FILES_SWEEP_RULES) {
    for (;;) {
      // Another page only when it would still end within the slice. A run goes on to its first
      // page that changes something, so every continuation makes progress.
      if (worked && (ctx.signal.aborted || clock() - started + longestPage >= sliceMs)) {
        return { again: { afterSeconds: 0 } };
      }
      const pageStarted = clock();
      const { changed, more } = await sweepPage(ctx, rule, store, page, failures);
      longestPage = Math.max(longestPage, clock() - pageStarted);
      if (changed > 0) worked = true;
      if (!more) break;
    }
  }
  // Every rule had its turn; an object the store failed to remove fails the run, so it is seen.
  if (failures.failed.length > 0) throw failures.error;
  // Held files that nobody has judged for a day: nothing is wrong with them that a run could
  // put right, so the run fails with what staff have to do.
  const [waiting] = await ctx.db.read((tx) =>
    tx.query<{ files: string }>(
      `select count(*)::text as files from tenant.file_objects
        where tenant_id = $1::uuid and kind = 'attachment' and ${UNSCANNED}`,
      [tx.tenantId],
    ),
  );
  const files = Number(waiting?.files ?? 0);
  if (files > 0) {
    throw new Error(
      `files.sweep: ${files} attached file(s) without a verdict of the scanner for 24 hours; they are kept and not served. Check FILES_SCAN`,
    );
  }
}

/** Defines the file jobs and the daily sweep, unless this process knows them already. */
export function registerFileJobs(options: { scan?: ScanJobOptions; sweep?: SweepJobOptions } = {}) {
  if (!jobByName(FILES_SCAN_JOB)) {
    // Queued by `files.uploadComplete` and by the sweep (topic `job.files.scan`).
    defineJob({
      name: FILES_SCAN_JOB,
      queue: 'interactive',
      feature: 'core',
      handler: (ctx) => scanUpload(ctx, options.scan),
    });
  }
  if (!jobByName(FILES_SWEEP_JOB)) {
    const job = defineJob({
      name: FILES_SWEEP_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: (ctx) => sweepFiles(ctx, options.sweep),
    });
    defineSchedule({ name: FILES_SWEEP_JOB, job, everySeconds: FILES_SWEEP_EVERY_SECONDS });
  }
}
