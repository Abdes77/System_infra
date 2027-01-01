// The job `inbox.leads.assess` (TINB4S07b, QINB.68; docs/design/part-36.md D12, D15): every message a
// customer writes, every turn of the AI that noted facts or marked them as not a fit, and every merge
// leads to one fresh assessment of the lead, at most once a minute. Ported from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code): `packages/leads/src/handlers.ts`
// (`mark_not_a_fit` as a lasting fact of the assessment), `observer.ts` (every conversation with a
// message has a scored lead, also when no fact was saved) and `jobs.ts` (what a turn left behind is
// done later). Changes: the source assesses inside the reply turn, from the facts the reply model
// saved; here a job of its own reads the facts out of the messages (`fields.ts`). Its events, routing,
// reports, emergency and handoff facts and its outbox cron are not ported (docs/DECISIONS.md).
//
// One run:
//   1 the event, `inbox.message.stored` of an inbound message or `job.inbox.leads.assess { leadId,
//     conversationId?, notAFit?, byMember? }`, says only what to look up in the run's own tenant;
//   2 the gates, reads only: the tenant is active and has `inbox.ai.leads` (a trial's offer may switch it
//     off), its route has a model, a lead binding is stored. While the account is not open the runner drops
//     the event (`account: 'drops'`, `jobs.ts`), so no unpaid account spends a model call; the next run
//     after it reads the whole history;
//   3 whose words count (`wordsThatCount`): what a website visitor writes on the lead of a person whose
//     address they typed ends the run here, before anything is written or sent to the model, and so does
//     an email that proved no sender on the lead of a verified person (TINB4S08c), and a message marked
//     `automated` (its receiving server calls the sender forged) on any lead;
//   4 the fold (`claimRun`);
//   5 a record write an earlier run left open is finished (`settleWrite`); a lead that is won, lost or
//     merged, whose record no assessment may write, ends the run here, without a turn;
//   6 the history and one model turn, no transaction open; the rules; the keys; the lead record. Past the
//     tenant's AI tokens of the month (`ai.tokens_month`) or its AI requests of the day the model is not
//     asked (`refuseAiCall`, which the turn asks once, and nobody here), and the turn is `limit`;
//   7 one change ends the run: the turn row (never text) and the request answered.
//
// Emails nobody proved. Anybody can send one in V's name, so on V's lead they give nothing. Before
// anybody on the lead is verified they are all there is, their writer's own, and it is assessed from
// them; the claim notes that (`from_unproven`). When V then proves to be there, the next run takes back
// what they gave: the mark of not being a fit, the status and the score, the keys found in them and the
// merges suggested by those. The facts stay on the record until V or a member says otherwise, marked as
// not confirmed (TINB4S08d, `unconfirmed.ts`); score, status and `missing` hear V's words only.
//
// The mark of not being a fit, which the reply engine makes in one conversation, is a judgement of the
// whole lead and lasts. So it is taken only where one person is on the lead (`Words.onePerson`): a proven
// one, a website visitor alone, or visitors a member's merge confirmed as one. When a second visitor
// joins, nobody knows whose mark it was, or who types a stranger's address to give them one: it ends,
// with the status it gave. (A proven person never joins a visitor's lead by themselves,
// `../leads-resolve.ts`; whom a member merges with a visitor they confirmed as that visitor.)
// And the emails: on a verified lead a mark counts only while no unproven one is there, because the turn
// that made it may have read one. On a lead with nothing better, one address is no proof that the same
// person wrote two emails, so the mark speaks for the conversation it was made in (`markedSql`): it stays
// while that goes on, because the AI is paused for that address and marks nothing again, and ends when a
// message comes in a conversation no turn marked. A status a member set stays in every case.
//
// The fold. `last_run_at` is set before the history is read, so a run answers every request made
// before it: what an event tells of is stored before the event is. `requested_at` is the newest request
// no finished run has answered. An event ends without a run only when a run that began after it has
// finished; one that finds a run under way, failed or less than a minute old waits (`again`) and looks
// again. So nothing is dropped by a run that dies. A retry of a failed run waits for nothing: it is the
// queue's to pace, and `again` would give it its attempts back.
import {
  commitChange,
  platformApi,
  type TenantDb,
  type TenantReadTx,
  type TenantRuntime,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { accountOpen, type JobContext, type JobResult, jobFeatures } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { type AiRoute, stepsModelReady } from '../../adapters/model.ts';
import { routeOf } from '../../ai/route.ts';
import {
  NOT_A_FIT_CATEGORIES,
  type NotAFitCategory,
  type TurnHistoryItem,
} from '../ai/contract.ts';
import { InboxAiLimitError, InboxAiPausedError } from '../ai/model.ts';
import { MARKED_NOT_A_FIT } from '../ai/reply/commit.ts';
import { turnCost } from '../ai/reply/generate.ts';
import { activeRuntime, REPLY_MODEL_BUDGET_MS } from '../ai/reply/job.ts';
import { channelTakenAway } from '../channel-allowance.ts';
import type { ChannelKind } from '../channels/contract.ts';
import { INBOX_MESSAGE_STORED } from '../ingest.ts';
import { heardThreadSql, leadPeople, leadProof, leadScope, unheardMail } from '../lead-scope.ts';
import { emailIdentitySql, provenIdentitySql, UNPROVEN_KEY_CHANNELS } from '../leads-resolve.ts';
import { InboxBindingError, type InboxRecords, inboxRecords } from '../records.ts';
import { assessLead } from './assess/assess.ts';
import { type LeadBinding, readLeadBinding } from './binding.ts';
import {
  type ExtractedLeadFacts,
  extractLeadFacts,
  LeadFactsMissingError,
  leadHistory,
} from './fields.ts';
import { recordConversationKeys } from './match.ts';
import { readLeadSettings } from './settings.ts';
import { assessmentChange, isWritable, settleWrite, writeAssessment } from './write.ts';

/** The feature of the assessments; off for every tenant it is not granted to. */
export const ASSESS_FEATURE = 'inbox.ai.leads';
/** The shortest time between two assessments of one lead; what is asked for meanwhile folds. */
export const ASSESS_EVERY_SECONDS = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuidOf = (value: unknown): string | null =>
  typeof value === 'string' && UUID.test(value) ? value : null;

/** Whether an assessment of a tenant's leads `runs` now, the account is `shut` to it, or it is `off`. */
export type AssessState = 'runs' | 'shut' | 'off';

/**
 * `off`: without the feature, also when only the offer of a running trial switches it off (the runner
 * asks that of `inbox.core` alone, under which the job is registered), or without a model on the
 * tenant's route. `shut`: the account is not open (`account.ts` of `@erp/jobs`: read-only, shut or
 * closed), so the runner drops every event of the job; also for a tenant without a runtime row.
 */
export async function assessState(
  tenantId: string,
  known?: TenantRuntime | null,
): Promise<AssessState> {
  const platform = platformApi();
  const runtime = known ?? (await platform.tenant_runtime(tenantId));
  if (!runtime) return 'shut';
  const { features, status } = runtime;
  if (!features.includes(ASSESS_FEATURE) || !stepsModelReady(routeOf(features))) return 'off';
  const billing = await platform.billing_state(tenantId);
  if (!accountOpen({ status, stage: billing.stage })) return 'shut';
  return jobFeatures(features, billing).includes(ASSESS_FEATURE) ? 'runs' : 'off';
}

/** The handler of `inbox.leads.assess`: one run, as the top of this file says. */
export async function assessAsked(ctx: JobContext): Promise<JobResult> {
  const request = requestOf(ctx.event);
  if (!request) return;
  const runtime = await activeRuntime(ctx.tenantId);
  if (!runtime || (await assessState(ctx.tenantId, runtime)) === 'off') return;
  // The assessment runs on this same route, read from this row, not from the runtime reader's cache.
  const route = routeOf(runtime.features);
  const { binding } = await readLeadBinding(ctx.db);
  if (!binding || (await isLeftOut(ctx))) return;
  const about = await leadAskedFor(ctx.db, request);
  if (!about) return;

  // An email that proved no sender asks for nothing on the lead of a verified person, and a message
  // marked `automated` (a forged sender) on no lead.
  if (request.messageId) {
    const { verified } = await leadProof(ctx.db, about.leadId);
    if ((await unheardMail(ctx.db, [request.messageId], verified)).size > 0) return;
  }
  const words = await wordsThatCount(ctx.db, about.leadId, about.conversationId);
  const settle = async (records: InboxRecords, contactFacts: boolean) =>
    settleWrite(ctx.db, records, binding, about.leadId, {
      make: true,
      contactFacts,
      actor: ctx.actor,
    });
  if (!words) {
    // A lead nobody writes on any more: one being merged, whose merge waits for its open write, or one
    // whose record was deleted.
    if (about.conversationId === null) await settle(await ownRecords(ctx), false);
    return;
  }
  // Nothing is spent on what came on a channel the billing state takes away, whichever event asks: a
  // message, a merge, the sweep. Only a member's own request is a member's act. A later message of the
  // lead asks again. A write left open is finished all the same: it asks no model.
  if (!request.byMember && (await channelTakenAway(ctx.db, runtime, words.conversationId))) {
    await settle(await ownRecords(ctx), words.contactFacts);
    return;
  }
  const askedAt = ctx.event?.createdAt ?? new Date();
  const notAFit = (await markCounts(ctx.db, words, request, askedAt)) ? request.notAFit : null;
  const claim = await claimRun(ctx, words, binding.typeId, {
    notAFit,
    ends: !words.onePerson,
    lapses:
      request.messageId !== null &&
      !words.verified &&
      words.unprovenMail &&
      !(await isMarked(ctx.db, words.conversationId)),
  });
  if (claim === 'answered') return;
  if ('again' in claim) return claim;
  try {
    const records = await ownRecords(ctx);
    if (claim.open) await settle(records, words.contactFacts);
    if (!(await isWritable(records, binding, about.leadId))) {
      await endRun(ctx, words, claim, null);
      return;
    }
    await assess(ctx, { records, binding, route, words, claim });
  } catch (error) {
    // The queue's failure is what the caller sees; the request stays open for whoever waits.
    if (ctx.lastAttempt) await noteFailure(ctx, words, claim, error).catch(() => {});
    throw error;
  }
}

/**
 * Whether the tenant's offer leaves out a kind of record the inbox writes (`InboxRecords.offered`): no
 * assessment could be saved, so no model is asked and a write left open stays as it is. The sweep
 * starts that one once the tenant has the kinds; the next message of a lead asks for the rest.
 */
async function isLeftOut(ctx: JobContext): Promise<boolean> {
  try {
    return !(await ownRecords(ctx)).offered;
  } catch (error) {
    // The run says so itself, where its failure is noted.
    if (error instanceof InboxBindingError) return false;
    throw error;
  }
}

/** The inbox's records of the run's tenant, through its system store. */
const ownRecords = (ctx: JobContext): Promise<InboxRecords> =>
  inboxRecords(ctx.tenantId, { requestId: ctx.idempotencyKey });

// ---------- 1: the event ----------

interface AssessRequest {
  /** Of `inbox.message.stored`: the message; its conversation and lead are looked up. */
  messageId: string | null;
  leadId: string | null;
  conversationId: string | null;
  notAFit: NotAFitCategory | null;
  /** A member asked for it (`inbox.leads.assessNow`). */
  byMember: boolean;
}

/** What the event asks for; null for one that asks for nothing (a message to the customer). */
function requestOf(event: JobContext['event']): AssessRequest | null {
  const payload = event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const none = {
    messageId: null,
    leadId: null,
    conversationId: null,
    notAFit: null,
    byMember: false,
  };
  if (event?.topic === INBOX_MESSAGE_STORED) {
    const messageId = payload.direction === 'in' ? uuidOf(payload.messageId) : null;
    return messageId ? { ...none, messageId } : null;
  }
  const leadId = uuidOf(payload.leadId);
  const conversationId = uuidOf(payload.conversationId);
  // A conversation that is named and is no id is not "any conversation".
  if (!leadId || (payload.conversationId !== undefined && !conversationId)) return null;
  const notAFit = NOT_A_FIT_CATEGORIES.find((category) => category === payload.notAFit) ?? null;
  return { ...none, leadId, conversationId, notAFit, byMember: payload.byMember === true };
}

/**
 * The lead of the request in this tenant, and its conversation when it names one; else null. A deleted
 * lead has no state any more (the ingest takes it away), but may have left an open write to end.
 */
async function leadAskedFor(
  db: TenantDb,
  request: AssessRequest,
): Promise<{ leadId: string; conversationId: string | null } | null> {
  const { messageId, leadId, conversationId } = request;
  const [row] = await db.read((tx) =>
    messageId
      ? tx.query<{ lead_id: string; conversation_id: string | null }>(
          `select i.lead_id, t.conversation_id
             from tenant.inbox_messages m
             join tenant.inbox_threads t
               on t.tenant_id = m.tenant_id and t.conversation_id = m.conversation_id
             join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
            where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.direction = 'in'
              and m.state = 'stored' and i.lead_id is not null`,
          [tx.tenantId, messageId],
        )
      : tx.query<{ lead_id: string; conversation_id: string | null }>(
          `select lead_id, $3::uuid as conversation_id from tenant.inbox_lead_state
            where tenant_id = $1::uuid and lead_id = $2::uuid
           union
           select lead_id, $3::uuid from tenant.inbox_lead_assessments
            where tenant_id = $1::uuid and lead_id = $2::uuid and writing_seq is not null`,
          [tx.tenantId, leadId, conversationId],
        ),
  );
  return row ? { leadId: row.lead_id, conversationId: row.conversation_id } : null;
}

// ---------- 3: whose words count ----------

/** The conversation an assessment of `leadId` is made from. */
interface Words {
  leadId: string;
  conversationId: string;
  identityId: string;
  channelKind: ChannelKind;
  /** The conversation's `message_seq`, read before its history. */
  seq: number;
  /** Whether a name, email and phone from it may go to the lead's record. */
  contactFacts: boolean;
  /** The lead is one person's, as far as anybody knows: a mark of not being a fit is about them. */
  onePerson: boolean;
  /** Somebody on the lead is verified: its unproven emails count for nothing (`leadProof`). */
  verified: boolean;
  /** An email that proved no sender is on the lead. */
  unprovenMail: boolean;
}

/**
 * Whose words an assessment of the lead is made from: those of `conversationId`, or, when none is
 * named, of the latest conversation somebody wrote in (on a lead with a proven identity: that such an
 * identity wrote in). Null when there is none on this lead, and when the lead is a proven person's and
 * the conversation is of a website visitor who only typed that person's address: whatever they write,
 * or the AI notes of them, says nothing about the person
 * (autobuild/archive/TINB4/steps/TINB4-common.md, 5.2). Who a member's merge confirmed as that person
 * is in one scope with them (`leadScope`), and counts. The same of an email conversation without a
 * proven email on the lead of a verified person: anybody may have written it.
 */
async function wordsThatCount(
  db: TenantDb,
  leadId: string,
  conversationId: string | null,
): Promise<Words | null> {
  const people = await leadPeople(db, leadId);
  const proof = await leadProof(db, leadId);
  const [row] = await db.read((tx) =>
    tx.query<{ id: string; identity_id: string; kind: ChannelKind; seq: number }>(
      `select t.conversation_id as id, t.identity_id, t.message_seq as seq,
              coalesce(i.channel_kind, c.kind, 'test') as kind
         from tenant.inbox_identities i
         join tenant.inbox_threads t on t.tenant_id = i.tenant_id and t.identity_id = i.id
         left join tenant.inbox_channels c on c.tenant_id = i.tenant_id and c.id = i.channel_id
        where i.tenant_id = $1::uuid and i.lead_id = $2::uuid
          and case when $3::uuid is not null then t.conversation_id = $3::uuid
                   else t.last_inbound_at is not null
                        and (not $4::boolean or ${provenIdentitySql('i')}) end
          and (not $5::boolean or ${heardThreadSql('t')})
        order by t.last_inbound_at desc nulls last, t.conversation_id
        limit 1`,
      [tx.tenantId, leadId, conversationId, people.proven, proof.verified],
    ),
  );
  const scope = row && (await leadScope(db, row.id, leadId));
  if (!row || !scope) return null;
  const typedOnly =
    scope.channels.length > 0 && scope.channels.every((k) => UNPROVEN_KEY_CHANNELS.includes(k));
  if (people.proven && typedOnly) return null;
  return {
    leadId,
    conversationId: row.id,
    identityId: row.identity_id,
    channelKind: row.kind,
    seq: Number(row.seq),
    // Else several website visitors typed one address: nobody knows whose the lead is.
    contactFacts: people.proven || people.identities === 1,
    // Those a member confirmed as one are in one scope.
    onePerson: people.proven || scope.whole,
    ...proof,
  };
}

/** SQL: whether a turn of the AI marked the conversation `conversation` (an SQL expression) as not a fit. */
const markedSql = (conversation: string): string =>
  `exists (select 1 from tenant.inbox_ai_turns marked
            where marked.tenant_id = $1::uuid and marked.conversation_id = ${conversation}
              and (marked.outcome = 'not_a_fit' or '${MARKED_NOT_A_FIT}' = any(marked.guard_codes)))`;

async function isMarked(db: TenantDb, conversationId: string): Promise<boolean> {
  const [row] = await db.read((tx) =>
    tx.query<{ marked: boolean }>(`select ${markedSql('$2::uuid')} as marked`, [
      tx.tenantId,
      conversationId,
    ]),
  );
  return row?.marked === true;
}

/**
 * Whether the reply engine's mark of `request` says something of the lead (the head of this file, "The
 * mark of not being a fit").
 */
async function markCounts(
  db: TenantDb,
  { leadId, conversationId, onePerson, verified, unprovenMail }: Words,
  request: AssessRequest,
  askedAt: Date,
): Promise<boolean> {
  if (request.notAFit === null || !onePerson) return false;
  if (!unprovenMail) return true;
  if (verified) return false;
  const later = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.inbox_identities i
         join tenant.inbox_threads t on t.tenant_id = i.tenant_id and t.identity_id = i.id
         join tenant.inbox_messages m
           on m.tenant_id = t.tenant_id and m.conversation_id = t.conversation_id
        where i.tenant_id = $1::uuid and i.lead_id = $2::uuid and m.direction = 'in'
          and m.state in ('staged', 'stored') and m.created_at > $3::timestamptz
          and t.conversation_id <> $4::uuid and not ${markedSql('t.conversation_id')}
        limit 1`,
      [tx.tenantId, leadId, askedAt.toISOString(), conversationId],
    ),
  );
  return later.length === 0;
}

// ---------- 4: the fold ----------

/**
 * `not_a_fit_code` of a mark that says nothing of the lead any more, until a run has taken back the
 * status it gave: no category of the reply engine's (`NOT_A_FIT_CATEGORIES`).
 */
const LIFTED = 'lifted';

/** What an event says of the lead's mark of not being a fit. */
interface MarkOfEvent {
  /** The new one it gives. */
  notAFit: NotAFitCategory | null;
  /** The one the lead has says nothing any more: nobody knows whose it is. */
  ends: boolean;
  /** So does one given before this event: it was made in another conversation than this message's. */
  lapses: boolean;
}

interface Claim {
  /** `last_run_at` as the database wrote it: the requests up to it are this run's. */
  at: string;
  notAFit: NotAFitCategory | null;
  /** Whether a record write of an earlier run is stored and not confirmed. */
  open: boolean;
  /** What the lead has of earlier runs was made with emails that count for nothing now. */
  takesBack: boolean;
  /** The status a mark gave that was `LIFTED` has to be taken back. */
  lifted: boolean;
}
type NoClaim = 'answered' | { again: { afterSeconds: number } };

/** Thrown inside the claim's change to write nothing: another run came first. */
class NotClaimed extends Error {
  constructor(readonly result: NoClaim) {
    super('inbox.leads.assess: not claimed');
    this.name = 'NotClaimed';
  }
}

/**
 * Takes the run of the lead for this event: `requested_at`, `not_a_fit_code` when the event gives a
 * new one, and `last_run_at`. Else what the event does: it was `answered` by a finished run that began
 * after it, or it is noted and looks `again` a minute after the last run began. A verified lead loses
 * the `not_a_fit_code` it has from unproven emails here; the rest `assess` takes back. One that `ends`
 * or `lapses` is `LIFTED`.
 */
async function claimRun(
  ctx: JobContext,
  { leadId, verified, unprovenMail: unproven }: Words,
  typeId: string,
  { notAFit, ends, lapses }: MarkOfEvent,
): Promise<Claim | NoClaim> {
  // The event's time in whole milliseconds, rounded up: never earlier than it was written.
  const askedAt = new Date((ctx.event?.createdAt.getTime() ?? Date.now()) + 1).toISOString();
  const read = async (tx: TenantReadTx | TenantWriteTx, lock = '') => {
    const [row] = await tx.query<{
      code: string | null;
      wait: number;
      answered: boolean;
      noted: boolean;
      open: boolean;
    }>(
      `select not_a_fit_code as code, writing_seq is not null as open,
              coalesce(requested_at is null and last_run_at > $3::timestamptz, false) as answered,
              coalesce(requested_at >= $3::timestamptz, false) as noted,
              coalesce(ceil(extract(epoch from last_run_at - now()) + $4), 0)::int as wait
         from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and lead_id = $2::uuid ${lock}`,
      [tx.tenantId, leadId, askedAt, ASSESS_EVERY_SECONDS],
    );
    const marks = notAFit !== null && row?.code !== notAFit;
    const wait = ctx.attempt > 1 ? 0 : (row?.wait ?? 0);
    const result: NoClaim | null =
      row?.answered && !marks ? 'answered' : wait > 0 ? { again: { afterSeconds: wait } } : null;
    return { result, marks, noted: row?.noted === true, open: row?.open === true };
  };

  const before = await ctx.db.read((tx) => read(tx));
  if (before.result && (before.result === 'answered' || (before.noted && !before.marks))) {
    return before.result;
  }
  let claim: Claim | NoClaim = 'answered';
  try {
    await commitChange(
      ctx.db,
      assessmentChange({ leadId, actor: ctx.actor }, 'claim', async (tx) => {
        await tx.query(
          `insert into tenant.inbox_lead_assessments (tenant_id, lead_id, type_id)
           values ($1::uuid, $2::uuid, $3::uuid) on conflict (tenant_id, lead_id) do nothing`,
          [tx.tenantId, leadId, typeId],
        );
        const { result, marks, open } = await read(tx, 'for update');
        if (result === 'answered') throw new NotClaimed(result);
        // A new category is a request made now, whenever its event was written.
        const rows = await tx.query<{
          at: string;
          code: NotAFitCategory | typeof LIFTED | null;
          from_unproven: boolean;
        }>(
          `update tenant.inbox_lead_assessments
              set requested_at = case when $4::boolean or $5::boolean then now()
                                      else greatest(requested_at, $3::timestamptz) end,
                  last_run_at = case when $4::boolean then now() else last_run_at end,
                  not_a_fit_code = case
                    when $6::text is not null then $6::text
                    when not_a_fit_code is null or $7::boolean and from_unproven then null
                    when $9::boolean or $10::boolean
                         and coalesce(requested_at <= $3::timestamptz, true) then '${LIFTED}'
                    else not_a_fit_code end,
                  from_unproven = from_unproven or $8::boolean, updated_at = now()
            where tenant_id = $1::uuid and lead_id = $2::uuid
            returning last_run_at::text as at, not_a_fit_code as code, from_unproven`,
          [
            tx.tenantId,
            leadId,
            askedAt,
            result === null,
            marks,
            notAFit,
            verified,
            !verified && unproven,
            ends,
            lapses,
          ],
        );
        const [row] = rows;
        claim = result ?? {
          at: String(row?.at),
          notAFit: row?.code === LIFTED ? null : (row?.code ?? null),
          lifted: row?.code === LIFTED,
          open,
          takesBack: verified && row?.from_unproven === true,
        };
        return rows;
      }),
    );
  } catch (error) {
    if (!(error instanceof NotClaimed)) throw error;
    return error.result;
  }
  return claim;
}

// ---------- 6: the run ----------

interface Run {
  records: InboxRecords;
  binding: LeadBinding;
  route: AiRoute;
  words: Words;
  claim: Claim;
}

/** What is found without asking the model: a customer who wrote no words (pictures only). */
const NO_WORDS: ExtractedLeadFacts = {
  facts: [],
  keys: [],
  tokens: 0,
  modelId: '',
  promptVersion: '',
};

async function assess(ctx: JobContext, run: Run): Promise<void> {
  const { records, binding, words, claim } = run;
  const { leadId, conversationId, channelKind } = words;
  const { settings } = await readLeadSettings(ctx.db);
  let history: TurnHistoryItem[];
  try {
    history = await leadHistory(ctx.db, records, { leadId, conversationId });
  } catch (error) {
    // The lead's record was deleted: there is nothing to assess.
    if (error instanceof NotFoundError) return;
    throw error;
  }
  let found = NO_WORDS;
  try {
    if (history.some((item) => item.author === 'customer' && item.text.trim() !== '')) {
      found = await extractLeadFacts({
        tenantId: ctx.tenantId,
        history,
        settings,
        signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(REPLY_MODEL_BUDGET_MS)]),
        route: run.route,
        channelKind,
      });
    }
  } catch (error) {
    const paused = error instanceof InboxAiPausedError;
    if (!paused && !(error instanceof InboxAiLimitError)) throw error;
    await endRun(ctx, words, claim, {
      outcome: 'limit',
      errorCode: !paused && error.period === 'month' ? 'ai_tokens_month' : error.code,
    });
    return;
  }
  ctx.signal.throwIfAborted();
  const cost = { ...turnCost(found), promptVersion: found.promptVersion || null };

  // The model took seconds: a merge may have moved the conversation, or put it beside a person, or an
  // email proved who the lead is while the unproven ones were read. That message asks again: it may be
  // older than the claim, so the request stays open for it.
  const now = await wordsThatCount(ctx.db, leadId, conversationId);
  if (!now || now.verified !== words.verified) {
    await endRun(ctx, words, claim, { ...cost, outcome: 'failed', errorCode: null }, !now);
    return;
  }
  if (found.keys.length > 0 || claim.takesBack) {
    await storeKeys(ctx, now, found.keys, claim.takesBack);
  }
  const notAFit = now.onePerson ? claim.notAFit : null;
  const assessment = assessLead({ facts: found.facts, settings, notAFit });
  const { state } = await writeAssessment(ctx.db, records, binding, leadId, assessment, {
    contactFacts: now.contactFacts,
    anew: claim.takesBack,
    lifted: claim.lifted,
    unproven: !now.verified && (words.unprovenMail || now.unprovenMail),
    actor: ctx.actor,
  });
  const errorCode = state === 'conflict' || state === 'refused' ? state : null;
  const written = state === 'written';
  // Who joined the lead meanwhile asks again, and that run ends the mark. They may have come before this
  // one claimed the lead, so the request stays open for them.
  const same = now.onePerson === words.onePerson && now.contactFacts === words.contactFacts;
  const turn: Turn = {
    ...cost,
    outcome: 'assessed',
    errorCode,
    tookBack: claim.takesBack && written,
    ended: claim.lifted && written,
  };
  await endRun(ctx, words, claim, turn, same);
}

/**
 * The addresses and numbers found, as keys of who wrote them; they only suggest a merge. `anew`: those
 * found before in the lead's emails go, unless they were found again, and with them the open
 * suggestions of a pair that shares no key any more.
 */
async function storeKeys(
  ctx: JobContext,
  words: Words,
  keys: ExtractedLeadFacts['keys'],
  anew: boolean,
) {
  const { leadId, identityId } = words;
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'inbox.leads.keys',
    object: { kind: 'inbox_identity', id: identityId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const recorded = await recordConversationKeys(tx, { leadId, identityId, keys });
      if (anew) {
        await tx.query(
          `delete from tenant.inbox_identity_keys k
            using tenant.inbox_identities i
            where k.tenant_id = $1::uuid and k.lead_id = $2::uuid and k.source = 'conversation'
              and i.tenant_id = k.tenant_id and i.id = k.identity_id and ${emailIdentitySql('i')}
              and not (k.identity_id = $3::uuid
                       and (k.kind, k.value) in (select * from unnest($4::text[], $5::text[])))`,
          [tx.tenantId, leadId, identityId, keys.map((k) => k.kind), keys.map((k) => k.value)],
        );
        await tx.query(
          `delete from tenant.inbox_merge_suggestions m
            where m.tenant_id = $1::uuid and $2::uuid in (m.lead_id, m.other_lead_id)
              and m.state = 'open' and m.reason = 'conversation_key'
              and not exists (
                select 1 from tenant.inbox_identity_keys mine
                  join tenant.inbox_identity_keys theirs
                    on theirs.tenant_id = mine.tenant_id and theirs.kind = mine.kind
                   and theirs.value = mine.value and theirs.lead_id = m.other_lead_id
                 where mine.tenant_id = $1::uuid and mine.lead_id = m.lead_id)`,
          [tx.tenantId, leadId],
        );
      }
      return recorded;
    },
    audit: ({ stored, suggestionIds }) => ({ leadId, stored, suggestionIds }),
    events: ({ stored }) => [{ topic: 'inbox.leads.keys', payload: { leadId, stored } }],
  });
}

// ---------- 7: the end ----------

interface Turn {
  outcome: 'assessed' | 'limit' | 'failed';
  errorCode: string | null;
  tokens?: number;
  model?: string | null;
  promptVersion?: string | null;
  /** The run took back what unproven emails had given (`Claim.takesBack`). */
  tookBack?: boolean;
  /** The run took back the status of a mark that was lifted (`Claim.lifted`). */
  ended?: boolean;
}

/**
 * The turn row of the run, with ids, codes and counts only (none for a run that had nothing to ask:
 * `turn` null), and the lead's `error_code`. `answered`: the requests up to the run's claim are
 * answered by it.
 */
const turnRow =
  (words: Words, claim: Claim, turn: Turn | null, answered: boolean) =>
  async (tx: TenantWriteTx): Promise<unknown[]> => {
    if (turn) {
      await tx.query(
        `insert into tenant.inbox_ai_turns
           (tenant_id, id, conversation_id, seq, task, outcome, tokens, model, prompt_version)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'inbox.leads', $5, $6, $7, $8)`,
        [
          tx.tenantId,
          newId(),
          words.conversationId,
          words.seq,
          turn.outcome,
          turn.tokens ?? 0,
          turn.model ?? null,
          turn.promptVersion ?? null,
        ],
      );
    }
    return tx.query(
      `update tenant.inbox_lead_assessments
          set error_code = $3, updated_at = now(), from_unproven = from_unproven and not $6::boolean,
              not_a_fit_code = case when $7::boolean and not_a_fit_code = '${LIFTED}' then null
                                    else not_a_fit_code end,
              requested_at = case when $5::boolean and requested_at <= $4::timestamptz then null
                                  else requested_at end
        where tenant_id = $1::uuid and lead_id = $2::uuid
        returning lead_id`,
      [
        tx.tenantId,
        words.leadId,
        turn?.errorCode ?? null,
        claim.at,
        answered,
        turn?.tookBack === true,
        turn?.ended === true,
      ],
    );
  };

/** Ends the run and, in the same transaction, its event; the requests up to its claim are `answered`. */
async function endRun(
  ctx: JobContext,
  words: Words,
  claim: Claim,
  turn: Turn | null,
  answered = true,
): Promise<void> {
  const about = { leadId: words.leadId, actor: ctx.actor };
  await ctx.commit(assessmentChange(about, 'end', turnRow(words, claim, turn, answered)));
}

/** The last attempt failed: the turn `failed`, and why, as a code. */
async function noteFailure(ctx: JobContext, words: Words, claim: Claim, error: unknown) {
  const errorCode = error instanceof LeadFactsMissingError ? error.code : 'run_failed';
  const turn: Turn = { outcome: 'failed', errorCode };
  const about = { leadId: words.leadId, actor: ctx.actor };
  await commitChange(ctx.db, assessmentChange(about, 'fail', turnRow(words, claim, turn, false)));
}
