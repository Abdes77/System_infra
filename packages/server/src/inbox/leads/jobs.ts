// The jobs of the leads (docs/design/part-36.md 13 L5; autobuild/SPEC.md QINB.66), registered by
// `registerInboxJobs()` (`../jobs.ts`). `inbox.leads.merge` runs on its own topic
// `job.inbox.leads.merge { suggestionId }`, which `startMerge`, the ingest (30 seconds after a message
// that proved another lead's key), `bindLeads`, a finished merge and the sweeper write.
//
// The event names only a suggestion of the run's tenant; everything else is read again. A `merging`
// one is resumed (`mergeLeads`). An `open` one is started without a member only when
// `autoMergeableSql` says so and the two share a key verified on both sides now (`verifiedKeySql`; else it
// is left to a member, `toUnverified`), a lead binding is stored and neither lead is won, lost or merged;
// the start queues the job again, and that run merges. Anything else ends without a write, so an
// event sent twice, or too early, changes nothing.
//
// `inbox.leads.assess` (TINB4S07b, `job.ts`) runs on `inbox.message.stored` and on its own topic
// `job.inbox.leads.assess { leadId, conversationId?, notAFit?, byMember? }`, which the reply job, a finished
// merge, a lead write that met too many conflicts and the sweeper write. Its feature is
// `inbox.ai.leads`, which the handler asks for first, before it reads anything else. It is registered
// under `inbox.core`, so that a stored message ends every job it starts as `done` (which the KPI
// tests of the ingest hold), also for the tenants without the feature.
//
// For an account that is not open (`account.ts` of `@erp/jobs`): a merge goes on (`records`), because the
// ingest does, and a merge that stopped half-way would leave a customer's messages on two leads; it asks no
// model and sends nothing. An assessment is dropped (`drops`): it spends a model call, and it does not
// wait, because it hangs on `inbox.message.stored`, which the ingest goes on writing for an account that
// is shut. Each such event would stay open in the outbox as long as the account is, and one open row
// keeps its day's part of the outbox for every tenant of the database (`../../jobs/accounts.ts`). Nothing
// a customer wrote is lost by it: an assessment reads the whole history, so the next message, turn of the
// AI or merge after the account opened makes up for the dropped ones, or a member's "assess now".
import { commitChange, type Json, type TenantDb, ValidationError } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName, onEvent } from '@erp/jobs';
import type { RecordRow } from '@erp/records';
import { publishedSchema } from '../binding.ts';
import { INBOX_MESSAGE_STORED } from '../ingest.ts';
import { InboxBindingError, inboxRecords } from '../records.ts';
import { readLeadBinding } from './binding.ts';
import { assessAsked } from './job.ts';
import {
  autoMergeableSql,
  INBOX_LEADS_ASSESS_JOB,
  INBOX_LEADS_MERGE_JOB,
  toUnverified,
  verifiedKeySql,
} from './match.ts';
import { type MergeOptions, mergeLeads, startMerge } from './merge.ts';

export { INBOX_LEADS_ASSESS_JOB, INBOX_LEADS_MERGE_JOB };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Registers the jobs of the leads in this process; a second call changes nothing. */
export function registerLeadJobs(): void {
  if (!jobByName(INBOX_LEADS_MERGE_JOB)) {
    defineJob({
      name: INBOX_LEADS_MERGE_JOB,
      queue: 'automation',
      feature: 'inbox.core',
      account: 'records',
      handler: (ctx) => mergeSuggested(ctx),
    });
  }
  if (!jobByName(INBOX_LEADS_ASSESS_JOB)) {
    const assess = defineJob({
      name: INBOX_LEADS_ASSESS_JOB,
      queue: 'automation',
      feature: 'inbox.core',
      account: 'drops',
      handler: (ctx) => assessAsked(ctx),
    });
    onEvent(INBOX_MESSAGE_STORED, assess);
  }
}

/** The suggestion id the event names; null when it names none. */
function suggestionIdOf(payload: Json | undefined): string | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const id = payload.suggestionId;
  return typeof id === 'string' && UUID.test(id) ? id : null;
}

interface Suggested extends Record<string, unknown> {
  id: string;
  state: string;
  lead_id: string;
  other_lead_id: string;
  keep_lead_id: string | null;
  automatic: boolean;
  verified: boolean;
}

/**
 * The handler of `inbox.leads.merge`. It never uses `ctx.commit`, which would record the event done
 * at the first change: a run cut off half-way is tried again by the queue.
 */
export async function mergeSuggested(
  ctx: JobContext,
  options: Omit<MergeOptions, 'signal'> = {},
): Promise<JobResult> {
  const suggestionId = suggestionIdOf(ctx.event?.payload);
  if (!suggestionId) return;
  const [row] = await ctx.db.read((tx) =>
    tx.query<Suggested>(
      `select m.id, m.state, m.lead_id, m.other_lead_id, m.keep_lead_id,
              ${autoMergeableSql('m')} as automatic, ${verifiedKeySql('m')} as verified
         from tenant.inbox_merge_suggestions m
        where m.tenant_id = $1::uuid and m.id = $2::uuid`,
      [tx.tenantId, suggestionId],
    ),
  );
  if (row?.state === 'merging' && row.keep_lead_id) {
    const mergeId = row.keep_lead_id === row.lead_id ? row.other_lead_id : row.lead_id;
    const result = await mergeLeads(ctx.db, ctx.actor, row.keep_lead_id, mergeId, {
      ...options,
      signal: ctx.signal,
    });
    return result.state === 'again' ? { again: { afterSeconds: result.afterSeconds } } : undefined;
  }
  if (!row?.automatic) return;
  if (row.verified) await startAutomatic(ctx, row, options);
  else await leaveToMember(ctx, row.id);
}

/** Thrown inside a change that has nothing to write. */
class NothingToChange extends Error {}

/** An automatic suggestion of two leads that share no verified key waits for a member from now on. */
async function leaveToMember(ctx: JobContext, suggestionId: string): Promise<void> {
  try {
    await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'inbox.leads.merge.unverified',
      object: { kind: 'inbox_merge_suggestion', id: suggestionId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        if ((await toUnverified(tx, suggestionId)).length === 0) throw new NothingToChange();
      },
      audit: () => ({ reason: 'unverified_channel_key' }),
      events: () => [{ topic: 'inbox.leads.merge.unverified', payload: { suggestionId } }],
    });
  } catch (error) {
    if (!(error instanceof NothingToChange)) throw error;
  }
}

/** Starts the merge of an open suggestion without a member; the older lead record is kept. */
async function startAutomatic(
  ctx: JobContext,
  row: Suggested,
  options: MergeOptions,
): Promise<void> {
  const leads = await mergeableLeads(ctx.db, ctx.actor.requestId, row, options);
  if (!leads) return;
  const [keepId, mergeId] = leads;
  try {
    await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'inbox.leads.merge.start',
      object: { kind: 'inbox_merge_suggestion', id: row.id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => startMerge(tx, { suggestionId: row.id, keepId, mergeId, decidedBy: null }),
      audit: () => ({ keepId, mergeId, automatic: true }),
      events: () => [{ topic: 'inbox.leads.merge.started', payload: { suggestionId: row.id } }],
    });
  } catch (error) {
    // Decided otherwise meanwhile, or one of the leads is in another merge, which queues this
    // suggestion again when it ends.
    if (!(error instanceof ValidationError)) throw error;
  }
}

/**
 * The two leads, the kept one first (the older record by `createdAt`, then id), or null when they
 * may not be merged without a member now: no usable binding, or one of them won, lost or merged. A
 * lead without a record is left to the merge's own checks, which end the suggestion.
 */
async function mergeableLeads(
  db: TenantDb,
  requestId: string,
  row: Suggested,
  options: MergeOptions,
): Promise<[string, string] | null> {
  const schema = await (options.schemaOf ?? publishedSchema)(db.tenantId);
  const { binding } = await readLeadBinding(db, schema);
  if (!binding) return null;
  let rows: RecordRow[];
  try {
    const { store, offered } = await inboxRecords(db.tenantId, {
      requestId,
      schemaOf: async () => schema,
    });
    // The tenant's offer leaves out a kind of record a merge writes: it waits until they have it.
    if (!offered) return null;
    rows = await store.getMany(binding.typeId, [row.lead_id, row.other_lead_id]);
  } catch (error) {
    if (error instanceof InboxBindingError) return null;
    throw error;
  }
  const { closed, merged } = binding.values;
  if (rows.some((r) => [...closed, merged].includes(String(r.values[binding.statusFieldId])))) {
    return null;
  }
  const at = (id: string) => rows.find((r) => r.id === id)?.createdAt ?? '';
  // The pair is stored ordered by id, so equal times keep the smaller one.
  return Date.parse(at(row.other_lead_id)) < Date.parse(at(row.lead_id))
    ? [row.other_lead_id, row.lead_id]
    : [row.lead_id, row.other_lead_id];
}
