// The jobs that remove what strangers sent to a website (track TWS8, autobuild/SPEC.md Q45.809):
// `sites.entries.forget` empties the entries of a deleted lead, `sites.entries.clean` deletes what is
// over. Their audit rows, events and log lines hold ids and numbers alone.
import { commitChange, type TenantReadTx } from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  onEvent,
} from '@erp/jobs';
import { registerRecordReaction } from '../../assistant/reactions.ts';
import { emptyEntries, HELD_COLUMNS, type HeldEntry } from './erase.ts';
import { ask, lookAtWaiting, UUID } from './store.ts';

/** Empties the entries of a deleted record. */
export const SITES_ENTRIES_FORGET_JOB = 'sites.entries.forget';

// Never a reason to ask before a save: the job takes `record.deleted` only, which no save writes.
registerRecordReaction(SITES_ENTRIES_FORGET_JOB, async () => false);

/**
 * The entries a deleted lead takes with it: those it was made of or that were done with it. One that
 * was only about to join it is somebody's enquiry nobody has seen: `sites.entry` finds the lead gone
 * and looks for another (`job.ts`), so it is left alone here.
 */
const OF_LEAD = `e.tenant_id = $1::uuid and e.type_id = $2::uuid and e.record_id = $3::uuid
  and (e.state <> 'received' or e.lead_command_id is not null)`;

/**
 * The handler of `sites.entries.forget`, on `record.deleted { typeId, id, version }`. Part d of
 * `sites.entry` holds the record, so its entry is either done before the record is deleted and found
 * here, or finds the record gone. A tenant without such an entry costs one read.
 */
export async function forgetLeadEntries(ctx: JobContext): Promise<JobResult> {
  const payload = ctx.event?.payload as { typeId?: unknown; id?: unknown } | null | undefined;
  const { typeId, id } = payload ?? {};
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return;
  if (typeof id !== 'string' || !UUID.test(id)) return;
  const of = [ctx.tenantId, typeId, id];
  const some = await ctx.db.read((tx) =>
    ask(tx, `select 1 from tenant.site_entries e where ${OF_LEAD} limit 1`, of),
  );
  if (some.length === 0) return;
  await ctx.commit({
    actor: ctx.actor,
    action: 'site.entries.forget',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const entries = await ask<HeldEntry>(
        tx,
        `select ${HELD_COLUMNS} from tenant.site_entries e where ${OF_LEAD} order by e.id for update`,
        of,
      );
      await emptyEntries(tx, entries, 'lead_gone');
      if (entries.some(({ state }) => state === 'received')) await lookAtWaiting(tx);
      return entries.length;
    },
    audit: (entries) => ({ typeId, entries }),
    events: () => [{ topic: 'site.entries.forgotten', payload: { typeId, id } }],
  });
}

/** Deletes the entries that are over. */
export const SITES_ENTRIES_CLEAN_JOB = 'sites.entries.clean';
/** The most entries one run deletes. */
export const ENTRIES_CLEAN_SLICE = 200;
/** A suspect form nobody accepted is kept this long. */
export const SUSPECT_KEPT_DAYS = 30;
/** An entry without a lead is kept this long. */
export const ENTRY_KEPT_MONTHS = 12;

// Days and months of UTC, whatever the session's own time zone is.
const before = (interval: string): string =>
  `((($2::timestamptz at time zone 'UTC') - interval '${interval}') at time zone 'UTC')`;
const LONG_AGO = `e.created_at < ${before(`${ENTRY_KEPT_MONTHS} months`)}`;
/** What is over at $2; each kind is found by an index of its own (`received`, `created`). */
const OVER: readonly string[] = [
  `e.tenant_id = $1::uuid and e.state = 'received' and e.suspect
     and e.created_at < ${before(`${SUSPECT_KEPT_DAYS} days`)}`,
  // An entry whose lead is being made has its id by then and is not among these.
  `e.tenant_id = $1::uuid and e.state <> 'held' and e.record_id is null and ${LONG_AGO}`,
];

/** Those that wait for their booking or order for longer than an entry is kept. */
async function longHeld(tx: TenantReadTx, now: string): Promise<{ n: number; oldest: string }> {
  const [row] = await ask<{ n: number; oldest: string }>(
    tx,
    `select count(*)::int as n, min(e.id::text) as oldest from tenant.site_entries e
      where e.tenant_id = $1::uuid and e.state = 'held' and ${LONG_AGO}`,
    [tx.tenantId, now],
  );
  return row as { n: number; oldest: string };
}

/**
 * One run of `sites.entries.clean` at `now` (default: the current time): one slice, `again` when it was
 * full. A run that finds nothing writes nothing. Whatever ends a run, the next one goes on: each finds
 * what is left by itself. An entry somebody works on is passed over; an entry with a lead stays as
 * long as the lead; a held one follows its booking or order and is only reported. `deleted` is a
 * test seam, called with the slice deleted and not committed.
 */
export async function cleanSiteEntries(
  ctx: JobContext,
  options: { now?: Date; deleted?: () => void } = {},
): Promise<JobResult> {
  const now = (options.now ?? new Date()).toISOString();
  const { some, held } = await ctx.db.read(async (tx) => {
    const [found] = await ask<{ some: boolean }>(
      tx,
      `select ${OVER.map((over) => `exists (select from tenant.site_entries e where ${over})`).join(' or ')} as some`,
      [tx.tenantId, now],
    );
    return { some: found?.some === true, held: await longHeld(tx, now) };
  });
  let full = false;
  if (some) {
    // Not `ctx.commit`: that ends the work on the event of this run, and a full slice has more.
    const { found } = await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'site.entries.clean',
      object: { kind: 'tenant', id: ctx.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        // Locked first and deleted by their ids: a limit inside the delete may be read more than once.
        const over: string[] = [];
        for (const kind of OVER) {
          const some = await ask<{ id: string }>(
            tx,
            `select e.id::text as id from tenant.site_entries e where ${kind}
              order by e.created_at, e.id limit $3::int for update skip locked`,
            [tx.tenantId, now, ENTRIES_CLEAN_SLICE - over.length],
          );
          over.push(...some.map(({ id }) => id));
        }
        // One is of both kinds when it was suspect for a year.
        const gone = await ask(
          tx,
          `delete from tenant.site_entries where tenant_id = $1::uuid and id = any($2::uuid[])
            returning 1`,
          [tx.tenantId, over],
        );
        if (gone.length > 0) await lookAtWaiting(tx);
        options.deleted?.();
        return { found: over.length, entries: gone.length };
      },
      audit: ({ entries }) => ({ entries }),
      events: () => [{ topic: 'site.entries.cleaned', payload: {} }],
    });
    full = found >= ENTRIES_CLEAN_SLICE;
  }
  if (full) return { again: { afterSeconds: 1 } };
  if (held.n > 0) {
    console.warn('sites.entries.held_long', {
      tenantId: ctx.tenantId,
      entries: held.n,
      oldest: held.oldest,
    });
  }
}

/**
 * Defines both jobs, unless this process knows them already. They run under `core`: what was sent is
 * removed also when the websites, or their forms, were switched off since.
 */
export function registerSiteEntryCleanJobs(): void {
  if (jobByName(SITES_ENTRIES_FORGET_JOB)) return;
  const forget = defineJob({
    name: SITES_ENTRIES_FORGET_JOB,
    queue: 'automation',
    feature: 'core',
    // Both delete personal data: a promise kept for an account that does not pay too.
    account: 'records',
    handler: (ctx) => forgetLeadEntries(ctx),
  });
  onEvent('record.deleted', forget);
  const clean = defineJob({
    name: SITES_ENTRIES_CLEAN_JOB,
    queue: 'bulk',
    feature: 'core',
    account: 'records',
    handler: (ctx) => cleanSiteEntries(ctx),
  });
  defineSchedule({ name: SITES_ENTRIES_CLEAN_JOB, job: clean, everySeconds: 86_400 });
}
