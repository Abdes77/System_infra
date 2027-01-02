// Merging two leads that are one person (docs/design/part-36.md 13 L5; autobuild/SPEC.md QINB.66):
// the identities, keys, conversations and unread count of the merged lead go to the kept one, its
// empty fields are filled, and the merged lead stays as a record with the status "merged" and a
// reference to the kept lead. No record is ever deleted.
//
// `startMerge` decides (in the caller's change): it sets the pair's suggestion to `merging`, writes
// whom a member confirmed as one person, and queues the job `inbox.leads.merge` (`jobs.ts`). A
// member's request goes through `startMemberMerge`, which also compares whom the member saw.
// `mergeLeads` does the work, in the eight steps of `merge_cursor.step` (the next one to run):
//   1 checks; 2 identities, keys and bookings; 3 conversations; 4 the assessment row; 5 unread state;
//   6 the two lead records; 7 nothing points at the merged lead any more, else again from 2;
//   8 the suggestion `merged`, the other suggestions of the merged lead re-pointed, and an assessment
//     of the kept lead asked for (`job.ts`).
// Each step is a transaction of its own that advances the cursor, or record writes whose command
// ids are in the cursor before the write (records.md §6.14), so a run cut off anywhere is resumed by
// the next one (the job's retry, or the sweeper `../sweep.ts`) without writing anything twice.
//
// A restore of the tenant puts the cursor and the records back, but the store still knows every command
// used since the restore point and answers it without writing. So after each record write the merge asks
// the history for a version that bears the command (`updateOnce`); without one it puts a new command id
// into the cursor and writes under that.
//
// One run at a time: a run writes its own id into the cursor first (`claimRun`), and every change of
// the merge ends when another run has taken over since. Until then the two make the same record writes
// under the same command ids, and the store answers the second of each without writing.
//
// The ingest cannot leave anything behind on the merged lead: step 2 holds the locks of its keys
// that the ingest takes to resolve a lead, and the ingest's last change locks the message's identity
// and starts again on the lead that identity has now (`finish` of `../ingest.ts`).
//
// The bookings the system made for the merged lead (`tenant.schedule_holds`, `caller_key`) are the kept
// one's from step 2 on, under the booking lock (`moveCallerHolds`), which that change takes before any
// other lock, as a booking and a restore do. A booking that runs at the same moment is written before
// and moves, or finds the lead merged and writes nothing (`merged.ts`). When both leads have a future
// booking the kept one has two: a merge cancels none, and no further one is made while either is ahead.
//
// Facts nobody confirmed (TINB4S08d, `unconfirmed.ts`). A merge carries no fact an assessment wrote: the
// kept lead is assessed again. The one exception is a name nobody confirmed, which a kept lead without a
// name gets with its mark. A value of the kept lead with the mark gives way to one of the merged lead
// without it.
//
// The cursor holds step names, field ids, record ids and command ids, never a value of a record or a
// key, and nothing of it comes from input. Every statement names the run's tenant.
import { createHash } from 'node:crypto';
import { sameJson } from '@erp/config';
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import {
  ConflictError,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type SchemaView,
  type ValuesPatch,
  versionOfCommand,
} from '@erp/records';
import { moveCallerHolds } from '../../schedule/holds.ts';
import { type InboxBindings, publishedSchema } from '../binding.ts';
import { CHANNEL_KINDS } from '../channels/contract.ts';
import {
  boundLeadType,
  emailIdentitySql,
  type LeadKey,
  type LeadKeyKind,
  leadLockKeys,
  lockAll,
  normalizeEmailKey,
  normalizePhoneKey,
  provenIdentitySql,
  verifiedIdentitySql,
} from '../leads-resolve.ts';
import { InboxBindingError, inboxRecords } from '../records.ts';
import { inboxText } from '../text.ts';
import { type LeadBinding, readLeadBinding } from './binding.ts';
import { isEmpty } from './empty.ts';
import {
  autoMergeableSql,
  INBOX_LEADS_ASSESS_JOB,
  INBOX_LEADS_MERGE_JOB,
  LEAD_WRITE_AFTER_SECONDS,
  verifiedKeySql,
  verifiedPairSql,
} from './match.ts';
import { OF_MESSAGES } from './merge-rights.ts';
import {
  clearUnconfirmed,
  factFields,
  isNameless,
  markUnconfirmed,
  unconfirmedFields,
} from './unconfirmed.ts';

/** How long one run works before it answers `again`. */
export const MERGE_BUDGET_MS = 15_000;
/** The conversations one slice of step 3 names in the cursor. */
export const CONVERSATION_SLICE = 50;
/** When a run that waits for the merged lead's open assessment write looks again. */
export const PENDING_ASSESSMENT_SECONDS = 30;
/** The most suggestions one finished merge queues; the sweeper queues what is left. */
const FOLLOWING_MERGES_MAX = 200;

/** The steps of `mergeLeads`. */
export type MergeStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/**
 * The named test seams: `afterStep` is called after a step's change, `afterWrite` after a record
 * write of steps 3 and 6, before the cursor moves on. A test throws in them to cut a run off there,
 * or lets a message arrive. Null outside tests.
 */
export const mergeHooks: {
  afterStep: ((step: MergeStep, suggestionId: string) => unknown) | null;
  afterWrite: ((step: 3 | 6, recordId: string) => unknown) | null;
} = { afterStep: null, afterWrite: null };

const refuse = (path: string, code: string, peopleKey?: string) =>
  new ValidationError([{ path, code, ...(peopleKey === undefined ? {} : { peopleKey }) }]);

/** Who merges two leads by hand holds this lock of each lead, so two merges never share one. */
const leadLocks = (tenantId: string, ...leadIds: string[]): string[] =>
  leadIds.map((id) => `inbox.lead:${tenantId}:${id}`);

/** An SQL condition: an identity of a proving channel is on the lead `lead` (an SQL expression). */
const provenLeadSql = (tenant: string, lead: string): string =>
  `exists (select 1 from tenant.inbox_identities person
            where person.tenant_id = ${tenant} and person.lead_id = ${lead}
              and ${provenIdentitySql('person')})`;

// ---------- deciding ----------

/**
 * An SQL condition: the leads `lead` and `other` of `tenant` (SQL expressions) are of strangers. Each has
 * a proven person, and no key is verified on both sides (`verifiedPairSql`): whatever else links the two,
 * a visitor's typed key, an address no email proved, what one of them wrote, a member's own request or
 * nothing at all, they may be different people. So a member has to say that they are one before their
 * leads are joined. Judged by who is on the two leads now, not by the suggestions they have.
 */
const strangersSql = (tenant: string, lead: string, other: string): string =>
  `(${provenLeadSql(tenant, lead)} and ${provenLeadSql(tenant, other)}
    and not ${verifiedPairSql(tenant, lead, other)})`;

/**
 * Which of the suggestions `ids` are between strangers (`strangersSql`): what the list shows is what
 * `startMerge` refuses. Computed when it is read, in one statement, never stored.
 */
export async function betweenStrangers(
  tx: TenantReadTx | TenantWriteTx,
  ids: readonly string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await tx.query<{ id: string }>(
    `select m.id from tenant.inbox_merge_suggestions m
      where m.tenant_id = $1::uuid and m.id = any($2::uuid[])
        and ${strangersSql('$1::uuid', 'm.lead_id', 'm.other_lead_id')}`,
    [tx.tenantId, [...ids]],
  );
  return new Set(rows.map((r) => r.id));
}

/** A pair of lead ids, in any order. */
export type LeadPair = readonly [string, string];

/**
 * Who is on each of the pairs' leads, for a confirmation that names its people: the ids of the
 * identities on the two leads, and `key`, a hash over them (with the tenant and the two leads, so it is
 * of this pair only). The key changes when an identity joins or leaves either lead, by a merge too,
 * and with nothing else: not with a new message of the same people. In the order of `pairs`.
 */
export async function pairPeople(
  tx: TenantReadTx | TenantWriteTx,
  pairs: readonly LeadPair[],
): Promise<{ key: string; identityIds: string[] }[]> {
  if (pairs.length === 0) return [];
  const rows = await tx.query<{ lead_id: string; ids: string[] }>(
    `select lead_id, array_agg(id::text order by id) as ids from tenant.inbox_identities
      where tenant_id = $1::uuid and lead_id = any($2::uuid[])
      group by lead_id`,
    [tx.tenantId, [...new Set(pairs.flat())]],
  );
  const on = new Map(rows.map((row) => [row.lead_id, row.ids]));
  return pairs.map((pair) => {
    const leads = [...pair].sort().map((id) => [id, on.get(id) ?? []] as const);
    return {
      key: createHash('sha256')
        .update(JSON.stringify([tx.tenantId, leads]))
        .digest('base64url'),
      identityIds: leads.flatMap(([, ids]) => ids),
    };
  });
}

export interface StartMerge {
  /** The suggestion decided on; without it, the strongest one of the pair. */
  suggestionId?: string;
  keepId: string;
  mergeId: string;
  /** The member who decided; null when no member did. */
  decidedBy: string | null;
  /** The member says that the two proven people of the pair are one (`betweenStrangers`). */
  strangersConfirmed?: boolean;
  /**
   * The fields of a lead the member who decided may write, when some are locked for them: the merge fills
   * no others on the kept lead (`merge-rights.ts`). Null, or left out by server code: all of them. Not
   * read for an automatic merge.
   */
  fillable?: readonly string[] | null;
  /** Not taken here: `startMerge` would compare it with nothing (`startMemberMerge`). */
  peopleKey?: never;
}

/** A member's request to merge a pair. */
export interface MemberMerge extends Omit<StartMerge, 'peopleKey'> {
  decidedBy: string;
  /** The `key` of `pairPeople` the member decided on; null when they named none. */
  peopleKey: string | null;
}

export interface StartedMerge {
  suggestionId: string;
  /** False when this merge was under way already: nothing was written. */
  started: boolean;
}

interface PairRow extends Record<string, unknown> {
  id: string;
  state: string;
  keep_lead_id: string | null;
  automatic: boolean;
}

/**
 * Decides, in the caller's change, that `mergeId` becomes part of `keepId`, and queues the job. Who
 * may decide is the caller's check, as is that both leads are records of this tenant (step 1 reads
 * them again). Refused with a `ValidationError`, nothing written: a pair of one lead
 * (`inbox_leads_same`), a lead merged already (`inbox_leads_merged`), a pair under way with the other
 * lead kept, or a suggestion of another pair (`inbox_leads_keep`), a lead another merge is moving now
 * (`inbox_leads_merging`), strangers nobody confirmed (`inbox_leads_strangers`, with the pair's current
 * `peopleKey`), and without a member anything but an open suggestion of a key verified on both sides,
 * judged now, that no member refused (`inbox_leads_member`).
 *
 * For server code that decides by itself: a confirmation is compared with nothing here. A procedure
 * calls `startMemberMerge`.
 */
export const startMerge = (tx: TenantWriteTx, input: StartMerge): Promise<StartedMerge> =>
  decide(tx, input, UNCHECKED);

/**
 * `startMerge` for a member's request. Refused too, with the current key (`inbox_leads_changed`): a
 * `peopleKey` that is not of the people on the two leads now, compared under the locks of both, or
 * none where strangers are confirmed.
 */
export const startMemberMerge = (tx: TenantWriteTx, input: MemberMerge): Promise<StartedMerge> => {
  const { peopleKey, ...request } = input;
  return decide(tx, request, peopleKey);
};

/** In place of a `peopleKey`: the caller is server code, nobody's list is compared. */
const UNCHECKED = Symbol('unchecked');

async function decide(
  tx: TenantWriteTx,
  input: StartMerge,
  peopleKey: string | null | typeof UNCHECKED,
): Promise<StartedMerge> {
  const { decidedBy } = input;
  const keepId = input.keepId.toLowerCase();
  const mergeId = input.mergeId.toLowerCase();
  if (keepId === mergeId) throw refuse('mergeId', 'inbox_leads_same');
  await lockAll(tx, leadLocks(tx.tenantId, keepId, mergeId));
  const pair = await tx.query<PairRow>(
    `select m.id, m.state, m.keep_lead_id,
            ${autoMergeableSql('m')} and ${verifiedKeySql('m')} as automatic
       from tenant.inbox_merge_suggestions m
      where m.tenant_id = $1::uuid
        and m.lead_id = least($2::uuid, $3::uuid) and m.other_lead_id = greatest($2::uuid, $3::uuid)
      order by m.state = 'merging' desc,
               array_position(array['shared_channel_key', 'unverified_channel_key',
                                    'conversation_key', 'member'], m.reason), m.id
        for update of m`,
    [tx.tenantId, keepId, mergeId],
  );
  if (input.suggestionId !== undefined && !pair.some((row) => row.id === input.suggestionId)) {
    throw refuse('suggestionId', 'inbox_leads_keep');
  }
  // The lead of a merged row that was not kept is merged; a kept one may take more leads.
  const [busy] = await tx.query<{ merged: boolean }>(
    `select m.state = 'merged' as merged from tenant.inbox_merge_suggestions m
      where m.tenant_id = $1::uuid
        and (m.lead_id = any($2::uuid[]) or m.other_lead_id = any($2::uuid[]))
        and (m.state = 'merged' and exists (
               select 1 from unnest($2::uuid[]) as l (id)
                where l.id in (m.lead_id, m.other_lead_id) and l.id <> m.keep_lead_id)
             or m.state = 'merging' and m.id <> all($3::uuid[]))
      order by merged desc limit 1`,
    [tx.tenantId, [keepId, mergeId], pair.map((row) => row.id)],
  );
  if (busy?.merged) throw refuse('mergeId', 'inbox_leads_merged');
  const running = pair.find((row) => row.state === 'merging');
  if (running) {
    if (running.keep_lead_id !== keepId) throw refuse('keepId', 'inbox_leads_keep');
    return { suggestionId: running.id, started: false };
  }
  if (busy) throw refuse('mergeId', 'inbox_leads_merging');

  const row = pair.find((r) =>
    input.suggestionId === undefined ? true : r.id === input.suggestionId,
  );
  /** The people the member decides about: read once, compared and confirmed. */
  let people: string[] = [];
  if (decidedBy === null) {
    if (!row?.automatic) throw refuse('suggestionId', 'inbox_leads_member');
  } else {
    const [now] = await pairPeople(tx, [[keepId, mergeId]]);
    if (!now) throw new Error('startMerge: the pair has no people key');
    const [judged] = await tx.query<{ strangers: boolean }>(
      `select ${strangersSql('$1::uuid', '$2::uuid', '$3::uuid')} as strangers`,
      [tx.tenantId, keepId, mergeId],
    );
    const strangers = judged?.strangers !== false;
    if (strangers && input.strangersConfirmed !== true) {
      throw refuse('strangersConfirmed', 'inbox_leads_strangers', now.key);
    }
    const unseen = peopleKey === null ? strangers : peopleKey !== now.key;
    if (peopleKey !== UNCHECKED && unseen) {
      throw refuse('peopleKey', 'inbox_leads_changed', now.key);
    }
    people = now.identityIds;
  }

  const suggestionId = row?.id ?? newId();
  const fillable = decidedBy === null ? null : input.fillable;
  const cursor = JSON.stringify(fillable ? { fillable: [...new Set(fillable)] } : {});
  if (row) {
    await tx.query(
      `update tenant.inbox_merge_suggestions
          set state = 'merging', keep_lead_id = $3::uuid, decided_by = $4::uuid, decided_at = now(),
              merge_cursor = $5::jsonb, updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, suggestionId, keepId, decidedBy, cursor],
    );
  } else {
    await tx.query(
      `insert into tenant.inbox_merge_suggestions
         (tenant_id, id, type_id, lead_id, other_lead_id, reason, state, keep_lead_id, decided_by,
          decided_at, merge_cursor)
       values ($1::uuid, $2::uuid, $3::uuid, least($4::uuid, $5::uuid), greatest($4::uuid, $5::uuid),
               'member', 'merging', $4::uuid, $6::uuid, now(), $7::jsonb)`,
      [tx.tenantId, suggestionId, await boundLeadType(tx), keepId, mergeId, decidedBy, cursor],
    );
  }
  // A restore keeps the confirmations and not the suggestion: what counts is decided now.
  await dropConfirmations(tx, suggestionId);
  if (decidedBy !== null) {
    await confirmPeople(tx, suggestionId, [keepId, mergeId], people, decidedBy);
  }
  await enqueueJob(tx, INBOX_LEADS_MERGE_JOB, { suggestionId });
  return { suggestionId, started: true };
}

export interface DismissMerge {
  suggestionId: string;
  /** The pair the caller's rights were checked on. */
  leadIds: readonly [string, string];
  /** The member who says that the two are not one person. */
  decidedBy: string;
}

/**
 * Dismisses a suggestion for a member, in the caller's change, with the confirmations a restore may
 * have left of it. `decided_by` is what keeps a key proven later from merging the pair without a
 * member (`autoMergeableSql`), so it is written also when a merge had dismissed the suggestion. False,
 * nothing written, when the suggestion is not of this pair (any more). Refused with a
 * `ValidationError`: a pair that is merged (`inbox_leads_merged`) or being merged now
 * (`inbox_leads_merging`), by this suggestion or another one.
 */
export async function dismissMerge(tx: TenantWriteTx, input: DismissMerge): Promise<boolean> {
  const { suggestionId, leadIds, decidedBy } = input;
  await lockAll(tx, leadLocks(tx.tenantId, ...leadIds));
  const pair = await tx.query<{ id: string; state: string }>(
    `select id, state from tenant.inbox_merge_suggestions
      where tenant_id = $1::uuid
        and lead_id = least($2::uuid, $3::uuid) and other_lead_id = greatest($2::uuid, $3::uuid)`,
    [tx.tenantId, ...leadIds],
  );
  if (!pair.some((row) => row.id === suggestionId)) return false;
  for (const state of ['merged', 'merging']) {
    if (pair.some((row) => row.state === state))
      throw refuse('suggestionId', `inbox_leads_${state}`);
  }
  await tx.query(
    `update tenant.inbox_merge_suggestions
        set state = 'dismissed', decided_by = $3::uuid, decided_at = now(), updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, suggestionId, decidedBy],
  );
  await dropConfirmations(tx, suggestionId);
  return true;
}

const dropConfirmations = (tx: TenantWriteTx, suggestionId: string) =>
  tx.query(
    `delete from tenant.inbox_identity_confirmations
      where tenant_id = $1::uuid and suggestion_id = $2::uuid`,
    [tx.tenantId, suggestionId],
  );

/**
 * Writes whom the member's decision is about: on each lead its proven identities; on a lead
 * without one its website visitor when they are alone on it; else nobody. A visitor who typed the
 * key of a proven person is so confirmed by nothing. Only the identities `among`, which the decision
 * was compared with: one an ingest adds meanwhile is not confirmed.
 */
const confirmPeople = (
  tx: TenantWriteTx,
  suggestionId: string,
  leadIds: readonly string[],
  among: readonly string[],
  confirmedBy: string,
) =>
  tx.query(
    `insert into tenant.inbox_identity_confirmations
       (tenant_id, suggestion_id, identity_id, from_lead_id, confirmed_by)
     select $1::uuid, $2::uuid, i.id, i.lead_id, $4::uuid
       from tenant.inbox_identities i
      where i.tenant_id = $1::uuid and i.lead_id = any($3::uuid[]) and i.id = any($5::uuid[])
        and (${provenIdentitySql('i')}
             or not exists (select 1 from tenant.inbox_identities beside
                             where beside.tenant_id = $1::uuid and beside.lead_id = i.lead_id
                               and beside.id <> i.id))`,
    [tx.tenantId, suggestionId, [...leadIds], confirmedBy, [...among]],
  );

// ---------- the run ----------

/** How a run of `mergeLeads` ended. */
export type MergeResult =
  | { state: 'merged' }
  /** More to do, or something to wait for. */
  | { state: 'again'; afterSeconds: number }
  /** Stopped at the checks: the suggestion is open again, nothing was moved. */
  | {
      state: 'open';
      code:
        | 'inbox_leads_not_bound'
        | 'inbox_leads_closed'
        | 'inbox_leads_merged'
        | 'inbox_leads_gone';
    }
  /** Under way, but the lead binding is gone: the sweeper resumes it. */
  | { state: 'merging'; code: 'inbox_leads_not_bound' | 'inbox_leads_write_open' }
  /** A member deleted a lead of the pair: there is nothing to merge any more. */
  | { state: 'dismissed'; code: 'inbox_leads_gone' }
  /** No such merge is under way, or another run took it over. */
  | { state: 'none' };

export interface MergeOptions {
  /** The record types of the tenant; default its published configuration. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** How long the run may work; default `MERGE_BUDGET_MS`. */
  budgetMs?: number;
  /** Aborted when the job's run was cut off. */
  signal?: AbortSignal;
}

type Side = 'keep' | 'merge';

/** `inbox_merge_suggestions.merge_cursor`; one without a step is a merge that has not begun. */
interface MergeCursor {
  /** From the start: the only fields the merge may fill (`StartMerge.fillable`); all when absent. */
  fillable?: string[];
  /** The next step. */
  step?: MergeStep;
  /** The run that works on it. */
  run?: string;
  /** Step 2: per side, whether a proven person is on it, before the identities moved. */
  proven?: Record<Side, boolean>;
  /** Step 2: per side, the contact fields whose value is more than a visitor's typed key. */
  own?: Record<Side, string[]>;
  /** Step 3: conversation id → the command id of its update, before the updates. */
  conversations?: Record<string, string>;
  /** Step 4: the merged lead's fields that hold what an assessment wrote. */
  assessed?: string[];
  /** Step 4: the merged lead's name fields whose name nobody confirmed. */
  unconfirmed?: string[];
  /** Step 6: the command ids of the two lead updates, before the updates. */
  fill?: string;
  mark?: string;
}

/** Another run took the merge over: this one ends without a write. */
class TakenOver extends Error {
  constructor() {
    super('inbox.leads.merge: another run took over');
    this.name = 'TakenOver';
  }
}

interface MergeRun {
  db: TenantDb;
  actor: Actor;
  id: string;
  suggestionId: string;
  keepId: string;
  mergeId: string;
  automatic: boolean;
  cursor: MergeCursor;
  expired(): boolean;
}

/** What the record steps need: the inbox's store and both bindings. */
interface MergeRecords {
  store: RecordStore;
  bindings: InboxBindings;
  lead: LeadBinding;
}

/**
 * Runs, or resumes, the merge of `mergeId` into `keepId` that `startMerge` decided, from the step its
 * cursor names. Safe to call at any time and by two callers at once (see the header). `actor` is the
 * actor of the operational changes; the record writes are the system's, with its request id.
 */
export async function mergeLeads(
  db: TenantDb,
  actor: Actor,
  keepId: string,
  mergeId: string,
  options: MergeOptions = {},
): Promise<MergeResult> {
  const until = Date.now() + (options.budgetMs ?? MERGE_BUDGET_MS);
  const run = await claimRun(db, actor, keepId, mergeId);
  if (!run) return { state: 'none' };
  run.expired = () => Date.now() >= until || options.signal?.aborted === true;
  try {
    const records = await openRecords(run, options);
    if (records === 'left out') return { state: 'merging', code: 'inbox_leads_not_bound' };
    if (!records) {
      if ((run.cursor.step ?? 1) > 1) return { state: 'merging', code: 'inbox_leads_not_bound' };
      await endRun(run, 'open');
      return { state: 'open', code: 'inbox_leads_not_bound' };
    }
    for (;;) {
      const step = run.cursor.step ?? 1;
      const ended = await STEPS[step](run, records);
      if (ended?.state === 'again') return ended;
      await mergeHooks.afterStep?.(step, run.suggestionId);
      if (ended) return ended;
      if (run.expired()) return { state: 'again', afterSeconds: 1 };
    }
  } catch (error) {
    if (error instanceof TakenOver) return { state: 'none' };
    throw error;
  }
}

/** Each step does its work and moves `run.cursor` on, or says how the run ends. */
const STEPS: Record<
  MergeStep,
  (run: MergeRun, records: MergeRecords) => Promise<MergeResult | undefined>
> = {
  1: checkLeads,
  2: moveIdentities,
  3: moveConversations,
  4: dropAssessment,
  5: moveUnread,
  6: writeLeads,
  7: checkNothingLeft,
  8: finishMerge,
};

/** Takes the merge under way of the pair, with a new run id in its cursor; null when there is none. */
async function claimRun(
  db: TenantDb,
  actor: Actor,
  keepId: string,
  mergeId: string,
): Promise<MergeRun | null> {
  const [found] = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id from tenant.inbox_merge_suggestions
        where tenant_id = $1::uuid and state = 'merging' and keep_lead_id = $2::uuid
          and lead_id = least($2::uuid, $3::uuid) and other_lead_id = greatest($2::uuid, $3::uuid)`,
      [tx.tenantId, keepId, mergeId],
    ),
  );
  if (!found) return null;
  const run: MergeRun = {
    db,
    actor,
    id: newId(),
    suggestionId: found.id,
    keepId: keepId.toLowerCase(),
    mergeId: mergeId.toLowerCase(),
    automatic: false,
    cursor: {},
    expired: () => false,
  };
  try {
    await mergeChange(run, 'claim', async (tx) => {
      const row = await lockSuggestion(tx, run.suggestionId);
      if (!row) throw new TakenOver();
      run.automatic = row.decided_by === null;
      return { ...row.merge_cursor, run: run.id };
    });
    return run;
  } catch (error) {
    if (error instanceof TakenOver) return null;
    throw error;
  }
}

/** The suggestion while it is `merging`, locked for the change. */
async function lockSuggestion(tx: TenantWriteTx, suggestionId: string) {
  const [row] = await tx.query<{ merge_cursor: MergeCursor; decided_by: string | null }>(
    `select merge_cursor, decided_by from tenant.inbox_merge_suggestions
      where tenant_id = $1::uuid and id = $2::uuid and state = 'merging' for update`,
    [tx.tenantId, suggestionId],
  );
  return row;
}

/**
 * One change of the merge: `apply` writes what the step writes and answers the next cursor, stored
 * in the same transaction (null: `apply` ended the merge itself). The audit row and the event name
 * the step and the pair, nothing of the leads; `more` adds ids to the audit row.
 */
async function mergeChange(
  run: MergeRun,
  step: MergeStep | 'claim',
  apply: (tx: TenantWriteTx) => Promise<MergeCursor | null>,
  more: () => Record<string, string[]> = () => ({}),
): Promise<void> {
  const next = await commitChange(run.db, {
    actor: run.actor,
    action: 'inbox.leads.merge',
    object: { kind: 'inbox_merge_suggestion', id: run.suggestionId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const cursor = await apply(tx);
      if (cursor) {
        await tx.query(
          `update tenant.inbox_merge_suggestions set merge_cursor = $3::jsonb, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, run.suggestionId, JSON.stringify(cursor)],
        );
      }
      return cursor;
    },
    audit: () => ({ step, keepId: run.keepId, mergeId: run.mergeId, ...more() }),
    events: () => [
      { topic: 'inbox.leads.merge', payload: { suggestionId: run.suggestionId, step } },
    ],
  });
  if (next) run.cursor = next;
}

/** Locks the suggestion and ends the run when it is not this run's any more. */
async function holdRun(tx: TenantWriteTx, run: MergeRun): Promise<void> {
  const row = await lockSuggestion(tx, run.suggestionId);
  if (row?.merge_cursor.run !== run.id) throw new TakenOver();
}

/**
 * Null without a usable binding. `left out` while the tenant's offer leaves out a kind of record a
 * merge writes: it stays where it is, with what a member decided, and the sweep goes on with it once
 * the tenant has the kinds (`../sweep.ts`).
 */
async function openRecords(
  run: MergeRun,
  options: MergeOptions,
): Promise<MergeRecords | 'left out' | null> {
  // Read once for both bindings and the store.
  const schema = await (options.schemaOf ?? publishedSchema)(run.db.tenantId);
  const { binding } = await readLeadBinding(run.db, schema);
  if (!binding) return null;
  try {
    const { store, bindings, offered } = await inboxRecords(run.db.tenantId, {
      requestId: run.actor.requestId,
      schemaOf: async () => schema,
    });
    return offered ? { store, bindings, lead: binding } : 'left out';
  } catch (error) {
    if (error instanceof InboxBindingError) return null;
    throw error;
  }
}

/** The kept and the merged lead as the store answers them now. */
async function readLeads(
  run: MergeRun,
  { store, bindings }: MergeRecords,
): Promise<Record<Side, RecordRow | undefined>> {
  const rows = await store.getMany(bindings.lead.typeId, [run.keepId, run.mergeId]);
  return {
    keep: rows.find((row) => row.id === run.keepId),
    merge: rows.find((row) => row.id === run.mergeId),
  };
}

/** Ends the merge without having merged: `open` for a later decision, or `dismissed` for good. */
async function endRun(run: MergeRun, state: 'open' | 'dismissed'): Promise<void> {
  await mergeChange(run, run.cursor.step ?? 1, async (tx) => {
    await holdRun(tx, run);
    await tx.query(
      `update tenant.inbox_merge_suggestions
          set state = $3, keep_lead_id = null, decided_by = null, decided_at = null,
              merge_cursor = '{}', updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, run.suggestionId, state],
    );
    await dropConfirmations(tx, run.suggestionId);
    return null;
  });
}

// ---------- 1: the checks ----------

async function checkLeads(run: MergeRun, records: MergeRecords): Promise<MergeResult | undefined> {
  const { lead } = records;
  const leads = await readLeads(run, records);
  if (!leads.keep || !leads.merge) {
    // An ingest writes the identity before the lead record: then the record is still to come.
    const coming = await leadComing(run);
    await endRun(run, coming ? 'open' : 'dismissed');
    return { state: coming ? 'open' : 'dismissed', code: 'inbox_leads_gone' };
  }
  // An empty status is that of a lead from before the field existed: it is a new one.
  const statuses = [leads.keep, leads.merge].map((row) => row.values[lead.statusFieldId]);
  if (statuses.includes(lead.values.merged)) {
    await endRun(run, 'open');
    return { state: 'open', code: 'inbox_leads_merged' };
  }
  if (run.automatic && statuses.some((s) => lead.values.closed.includes(String(s)))) {
    await endRun(run, 'open');
    return { state: 'open', code: 'inbox_leads_closed' };
  }
  await mergeChange(run, 1, async (tx) => {
    await holdRun(tx, run);
    return { ...run.cursor, step: 2 };
  });
}

/** Whether a message of one of the two leads is still being stored. */
async function leadComing(run: MergeRun): Promise<boolean> {
  const rows = await run.db.read((tx) =>
    tx.query(
      `select 1 from tenant.inbox_identities i
         join tenant.inbox_threads t on t.tenant_id = $1::uuid and t.identity_id = i.id
         join tenant.inbox_messages m
           on m.tenant_id = $1::uuid and m.conversation_id = t.conversation_id
          and m.direction = 'in' and m.state = 'staged'
        where i.tenant_id = $1::uuid and i.lead_id = any($2::uuid[]) limit 1`,
      [tx.tenantId, [run.keepId, run.mergeId]],
    ),
  );
  return rows.length > 0;
}

// ---------- 2: identities, keys and bookings ----------

/**
 * Points the identities and keys of the merged lead at the kept one, under the locks of its keys, as
 * the ingest takes them. A key an ingest adds between the read of the keys and the locks is found
 * by step 7. Before that, what only the two sides can tell is written down: whether a proven person
 * is on each, and which of the record's contact values are only a visitor's typed key.
 *
 * The bookings move in the same change: from its end on the lead counts as merged for a booking that
 * waited for the lock (`leadMergedAway` reads the step this change writes).
 */
async function moveIdentities(run: MergeRun, records: MergeRecords): Promise<undefined> {
  const leads = await readLeads(run, records);
  let bookings: string[] = [];
  const move = async (tx: TenantWriteTx): Promise<MergeCursor> => {
    // The booking lock first, before the keys', the suggestion's and the identities'.
    const lead = { kind: 'inbox_lead' as const, key: run.mergeId };
    bookings = await moveCallerHolds(tx, lead, run.keepId);
    await lockAll(tx, leadLockKeys(tx.tenantId, await keysOf(tx, [run.mergeId])));
    await holdRun(tx, run);
    const cursor: MergeCursor = { ...run.cursor };
    if (!cursor.proven || !cursor.own) {
      const [proven] = await tx.query<Record<Side, boolean>>(
        `select ${provenLeadSql('$1::uuid', '$2::uuid')} as keep,
                ${provenLeadSql('$1::uuid', '$3::uuid')} as merge`,
        [tx.tenantId, run.keepId, run.mergeId],
      );
      cursor.proven = { keep: proven?.keep === true, merge: proven?.merge === true };
      const own = async (side: Side) => {
        const leadId = side === 'keep' ? run.keepId : run.mergeId;
        const contacts = await contactsOf(tx, records, leads[side]);
        const origin = await originsOf(tx, [leadId], contacts, [run.keepId, run.mergeId]);
        return contacts.map((c) => c.fieldId).filter((id) => origin.get(id) !== 'typed');
      };
      cursor.own = { keep: await own('keep'), merge: await own('merge') };
    }
    // The rows first, in a fixed order: an ingest's last change locks its identity too.
    await tx.query(
      `select id from tenant.inbox_identities
        where tenant_id = $1::uuid and lead_id = $2::uuid order by id for update`,
      [tx.tenantId, run.mergeId],
    );
    // The command id of the merged lead's create says nothing of the kept lead.
    await tx.query(
      `update tenant.inbox_identities
          set lead_id = $3::uuid, lead_type_id = $4::uuid, lead_command_id = null
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, run.mergeId, run.keepId, records.bindings.lead.typeId],
    );
    await tx.query(
      `update tenant.inbox_identity_keys set lead_id = $3::uuid
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, run.mergeId, run.keepId],
    );
    return { ...cursor, step: 3 };
  };
  await mergeChange(
    run,
    2,
    move,
    (): Record<string, string[]> => (bookings.length > 0 ? { bookings } : {}),
  );
}

/** The keys of the leads, for the locks. */
const keysOf = (tx: TenantWriteTx, leadIds: readonly string[]): Promise<LeadKey[]> =>
  tx.query<LeadKey & Record<string, unknown>>(
    `select distinct kind, value from tenant.inbox_identity_keys
      where tenant_id = $1::uuid and lead_id = any($2::uuid[])`,
    [tx.tenantId, [...leadIds]],
  );

// ---------- 3: conversations ----------

/**
 * Gives each conversation of the merged lead the kept one, a slice at a time. The slice's command ids
 * are in the cursor before the first write of it.
 */
async function moveConversations(
  run: MergeRun,
  { store, bindings }: MergeRecords,
): Promise<MergeResult | undefined> {
  const { typeId, fields } = bindings.inbox_conversation;
  for (;;) {
    const named = Object.keys(run.cursor.conversations ?? {});
    for (const conversationId of named) {
      // One a member gave another lead, or deleted, stays as it is.
      const wrote = await updateOnce(
        run,
        store,
        typeId,
        conversationId,
        { conversationId },
        (row) => (row.values[fields.lead] === run.mergeId ? { [fields.lead]: run.keepId } : {}),
      );
      await mergeHooks.afterWrite?.(3, conversationId);
      // After a write only, so that every run gets further, however short its time.
      if (wrote && run.expired()) return { state: 'again', afterSeconds: 1 };
    }
    // A slice that was not full was the last one; step 7 looks again for what came since.
    const slice =
      named.length > 0 && named.length < CONVERSATION_SLICE
        ? []
        : await conversationsOf(store, bindings, run.mergeId, CONVERSATION_SLICE);
    await mergeChange(run, 3, async (tx) => {
      await holdRun(tx, run);
      const { conversations: _done, ...cursor } = run.cursor;
      return slice.length === 0
        ? { ...cursor, step: 4 }
        : { ...cursor, conversations: Object.fromEntries(slice.map((id) => [id, newId()])) };
    });
    if (slice.length === 0) return;
  }
}

/** The ids of at most `limit` conversation records of a lead. */
async function conversationsOf(
  store: RecordStore,
  bindings: InboxBindings,
  leadId: string,
  limit: number,
): Promise<string[]> {
  const { typeId, fields } = bindings.inbox_conversation;
  const page = await store.list({
    typeId,
    filter: { v: 1, root: { op: 'eq', left: { field: fields.lead }, right: { value: leadId } } },
    limit,
  });
  return page.rows.map((row) => row.id);
}

/** Which record write of the cursor: one of the two of step 6, or a conversation's of step 3. */
type CursorWrite = 'fill' | 'mark' | { conversationId: string };

/**
 * One record write of the merge: `patchOf` the record as it is now, under the command id the cursor
 * holds for `write`; nothing when the patch is empty (it was written before) or the record is gone. A
 * conflicting save is read again, at most 5 times. Answers whether it was written.
 *
 * A command the store knows, and the history does not, was used before a restore of the tenant took its
 * write away: the write is made under a new id then, once, because nobody has used that one.
 */
async function updateOnce(
  run: MergeRun,
  store: RecordStore,
  typeId: string,
  id: string,
  write: CursorWrite,
  patchOf: (row: RecordRow) => ValuesPatch | Promise<ValuesPatch>,
): Promise<boolean> {
  let conflicts = 0;
  let renewed = false;
  for (;;) {
    const row = await store.get(typeId, id);
    if (!row) return false;
    const values = await patchOf(row);
    if (Object.keys(values).length === 0) return false;
    const { conversations, fill, mark } = run.cursor;
    const commandId = (
      typeof write === 'object' ? conversations?.[write.conversationId] : { fill, mark }[write]
    ) as string;
    try {
      await store.update(typeId, id, { expectedVersion: row.version, values, commandId });
    } catch (error) {
      if (error instanceof NotFoundError) return false;
      conflicts += 1;
      if (!(error instanceof ConflictError) || conflicts >= 5) throw error;
      continue;
    }
    // Any version: the write may be an earlier run's, with a member's change after it, which stays.
    const versions = await run.db.read((tx) =>
      versionOfCommand(tx, [{ commandId, typeId, recordId: id, userId: null }]),
    );
    if (versions.size > 0) return true;
    if (renewed) throw new Error('inbox.leads.merge: a write under a new id left no version');
    await renewCommand(run, write);
    renewed = true;
  }
}

/** Puts a new command id for `write` into the cursor, before the write is made under it. */
async function renewCommand(run: MergeRun, write: CursorWrite): Promise<void> {
  await mergeChange(run, run.cursor.step ?? 1, async (tx) => {
    await holdRun(tx, run);
    return typeof write === 'object'
      ? {
          ...run.cursor,
          conversations: { ...run.cursor.conversations, [write.conversationId]: newId() },
        }
      : { ...run.cursor, [write]: newId() };
  });
}

// ---------- 4: the assessment ----------

/**
 * Deletes the merged lead's assessment row, once no record write of it is open: that one is finished
 * by whoever started it, on the record it was made for. Nothing of the row goes to the kept lead,
 * which is assessed again from the whole history. What it wrote to the merged record is remembered by
 * field: step 6 does not carry it over either, where it would pass for a member's value. That is told
 * by comparing with the record, so a record read before the assessment's last write is read again.
 *
 * A name nobody confirmed is carried all the same: it is remembered as such, and the kept lead's name is
 * marked here, before step 6 fills it, when that lead has none.
 *
 * The merged record keeps its facts, and members can still open it: its row is made anew with the marks
 * of those and nothing else.
 *
 * An open write is finished within seconds, so the run looks again soon. One whose run died is ended by
 * the sweeper, which leaves it while the account is shut: then this run ends too, and writes nothing more
 * until the write has ended and the sweeper resumes the merge.
 */
async function dropAssessment(
  run: MergeRun,
  records: MergeRecords,
): Promise<MergeResult | undefined> {
  for (let attempt = 0; ; attempt++) {
    const { keep, merge } = await readLeads(run, records);
    const marks = merge ? await marksOf(run, records, merge) : new Set<string>();
    const unconfirmed = nameFields(records).filter((fieldId) => marks.has(fieldId));
    const fills = unconfirmed.filter(
      (fieldId) => keep && isNameless(keep.values[fieldId]) && mayFill(run, records, fieldId),
    );
    const found = await dropAssessmentOf(run, merge, attempt < 2, {
      unconfirmed,
      fills,
      left: [...marks],
    });
    if (found === 'open') return { state: 'again', afterSeconds: PENDING_ASSESSMENT_SECONDS };
    if (found === 'left') return { state: 'merging', code: 'inbox_leads_write_open' };
    if (found === 'dropped') return;
  }
}

/**
 * The change of step 4, for the merged lead as it was read. Nothing is dropped while a record write of
 * the row is `open` (`left`: by a run that died), nor, with `mayBeStale`, when one ended after the lead
 * was read (`stale`).
 */
async function dropAssessmentOf(
  run: MergeRun,
  merge: RecordRow | undefined,
  mayBeStale: boolean,
  marks: { unconfirmed: string[]; fills: string[]; left: string[] },
): Promise<'dropped' | 'open' | 'left' | 'stale'> {
  let found: 'dropped' | 'open' | 'left' | 'stale' = 'dropped';
  await mergeChange(run, 4, async (tx) => {
    await holdRun(tx, run);
    const [row] = await tx.query<{ open: boolean; left: boolean; written_version: number | null }>(
      `select writing_seq is not null as open, written_version,
              updated_at <= now() - make_interval(secs => $3) as left
         from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and lead_id = $2::uuid for update`,
      [tx.tenantId, run.mergeId, LEAD_WRITE_AFTER_SECONDS],
    );
    if (row?.open) found = row.left ? 'left' : 'open';
    else if (mayBeStale && merge && Number(row?.written_version ?? 0) > merge.version)
      found = 'stale';
    if (found !== 'dropped') return run.cursor;
    const written = merge ? await assessedFields(tx, merge) : [];
    const assessed = new Set([...(run.cursor.assessed ?? []), ...written]);
    await tx.query(
      `delete from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, run.mergeId],
    );
    if (merge) {
      for (const fieldId of marks.left) {
        await markUnconfirmed(tx, { id: run.mergeId, typeId: merge.typeId }, fieldId);
      }
    }
    for (const fieldId of marks.fills) {
      await markUnconfirmed(tx, { id: run.keepId, typeId: merge?.typeId as string }, fieldId);
    }
    const unconfirmed = new Set([...(run.cursor.unconfirmed ?? []), ...marks.unconfirmed]);
    return {
      ...run.cursor,
      assessed: [...assessed],
      ...(unconfirmed.size > 0 ? { unconfirmed: [...unconfirmed] } : {}),
      step: 5,
    };
  });
  return found;
}

/** Whether the merge may fill the field: the member who decided may write it, or the inbox keeps it. */
const mayFill = ({ cursor }: MergeRun, { bindings }: MergeRecords, fieldId: string): boolean =>
  cursor.fillable === undefined ||
  cursor.fillable.includes(fieldId) ||
  OF_MESSAGES.some((key) => bindings.lead.fields[key] === fieldId);

/** The bound name fields of a lead, of the inbox's binding and the lead binding. */
const nameFields = ({ bindings, lead }: MergeRecords): string[] => [
  ...new Set([bindings.lead.fields.name, lead.fields.name].flatMap((id) => id ?? [])),
];

/** The fields of a lead whose value comes from an email whose sender is not confirmed. */
async function marksOf(
  run: MergeRun,
  { store, bindings, lead }: MergeRecords,
  row: RecordRow,
): Promise<Set<string>> {
  const { name, email, phone } = bindings.lead.fields;
  const assessed = await unconfirmedFields(run.db, store, row, factFields(lead));
  const own = await unconfirmedFields(run.db, store, row, { name, email, phone });
  return new Set([...assessed, ...own]);
}

/** The fields of a lead (as the store answered it) that hold what an assessment wrote. */
async function assessedFields(
  tx: TenantReadTx | TenantWriteTx,
  lead: RecordRow,
): Promise<string[]> {
  const [row] = await tx.query<{ written: Record<string, unknown> }>(
    `select written_values as written from tenant.inbox_lead_assessments
      where tenant_id = $1::uuid and lead_id = $2::uuid`,
    [tx.tenantId, lead.id],
  );
  return Object.entries(row?.written ?? {})
    .filter(([fieldId, value]) => value !== null && sameJson(lead.values[fieldId], value))
    .map(([fieldId]) => fieldId);
}

// ---------- 5: the unread state ----------

async function moveUnread(run: MergeRun): Promise<undefined> {
  await mergeChange(run, 5, async (tx) => {
    await holdRun(tx, run);
    // Both rows first, in a fixed order.
    await tx.query(
      `select lead_id from tenant.inbox_lead_state
        where tenant_id = $1::uuid and lead_id = any($2::uuid[]) order by lead_id for update`,
      [tx.tenantId, [run.keepId, run.mergeId]],
    );
    await tx.query(
      `insert into tenant.inbox_lead_state as kept
         (tenant_id, lead_id, type_id, unread_count, last_inbound_at, last_message_at)
       select tenant_id, $3::uuid, type_id, unread_count, last_inbound_at, last_message_at
         from tenant.inbox_lead_state where tenant_id = $1::uuid and lead_id = $2::uuid
       on conflict (tenant_id, lead_id) do update
         set unread_count = kept.unread_count + excluded.unread_count,
             last_inbound_at = greatest(kept.last_inbound_at, excluded.last_inbound_at),
             last_message_at = greatest(kept.last_message_at, excluded.last_message_at),
             updated_at = now()`,
      [tx.tenantId, run.mergeId, run.keepId],
    );
    await tx.query(
      `update tenant.inbox_lead_state set unread_count = 0, updated_at = now()
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, run.mergeId],
    );
    return { ...run.cursor, step: 6, fill: newId(), mark: newId() };
  });
}

// ---------- 6: the two lead records ----------

/**
 * Fills the kept lead, then marks the merged one; each under its command id of the cursor. A kept
 * lead that is gone by now ends the merge: the other one must not leave the lists for it. A value the
 * store refuses there (a unique field: the merged lead still holds it; a rule of the workspace) stays
 * on the merged lead only, or the merge would stop here for good with everything moved already. A rule
 * that names none of the values, as one over several fields, or one the kept lead broke before, leaves
 * the kept lead as it is. So does a value for a field the member who decided may not write
 * (`mayFill`): the kept lead's own stays as it is, and the merged lead, which points to the
 * kept one, still has the other. The audit row of the step names the fields of both (`notCarried`).
 */
async function writeLeads(run: MergeRun, records: MergeRecords): Promise<MergeResult | undefined> {
  const { store, bindings, lead } = records;
  const { typeId } = bindings.lead;
  let there = false;
  const refused = new Set<string>();
  /** The kept lead's fields that were marked and have a value now that is not. */
  const confirmed = new Set<string>();
  /** What the merged lead had for fields the member who decided may not write. */
  const kept = new Set<string>();
  /** The store takes no change of the kept lead at all. */
  let asItIs = false;
  for (;;) {
    let given: string[] = [];
    let filled: string[] = [];
    try {
      await updateOnce(run, store, typeId, run.keepId, 'fill', async (keep) => {
        there = true;
        if (asItIs) return {};
        const merge = await store.get(typeId, run.mergeId);
        confirmed.clear();
        const patch = merge ? await fillPatch(run, records, keep, merge, refused, confirmed) : {};
        for (const fieldId of [...Object.keys(patch), ...confirmed]) {
          if (mayFill(run, records, fieldId)) continue;
          confirmed.delete(fieldId);
          if (!isEmpty(patch[fieldId])) kept.add(fieldId);
          delete patch[fieldId];
        }
        given = Object.keys(patch);
        filled = given.filter((id) => patch[id] !== null && !refused.has(id));
        return patch;
      });
      break;
    } catch (error) {
      const named =
        error instanceof ValidationError
          ? error.issues.map((issue) => issue.path).filter((path) => filled.includes(path))
          : [];
      if (named.length === 0) {
        if (!(error instanceof ValidationError) || asItIs) throw error;
        asItIs = true;
        confirmed.clear();
        for (const fieldId of given) refused.add(fieldId);
      }
      for (const fieldId of named) refused.add(fieldId);
    }
  }
  await mergeHooks.afterWrite?.(6, run.keepId);
  if (!there) {
    await endRun(run, 'dismissed');
    return { state: 'dismissed', code: 'inbox_leads_gone' };
  }
  await updateOnce(run, store, typeId, run.mergeId, 'mark', (merge) => {
    const values: ValuesPatch = {};
    if (merge.values[lead.statusFieldId] !== lead.values.merged) {
      values[lead.statusFieldId] = lead.values.merged;
    }
    if (merge.values[lead.fields.mergedInto] !== run.keepId) {
      values[lead.fields.mergedInto] = run.keepId;
    }
    return values;
  });
  await mergeHooks.afterWrite?.(6, run.mergeId);
  await mergeChange(
    run,
    6,
    async (tx) => {
      await holdRun(tx, run);
      if (confirmed.size > 0) await clearUnconfirmed(tx, run.keepId, [...confirmed]);
      return { ...run.cursor, step: 7 };
    },
    (): Record<string, string[]> => {
      const notCarried = [...new Set([...refused, ...kept])];
      return notCarried.length > 0 ? { notCarried } : {};
    },
  );
}

/**
 * What the merged lead gives the kept one, without the values of the fields the store `refused`.
 * `confirmed` gets the fields where that replaces, or repeats, a value of the kept lead nobody confirmed.
 */
async function fillPatch(
  run: MergeRun,
  records: MergeRecords,
  keep: RecordRow,
  merge: RecordRow,
  refused: ReadonlySet<string>,
  confirmed: Set<string>,
): Promise<ValuesPatch> {
  const f = records.bindings.lead.fields;
  const { mergedInto, ...assessment } = records.lead.fields;
  const values: Record<string, unknown> = {};
  const assessed = new Set(run.cursor.assessed);
  const unsure = new Set(run.cursor.unconfirmed);
  const marked = await marksOf(run, records, keep);
  /** Puts a value of the merged lead in the place of one nobody confirmed. */
  const replace = (fieldId: string, value: unknown) => {
    if (isEmpty(value)) return;
    confirmed.add(fieldId);
    if (!sameJson(keep.values[fieldId], value)) values[fieldId] = value;
  };
  const given = (fieldId: string) =>
    assessed.has(fieldId) || refused.has(fieldId) ? undefined : merge.values[fieldId];

  // The latest message, all of it from the lead that has the newer one.
  const latest = [f.last_message_at, f.last_message_preview, f.last_channel];
  const time = (row: RecordRow) => {
    const at = Date.parse(String(row.values[f.last_message_at]));
    return Number.isNaN(at) ? Number.NEGATIVE_INFINITY : at;
  };
  if (time(merge) > time(keep)) {
    for (const fieldId of latest) {
      const value = merge.values[fieldId] ?? null;
      if (!sameJson(keep.values[fieldId] ?? null, value)) values[fieldId] = value;
    }
  }

  const channels = new Set(
    [keep, merge].flatMap((row) => {
      const used = row.values[f.channels];
      return Array.isArray(used) ? used.map(String) : [];
    }),
  );
  // The stored order of a multi-choice value is the order of its options.
  const known: readonly string[] = CHANNEL_KINDS;
  const union = [
    ...known.filter((kind) => channels.has(kind)),
    ...[...channels].filter((kind) => !known.includes(kind)),
  ];
  if (channels.size > 0 && !sameJson(keep.values[f.channels], union)) values[f.channels] = union;

  // Email and phone: a visitor's typed key is nobody's contact here, unless a member confirmed them.
  const contacts = contactFields(records);
  const origins = await run.db.read(async (tx) => {
    const both = [run.keepId, run.mergeId];
    return {
      keep: await originsOf(tx, both, await contactsOf(tx, records, keep)),
      merge: await originsOf(tx, both, await contactsOf(tx, records, merge)),
    };
  });
  const isTyped = (side: Side, fieldId: string) =>
    origins[side].get(fieldId) === 'typed' && !run.cursor.own?.[side].includes(fieldId);
  for (const fieldId of contacts.keys()) {
    const value =
      refused.has(fieldId) || isTyped('merge', fieldId)
        ? undefined
        : origins.merge.get(fieldId) === 'proven'
          ? merge.values[fieldId]
          : given(fieldId);
    if (isEmpty(keep.values[fieldId])) {
      if (!isEmpty(value)) values[fieldId] = value;
    } else if (marked.has(fieldId)) {
      replace(fieldId, value);
    } else if (isTyped('keep', fieldId) && run.cursor.proven?.merge) {
      values[fieldId] = value ?? null;
    }
  }

  const unknown = inboxText('lead.unknown');
  const rest = new Set([...Object.values(f), ...Object.values(assessment)]);
  for (const fieldId of [mergedInto, f.channels, ...latest, ...contacts.keys()])
    rest.delete(fieldId);
  for (const fieldId of rest) {
    // A name an assessment wrote is carried too when nobody confirmed it: no other run finds it again.
    const isUnsure = unsure.has(fieldId);
    const value = isUnsure && !refused.has(fieldId) ? merge.values[fieldId] : given(fieldId);
    // The stand-in name of a sender nobody named counts as none.
    const stored = keep.values[fieldId];
    if (marked.has(fieldId)) {
      if (!isUnsure && !(fieldId === f.name && isNameless(value))) replace(fieldId, value);
      continue;
    }
    const empty = isEmpty(stored) || (fieldId === f.name && stored === unknown);
    if (empty && !isEmpty(value) && !sameJson(stored, value)) values[fieldId] = value;
  }
  return values as ValuesPatch;
}

/** The bound email and phone fields of a lead, of the inbox's binding and the lead binding. */
function contactFields({ bindings, lead }: MergeRecords): Map<string, LeadKeyKind> {
  const fields = new Map<string, LeadKeyKind>();
  for (const kind of ['email', 'phone'] as const) {
    for (const fieldId of [bindings.lead.fields[kind], lead.fields[kind]]) {
      if (fieldId) fields.set(fieldId, kind);
    }
  }
  return fields;
}

interface ReachValue extends LeadKey {
  fieldId: string;
  /** An assessment wrote it, so it may come from what someone said in a conversation. */
  assessed: boolean;
}

/** The contact values of a lead record, as keys; one that is no key is left out. */
async function contactsOf(
  tx: TenantReadTx | TenantWriteTx,
  records: MergeRecords,
  row: RecordRow | undefined,
): Promise<ReachValue[]> {
  if (!row) return [];
  const assessed = await assessedFields(tx, row);
  return [...contactFields(records)].flatMap(([fieldId, kind]) => {
    const stored = row.values[fieldId];
    if (typeof stored !== 'string') return [];
    const value = kind === 'email' ? normalizeEmailKey(stored) : normalizePhoneKey(stored);
    return value === null ? [] : [{ fieldId, kind, value, assessed: assessed.includes(fieldId) }];
  });
}

/**
 * Who of these leads gave each contact value, by field: `proven`, an identity of a proving channel,
 * or a website visitor a member confirmed; `typed`, only a visitor nobody confirmed. No entry: no
 * key of theirs, so a member wrote it. What was only said in a conversation counts for a value an
 * assessment wrote, and for no other.
 *
 * An email address no email proved (`verifiedIdentitySql`) is `typed` too when somebody on the `pair`
 * is verified: the merged lead is that person's then, and unproven emails give it nothing
 * (`../lead-scope.ts`). A member who confirmed the address made it theirs, but not what was said in
 * the emails under it.
 */
async function originsOf(
  tx: TenantReadTx | TenantWriteTx,
  leadIds: readonly string[],
  contacts: readonly ReachValue[],
  pair: readonly string[] = leadIds,
): Promise<Map<string, 'proven' | 'typed'>> {
  if (contacts.length === 0) return new Map();
  const rows = await tx.query<{ field_id: string; proven: boolean }>(
    `select c.field_id,
            bool_or(${verifiedIdentitySql('i')}
              or ${provenIdentitySql('i')} and not exists (
                   select 1 from tenant.inbox_identities p
                    where p.tenant_id = $1::uuid and p.lead_id = any($7::uuid[])
                      and ${verifiedIdentitySql('p')})
              or (k.source = 'channel' or not ${emailIdentitySql('i')})
                 and exists (select 1 from tenant.inbox_identity_confirmations confirmed
                              where confirmed.tenant_id = $1::uuid
                                and confirmed.identity_id = i.id)) as proven
       from unnest($3::text[], $4::text[], $5::text[], $6::boolean[])
              as c (field_id, kind, value, assessed)
       join tenant.inbox_identity_keys k
         on k.tenant_id = $1::uuid and k.kind = c.kind and k.value = c.value
        and (k.source = 'channel' or c.assessed)
       join tenant.inbox_identities i
         on i.tenant_id = $1::uuid and i.id = k.identity_id and i.lead_id = any($2::uuid[])
      group by c.field_id`,
    [
      tx.tenantId,
      [...leadIds],
      contacts.map((c) => c.fieldId),
      contacts.map((c) => c.kind),
      contacts.map((c) => c.value),
      contacts.map((c) => c.assessed),
      [...pair],
    ],
  );
  return new Map(rows.map((r) => [r.field_id, r.proven ? 'proven' : 'typed']));
}

// ---------- 7: nothing left ----------

/**
 * Looks again, under the locks of the keys both leads have now, which are the ones step 2 held and
 * any added since: an ingest that had read the merged lead before step 2 has ended by then. If
 * something still points at the merged lead, steps 2 to 6 run again. The row step 4 leaves, which has
 * marks and nothing of a run, is not such a thing.
 */
async function checkNothingLeft(
  run: MergeRun,
  { store, bindings }: MergeRecords,
): Promise<undefined> {
  const conversations = await conversationsOf(store, bindings, run.mergeId, 1);
  await mergeChange(run, 7, async (tx) => {
    await lockAll(tx, leadLockKeys(tx.tenantId, await keysOf(tx, [run.keepId, run.mergeId])));
    await holdRun(tx, run);
    const [left] = await tx.query<{ found: boolean }>(
      `select exists (select 1 from tenant.inbox_identities
                       where tenant_id = $1::uuid and lead_id = $2::uuid)
           or exists (select 1 from tenant.inbox_identity_keys
                       where tenant_id = $1::uuid and lead_id = $2::uuid)
           or exists (select 1 from tenant.inbox_lead_state
                       where tenant_id = $1::uuid and lead_id = $2::uuid and unread_count > 0)
           or exists (select 1 from tenant.inbox_lead_assessments
                       where tenant_id = $1::uuid and lead_id = $2::uuid
                         and (assessed_seq > 0 or writing_seq is not null
                              or requested_at is not null or last_run_at is not null))
           or exists (select 1 from tenant.schedule_holds
                       where tenant_id = $1::uuid and caller_kind = 'inbox_lead'
                         and caller_key = $2::uuid::text and state <> 'cancelled') as found`,
      [tx.tenantId, run.mergeId],
    );
    const again = left?.found === true || conversations.length > 0;
    return { ...run.cursor, step: again ? 2 : 8 };
  });
}

// ---------- 8: the suggestions ----------

async function finishMerge(run: MergeRun): Promise<MergeResult> {
  await mergeChange(run, 8, async (tx) => {
    // No other merge of these leads is decided while their suggestions change.
    await lockAll(tx, leadLocks(tx.tenantId, run.keepId, run.mergeId));
    await holdRun(tx, run);
    await tx.query(
      `update tenant.inbox_merge_suggestions
          set state = 'merged', merge_cursor = '{}', updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, run.suggestionId],
    );
    await repointSuggestions(tx, run);
    // What emails nobody proved said is no key of a verified person (`leadProof`).
    await tx.query(
      `delete from tenant.inbox_identity_keys k
        using tenant.inbox_identities i
        where k.tenant_id = $1::uuid and k.lead_id = $2::uuid and k.source = 'conversation'
          and i.tenant_id = k.tenant_id and i.id = k.identity_id
          and ${emailIdentitySql('i')} and not ${verifiedIdentitySql('i')}
          and exists (select 1 from tenant.inbox_identities p
                       where p.tenant_id = $1::uuid and p.lead_id = $2::uuid
                         and ${verifiedIdentitySql('p')})`,
      [tx.tenantId, run.keepId],
    );
    // What waited for this merge, or became mergeable by it.
    const next = await tx.query<{ id: string }>(
      `select m.id from tenant.inbox_merge_suggestions m
        where m.tenant_id = $1::uuid and (m.lead_id = $2::uuid or m.other_lead_id = $2::uuid)
          and ${autoMergeableSql('m')}
        order by m.created_at, m.id limit ${FOLLOWING_MERGES_MAX}`,
      [tx.tenantId, run.keepId],
    );
    for (const { id } of next) await enqueueJob(tx, INBOX_LEADS_MERGE_JOB, { suggestionId: id });
    // Everything both leads wrote is the kept one's now: it is assessed from all of it.
    await enqueueJob(tx, INBOX_LEADS_ASSESS_JOB, { leadId: run.keepId });
    return null;
  });
  return { state: 'merged' };
}

/**
 * Every other suggestion of the merged lead names the kept one from now on; one that would pair a
 * lead with itself, or repeat a pair and reason, is dismissed. A pair a member dismissed stays
 * dismissed by them under the kept lead: a repeated one gives their decision to the row it repeats.
 * An open one gets a new id with its new pair: what a member decides on the pair they saw in the list
 * (`strangersConfirmed`, a dismissal) must not reach a lead they did not see. Its queued job finds
 * nothing then; `finishMerge` queues the new one.
 */
async function repointSuggestions(tx: TenantWriteTx, run: MergeRun): Promise<void> {
  const others = await tx.query<{ id: string; other_id: string; state: string }>(
    `select id, state, case when lead_id = $2::uuid then other_lead_id else lead_id end as other_id
       from tenant.inbox_merge_suggestions
      where tenant_id = $1::uuid and (lead_id = $2::uuid or other_lead_id = $2::uuid)
        and id <> $3::uuid
      order by id for update`,
    [tx.tenantId, run.mergeId, run.suggestionId],
  );
  for (const { id, other_id: otherId, state } of others) {
    if (otherId !== run.keepId) {
      const moved = await tx.query(
        `update tenant.inbox_merge_suggestions m
            set id = case when m.state = 'open' then $6::uuid else m.id end,
                lead_id = least($3::uuid, $4::uuid), other_lead_id = greatest($3::uuid, $4::uuid),
                keep_lead_id = case when m.keep_lead_id = $5::uuid then $3::uuid
                                    else m.keep_lead_id end,
                updated_at = now()
          where m.tenant_id = $1::uuid and m.id = $2::uuid
            and not exists (
              select 1 from tenant.inbox_merge_suggestions repeated
               where repeated.tenant_id = $1::uuid and repeated.reason = m.reason
                 and repeated.lead_id = least($3::uuid, $4::uuid)
                 and repeated.other_lead_id = greatest($3::uuid, $4::uuid))
          returning m.id`,
        [tx.tenantId, id, run.keepId, otherId, run.mergeId, newId()],
      );
      if (moved.length > 0) continue;
      await tx.query(
        `update tenant.inbox_merge_suggestions kept
            set state = 'dismissed', decided_by = m.decided_by, decided_at = m.decided_at,
                updated_at = now()
           from tenant.inbox_merge_suggestions m
          where m.tenant_id = $1::uuid and m.id = $2::uuid
            and m.state = 'dismissed' and m.decided_by is not null
            and kept.tenant_id = $1::uuid and kept.reason = m.reason
            and kept.lead_id = least($3::uuid, $4::uuid)
            and kept.other_lead_id = greatest($3::uuid, $4::uuid)
            and (kept.state = 'open' or (kept.state = 'dismissed' and kept.decided_by is null))`,
        [tx.tenantId, id, run.keepId, otherId],
      );
    }
    if (state !== 'open') continue;
    await tx.query(
      `update tenant.inbox_merge_suggestions set state = 'dismissed', updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    );
  }
}
