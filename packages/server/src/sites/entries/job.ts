// The jobs of what strangers send to a website (track TWS8, autobuild/SPEC.md Q45.805).
//
// `sites.entry { entryId }` finds or makes the lead of one entry and writes its outcome:
//   a  what there is to do: the entry is read, and the binding that holds now;
//   b  whose lead: decided and fixed in one change (`match.ts`);
//   c  made: the lead is there, or it is made with the id and the command fixed in b;
//   d  done: the entry, the outcome and the run's "done" in one change.
// A run may be killed between any two statements and begins again at a: everything it needs is on
// the entry. `ctx.commit` records the event as done, and a run killed after it never comes again, so
// only the change that ends the work uses it; every other goes through `commitChange`.
//
// `sites.entries.resume` queues again what waits: for a binding, for values the type takes, for an
// offer with this kind of record, or because its job failed for good. That one gets the code
// `job_failed`, so that a person sees it. Nobody is written to by either, and no audit row, event or
// error holds a word of the sender.
import { type Change, commitChange, type Json } from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type FailedContext,
  type JobContext,
  jobByName,
  jobEvent,
  onEvent,
} from '@erp/jobs';
import { publishedSchema } from '../../binding/by-keys.ts';
import { changeSiteOutcome, recordSiteOutcome, SiteOutcomeError } from '../outcomes.ts';
import { SITES_MODULE } from '../settings.ts';
import { type VisitorTrace, visitorNow } from '../visitor.ts';
import { readEntryBinding } from './binding.ts';
import {
  contactOf,
  EntryMovedError,
  type EntryRow,
  isWaiting,
  lockWaiting,
  type MatchedEntry,
  matchLead,
  readEntry,
  sameLead,
  type WaitingEntry,
} from './match.ts';
import { type EntryRecords, entryRecords, isStopped } from './records.ts';
import { ask, endWithoutLead, SITES_ENTRY_JOB, SITES_TELL_JOB, UUID } from './store.ts';

/** How often one run begins again at a when the entry or its lead changed under it. */
export const ROUNDS_MAX = 5;

/** The entry changed in every round of a run: the job fails and is tried again. */
export class EntryBusyError extends Error {
  readonly code = 'entry_busy';
  constructor() {
    super('site entry: it changed in every round of this run');
    this.name = 'EntryBusyError';
  }
}

/**
 * Test seam: called after a, b and c, and at the end of d before its commit. Empty in the product.
 */
export const entryHooks: {
  at?: (seam: 'a' | 'b' | 'c' | 'd', entryId: string) => void | Promise<void>;
} = {};

/**
 * One change of an entry; its audit row and its event hold ids and a code alone. `tell`: somebody is
 * to hear of it, by the job `sites.entries.tell`.
 */
function changeOf<T>(
  ctx: Pick<JobContext, 'actor'>,
  entryId: string,
  action: string,
  apply: Change<T>['apply'],
  audit: Json = {},
  tell = false,
): Change<T> {
  return {
    actor: ctx.actor,
    action,
    object: { kind: 'site_entry', id: entryId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => audit,
    events: () => [
      { topic: action, payload: { id: entryId } },
      ...(tell ? [jobEvent(SITES_TELL_JOB, { entryId })] : []),
    ],
  };
}

/**
 * Takes the lead's ids off the entry, which stays `received`, and writes why it waits: `no_binding`,
 * `lead_refused` and `lead_search` are worked on again by `sites.entries.resume`; null begins again
 * at once. A lead that came to be meanwhile is never let go: the ids would be the only way to it.
 */
async function letGo(
  ctx: JobContext,
  was: WaitingEntry,
  records: EntryRecords,
  code: 'no_binding' | 'lead_refused' | 'lead_search' | null,
): Promise<void> {
  if (was.record_id === null && was.error_code === code) return; // it says so already
  await commitChange(
    ctx.db,
    changeOf(
      ctx,
      was.id,
      'site.entry.waits',
      async (tx) => {
        const { type_id, record_id } = await lockWaiting(tx, was);
        // Whoever makes the lead holds this entry first (`makeLeadOf`), so it is made or never will be.
        if (type_id !== null && record_id !== null) {
          if (await records.hasLead(type_id, record_id, tx)) throw new EntryMovedError();
        }
        await ask(
          tx,
          `update tenant.site_entries
              set type_id = null, record_id = null, lead_command_id = null, error_code = $3
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, was.id, code],
        );
      },
      { code },
      code !== null,
    ),
  );
}

/** Part b. A search that was stopped for its time is written down, and the job is tried again. */
async function match(
  ctx: JobContext,
  entry: WaitingEntry,
  records: EntryRecords,
  typeId: string,
): Promise<MatchedEntry> {
  try {
    return await commitChange(
      ctx.db,
      changeOf(ctx, entry.id, 'site.entry.matched', (tx) => matchLead(tx, entry, records, typeId)),
    );
  } catch (error) {
    if (isStopped(error)) await letGo(ctx, entry, records, 'lead_search');
    throw error;
  }
}

/** The entry that makes the lead `entry` took over, while it still can. */
async function holderOf(ctx: JobContext, entry: WaitingEntry): Promise<WaitingEntry | null> {
  if (entry.lead_command_id !== null) return entry;
  return ctx.db.read(async (tx) => {
    const [row] = await ask<{ id: string }>(
      tx,
      `select e.id::text as id from tenant.site_entries e
        where e.tenant_id = $1::uuid and e.type_id = $2::uuid and e.record_id = $3::uuid
          and e.lead_command_id is not null and e.state = 'received' and e.id <> $4::uuid
        order by e.id limit 1`,
      [tx.tenantId, entry.type_id, entry.record_id, entry.id],
    );
    const holder = row ? await readEntry(tx, row.id) : null;
    return isWaiting(holder) && holder.lead_command_id !== null ? holder : null;
  });
}

/**
 * Part c for a lead that is not there: made with the id, the command and the words of the entry that
 * holds the command, so two entries of one person make the same record whichever comes first. True:
 * it is there now. False: the work on the entry has ended, for now or for good.
 */
async function makeLeadOf(
  ctx: JobContext,
  entry: WaitingEntry,
  records: EntryRecords,
): Promise<boolean> {
  const holder = await holderOf(ctx, entry);
  if (!holder) {
    // A lead that was there and is deleted, or one whose maker was erased or began anew.
    await letGo(ctx, entry, records, null);
    throw new EntryMovedError();
  }
  const { email, phone } = contactOf(holder.answers.person);
  const made = await records.makeLead(
    {
      id: holder.record_id as string,
      commandId: holder.lead_command_id as string,
      name: holder.answers.person.name,
      email,
      phone: phone?.write ?? null,
    },
    // No lead for an entry that was erased, ended or begun anew: whoever does that holds the row.
    async (tx) => {
      await lockWaiting(tx, holder);
    },
  );
  if (made === 'made') return true;
  if (made === 'gone') {
    // What a person deleted is not made again.
    await ctx.commit(
      changeOf(
        ctx,
        entry.id,
        'site.entry.failed',
        async (tx) => {
          const now = await lockWaiting(tx, entry);
          if (await records.hasLead(now.type_id as string, now.record_id as string, tx)) {
            throw new EntryMovedError();
          }
          await endWithoutLead(tx, { id: entry.id }, 'lead_gone', { all: true });
        },
        { code: 'lead_gone' },
        // It may have waited with a code: the figures are one less.
        true,
      ),
    );
    return false;
  }
  // The type does not take the values of the entry that holds the command, or the offer leaves the
  // type out: that one waits.
  await letGo(ctx, holder, records, 'lead_refused');
  if (holder.id === entry.id) return false;
  await letGo(ctx, entry, records, null);
  throw new EntryMovedError();
}

/** What of a visit the entry keeps: as the visitor's row says, and never more than it says itself. */
const consentOf = (entry: EntryRow, trace: VisitorTrace): EntryRow['consent'] =>
  trace.consent === entry.consent ? entry.consent : 'denied';

const traceOf = ({ visitor_id, landing, consent }: EntryRow): VisitorTrace => ({
  visitorId: visitor_id,
  landingUrl: landing,
  consent,
});

/**
 * Part d, in the order of locks of `store.ts`: the visitor, the lead, the entry, the outcome. The
 * entry is read once to know whose row to lock, and again under its own lock; only what this second
 * reading and the visitor's row say is written, for a consent may have been taken back, and the
 * person erased, since part a.
 */
async function finish(ctx: JobContext, was: MatchedEntry, records: EntryRecords): Promise<void> {
  const lead = { typeId: was.type_id, recordId: was.record_id };
  await ctx.commit(
    changeOf(
      ctx,
      was.id,
      'site.entry.done',
      async (tx) => {
        const before = await readEntry(tx, was.id);
        if (!isWaiting(before) || !sameLead(before, was)) throw new EntryMovedError();
        await visitorNow(tx, before.site_id, traceOf(before));
        if (!(await records.holdLead(tx, lead.typeId, lead.recordId))) throw new EntryMovedError();
        const entry = await lockWaiting(tx, was);
        // The visitor of an entry never becomes another one, so the row that is asked is held.
        const trace = await visitorNow(tx, entry.site_id, traceOf(entry));
        const consent = consentOf(entry, trace);
        await ask(
          tx,
          `update tenant.site_entries
              set state = 'done', error_code = null, visitor_id = $3::uuid, consent = $4, landing = null
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, entry.id, trace.visitorId, consent],
        );
        if (entry.kind === 'form') {
          await recordSiteOutcome(tx, {
            siteId: entry.site_id,
            versionId: entry.version_id,
            pageKey: entry.page_key,
            sectionId: entry.section_id,
            via: 'form',
            sourceId: entry.id,
            kind: 'lead',
            at: new Date(entry.created_at).toISOString(),
            ...lead,
            amount: null,
            visitorId: trace.visitorId,
            landingUrl: trace.landingUrl,
            consent,
          });
        } else if (entry.outcome_id !== null) {
          try {
            await changeSiteOutcome(tx, entry.outcome_id, { lead });
          } catch (error) {
            // The outcome is gone; the lead stands all the same. Thrown before anything is written.
            if (!(error instanceof SiteOutcomeError) || error.code !== 'no_outcome') throw error;
          }
        }
        await entryHooks.at?.('d', entry.id);
      },
      { ...lead },
      true,
    ),
  );
}

/** One round from a to d. `EntryMovedError`: begin again at a. */
async function oneRound(ctx: JobContext, entryId: string): Promise<void> {
  ctx.signal.throwIfAborted();
  const read = await ctx.db.read((tx) => readEntry(tx, entryId));
  if (!isWaiting(read)) return;
  await entryHooks.at?.('a', entryId);

  const schema = await publishedSchema(ctx.tenantId);
  const binding = await readEntryBinding(ctx.db, schema);
  const records = entryRecords({
    db: ctx.db,
    actor: ctx.actor,
    schema,
    binding,
    entryTypeId: read.type_id,
  });
  let entry: MatchedEntry;
  if (read.type_id === null || read.record_id === null) {
    if (!binding) return letGo(ctx, read, records, 'no_binding');
    entry = await match(ctx, read, records, binding.typeId);
    await entryHooks.at?.('b', entryId);
  } else {
    entry = { ...read, type_id: read.type_id, record_id: read.record_id };
  }

  ctx.signal.throwIfAborted();
  // A lead that is there is taken whatever became of the entry that made it, and of the binding.
  if (!(await records.hasLead(entry.type_id, entry.record_id))) {
    if (!binding) return letGo(ctx, entry, records, 'no_binding');
    if (binding.typeId !== entry.type_id) {
      await letGo(ctx, entry, records, null);
      throw new EntryMovedError();
    }
    if (!(await makeLeadOf(ctx, entry, records))) return;
  }
  await entryHooks.at?.('c', entryId);

  ctx.signal.throwIfAborted();
  await finish(ctx, entry, records);
}

/** The handler of `sites.entry`. An id of another tenant, or of none, finds nothing and ends. */
export async function workOnEntry(ctx: JobContext): Promise<void> {
  const { entryId } = (ctx.event?.payload ?? {}) as { entryId?: unknown };
  if (typeof entryId !== 'string' || !UUID.test(entryId)) return;
  for (let round = 0; round < ROUNDS_MAX; round++) {
    try {
      return await oneRound(ctx, entryId.toLowerCase());
    } catch (error) {
      if (!(error instanceof EntryMovedError)) throw error;
    }
  }
  throw new EntryBusyError();
}

/** There is nothing to write: thrown inside the change, which then writes nothing. */
class NothingToNote extends Error {}

/**
 * The job of an entry failed for good: it waits with the code `job_failed`, so that it is counted and
 * shown among those that wait, and can be accepted, until `sites.entries.resume` has it worked on. Its
 * lead's ids stay, for the lead may be there. One with a code says already why it waits.
 */
export async function noteFailedEntry(ctx: FailedContext): Promise<void> {
  const { entryId } = (ctx.event?.payload ?? {}) as { entryId?: unknown };
  if (typeof entryId !== 'string' || !UUID.test(entryId)) return;
  const id = entryId.toLowerCase();
  const code = 'job_failed';
  try {
    await commitChange(
      ctx.db,
      changeOf(
        ctx,
        id,
        'site.entry.waits',
        async (tx) => {
          const entry = await readEntry(tx, id, { lock: true });
          if (!isWaiting(entry) || entry.error_code !== null) throw new NothingToNote();
          await ask(
            tx,
            `update tenant.site_entries set error_code = $3
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, id, code],
          );
        },
        { code },
        true,
      ),
    );
  } catch (error) {
    if (!(error instanceof NothingToNote)) throw error;
  }
}

/** Queues again every entry that waits. */
export const SITES_RESUME_JOB = 'sites.entries.resume';
/** The entries one change queues. */
export const RESUME_PAGE = 200;
/** When a run hands the rest of its walk on to the next: well inside the limit of a run. */
export const RESUME_MS = 10_000;

/** Where a walk goes on: behind this entry. `at` is `created_at` as the database writes it. */
interface After {
  at: string;
  id: string;
}
const AT = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?[+-]\d\d(:\d\d)?$/;

function afterOf(payload: unknown): After | null {
  const { at, id } = ((payload as { after?: unknown } | null)?.after ?? {}) as Partial<After>;
  return typeof at === 'string' && AT.test(at) && typeof id === 'string' && UUID.test(id)
    ? { at, id }
    : null;
}

/** A page of the entries that wait: with a code whatever their age, else from ten minutes on. */
const waitingPage = (behind: boolean): string => `
  select e.id::text as id, e.created_at::text as at from tenant.site_entries e
   where e.tenant_id = $1::uuid and e.state = 'received' and not e.suspect
     and e.answers is not null
     and (e.error_code is not null or e.created_at < now() - interval '10 minutes')
     ${behind ? 'and (e.created_at, e.id) > ($3::timestamptz, $4::uuid)' : ''}
   order by e.created_at, e.id limit $2::int`;

/**
 * The handler of `sites.entries.resume`: one walk over the entries that wait, oldest first, each page
 * queued in a change of its own. Entries the type refuses for good are queued like all others and
 * wait again; the walk is behind them then and never starts with the same page twice. A run whose
 * time (`limitMs`) is used up queues the rest of the walk with its last page.
 */
export async function resumeEntries(
  ctx: JobContext,
  { limitMs = RESUME_MS }: { limitMs?: number } = {},
): Promise<void> {
  const payload = ctx.event?.payload;
  if (ctx.event?.topic === 'settings.module.changed') {
    if ((payload as { module?: unknown } | null)?.module !== SITES_MODULE) return;
  }
  const until = Date.now() + limitMs;
  let after = afterOf(payload);
  for (;;) {
    const behind = after;
    const page = await ctx.db.read((tx) =>
      tx.query<{ id: string; at: string }>(waitingPage(behind !== null), [
        tx.tenantId,
        RESUME_PAGE,
        ...(behind ? [behind.at, behind.id] : []),
      ]),
    );
    const last = page.at(-1);
    if (!last) return;
    const full = page.length === RESUME_PAGE;
    const rest = full && Date.now() >= until ? { after: { at: last.at, id: last.id } } : null;
    const change: Change<void> = {
      actor: ctx.actor,
      action: 'site.entries.resume',
      object: { kind: 'tenant', id: ctx.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({ entries: page.length }),
      events: () => [
        ...page.map(({ id }) => jobEvent(SITES_ENTRY_JOB, { entryId: id })),
        ...(rest ? [jobEvent(SITES_RESUME_JOB, rest)] : []),
      ],
    };
    // The change that hands the walk on ends this run's part of it.
    if (rest) return ctx.commit(change);
    ctx.signal.throwIfAborted();
    await commitChange(ctx.db, change);
    if (!full) return;
    after = { at: last.at, id: last.id };
  }
}

/**
 * Defines both jobs, unless this process knows them already. They run under `core`, not under a
 * feature of the websites: what a visitor was told is sent is worked off also when forms were
 * switched off since, and an event whose feature is off would be recorded as done and forgotten.
 */
export function registerSiteEntryJobs(): void {
  if (jobByName(SITES_ENTRY_JOB)) return;
  defineJob({
    name: SITES_ENTRY_JOB,
    queue: 'automation',
    feature: 'core',
    // Forms go on while an account is restricted, and so does what follows of them (Q45.810).
    account: 'records',
    handler: workOnEntry,
    failed: noteFailedEntry,
  });
  const resume = defineJob({
    name: SITES_RESUME_JOB,
    queue: 'bulk',
    feature: 'core',
    account: 'records',
    handler: (ctx) => resumeEntries(ctx),
  });
  onEvent('config.published', resume);
  onEvent('settings.module.changed', resume);
  defineSchedule({ name: SITES_RESUME_JOB, job: resume, everySeconds: 86_400 });
}
