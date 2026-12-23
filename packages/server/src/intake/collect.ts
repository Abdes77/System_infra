// Reading the source of a project (docs/design/part-40-core.md sections 4.5 and 5.1;
// autobuild/SPEC.md Q40.105, Q40.115): who reads which kind of source, and the question to the
// malware scanner that comes before anything reads an uploaded file. The job that runs a collector
// is `../jobs/intake-collect.ts`.
//
// A collector does one bounded slice a call and says how it went. It saves what it read together
// with `progress` or `cursor` in one `commitInSlice`, so that a run that breaks off between two saves
// goes on from the last one. It never calls `ctx.commit`: that records the event of the run done, and
// the next slice would not run. A wait is an answer (`again` with seconds), never a sleep.
import { type Change, commitChange, type JsonObject, type TenantWriteTx } from '@erp/db';
import type { JobContext } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { objectStore } from '../adapters/object-store.ts';
import { scanFile } from '../adapters/scan.ts';
import { SCAN_GIVE_UP_SECONDS, scanDelaySeconds } from '../jobs/file-jobs.ts';
import {
  change,
  type IntakeProject,
  type IntakeRun,
  projectChanged,
  type SourceFile,
  touch,
} from './store.ts';
import { dropSourceFile, removeSourceBytes, SOURCE_FILE_KIND } from './uploads.ts';

// ---------- who reads what ----------

export interface CollectSlice {
  ctx: JobContext;
  run: IntakeRun;
  project: IntakeProject;
  /** The run's two states as last saved (`saveProgress`, `saveCursor`); `{}` in a new run. */
  progress: JsonObject;
  cursor: JsonObject;
  /** The workspace's resolved limits, read anew for every slice (`stagePage`). */
  limits: Readonly<Record<string, number>>;
  /** How long this call may work, in milliseconds of `clock`; at least one step is always done. */
  sliceMs: number;
  clock: () => number;
}

/** `done` and `stopped` end the run, `paused` leaves it to the person to go on (`collect.start`). */
export type CollectAnswer =
  | { state: 'done' }
  | { state: 'again'; afterSeconds: number }
  /** `code`: at most 64 characters, the run's `error_code`; never a text of the source. */
  | { state: 'paused' | 'stopped'; code: string };

export type Collector = (slice: CollectSlice) => Promise<CollectAnswer>;

const collectors = new Map<IntakeProject['sourceKind'], Collector>();

/**
 * Sets who reads the sources of `kind`, in place of who did, and answers a function that puts that
 * one back (tests).
 */
export function registerCollector(
  kind: IntakeProject['sourceKind'],
  collector: Collector,
): () => void {
  const before = collectors.get(kind);
  collectors.set(kind, collector);
  return () => {
    if (collectors.get(kind) !== collector) return;
    if (before) collectors.set(kind, before);
    else collectors.delete(kind);
  };
}

export const collectorOf = (kind: IntakeProject['sourceKind']): Collector | undefined =>
  collectors.get(kind);

/** `commitChange` for a write that does not end the run; refused once the runner cut the slice off. */
export async function commitInSlice<T>(ctx: JobContext, write: Change<T>): Promise<T> {
  if (ctx.signal.aborted) throw new Error(`${ctx.job}: the slice was cut off`);
  return commitChange(ctx.db, write);
}

// ---------- the scanner ----------

export type SourceScan =
  | { state: 'clean' }
  /** No verdict yet: the slice ends with `again` after these seconds. */
  | { state: 'pending'; afterSeconds: number }
  /** The source is `failed` with the code; the run goes on with the others. */
  | { state: 'failed'; code: 'file_gone' | 'infected' | 'scan_failed' };

type Source = Pick<SourceFile, 'id' | 'projectId' | 'fileId'>;

/** A write on a source, with its project locked. */
const writeSource = (
  ctx: JobContext,
  source: Source,
  action: string,
  apply: (tx: TenantWriteTx) => Promise<void>,
  code?: string,
): Promise<void> =>
  commitInSlice(ctx, {
    ...change(ctx.actor, action, 'source', source.id),
    authorize: async () => {},
    apply: async (tx) => {
      await touch(tx, source.projectId);
      await apply(tx);
    },
    audit: () => ({
      projectId: source.projectId,
      sourceId: source.id,
      fileId: source.fileId,
      ...(code === undefined ? {} : { reason: code }),
    }),
    events: () => [projectChanged(source.projectId)],
  });

/** Ends a source that cannot be read; its file goes too, since nothing reads it any more. */
async function failSource(
  ctx: JobContext,
  source: Source,
  code: Extract<SourceScan, { state: 'failed' }>['code'],
): Promise<SourceScan> {
  await writeSource(
    ctx,
    source,
    'file.fail',
    async (tx) => {
      const failed = await tx.query(
        `update tenant.intake_sources set state = 'failed', error_code = $3
          where tenant_id = $1::uuid and id = $2::uuid and state = 'uploaded' returning 1`,
        [tx.tenantId, source.id, code],
      );
      if (failed.length === 0) throw new NotFoundError();
      await dropSourceFile(tx, source.fileId, code === 'infected' ? 'infected' : 'failed');
    },
    code,
  );
  await removeSourceBytes(ctx.db, ctx.actor, source.fileId);
  return { state: 'failed', code };
}

/**
 * Asks whether an `uploaded` source may be read; only `clean` says yes. The store is asked first:
 * a file whose bytes are gone fails its source, while a store or a scanner that throws is an error
 * of the run, which the queue tries again. A file found clean is not scanned a second time, so
 * every slice may ask. Never answers the bytes.
 */
export async function scanSource(ctx: JobContext, source: Source): Promise<SourceScan> {
  // By the database's clock, which also wrote `asked_scan_at`.
  const [file] = await ctx.db.read((tx) =>
    tx.query<{ status: string | null; asked: number | null }>(
      `select f.status, extract(epoch from now() - s.asked_scan_at)::float8 as asked
         from tenant.intake_sources s
         left join tenant.file_objects f
           on f.tenant_id = s.tenant_id and f.id = s.file_id and f.kind = $3
              and f.deleted_at is null
        where s.tenant_id = $1::uuid and s.id = $2::uuid and s.project_id = $4::uuid
          and s.state = 'uploaded'`,
      [tx.tenantId, source.id, SOURCE_FILE_KIND, source.projectId],
    ),
  );
  if (!file) throw new NotFoundError();
  const store = objectStore();
  if (!store) throw new Error('intake: no object store is configured');
  const ref = { tenantId: ctx.tenantId, fileId: source.fileId };
  const stat = await store.stat(ref);
  // A file that was dropped is out of use, whatever the store still holds.
  if (!stat || (file.status !== 'scanning' && file.status !== 'clean')) {
    return failSource(ctx, source, 'file_gone');
  }
  if (file.status === 'clean') return { state: 'clean' };

  const { verdict } = await scanFile(ref);
  if (verdict === 'infected') return failSource(ctx, source, 'infected');
  if (verdict === 'pending') {
    if (file.asked === null) {
      await writeSource(ctx, source, 'file.scan_ask', async (tx) => {
        await tx.query(
          `update tenant.intake_sources set asked_scan_at = now()
            where tenant_id = $1::uuid and id = $2::uuid and asked_scan_at is null`,
          [tx.tenantId, source.id],
        );
      });
    }
    const asked = file.asked ?? 0;
    if (asked >= SCAN_GIVE_UP_SECONDS) return failSource(ctx, source, 'scan_failed');
    return { state: 'pending', afterSeconds: scanDelaySeconds(asked) };
  }
  await writeSource(ctx, source, 'file.clean', async (tx) => {
    const cleared = await tx.query(
      `update tenant.file_objects set status = 'clean', scanned_at = now()
        where tenant_id = $1::uuid and id = $2::uuid and kind = $3 and status = 'scanning'
        returning 1`,
      [tx.tenantId, source.fileId, SOURCE_FILE_KIND],
    );
    if (cleared.length === 0) throw new NotFoundError();
  });
  return { state: 'clean' };
}
