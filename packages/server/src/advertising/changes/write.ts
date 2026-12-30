// The one entrance of the journal of advertising (Q41.1150, step TADSS15b): only `writeChanges` inserts a
// row into `tenant.ads_changes`. It takes the tenant's lock first and believes nothing it is given: the
// shape of each change, its key, that its account, object, plan and undone change are this tenant's and
// belong together. One bad change refuses the whole list, by its index, before anything is written.
//
// A change is written once. What makes a second one is another key, and for the runner's daily work
// `runnerBasis` says when there may be one (contract of the track, section 12).
import {
  type Change,
  type ChangeAction,
  type ChangeBasis,
  changeKey,
  objectMarker,
  type PlanAd,
  type PlanCampaign,
  type PlanLeadForm,
} from '@erp/ads';
import { ADS_PLATFORM_KEYS, type Json, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import { z } from 'zod';
import { type AdsAccountRow, accountsIn } from '../accounts/rows.ts';
import { addDays } from '../core/clock.ts';
import { lockSettings } from '../core/settings.ts';
import { type ChangeRow, type ChangeState, type Decider, moveChange, setBack } from './journal.ts';

// ---------- the shape ----------
// The kernel's types are the source: `satisfies` fails when they change. Of what a plan holds the types
// alone: its rules were asked when the plan was saved.

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const PART = '[a-z][a-z0-9_]{0,39}';
const path = (parts: number) => z.string().regex(new RegExp(`^${PART}(/${PART}){${parts - 1}}$`));
const part = path(1);
const marker = z.string().regex(/^[a-z2-7]{12}$/);
const day = z.iso.date();
const amount = z.int().min(0).max(100_000_000_000);
const text = z.string().max(8_192);
const texts = z.array(text).max(200);
const code = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const platform = z.enum(ADS_PLATFORM_KEYS);

/** A day, or a day with the number of a second and later change: `2027-02-10`, `2027-02-10:2` to `:99`. */
const numberedDay = z.string().refine((value) => {
  const [plain, ...rest] = value.split(':');
  const isNumber = rest.length === 0 || (rest.length === 1 && /^([2-9]|[1-9]\d)$/.test(`${rest}`));
  return isNumber && day.safeParse(plain).success;
});

const keywords = z
  .array(z.strictObject({ text, match: z.enum(['exact', 'phrase', 'broad']) }))
  .min(1)
  .max(200);
const bid = z.strictObject({
  strategy: z.enum(['max_clicks', 'max_conversions', 'target_cost']),
  targetMinor: amount.nullable(),
  maxClickMinor: amount.nullable(),
});
const places = z
  .array(
    z.strictObject({
      country: z.string().regex(/^[A-Z]{2}$/),
      region: text.nullable(),
      city: text.nullable(),
      postalCode: text.nullable(),
      radiusKm: z.number().nullable(),
      latitude: z.number().nullable(),
      longitude: z.number().nullable(),
    }),
  )
  .max(100);
const campaign = z.strictObject({
  key: part,
  accountId: uuid,
  platform,
  kind: z.enum(['search', 'performance_max', 'demand_gen', 'feed', 'product']),
  name: text,
  dailyMinor: amount,
  startDay: day,
  endDay: day.nullable(),
  bid,
  targeting: z.strictObject({
    places,
    excludedPlaces: places,
    languages: texts,
    ageMin: z.int().nullable(),
    ageMax: z.int().nullable(),
    gender: z.enum(['all', 'female', 'male']),
    targets: z
      .array(
        z.strictObject({
          facet: z.enum(['interest', 'industry', 'job_function', 'seniority', 'firm_size']),
          words: text,
        }),
      )
      .max(50),
  }),
  categories: z.array(z.enum(['housing', 'employment', 'credit', 'political'])).max(4),
  localServices: z.boolean(),
  negativeKeywords: texts,
}) satisfies z.ZodType<Omit<PlanCampaign, 'adGroups'>>;
const media = z
  .array(z.strictObject({ fileId: text, ratio: z.enum(['1:1', '1.91:1', '4:5', '9:16', '16:9']) }))
  .max(200);
const ad = z.strictObject({
  key: part,
  finalUrl: text,
  businessName: text,
  headlines: texts,
  longHeadlines: texts,
  descriptions: texts,
  primaryTexts: texts,
  paths: texts,
  callToAction: z.enum([
    'learn_more',
    'contact_us',
    'get_quote',
    'book_now',
    'call_now',
    'shop_now',
    'sign_up',
  ]),
  images: media,
  logos: media,
  videos: media,
  leadFormKey: part.nullable(),
  phone: text.nullable(),
  productIds: texts,
}) satisfies z.ZodType<PlanAd>;
const form = z.strictObject({
  key: part,
  accountId: uuid,
  name: text,
  headline: text,
  description: text,
  privacyUrl: text,
  thankYouUrl: text,
  fields: z
    .array(z.enum(['full_name', 'email', 'phone', 'postal_code', 'city', 'message']))
    .max(20),
}) satisfies z.ZodType<PlanLeadForm>;

const kind = <K extends ChangeAction['kind']>(name: K) => z.literal(name);
const actionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: kind('create_campaign'),
    planKey: path(1),
    marker,
    endDay: day,
    campaign,
  }),
  z.strictObject({
    kind: kind('create_ad_group'),
    planKey: path(2),
    marker,
    parentKey: path(1),
    endDay: day,
    group: z.strictObject({ key: part, name: text }),
  }),
  z.strictObject({
    kind: kind('create_ad'),
    planKey: path(3),
    marker,
    parentKey: path(2),
    ad,
  }),
  z.strictObject({ kind: kind('create_lead_form'), planKey: path(1), marker, form }),
  z.strictObject({ kind: kind('create_keywords'), parentKey: path(2), keywords }),
  z.strictObject({
    kind: kind('add_negative_keywords'),
    objectId: uuid,
    texts: texts.min(1),
  }),
  z.strictObject({
    kind: kind('set_status'),
    objectId: uuid.nullable(),
    planKey: z.union([path(1), path(2), path(3)]).nullable(),
    status: z.enum(['active', 'paused', 'removed']),
  }),
  z.strictObject({
    kind: kind('set_budget'),
    objectId: uuid,
    fromMinor: amount,
    toMinor: amount,
  }),
  z.strictObject({
    kind: kind('set_end_day'),
    objectId: uuid,
    fromDay: day.nullable(),
    toDay: day,
  }),
  z.strictObject({ kind: kind('set_bid'), objectId: uuid, bid }),
  z.strictObject({ kind: kind('set_account_cap'), moreMinor: amount }),
]) satisfies z.ZodType<ChangeAction>;

const basisSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('plan'), planId: uuid, version: z.int().min(1) }),
  z.strictObject({
    kind: z.literal('policy'),
    policyKey: z.string().min(1).max(200),
    policyVersion: z.int().min(0),
    day: numberedDay,
  }),
  z.strictObject({ kind: z.literal('staff'), requestId: z.string().min(1).max(200) }),
  z.strictObject({ kind: z.literal('undo'), changeId: uuid }),
  z.strictObject({
    kind: z.literal('test'),
    testId: z
      .string()
      .max(41)
      .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(:[1-9]\d{0,3})?$/),
  }),
  z.strictObject({ kind: z.literal('runner'), day: numberedDay }),
  z.strictObject({
    kind: z.literal('safety'),
    cause: z.enum(['stopped', 'limit', 'total', 'funds', 'blind', 'changed_outside']),
    at: z.iso.datetime(),
  }),
]) satisfies z.ZodType<ChangeBasis>;

/** The longest `reason.figures.cause`. */
const CAUSE_LENGTH = 200;
const reasonSchema = z.strictObject({
  code,
  figures: z
    .record(z.string().min(1).max(60), z.union([z.string().max(500), z.number()]))
    .refine(({ cause }) => cause === undefined || isCause(cause)),
});
const isCause = (cause: unknown): cause is string =>
  typeof cause === 'string' && cause.length >= 1 && cause.length <= CAUSE_LENGTH;

const changeSchema = z.strictObject({
  key: z.string().regex(/^[0-9a-f]{64}$/),
  accountId: uuid,
  platform,
  action: actionSchema,
  basis: basisSchema,
  reason: reasonSchema,
}) satisfies z.ZodType<Change>;

/** What the table takes of one JSON column. */
const MAX_BYTES = 65_536;
const fits = (value: unknown) => Buffer.byteLength(JSON.stringify(value)) <= MAX_BYTES * 0.75;

/** A refusal of the change at `index`, counted from 0. */
export const refuseChange = (index: number, code: string, member = ''): ValidationError =>
  new ValidationError([{ path: `changes.${index}${member && `.${member}`}`, code }]);

/** The changes in the kernel's form and nothing else, or a refusal that names the first that is not. */
export function parseChanges(changes: readonly unknown[]): Change[] {
  if (!Array.isArray(changes)) throw new ValidationError([{ path: 'changes', code: 'invalid' }]);
  return changes.map((change, index) => {
    const parsed = changeSchema.safeParse(change);
    if (!parsed.success) {
      throw refuseChange(index, 'invalid', parsed.error.issues[0]?.path.map(String).join('.'));
    }
    const { action, reason } = parsed.data;
    if (!fits(action) || !fits(reason)) throw refuseChange(index, 'too_large');
    return parsed.data;
  });
}

// ---------- what an action is ----------

const isCreate = ({ kind }: ChangeAction) => kind.startsWith('create_');
/** A pause or a removal: the only thing that is never held back. */
export const onlyCloses = (action: ChangeAction): boolean =>
  action.kind === 'set_status' && action.status !== 'active';

const lastPart = (planKey: string) => planKey.slice(planKey.lastIndexOf('/') + 1);
const CREATED_AT_DEPTH = ['create_campaign', 'create_ad_group', 'create_ad'] as const;

/** The creates that must be applied before this action, each `<kind> <planKey>`, of the same account and plan. */
function parentsOf(action: ChangeAction): string[] {
  switch (action.kind) {
    case 'create_ad_group':
      return [`create_campaign ${action.parentKey}`];
    case 'create_keywords':
      return [`create_ad_group ${action.parentKey}`];
    case 'create_ad': {
      const { leadFormKey } = action.ad;
      const form = leadFormKey === null ? [] : [`create_lead_form ${leadFormKey}`];
      return [`create_ad_group ${action.parentKey}`, ...form];
    }
    case 'set_status': {
      if (action.objectId !== null || action.planKey === null) return [];
      const depth = action.planKey.split('/').length;
      return [`${CREATED_AT_DEPTH[depth - 1]} ${action.planKey}`];
    }
    default:
      return [];
  }
}

/** What of an action contradicts itself or its account; null: nothing. */
function contradiction({ accountId, platform, action, basis }: Change): string | null {
  switch (action.kind) {
    case 'create_campaign': {
      const { campaign } = action;
      if (campaign.accountId !== accountId || campaign.platform !== platform) return 'account';
      return campaign.key === action.planKey ? null : 'plan_key';
    }
    case 'create_lead_form':
      if (action.form.accountId !== accountId) return 'account';
      return action.form.key === action.planKey ? null : 'plan_key';
    case 'create_ad_group':
    case 'create_ad': {
      const { key } = action.kind === 'create_ad' ? action.ad : action.group;
      const isUnder = action.planKey === `${action.parentKey}/${key}`;
      return isUnder && lastPart(action.planKey) === key ? null : 'plan_key';
    }
    case 'set_status':
      if ((action.objectId === null) === (action.planKey === null)) return 'object';
      break;
  }
  if (basis.kind === 'safety' && !onlyCloses(action)) return 'not_lowering';
  return null;
}

// ---------- the ids ----------

interface Known {
  accounts: ReadonlyMap<string, AdsAccountRow>;
  objects: ReadonlyMap<string, { accountId: string; kind: string; planId: string | null }>;
  /** The highest version saved, by plan. */
  plans: ReadonlyMap<string, number>;
  /** The account of each change an `undo` names. */
  undone: ReadonlyMap<string, string>;
}

const idsOf = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((id) => id != null))];
const objectIdOf = (action: ChangeAction): string | null =>
  'objectId' in action ? action.objectId : null;

/** Everything the changes name, read once for all of them and among this tenant's rows alone. */
async function readKnown(
  tx: TenantWriteTx,
  changes: readonly Change[],
  planId: string | null,
): Promise<Known> {
  const objects = await tx.query<{
    id: string;
    accountId: string;
    kind: string;
    planId: string | null;
  }>(
    `select id, account_id as "accountId", kind, plan_id as "planId" from tenant.ads_objects
      where tenant_id = $1::uuid and id = any($2::uuid[]) and kind <> 'conversion'`,
    [tx.tenantId, idsOf(changes.map(({ action }) => objectIdOf(action)))],
  );
  const planIds = changes.map(({ basis }) => (basis.kind === 'plan' ? basis.planId : null));
  const plans = await tx.query<{ id: string; version: number }>(
    `select id, current_version as version from tenant.ads_plans
      where tenant_id = $1::uuid and id = any($2::uuid[])`,
    [tx.tenantId, idsOf([planId, ...planIds])],
  );
  const undone = await tx.query<{ id: string; accountId: string }>(
    `select id, account_id as "accountId" from tenant.ads_changes
      where tenant_id = $1::uuid and id = any($2::uuid[])`,
    [
      tx.tenantId,
      idsOf(changes.map(({ basis }) => (basis.kind === 'undo' ? basis.changeId : null))),
    ],
  );
  return {
    accounts: new Map((await accountsIn(tx)).map((account) => [account.id, account])),
    objects: new Map(objects.map((object) => [object.id, object])),
    plans: new Map(plans.map(({ id, version }) => [id, version])),
    undone: new Map(undone.map(({ id, accountId }) => [id, accountId])),
  };
}

/** The kinds of the runner's work that can truly happen twice on a day, and how many of one a day. */
const RUNNER_KINDS: Readonly<Record<string, { most: number; needsCause: boolean }>> = {
  set_account_cap: { most: 99, needsCause: true },
  'set_status active': { most: 99, needsCause: true },
  'set_status paused': { most: 99, needsCause: false },
  'set_status removed': { most: 4, needsCause: true },
  set_end_day: { most: 4, needsCause: true },
  set_budget: { most: 4, needsCause: true },
};
const runnerKind = (action: ChangeAction) =>
  RUNNER_KINDS[action.kind === 'set_status' ? `set_status ${action.status}` : action.kind];

/** Refuses a change that names what is not this tenant's or does not belong together; answers its plan. */
function checkChange(
  change: Change,
  known: Known,
  planId: string | null,
  refuse: (code: string, member?: string) => ValidationError,
): string | null {
  const { accountId, action, basis } = change;
  const account = known.accounts.get(accountId);
  if (account === undefined) throw refuse('not_found', 'accountId');
  if (account.platform !== change.platform) throw refuse('platform', 'platform');
  if (account.status === 'closed' && !onlyCloses(action)) throw refuse('account_closed');

  const objectId = objectIdOf(action);
  const object = objectId === null ? undefined : known.objects.get(objectId);
  if (objectId !== null && object?.accountId !== accountId) {
    throw refuse('not_found', 'action.objectId');
  }
  if (object && action.kind !== 'set_status' && object.kind !== 'campaign') {
    throw refuse('not_found', 'action.objectId');
  }
  if (basis.kind === 'plan') {
    const newest = known.plans.get(basis.planId);
    if (newest === undefined || basis.version > newest) throw refuse('not_found', 'basis.planId');
    if (planId !== null && planId !== basis.planId) throw refuse('plan', 'basis.planId');
  }
  if (basis.kind === 'undo' && known.undone.get(basis.changeId) !== accountId) {
    throw refuse('not_found', 'basis.changeId');
  }
  const wrong = contradiction(change);
  if (wrong !== null) throw refuse(wrong, 'action');

  const plan = planId ?? (basis.kind === 'plan' ? basis.planId : (object?.planId ?? null));
  // `c1` is a name inside one plan: without the plan nobody knows under which campaign it would come.
  if (plan === null && (isCreate(action) || parentsOf(action).length > 0)) throw refuse('plan');
  if (
    'marker' in action &&
    action.kind !== 'create_ad' &&
    action.marker !== objectMarker(accountId, plan as string, action.planKey, null)
  ) {
    throw refuse('marker', 'action.marker');
  }
  if (basis.kind === 'runner') {
    const runs = runnerKind(action);
    if (runs === undefined) throw refuse('basis', 'basis');
    if (runs.needsCause && !isCause(change.reason.figures.cause)) throw refuse('cause', 'reason');
  }
  // Last: a key is only wrong when all it is made of is right.
  if (change.key !== changeKey(accountId, basis, action)) throw refuse('key', 'key');
  return plan;
}

// ---------- the writing ----------

export interface WriteInput {
  changes: readonly Change[];
  /** `ready`: to be claimed, or `waiting` while its parent is not applied. `proposed`: a person decides. */
  state: 'ready' | 'proposed';
  /** Left out: of each change the kind of its basis. */
  by?: Decider;
  now: string;
  /** The plan the changes belong to; needed for a create, or a start by `planKey`, that no plan is the basis of. */
  planId?: string | null;
}

export interface WrittenChange {
  id: string;
  key: string;
  state: ChangeState;
  /**
   * `set_back`: it had ended and starts anew. `renewed`: it had not left and now holds what the newer
   * version of the plan wants. `there`: it is in the journal already and nothing was written.
   */
  outcome: 'written' | 'set_back' | 'renewed' | 'there';
}

type Standing = Pick<ChangeRow, 'id' | 'state' | 'basis'> & { key: string };
const ENDED: readonly ChangeState[] = ['failed', 'refused', 'cancelled'];
const NOT_SENT: readonly ChangeState[] = ['proposed', 'waiting', 'ready'];

/** Whether the change is of a newer version of the plan than the row with its key: a create alone. */
function isNewer({ basis }: Change, row: Standing): boolean {
  const old = row.basis as ChangeBasis;
  return basis.kind === 'plan' && old.kind === 'plan' && basis.version > old.version;
}

/**
 * Whether a row that has ended starts anew. The runner's never does: a second try of its has another
 * key (`runnerBasis`), so that a job that asks again and again does not send what was refused.
 */
function mayStartAnew(change: Change, row: Standing, by: Decider): boolean {
  if (by === 'staff') return true;
  if (by === 'plan') return isNewer(change, row);
  return by === 'safety' && change.basis.kind === 'safety';
}

/**
 * Gives a row that has the key of a create of an older version what the newest version wants made: the
 * key leaves the content out, and the old content would else be created and paid for. An approval was one of the old
 * content. What finished steps have begun stays as it is.
 */
async function renew(tx: TenantWriteTx, id: string, change: Change): Promise<boolean> {
  const rows = await tx.query(
    `update tenant.ads_changes
        set action = case when steps = '[]' then $3::jsonb else action end,
            basis = $4::jsonb, reason = $5::jsonb, approved_by = null, approved_at = null,
            updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid and not partial
        and state in ('proposed', 'waiting', 'ready')
      returning 1`,
    [
      tx.tenantId,
      id,
      JSON.stringify(change.action),
      JSON.stringify(change.basis),
      JSON.stringify(change.reason),
    ],
  );
  return rows.length === 1;
}

/**
 * Writes changes into the journal, each once, and answers in the order given what became of each. Takes
 * the tenant's lock; the caller holds nothing that comes after it, and its `commitChange` writes the audit
 * row (`changesAudit`) and an event. A row that ended is set back by staff, by a newer version of the plan
 * and, a safety change, by `safety`. In the same commit it queues the job that takes what was written.
 *
 * `raising` of a new row means "not judged yet" (contract, section 13): only the claim says it.
 */
export async function writeChanges(tx: TenantWriteTx, input: WriteInput): Promise<WrittenChange[]> {
  const { state, now, planId = null } = input;
  const changes = parseChanges(input.changes);
  if (changes.length === 0) return [];
  await lockSettings(tx);
  const known = await readKnown(tx, changes, planId);
  if (planId !== null && !known.plans.has(planId)) {
    throw new ValidationError([{ path: 'planId', code: 'not_found' }]);
  }
  const plans = changes.map((change, index) =>
    checkChange(change, known, planId, (code, member) => refuseChange(index, code, member)),
  );

  const standing = await readStanding(tx, changes);
  const applied = await readApplied(tx, changes);
  const waits = (index: number) => {
    const { accountId, action } = changes[index] as Change;
    return parentsOf(action).some(
      (parent) => !applied.has(`${accountId} ${plans[index]} ${parent}`),
    );
  };

  const out: WrittenChange[] = [];
  const rows: Record<string, Json>[] = [];
  const jobs = new Set<string>();
  const queue = (to: ChangeState, { basis }: Change) => {
    if (to === 'proposed') return;
    jobs.add(basis.kind === 'safety' ? 'advertising.pause' : 'advertising.apply');
  };
  for (const [index, change] of changes.entries()) {
    const { key, action, basis } = change;
    const by = input.by ?? basis.kind;
    const made = 'marker' in action ? standing.byMarker.get(markerOf(change)) : undefined;
    const row = standing.byKey.get(key);
    const other = made !== undefined && made.key !== key ? made : undefined;
    if (other !== undefined) {
      // The same object asked for by another cause: it would be made twice.
      out.push({ id: other.id, key: other.key, state: other.state, outcome: 'there' });
      continue;
    }
    const isWaiting = state === 'ready' && waits(index);
    const to: ChangeState = isWaiting ? 'waiting' : state;
    if (row === undefined) {
      const id = newId();
      rows.push({
        id,
        account_id: change.accountId,
        plan_id: plans[index] ?? null,
        change_key: key,
        action: action as unknown as Json,
        basis: basis as unknown as Json,
        reason: change.reason as unknown as Json,
        raising: !onlyCloses(action),
        state: to,
        wait_reason: isWaiting ? 'parent' : null,
        // Due at once: the run that applies the parent takes it next.
        next_at: isWaiting ? now : null,
        undo_of: basis.kind === 'undo' ? basis.changeId : null,
      });
      const written = { id, key, state: to, basis: basis as unknown as Json };
      standing.byKey.set(key, written);
      if ('marker' in action) standing.byMarker.set(markerOf(change), written);
      out.push({ id, key, state: to, outcome: 'written' });
      queue(to, change);
      continue;
    }
    const { id } = row;
    if (ENDED.includes(row.state) && mayStartAnew(change, row, by)) {
      const at = { id, by, now };
      await setBack(tx, { id, by: by as 'plan' | 'staff' | 'safety', now });
      if (isNewer(change, row)) await renew(tx, id, change);
      if (to === 'proposed') await moveChange(tx, { ...at, from: 'ready', to, set: {} });
      if (to === 'waiting') {
        const set = { wait_reason: 'parent', next_at: now } as const;
        await moveChange(tx, { ...at, from: 'ready', to, set });
      }
      Object.assign(row, { state: to, basis });
      out.push({ id, key, state: to, outcome: 'set_back' });
      queue(to, change);
      continue;
    }
    const isRenewed =
      NOT_SENT.includes(row.state) && isNewer(change, row) && (await renew(tx, id, change));
    if (isRenewed) Object.assign(row, { basis });
    out.push({ id, key, state: row.state, outcome: isRenewed ? 'renewed' : 'there' });
  }

  if (rows.length > 0) {
    await tx.query(
      `insert into tenant.ads_changes
         (tenant_id, id, account_id, plan_id, change_key, action, basis, reason, raising, state,
          wait_reason, next_at, undo_of)
       select $1::uuid, r.* from jsonb_to_recordset($2::jsonb) as r(
         id uuid, account_id uuid, plan_id uuid, change_key text, action jsonb, basis jsonb,
         reason jsonb, raising boolean, state text, wait_reason text, next_at timestamptz,
         undo_of uuid)`,
      [tx.tenantId, JSON.stringify(rows)],
    );
  }
  // Plain names: the jobs come later (TADSS16, TADSS19c), and until then nobody takes the event.
  for (const job of jobs) await enqueueJob(tx, job, {});
  return out;
}

const markerOf = ({ accountId, action }: Change) =>
  `${accountId} ${'marker' in action ? action.marker : ''}`;

/** The rows that have one of the keys, and those not ended that make an object with one of the markers. */
async function readStanding(tx: TenantWriteTx, changes: readonly Change[]) {
  type Row = Standing & { accountId: string; marker: string | null };
  const markers = changes.flatMap(({ action }) => ('marker' in action ? [action.marker] : []));
  const rows = await tx.query<Row>(
    `select id, change_key as key, state, basis, account_id as "accountId",
            action->>'marker' as marker
       from tenant.ads_changes
      where tenant_id = $1::uuid
        and (change_key = any($2::text[]) or action->>'marker' = any($3::text[]))`,
    [tx.tenantId, changes.map(({ key }) => key), markers],
  );
  const live = rows.filter(({ marker, state }) => marker !== null && !ENDED.includes(state));
  return {
    byKey: new Map<string, Standing>(rows.map((row) => [row.key, row])),
    byMarker: new Map<string, Standing>(
      live.map((row) => [`${row.accountId} ${row.marker}`, row] as const),
    ),
  };
}

/** The applied creates of the accounts and plans the changes are under: `<account> <plan> <kind> <planKey>`. */
async function readApplied(tx: TenantWriteTx, changes: readonly Change[]): Promise<Set<string>> {
  const under = changes.filter(({ action }) => parentsOf(action).length > 0);
  if (under.length === 0) return new Set();
  const rows = await tx.query<{ name: string }>(
    `select account_id || ' ' || plan_id || ' ' || (action->>'kind') || ' ' || (action->>'planKey')
              as name
       from tenant.ads_changes
      where tenant_id = $1::uuid and state = 'applied' and plan_id is not null
        and account_id = any($2::uuid[]) and action->>'planKey' = any($3::text[])`,
    [
      tx.tenantId,
      idsOf(under.map(({ accountId }) => accountId)),
      idsOf(under.flatMap(({ action }) => parentsOf(action).map((name) => name.split(' ')[1]))),
    ],
  );
  return new Set(rows.map(({ name }) => name));
}

/** The audit detail of what was written: ids and codes, for the `commitChange` around it. */
export const changesAudit = (
  changes: readonly Change[],
  written: readonly WrittenChange[],
): Record<string, Json> => ({
  changes: written.flatMap(({ id, state, outcome }, index) => {
    const { accountId, action, basis, reason } = changes[index] as Change;
    if (outcome === 'there') return [];
    return [
      { id, accountId, kind: action.kind, basis: basis.kind, reason: reason.code, to: state },
    ];
  }),
});

// ---------- the runner's key ----------

type RunnerBasis = Extract<ChangeBasis, { kind: 'runner' }>;
type RunnerRow = Pick<ChangeRow, 'state' | 'sent_at'> & {
  action: ChangeAction;
  day: string;
  cause: string | null;
};
/** A cap the platform refused may be written once more after this time. */
const CAP_AGAIN_MS = 60 * 60_000;
const numberOf = (numbered: string) => Number(numbered.split(':')[1] ?? 1);

/**
 * The basis of a change of the runner on this day of the account (contract, section 12): the one of the
 * row that stands for the same wish, so the same key and nothing new, or the next number of the day. Null:
 * the day has no number left, and the caller pauses. `cause` says what makes the wish another one; it
 * goes into `reason.figures.cause`. A pause has none: it is wanted while the object may be active and no
 * pause of it is open. The caller holds the tenant's lock.
 */
export async function runnerBasis(
  tx: TenantWriteTx,
  input: {
    accountId: string;
    action: ChangeAction;
    /** The account's local day, without a number. */
    day: string;
    cause: string | null;
    now: string;
  },
): Promise<RunnerBasis | null> {
  const { accountId, action, cause, now } = input;
  const plain = addDays(input.day, 0);
  const runs = runnerKind(action);
  if (runs === undefined) throw new TypeError(`runnerBasis: the runner makes no ${action.kind}`);
  if (runs.needsCause ? !isCause(cause) : cause !== null) {
    throw new TypeError(`runnerBasis: not a cause of ${action.kind}`);
  }
  const objectId = objectIdOf(action);
  const rows = await tx.query<RunnerRow>(
    `select state, sent_at, action, basis->>'day' as day, reason->'figures'->>'cause' as cause
       from tenant.ads_changes
      where tenant_id = $1::uuid and account_id = $2::uuid and basis->>'kind' = 'runner'
        and split_part(basis->>'day', ':', 1) = $3 and action->>'kind' = $4
        and action->>'objectId' is not distinct from $5::text`,
    [tx.tenantId, accountId, plain, action.kind, objectId],
  );
  rows.sort((a, b) => numberOf(b.day) - numberOf(a.day));
  const basisOf = (text: string): RunnerBasis => ({ kind: 'runner', day: text });
  const keyOf = (one: ChangeAction) => changeKey(accountId, basisOf(plain), one);
  const isSame = (row: RunnerRow) => keyOf(row.action) === keyOf(action);

  const [highest] = rows;
  if (action.kind === 'set_status' && action.status === 'paused') {
    const pauses = rows.filter(isSame);
    const open = pauses.find(({ state }) => !ENDED.includes(state) && state !== 'applied');
    if (open !== undefined) return basisOf(open.day);
    const [last] = pauses;
    if (last !== undefined && !(await mayBeActive(tx, objectId as string)))
      return basisOf(last.day);
  } else if (highest !== undefined && isSame(highest) && highest.cause === cause) {
    const { state, sent_at: sentAt } = highest;
    const isOver =
      state === 'cancelled' ||
      (action.kind === 'set_status' && action.status === 'removed' && ENDED.includes(state)) ||
      (action.kind === 'set_account_cap' &&
        state === 'failed' &&
        (sentAt === null || sentAt.getTime() < Date.parse(now) - CAP_AGAIN_MS));
    if (!isOver) return basisOf(highest.day);
  }
  const used = rows.filter((row) => runnerKind(row.action) === runs).length;
  const next = highest === undefined ? 1 : numberOf(highest.day) + 1;
  if (used >= runs.most || next > 99) return null;
  return basisOf(next === 1 ? plain : `${plain}:${next}`);
}

/** Whether the platform may show the object: active, not vouched for, or with a start that is not at its end. */
async function mayBeActive(tx: TenantWriteTx, objectId: string): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.ads_objects
      where tenant_id = $1::uuid and id = $2::uuid
        and (status = 'active' or unconfirmed_since is not null)
     union all
     select 1 from tenant.ads_changes
      where tenant_id = $1::uuid and state in ('ready', 'waiting', 'sending', 'unknown')
        and action->>'kind' = 'set_status' and action->>'status' = 'active'
        and action->>'objectId' = ($2::uuid)::text`,
    [tx.tenantId, objectId],
  );
  return rows.length > 0;
}
