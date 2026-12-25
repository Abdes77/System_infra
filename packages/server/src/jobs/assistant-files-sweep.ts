// The job `assistant.files.sweep` (TAS9), daily per tenant, on the rows of
// `tenant.assistant_files` (the uploads themselves are `files.sweep`'s). Two rules, in pages:
// - `expired`: a row past `expires_at` is deleted;
// - `unreachable`: a younger row whose file a record holds, or whose bytes are gone, is reached by
//   nobody, so its `lines` go. The rest stays until it expires: the assistant asks by `sha256`
//   whether the same paper came in the last 24 hours.
// The feature is `core`, so the rows also go once `assistant.files` is switched off.
import { commitChange, type TenantWriteTx } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';

export const ASSISTANT_FILES_SWEEP_JOB = 'assistant.files.sweep';
export const ASSISTANT_FILES_SWEEP_EVERY_SECONDS = 86_400;
/** Rows per page, each page one change. */
export const ASSISTANT_FILES_SWEEP_PAGE = 200;
/** The work of one run: well within the runner's time limit of 20 seconds. */
export const ASSISTANT_FILES_SWEEP_SLICE_MS = 15_000;

export interface AssistantFilesSweepOptions {
  page?: number;
  sliceMs?: number;
  /** The clock the slice is measured with, in milliseconds (tests). */
  clock?: () => number;
}

const UNREACHABLE = `a.expires_at > now() and a.lines is not null and not exists (
  select 1 from tenant.file_objects f
   where f.tenant_id = a.tenant_id and f.id = a.file_id and f.record_id is null
     and f.attached_at is null and f.deleted_at is null)`;

const RULES = [
  {
    rule: 'expired',
    where: 'a.expires_at <= now()',
    write: 'delete from tenant.assistant_files a',
  },
  {
    rule: 'unreachable',
    where: UNREACHABLE,
    write: 'update tenant.assistant_files a set lines = null',
  },
] as const;
type Rule = (typeof RULES)[number];

/** One page of a rule; how many rows it found. Each row is checked again as it is written. */
async function sweepPage(ctx: JobContext, rule: Rule, limit: number): Promise<number> {
  const found = await ctx.db.read((tx) =>
    tx.query<{ id: string }>(
      `select a.file_id::text as id from tenant.assistant_files a
        where a.tenant_id = $1::uuid and ${rule.where}
        order by a.expires_at, a.file_id limit $2`,
      [tx.tenantId, limit],
    ),
  );
  if (found.length === 0) return 0;
  if (ctx.signal.aborted) throw new Error(`${ASSISTANT_FILES_SWEEP_JOB}: run cut off`);
  const apply = async (tx: TenantWriteTx): Promise<string[]> => {
    const rows = await tx.query<{ id: string }>(
      `${rule.write} where a.tenant_id = $1::uuid and a.file_id = any($2::uuid[])
         and ${rule.where} returning a.file_id::text as id`,
      [tx.tenantId, found.map((r) => r.id)],
    );
    return rows.map((r) => r.id);
  };
  const detail = (fileIds: string[]) => ({ rule: rule.rule, fileIds });
  // Not `ctx.commit`: it ends the event of the run, and a run writes several pages.
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'assistantFiles.sweep',
    object: { kind: 'file', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: detail,
    events: (fileIds) => [{ topic: 'assistantFiles.swept', payload: detail(fileIds) }],
  });
  return found.length;
}

/**
 * The handler. After about 15 seconds of work, or once the run is cut off, it ends with `again`;
 * there is no cursor, the next run goes on where the rows say. A second run finds nothing to do.
 */
export async function sweepAssistantFiles(
  ctx: JobContext,
  options: AssistantFilesSweepOptions = {},
): Promise<JobResult> {
  const page = options.page ?? ASSISTANT_FILES_SWEEP_PAGE;
  const sliceMs = options.sliceMs ?? ASSISTANT_FILES_SWEEP_SLICE_MS;
  const clock = options.clock ?? Date.now;
  const started = clock();
  let longest = 0;
  let worked = false;
  for (const rule of RULES) {
    for (;;) {
      // Another page only when it would still end within the slice; the first one always runs.
      if (worked && (ctx.signal.aborted || clock() - started + longest >= sliceMs)) {
        return { again: { afterSeconds: 0 } };
      }
      const pageStarted = clock();
      const found = await sweepPage(ctx, rule, page);
      longest = Math.max(longest, clock() - pageStarted);
      if (found > 0) worked = true;
      if (found < page) break;
    }
  }
}

/** Defines the job and its daily schedule, unless this process knows it already. */
export function registerAssistantFilesSweepJob(): void {
  if (jobByName(ASSISTANT_FILES_SWEEP_JOB)) return;
  const job = defineJob({
    name: ASSISTANT_FILES_SWEEP_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => sweepAssistantFiles(ctx),
  });
  defineSchedule({
    name: ASSISTANT_FILES_SWEEP_JOB,
    job,
    everySeconds: ASSISTANT_FILES_SWEEP_EVERY_SECONDS,
  });
}
