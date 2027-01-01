// The job `checklists.subject_gone` (docs/design/part-50.md 4 and 14; autobuild/SPEC.md Q50.111): thirty
// days after the last record a checklist hung on was deleted, the checklist goes with everything on it.
//
// On `record.deleted` it queues itself for 30 days later. Then each checklist of the record is one
// transaction, in the order of locks of `../checklists/index.ts`: the rows of every record it hangs on
// (`recordsGone`), then the checklist. It goes only when all of them are gone and the latest deletion is
// 30 days old by the clock of the database. Otherwise it stays, and the job of the record that was
// deleted last looks again; a record that came back starts anew with its next deletion.
//
// It asks for no key: with `checklists.core` off the records go all the same, and so must this. It
// keeps no person's erasure (`tenant.preparation_erasures`): a restore of the workspace to a day on
// which the record was there brings the checklist back with it.
import { type Change, commitChange, type TenantWriteTx } from '@erp/db';
import {
  defineJob,
  type JobContext,
  type JobResult,
  jobByName,
  jobEvent,
  onEvent,
} from '@erp/jobs';
import { recordsGone, recordTables } from '@erp/records';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { checklistRow, type Subject, storedId, subjectsOf } from '../checklists/access.ts';
import {
  CHECKLIST_REMOVE,
  type RemovedChecklist,
  removeChecklistRows,
} from '../checklists/erase.ts';
import { CHECKLIST_REMOVED } from '../checklists/finish.ts';

export const CHECKLISTS_GONE_JOB = 'checklists.subject_gone';
// Never a reason to ask before a save: the job takes `record.deleted` only, which no save writes, and
// changes no record.
registerRecordReaction(CHECKLISTS_GONE_JOB, async () => false);

/** How long a checklist outlives the last of its records. */
export const CHECKLISTS_GONE_DAYS = 30;
/** The work of one run: well within the runner's time limit of 20 seconds. */
export const CHECKLISTS_GONE_SLICE_MS = 10_000;

const DAY_SECONDS = 86_400;
const KEEP_SECONDS = CHECKLISTS_GONE_DAYS * DAY_SECONDS;
/** SQL of the seconds until 30 days (`keep`) after `at` by the database's clock; null without a time. */
const REST = (at: string, keep: string) =>
  `ceil(extract(epoch from ${at} - now()) + ${keep}::int)::int`;

export interface ChecklistsGoneOptions {
  /** The work of one run in milliseconds before it goes on with `again`; default 10,000. */
  sliceMs?: number;
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
}

/** Ends a change that has nothing to write: the transaction rolls back. */
class NothingToDo extends Error {
  constructor(
    /** The checklist hangs on another record since it was looked at: once more. */
    readonly changed = false,
    /** Seconds until it may go, when that is less than a day. */
    readonly wait: number | null = null,
  ) {
    super('checklists.subject_gone: nothing to do');
    this.name = 'NothingToDo';
  }
}

/** The record an event names, or null. */
function subjectOf(ctx: JobContext): Subject | null {
  const payload = ctx.event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const typeId = storedId(payload.typeId);
  const id = storedId(payload.id);
  return typeId === null || id === null ? null : { typeId, id };
}

const goneOf = (tx: TenantWriteTx, subjects: readonly Subject[]) =>
  recordsGone(
    tx,
    subjects.map(({ typeId, id }) => ({ typeId, recordId: id })),
  );

/** A checklist without a living record, and the seconds until it may go (0 or less: now). */
type Due = { id: string; rest: number };

/** Whether a checklist hangs on the record. */
const hasChecklist = (ctx: JobContext, { typeId, id }: Subject): Promise<boolean> =>
  ctx.db.read(async (tx) => {
    const rows = await tx.query(
      `select 1 from tenant.checklist_subjects
        where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid limit 1`,
      [tx.tenantId, typeId, id],
    );
    return rows.length > 0;
  });

/**
 * The checklists of the record that have no living record and are due within a day, by id. One statement, so checklists that stay cost next to
 * nothing however many they are. It holds nothing: `removeIfDue` asks again with the rows held, and
 * one that is left out here has another job to come, that of the record deleted last or of the next
 * deletion of the one that is there.
 */
const nearlyDue = (ctx: JobContext, { typeId, id }: Subject): Promise<Due[]> =>
  ctx.db.read(async (tx) => {
    const records = recordTables()
      .map(
        (table) => `select r.deleted_at from ${table} r
                     where r.tenant_id = $1::uuid and r.id = s.record_id and r.type_id = s.type_id`,
      )
      .join(' union all ');
    const rows = await tx.query<Due>(
      `select n.id, n.rest from (
         select s.checklist_id::text as id,
                coalesce(${REST('max(r.deleted_at)', '$4')}, 0) as rest,
                bool_or(r.there and r.deleted_at is null) as stays
           from tenant.checklist_subjects s
           left join lateral (select true as there, t.deleted_at from (${records}) t) r on true
          where s.tenant_id = $1::uuid
            and s.checklist_id in (select o.checklist_id from tenant.checklist_subjects o
                                    where o.tenant_id = $1::uuid and o.type_id = $2::uuid
                                      and o.record_id = $3::uuid)
          group by s.checklist_id) n
        where n.stays is not true and n.rest < ${DAY_SECONDS}
        order by n.id`,
      [tx.tenantId, typeId, id, KEEP_SECONDS],
    );
    return rows.map((row) => ({ id: row.id, rest: Number(row.rest) }));
  });

/**
 * Queues the job for 30 days after the deletion, in the change that records the event done. Nothing is
 * queued for a record without a checklist: none comes to a record that is gone, for whoever starts or
 * attaches one holds the row of a living record until it is there (`start.ts`, `attach.ts`).
 */
async function queueForLater(ctx: JobContext, subject: Subject): Promise<void> {
  if (!(await hasChecklist(ctx, subject))) return;
  const change: Change<Date | undefined> = {
    actor: ctx.actor,
    action: 'checklist.subject_gone',
    object: { kind: 'checklist_subject', id: subject.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [gone] = await goneOf(tx, [subject]);
      // It is there again: its next deletion has an event of its own.
      if (gone === null || gone === undefined) throw new NothingToDo();
      // The database keeps the time finer than a `Date`, which cuts it off: one millisecond more.
      return gone === 'no_row' ? undefined : new Date(gone.getTime() + KEEP_SECONDS * 1000 + 1);
    },
    audit: () => ({ typeId: subject.typeId, recordId: subject.id }),
    events: (runAt) => [jobEvent(CHECKLISTS_GONE_JOB, { ...subject }, { runAt })],
  };
  try {
    await ctx.commit(change);
  } catch (error) {
    if (!(error instanceof NothingToDo)) throw error;
  }
}

const keysOf = (subjects: readonly Subject[]) =>
  subjects.map(({ typeId, id }) => `${typeId} ${id}`).join(',');

/** Holds the records and the checklist, and removes it when it may go; else `NothingToDo`. */
async function removeIfDue(tx: TenantWriteTx, id: string): Promise<RemovedChecklist> {
  const subjects = (await subjectsOf(tx, [id])).get(id) ?? [];
  const gone = await goneOf(tx, subjects);
  if (gone.length === 0 || gone.includes(null)) throw new NothingToDo();
  if ((await checklistRow(tx, id, true)) === null) throw new NothingToDo();
  // Nobody hangs it on a record without its row, so from here on these are all.
  const still = (await subjectsOf(tx, [id])).get(id) ?? [];
  if (keysOf(still) !== keysOf(subjects)) throw new NothingToDo(true);

  // One without a row is gone for long.
  const times = gone.flatMap((at) => (at instanceof Date ? [at.getTime()] : []));
  if (times.length > 0) {
    const [row] = await tx.query<{ rest: number }>(
      `select ${REST('$1::timestamptz', '$2')} as rest`,
      [new Date(Math.max(...times)).toISOString(), KEEP_SECONDS],
    );
    const rest = Number(row?.rest);
    // A day or more: the record that was deleted last has a job of its own for its day.
    if (!(rest <= 0)) throw new NothingToDo(false, rest < DAY_SECONDS ? rest : null);
  }
  const [removed] = await removeChecklistRows(tx, [id]);
  if (removed === undefined) throw new Error('checklist: the row that is held is not there');
  return removed;
}

/** Removes the checklist if it may go; else the seconds until then, when that is less than a day. */
async function lookAt(ctx: JobContext, id: string): Promise<number | null> {
  const change: Change<RemovedChecklist> = {
    actor: ctx.actor,
    action: CHECKLIST_REMOVE,
    object: { kind: 'checklist', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => removeIfDue(tx, id),
    audit: ({ version, answers, photos }) => ({
      ...{ checklistId: id, why: 'subject_gone', version, answers, photos },
    }),
    events: () => [{ topic: CHECKLIST_REMOVED, payload: { id } }],
  };
  for (;;) {
    // A run that was cut off writes nothing more; the retry goes on with what is left.
    if (ctx.signal.aborted) throw new Error(`${CHECKLISTS_GONE_JOB}: run cut off`);
    try {
      // Not `ctx.commit`, which records the event done with the first checklist of many.
      await commitChange(ctx.db, change);
      return null;
    } catch (error) {
      if (!(error instanceof NothingToDo)) throw error;
      if (!error.changed) return error.wait;
    }
  }
}

/**
 * The handler. The rows that are left are the cursor: a run that was killed, and the same event once
 * more, go on with them and do nothing twice. A slice ends after at least one checklist that is
 * either gone or, since somebody changed it, no longer due, so `again` comes to an end.
 */
export async function checklistsGone(
  ctx: JobContext,
  options: ChecklistsGoneOptions = {},
): Promise<JobResult> {
  const subject = subjectOf(ctx);
  if (subject === null) return;
  if (ctx.event?.topic === 'record.deleted') return queueForLater(ctx, subject);

  const clock = options.clock ?? Date.now;
  const until = clock() + (options.sliceMs ?? CHECKLISTS_GONE_SLICE_MS);
  const all = await nearlyDue(ctx, subject);
  const due = all.filter(({ rest }) => rest <= 0);
  const waits = all.flatMap(({ rest }) => (rest > 0 ? [rest] : []));
  for (const [n, { id }] of due.entries()) {
    const wait = await lookAt(ctx, id);
    if (wait !== null) waits.push(wait);
    if (n + 1 < due.length && clock() >= until) return { again: { afterSeconds: 0 } };
  }
  if (waits.length > 0) return { again: { afterSeconds: Math.min(...waits) } };
}

/** Defines the job, unless this process knows it already. */
export function registerChecklistsGoneJob(options: ChecklistsGoneOptions = {}): void {
  if (jobByName(CHECKLISTS_GONE_JOB)) return;
  const job = defineJob({
    name: CHECKLISTS_GONE_JOB,
    queue: 'bulk',
    feature: 'core',
    // It follows the records, whose deletion goes on for an account that does not pay.
    account: 'records',
    handler: (ctx) => checklistsGone(ctx, options),
  });
  onEvent('record.deleted', job);
}
