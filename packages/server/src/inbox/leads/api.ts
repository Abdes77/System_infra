// The member's side of qualification and merging (TINB4S08; autobuild/SPEC.md QINB.69;
// docs/design/part-36.md 13 L5, L7): the last assessment of a lead, a new one on request, and the
// suggestions that two leads are one person, confirmed, dismissed or made by a member. The handlers
// are in `../../procedures/inbox.ts`; the merge itself is `merge.ts`, the assessment `job.ts`.
//
// Rights, decided with the caller's own store and policy before anything is written or queued:
// a lead the store does not return is `NotFoundError`, also another tenant's, and a suggestion is
// there only for who can read both its leads; whatever changes a lead (a merge, a dismissal, an
// assessment) also needs the update right on it, on both leads of a pair (`mayWrite` of
// `@erp/records`), else `ForbiddenError`. A merge asks more, for what it writes besides
// (`merge-rights.ts`). The rows of the inbox (`inbox_lead_assessments`,
// `inbox_merge_suggestions`) are answered only for leads the store returned in the same call, and
// of an assessment only its time, whether one is under way, and which of the facts the caller sees come
// from an email whose sender is not confirmed (nothing of that to whom the messages of the inbox do not
// tell who wrote them): its values come from the lead record as the caller sees it.
import { type Actor, commitChange, ForbiddenError, type TenantDb, ValidationError } from '@erp/db';
import { jobEvent } from '@erp/jobs';
import { NotFoundError, type RecordRow } from '@erp/records';
import { countDailyKey } from '../../ai-limit.ts';
import { type InboxCaller, mayUpdate } from '../ai/drafts.ts';
import type { InboxBindings } from '../binding.ts';
import {
  hidesText,
  LEADS_LIMIT_MAX,
  type Page,
  readable,
  type ScanPosition,
  scanReturned,
} from '../leads.ts';
import type { LeadKeyKind } from '../leads-resolve.ts';
import { inboxText } from '../text.ts';
import { type LeadAssessmentKey, readLeadBinding } from './binding.ts';
import { INBOX_LEADS_ASSESS_JOB, type MergeReason } from './match.ts';
import {
  betweenStrangers,
  dismissMerge,
  type MemberMerge,
  pairPeople,
  startMemberMerge,
} from './merge.ts';
import { assertMayMerge, fillableFields } from './merge-rights.ts';
import { type FactFields, factFields, unconfirmedFields } from './unconfirmed.ts';

/** How often members may ask for an assessment of one lead per UTC day. */
export const ASSESS_NOW_PER_DAY = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A refusal with the catalog's text of its code. */
const refuse = (path: string, code: string) =>
  new ValidationError([{ path, code, message: inboxText(`error.${code}`) }]);

// ---------- rights ----------

/** The lead `id` when the caller may read it; `NotFoundError` otherwise. */
async function readableLead(caller: InboxCaller, b: InboxBindings, id: string): Promise<RecordRow> {
  const row = await readable(caller.store, b.lead.typeId, id);
  if (!row) throw new NotFoundError();
  return row;
}

/**
 * The leads `ids` when the caller may read every one (`NotFoundError` otherwise, whichever it is)
 * and update every one (`ForbiddenError` otherwise).
 */
async function updatableLeads(
  caller: InboxCaller,
  b: InboxBindings,
  ids: readonly string[],
): Promise<RecordRow[]> {
  const rows: RecordRow[] = [];
  for (const id of ids) rows.push(await readableLead(caller, b, id));
  for (const row of rows) {
    if (!(await mayUpdate(caller, b.lead.typeId, row.id))) throw new ForbiddenError();
  }
  return rows;
}

/** The member who decides: an automatic merge is the only one that names nobody. */
function memberOf(actor: Actor): string {
  if (!actor.userId) throw new ForbiddenError();
  return actor.userId;
}

// ---------- the assessment ----------

export interface LeadAssessmentAnswer {
  leadId: string;
  /** By assessment key: what the lead record holds, without the fields hidden from the caller. */
  values: Partial<Record<LeadAssessmentKey, RecordRow['values'][string]>>;
  /**
   * The keys of `values` whose fact comes from an email whose sender is not confirmed. Null, "not
   * told", for a caller who may read no message or from whom their text is hidden (`hidesText`), as
   * `senderProven` of a message: an empty list would say that every fact is confirmed.
   */
  unconfirmed: LeadAssessmentKey[] | null;
  /** When the lead was last assessed; null when never, or when that field is hidden. */
  assessedAt: string | null;
  /** `pending` while a request is noted and not answered, or its record write is not confirmed. */
  state: 'idle' | 'pending';
}

/** The keys of `facts` whose value on `lead` is not confirmed (`unconfirmedFields`). */
async function unconfirmedKeys(
  { db, store }: InboxCaller,
  lead: RecordRow,
  facts: FactFields,
): Promise<LeadAssessmentKey[]> {
  const marked = await unconfirmedFields(db, store, lead, facts);
  return (Object.keys(facts) as (keyof FactFields)[]).filter((key) => marked.has(facts[key] ?? ''));
}

/**
 * `inbox.leads.assessment.get`: the assessment as it stands on the lead record, through the lead
 * binding (no values without a usable one).
 */
export async function leadAssessment(
  caller: InboxCaller,
  b: InboxBindings,
  leadId: string,
): Promise<LeadAssessmentAnswer> {
  const lead = await readableLead(caller, b, leadId);
  const { binding } = await readLeadBinding(caller.db);
  const values: LeadAssessmentAnswer['values'] = {};
  for (const [key, fieldId] of Object.entries(binding?.fields ?? {})) {
    const value = lead.values[fieldId];
    if (value !== undefined) values[key as LeadAssessmentKey] = value;
  }
  // Asked first and of every lead alike, and the marks are not read when it says so: neither the null
  // nor the time it takes tells that there is a mark.
  const unconfirmed = (await hidesText(caller.store, b))
    ? null
    : await unconfirmedKeys(caller, lead, binding ? factFields(binding) : {});
  // A run whose last attempt failed leaves its request open for the next event of the lead: nothing
  // is under way then. The claim of a run sets both times at once, the note of its failure only
  // `updated_at`.
  const [row] = await caller.db.read((tx) =>
    tx.query<{ assessed_at: Date | string | null; pending: boolean }>(
      `select assessed_at,
              (writing_seq is not null
               or requested_at is not null
                  and not coalesce(error_code is not null and requested_at <= last_run_at
                                   and updated_at > last_run_at, false)) as pending
         from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, lead.id],
    ),
  );
  // The row's time is exact, the record's up to an hour old. Who may not see the field gets neither.
  const shown = typeof values.assessedAt === 'string' ? values.assessedAt : null;
  const exact = row?.assessed_at ? new Date(row.assessed_at).toISOString() : null;
  return {
    leadId: lead.id,
    values,
    unconfirmed,
    assessedAt: shown === null ? null : (exact ?? shown),
    state: row?.pending === true ? 'pending' : 'idle',
  };
}

/**
 * `inbox.leads.assessNow`: queues `inbox.leads.assess` for the lead. Refused with
 * `inbox_leads_not_bound` while the job would write nowhere, and `inbox_assess_limit` past
 * `ASSESS_NOW_PER_DAY`; only a call that queues is counted.
 */
export async function assessNow(
  caller: InboxCaller,
  b: InboxBindings,
  leadId: string,
): Promise<{ queued: true }> {
  const [lead] = await updatableLeads(caller, b, [leadId]);
  const { id } = lead as RecordRow;
  await requireLeadBinding(caller.db);
  const { db, actor } = caller;
  if (!(await countDailyKey(`inbox-assess-now:${db.tenantId}:${id}`, ASSESS_NOW_PER_DAY))) {
    throw new ValidationError([
      {
        path: 'leadId',
        code: 'inbox_assess_limit',
        message: inboxText('error.inbox_assess_limit', { max: ASSESS_NOW_PER_DAY }),
      },
    ]);
  }
  await commitChange(db, {
    actor,
    action: 'inbox.leads.assessNow',
    object: { kind: 'lead', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [jobEvent(INBOX_LEADS_ASSESS_JOB, { leadId: id, byMember: true })],
  });
  return { queued: true };
}

async function requireLeadBinding(db: TenantDb) {
  const { binding } = await readLeadBinding(db);
  if (!binding) throw refuse('inbox', 'inbox_leads_not_bound');
  return binding;
}

// ---------- the suggestions ----------

export interface SuggestionItem {
  id: string;
  reason: MergeReason;
  keyKind: LeadKeyKind | null;
  state: 'open';
  createdAt: string;
  /** The two may be different people (`betweenStrangers` of `merge.ts`). */
  betweenStrangers: boolean;
  /** Who is on the two leads (`pairPeople` of `merge.ts`); a confirmation sends it back. */
  peopleKey: string;
  leads: [RecordRow, RecordRow];
}

interface OpenSuggestion extends ScanPosition, Record<string, unknown> {
  lead_id: string;
  other_lead_id: string;
  reason: MergeReason;
  key_kind: LeadKeyKind | null;
}

/** The next `count` open suggestions of the bound lead type after `after`, newest first. */
const openSuggestions = (
  db: TenantDb,
  typeId: string,
  after: ScanPosition | null,
  count: number,
): Promise<OpenSuggestion[]> =>
  db.read((tx) =>
    tx.query<OpenSuggestion>(
      `select id, lead_id, other_lead_id, reason, key_kind,
              to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
         from tenant.inbox_merge_suggestions
        where tenant_id = $1::uuid and type_id = $2::uuid and state = 'open'
          and ($3::timestamptz is null or (created_at, id) < ($3::timestamptz, $4::uuid))
        order by created_at desc, id desc
        limit $5`,
      [tx.tenantId, typeId, after?.at ?? null, after?.id ?? null, count],
    ),
  );

/**
 * `inbox.leads.suggestions.list`: the open suggestions whose two leads the caller's store returns,
 * newest first (`scanReturned`); the others are left out without a sign.
 */
export async function listSuggestions(
  caller: InboxCaller,
  b: InboxBindings,
  input: { cursor?: string | undefined; limit?: number | undefined },
): Promise<Page<SuggestionItem>> {
  const { db, store } = caller;
  const typeId = b.lead.typeId;
  const page = await scanReturned({
    list: 's',
    cursor: input.cursor,
    limit: Math.min(Math.max(1, input.limit ?? LEADS_LIMIT_MAX), LEADS_LIMIT_MAX),
    quiet: true,
    read: (after, count) => openSuggestions(db, typeId, after, count),
    returned: async (rows) => {
      // The people before the leads: who joins one in between is not in the key, so a confirmation
      // never counts for somebody who came after what the caller sees.
      const people = await db.read((tx) =>
        pairPeople(
          tx,
          rows.map((row) => [row.lead_id, row.other_lead_id] as const),
        ),
      );
      const keys = new Map(rows.map((row, i) => [row.id, people[i]?.key ?? '']));
      const found = await store.getMany(
        typeId,
        rows.flatMap((row) => [row.lead_id, row.other_lead_id]),
      );
      const leads = new Map(found.map((lead) => [lead.id, lead]));
      const items = new Map<string, Omit<SuggestionItem, 'betweenStrangers'>>();
      for (const row of rows) {
        const lead = leads.get(row.lead_id);
        const other = leads.get(row.other_lead_id);
        if (!lead || !other) continue;
        items.set(row.id, {
          id: row.id,
          reason: row.reason,
          keyKind: row.key_kind,
          state: 'open',
          createdAt: new Date(row.at).toISOString(),
          peopleKey: keys.get(row.id) ?? '',
          leads: [lead, other],
        });
      }
      return items;
    },
  });
  const strangers = await db.read((tx) =>
    betweenStrangers(
      tx,
      page.items.map((item) => item.id),
    ),
  );
  return {
    items: page.items.map((item) => ({ ...item, betweenStrangers: strangers.has(item.id) })),
    nextCursor: page.nextCursor,
  };
}

/** The two leads of the suggestion `id`, which the caller may read and update. */
async function updatablePair(
  caller: InboxCaller,
  b: InboxBindings,
  id: string,
): Promise<[RecordRow, RecordRow]> {
  const [row] = UUID.test(id)
    ? await caller.db.read((tx) =>
        tx.query<{ lead_id: string; other_lead_id: string }>(
          `select lead_id, other_lead_id from tenant.inbox_merge_suggestions
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id],
        ),
      )
    : [];
  if (!row) throw new NotFoundError();
  return (await updatableLeads(caller, b, [row.lead_id, row.other_lead_id])) as [
    RecordRow,
    RecordRow,
  ];
}

/** What a member says of a pair: that the two are one person, and whom they saw on the two leads. */
interface Confirmation {
  strangersConfirmed?: boolean | undefined;
  peopleKey?: string | undefined;
}

/**
 * `inbox.leads.suggestions.accept`: merges the pair of the suggestion, keeping `keepId`. A dismissed
 * one can be accepted too: the last decision of a member counts.
 */
export async function acceptSuggestion(
  caller: InboxCaller,
  b: InboxBindings,
  input: { id: string; keepId: string } & Confirmation,
): Promise<{ id: string; state: 'merging' }> {
  const pair = await updatablePair(caller, b, input.id);
  const keep = pair.find((lead) => lead.id === input.keepId);
  const merge = pair.find((lead) => lead.id !== input.keepId);
  if (!keep || !merge) throw refuse('keepId', 'inbox_leads_keep');
  const id = await decideMerge(caller, b, keep, merge, {
    suggestionId: input.id,
    strangersConfirmed: input.strangersConfirmed === true,
    peopleKey: input.peopleKey ?? null,
    paths: { suggestionId: 'id', mergeId: 'id' },
  });
  return { id, state: 'merging' };
}

/** `inbox.leads.merge`: merges `mergeId` into `keepId`, with or without a suggestion of the pair. */
export async function mergeByMember(
  caller: InboxCaller,
  b: InboxBindings,
  input: { keepId: string; mergeId: string } & Confirmation,
): Promise<{ suggestionId: string; state: 'merging' }> {
  const [keep, merge] = (await updatableLeads(caller, b, [input.keepId, input.mergeId])) as [
    RecordRow,
    RecordRow,
  ];
  const suggestionId = await decideMerge(caller, b, keep, merge, {
    strangersConfirmed: input.strangersConfirmed === true,
    peopleKey: input.peopleKey ?? null,
    paths: {},
  });
  return { suggestionId, state: 'merging' };
}

/**
 * `startMemberMerge` with the caller as the member who decided; the suggestion's id. Without a usable lead
 * binding the merge could not mark the merged lead, so it is not started. `keep` and `merge` are
 * leads the caller may update (`updatableLeads`), and they must have the rights to what the merge writes
 * besides (`assertMayMerge`): a refusal after that may carry the pair's current `peopleKey`.
 */
async function decideMerge(
  caller: InboxCaller,
  b: InboxBindings,
  keep: RecordRow,
  merge: RecordRow,
  decision: Pick<MemberMerge, 'suggestionId' | 'strangersConfirmed' | 'peopleKey'> & {
    paths: Readonly<Record<string, string>>;
  },
): Promise<string> {
  const { db, actor } = caller;
  const { paths, ...options } = decision;
  const binding = await requireLeadBinding(db);
  // First of all: what is refused below tells of the leads and of who is on them.
  await assertMayMerge(caller, b, binding, keep, merge);
  // `startMemberMerge` knows a merged lead by its suggestion; a restore can leave only the record.
  for (const [path, lead] of [
    ['keepId', keep],
    ['mergeId', merge],
  ] as const) {
    if (lead.values[binding.statusFieldId] === binding.values.merged) {
      throw refuse(paths[path] ?? path, 'inbox_leads_merged');
    }
  }
  const input = {
    ...options,
    keepId: keep.id,
    mergeId: merge.id,
    decidedBy: memberOf(actor),
    fillable: fillableFields(caller.policy, b, binding),
  };
  const { suggestionId } = await explained(paths, () =>
    commitChange(db, {
      actor,
      action: 'inbox.leads.merge.start',
      object: { kind: 'lead', id: keep.id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => startMemberMerge(tx, input),
      audit: (done) => ({
        suggestionId: done.suggestionId,
        keepId: keep.id,
        mergeId: merge.id,
        automatic: false,
        started: done.started,
        strangersConfirmed: options.strangersConfirmed === true,
      }),
      events: (done) => [
        { topic: 'inbox.leads.merge.started', payload: { suggestionId: done.suggestionId } },
      ],
    }),
  );
  return suggestionId;
}

/**
 * `inbox.leads.suggestions.dismiss`: the two are not one person, or not to be merged. Nothing merges
 * the pair any more without a member (`dismissMerge`).
 */
export async function dismissSuggestion(
  caller: InboxCaller,
  b: InboxBindings,
  id: string,
): Promise<{ id: string; state: 'dismissed' }> {
  const [lead, other] = await updatablePair(caller, b, id);
  const { db, actor } = caller;
  const decidedBy = memberOf(actor);
  await explained({ suggestionId: 'id' }, () =>
    commitChange(db, {
      actor,
      action: 'inbox.leads.suggestions.dismiss',
      object: { kind: 'inbox_merge_suggestion', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const leadIds = [lead.id, other.id] as const;
        // A merge that ended meanwhile gave the suggestion another lead, whose rights nobody checked.
        if (!(await dismissMerge(tx, { suggestionId: id, leadIds, decidedBy }))) {
          throw new NotFoundError();
        }
      },
      audit: () => ({ leadId: lead.id, otherLeadId: other.id }),
      events: () => [{ topic: 'inbox.leads.suggestion.dismissed', payload: { suggestionId: id } }],
    }),
  );
  return { id, state: 'dismissed' };
}

/** Runs a change of `merge.ts`: its refusals name the input's own `paths` and carry their text. */
async function explained<T>(
  paths: Readonly<Record<string, string>>,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    throw new ValidationError(
      error.issues.map((issue) => ({
        ...issue,
        path: paths[issue.path] ?? issue.path,
        message: inboxText(`error.${issue.code}`),
      })),
    );
  }
}
