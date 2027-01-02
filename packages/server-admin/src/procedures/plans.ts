// `plans.*` (docs/design/part-06.md 2.14 and 4.3, requirements Q6.33 and Q6.46): staff manage the
// plans as data. Reads need `tenants.read`; writes need `plans.write`. Each write is one
// transaction of `authDb('admin')` with its `platform.staff_audit` row (target `plan:<key>`), as
// `overrides.ts` does, and answers with the plan after the change. A plan keeps its key for ever:
// `save` with a new key makes a new plan. A plan that has tenants cannot be retired (`CONFLICT`,
// reason `plan_in_use`). An unknown plan is `VALIDATION` (`unknown_plan`), as `overrides.setPlan`
// answers it. `save` with `expectedVersion` (../row-version.ts) is compared under the plan row's
// lock: `CONFLICT` with reason `plan_exists` (`new`, but the key is taken) or `stale` (somebody
// changed the plan since it was read); without it the save overwrites. `nextFamily` names the offer a company can go
// on with once the plan has ended (TOF3S10, Q42.306). The client server reads plans
// with its own short caches, so a change reaches it within their time.
import type { Plan } from '@erp/api-contract-admin';
import { FEATURES, type FeatureInfo } from '@erp/config';
import { authDb, type SqlRunner, storedMap } from '@erp/db';
import { storableText } from '../audit.ts';
import { type PlanForm, planVersion } from '../row-version.ts';
import type { AdminContext } from './base.ts';
import { impl } from './base.ts';
import { LIMIT_KEY } from './limit-key.ts';

/** The pattern of a plan key and of a billing policy key (design 3.3). */
export const PLAN_KEY = /^[a-z][a-z0-9_-]{0,39}$/;
/** The feature of the staff API; no plan has it. */
const STAFF_FEATURE = 'admin.core';
/**
 * The entitlement of the platform owner's own workspace: switched on by an override only, never
 * given to a plan (its description in FEATURES, docs/DECISIONS.md "OWNER: `staff` entitlement").
 */
const OVERRIDE_ONLY_FEATURE = 'staff';
/** The export of a company's records, which an offer without an end never lacks (./trials.ts). */
const EXPORT_FEATURE = 'records.csv';
/** A language tag of a description: `en`, `nl`, `pt-BR`. */
export const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}$/;
const NAME_MAX = 200;
const DESCRIPTION_MAX = 2000;
/** The range of a PostgreSQL `int`. */
const INT_MIN = -2_147_483_648;
const INT_MAX = 2_147_483_647;
const SEATS_MAX = 1_000_000;

export interface Issue {
  path: string;
  code: string;
}
type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Throws `VALIDATION` with every issue found. */
export function refuse(errors: unknown, issues: Issue[]): void {
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } });
}
/** Throws `CONFLICT` with `reason`, and what it is about (`fields`). */
export function conflict(errors: unknown, reason: string, fields?: string[]): never {
  throw (errors as Raise).CONFLICT?.({ data: { reason, ...(fields ? { fields } : {}) } });
}

/** A name as a `text` column holds it: NUL characters out, trimmed. */
export const cleanName = (text: string): string =>
  storableText(text.replaceAll('\u0000', '')).trim();

const json = <T>(value: unknown, fallback: T): T => {
  if (value === null || value === undefined) return fallback;
  return (typeof value === 'string' ? JSON.parse(value) : value) as T;
};

/** The columns `plans.save` writes, on which the version of a plan rests. */
type PlanFormRow = {
  key: string;
  name: string;
  description: unknown;
  status: 'active' | 'retired';
  public: boolean;
  sort: number;
  seat_min: number;
  seat_max: number | null;
  billing_policy: string | null;
  next_family: string | null;
};
type PlanRow = PlanFormRow & {
  limits: unknown;
  features: string[] | null;
  tenant_count: number;
};

const PLAN_SELECT = `
  select p.key, p.name, p.description, p.status, p.public, p.sort, p.seat_min, p.seat_max,
         p.billing_policy, p.next_family::text as next_family, p.limits,
         coalesce((select array_agg(f.feature_key order by f.feature_key)
                     from platform.plan_features f where f.plan_key = p.key), '{}') as features,
         (select count(*)::int from platform.tenants t where t.plan_key = p.key) as tenant_count
    from platform.plans p`;

const toPlanForm = (row: PlanFormRow): PlanForm => ({
  name: row.name,
  description: storedMap<string>(row.description, 'plans.description', row.key).map ?? {},
  status: row.status,
  public: row.public,
  sort: row.sort,
  seatMin: row.seat_min,
  seatMax: row.seat_max,
  billingPolicy: row.billing_policy,
  nextFamily: row.next_family,
});

const toPlan = (row: PlanRow): Plan => {
  const form = toPlanForm(row);
  return {
    key: row.key,
    ...form,
    features: row.features ?? [],
    limits: json<Record<string, number>>(row.limits, {}),
    tenantCount: Number(row.tenant_count),
    version: planVersion(form),
  };
};

/** Every plan, by `sort` then key. */
export async function listPlans(conn: SqlRunner = authDb('admin')): Promise<Plan[]> {
  const rows = await conn.query<PlanRow>(`${PLAN_SELECT} order by p.sort, p.key`);
  return rows.map(toPlan);
}

/** One plan, or null. */
export async function readPlan(
  key: string,
  conn: SqlRunner = authDb('admin'),
): Promise<Plan | null> {
  const [row] = await conn.query<PlanRow>(`${PLAN_SELECT} where p.key = $1`, [key]);
  return row ? toPlan(row) : null;
}

/** The plan of `key`, or `VALIDATION` (`invalid_key` for a malformed key, else `unknown_plan`). */
export async function existing(errors: unknown, key: string): Promise<Plan> {
  refuse(errors, PLAN_KEY.test(key) ? [] : [{ path: 'key', code: 'invalid_key' }]);
  const plan = await readPlan(key);
  if (!plan) refuse(errors, [{ path: 'key', code: 'unknown_plan' }]);
  return plan as Plan;
}

/**
 * Runs `change` in one admin transaction with the plan row locked, writes the audit row in it, and
 * answers with the plan after the change. An unknown plan is `VALIDATION` (`unknown_plan`).
 */
async function changingPlan(
  context: Pick<AdminContext, 'audit'>,
  errors: unknown,
  key: string,
  change: (tx: SqlRunner) => Promise<void>,
): Promise<Plan> {
  await authDb('admin').transaction(async (tx) => {
    const [found] = await tx.query('select 1 from platform.plans where key = $1 for update', [key]);
    if (!found) refuse(errors, [{ path: 'key', code: 'unknown_plan' }]);
    await change(tx);
    await context.audit.record(tx, { target: `plan:${key}` });
  });
  return existing(errors, key);
}

const inInt = (n: number, min = INT_MIN, max = INT_MAX): boolean => n >= min && n <= max;

/** The issues of a `plans.save` input, each with its field. */
export function planSaveIssues(input: {
  key: string;
  name: string;
  description: Record<string, string>;
  sort: number;
  seatMin: number;
  seatMax: number | null;
  billingPolicy: string | null;
}): Issue[] {
  const issues: Issue[] = [];
  if (!PLAN_KEY.test(input.key)) issues.push({ path: 'key', code: 'invalid_key' });
  const name = cleanName(input.name);
  if (name === '') issues.push({ path: 'name', code: 'required' });
  else if (name.length > NAME_MAX) issues.push({ path: 'name', code: 'too_long' });
  for (const [tag, text] of Object.entries(input.description)) {
    if (!LANGUAGE_TAG.test(tag))
      issues.push({ path: `description.${tag}`, code: 'invalid_language' });
    else if (text.length > DESCRIPTION_MAX)
      issues.push({ path: `description.${tag}`, code: 'too_long' });
  }
  if (!inInt(input.sort)) issues.push({ path: 'sort', code: 'out_of_range' });
  if (!inInt(input.seatMin, 1, SEATS_MAX)) issues.push({ path: 'seatMin', code: 'out_of_range' });
  if (input.seatMax !== null && !inInt(input.seatMax, Math.max(1, input.seatMin), SEATS_MAX)) {
    issues.push({ path: 'seatMax', code: 'out_of_range' });
  }
  if (input.billingPolicy !== null && !PLAN_KEY.test(input.billingPolicy)) {
    issues.push({ path: 'billingPolicy', code: 'unknown_policy' });
  }
  return issues;
}

const FAMILY = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Why a plan cannot name this family as what follows its end: it has to have an offered version that can still be
 * taken, on a plan that is not retired, has no end and needs no card. Places that are all taken refuse nothing: staff
 * can add some. Read without a lock: an offer can be ended at any later moment too, and then nobody is given it
 * (`tenant_take_offer`), whatever the plan names.
 */
async function nextFamilyIssues(tx: SqlRunner, family: string): Promise<Issue[]> {
  const versions = FAMILY.test(family)
    ? await tx.query<{ given: boolean; days: number | null; card_required: boolean }>(
        `select o.offered and o.status = 'active' and coalesce(o.valid_until > now(), true)
                  and p.status = 'active' as given,
                o.days, o.card_required
           from platform.trial_offers o join platform.plans p on p.key = o.plan_key
          where o.family = $1::uuid
          order by given desc`,
        [family],
      )
    : [];
  const [offer] = versions;
  const code = !offer
    ? 'unknown_offer'
    : !offer.given
      ? 'offer_not_offered'
      : offer.card_required
        ? 'offer_needs_card'
        : offer.days !== null
          ? 'offer_has_end'
          : null;
  return code ? [{ path: 'nextFamily', code }] : [];
}

export const plansList = impl.plans.list.handler(async () => ({ plans: await listPlans() }));

export const plansGet = impl.plans.get.handler(async ({ input, errors }) =>
  existing(errors, input.key),
);

export const plansSave = impl.plans.save.handler(async ({ input, context, errors }) => {
  refuse(errors, planSaveIssues(input));
  const description = Object.fromEntries(
    Object.entries(input.description).map(([tag, text]) => [tag, storableText(text)]),
  );
  return authDb('admin').transaction(async (tx) => {
    if (input.billingPolicy !== null) {
      const [policy] = await tx.query(
        'select 1 from platform.billing_policy where key = $1 for key share',
        [input.billingPolicy],
      );
      if (!policy) refuse(errors, [{ path: 'billingPolicy', code: 'unknown_policy' }]);
    }
    // The lock waits for a tenant being put on the plan (its foreign key takes a key-share lock),
    // so the count below sees it. It also waits for another save of the plan and then reads what
    // that save wrote, so of two saves with one `expectedVersion` the second is stale.
    const [current] = await tx.query<PlanFormRow>(
      `select key, name, description, status, public, sort, seat_min, seat_max, billing_policy,
              next_family::text as next_family
         from platform.plans where key = $1 for update`,
      [input.key],
    );
    const creating = input.expectedVersion === 'new';
    if (creating) {
      if (current) conflict(errors, 'plan_exists');
    } else if (input.expectedVersion !== undefined) {
      if (!current) refuse(errors, [{ path: 'key', code: 'unknown_plan' }]);
      else if (planVersion(toPlanForm(current)) !== input.expectedVersion) {
        conflict(errors, 'stale');
      }
    }
    // Left out: as it is stored. What is stored already is not judged again, so a plan can still be edited after
    // staff ended the offer it names.
    const stored = current?.next_family ?? null;
    const nextFamily =
      input.nextFamily === undefined ? stored : (input.nextFamily?.toLowerCase() ?? null);
    if (nextFamily !== null && nextFamily !== stored) {
      refuse(errors, await nextFamilyIssues(tx, nextFamily));
    }
    if (input.status === 'retired') {
      const [inUse] = await tx.query('select 1 from platform.tenants where plan_key = $1 limit 1', [
        input.key,
      ]);
      if (inUse) conflict(errors, 'plan_in_use');
    }
    const [written] = await tx.query(
      `insert into platform.plans
              (key, name, description, public, sort, seat_min, seat_max, billing_policy, status,
               next_family)
       values ($1, $2, $3::text::jsonb, $4, $5, $6, $7, $8, $9, $10::uuid)
       on conflict (key) ${
         creating
           ? 'do nothing'
           : `do update
          set name = excluded.name, description = excluded.description,
              public = excluded.public, sort = excluded.sort, seat_min = excluded.seat_min,
              seat_max = excluded.seat_max, billing_policy = excluded.billing_policy,
              status = excluded.status
              ${
                // (Left out, it stays, also when somebody else made the plan since it was read above.)
                input.nextFamily === undefined ? '' : ', next_family = excluded.next_family'
              }`
       }
       returning key`,
      [
        input.key,
        cleanName(input.name),
        JSON.stringify(description),
        input.public,
        input.sort,
        input.seatMin,
        input.seatMax,
        input.billingPolicy,
        input.status,
        nextFamily,
      ],
    );
    // Somebody else made the plan after the read above found none.
    if (!written) conflict(errors, 'plan_exists');
    await context.audit.record(tx, { target: `plan:${input.key}` });
    // Read before the commit, so the answered version is that of this save, never of a later one.
    return (await readPlan(input.key, tx)) as Plan;
  });
});

/**
 * Gives the plan the feature (`on`) or takes it away, on `tx`. A key of FEATURES that is missing
 * from `platform.features` (the seed has not run since the key was added) gets its row first, with
 * the description the seed writes.
 */
export async function setPlanFeature(
  tx: SqlRunner,
  planKey: string,
  feature: FeatureInfo,
  on: boolean,
): Promise<void> {
  await tx.query(
    'insert into platform.features (key, description) values ($1, $2) on conflict do nothing',
    [feature.key, feature.description],
  );
  await tx.query(
    on
      ? `insert into platform.plan_features (plan_key, feature_key) values ($1, $2)
         on conflict do nothing`
      : 'delete from platform.plan_features where plan_key = $1 and feature_key = $2',
    [planKey, feature.key],
  );
}

/**
 * Whether an offer without an end stands on this plan: one that is given to new visitors, or that a company
 * on the plan is on. Such a company may stay for good, so it always has the export (part 42, 4.5). The
 * plan's row is locked, which a save of an offer waits for.
 */
async function needsExport(tx: SqlRunner, planKey: string): Promise<boolean> {
  const [found] = await tx.query(
    `select 1 from platform.trial_offers o
      where o.plan_key = $1 and o.days is null
        and (o.status = 'active'
             or exists (select 1 from platform.tenant_billing b
                          join platform.tenants t on t.id = b.tenant_id
                         cross join lateral platform_api.billing_state(t.id) s
                         where b.trial_offer_id = o.id and t.plan_key = $1 and t.status = 'active'
                           -- The offer is in force: over with the first subscription (5998).
                           and s.trial_limits is not null))
      limit 1`,
    [planKey],
  );
  return found !== undefined;
}

export const plansSetFeature = impl.plans.setFeature.handler(async ({ input, context, errors }) => {
  const feature = FEATURES.find((f) => f.key === input.feature && f.key !== STAFF_FEATURE);
  refuse(errors, [
    ...(PLAN_KEY.test(input.key) ? [] : [{ path: 'key', code: 'invalid_key' }]),
    ...(feature ? [] : [{ path: 'feature', code: 'unknown_feature' }]),
    ...(input.on && input.feature === OVERRIDE_ONLY_FEATURE
      ? [{ path: 'feature', code: 'override_only' }]
      : []),
  ]);
  const info = feature as FeatureInfo;
  return changingPlan(context, errors, input.key, async (tx) => {
    if (!input.on && input.feature === EXPORT_FEATURE && (await needsExport(tx, input.key))) {
      conflict(errors, 'offer_needs_export');
    }
    await setPlanFeature(tx, input.key, info, input.on);
  });
});

export const plansSetLimit = impl.plans.setLimit.handler(async ({ input, context, errors }) => {
  refuse(errors, [
    ...(PLAN_KEY.test(input.key) ? [] : [{ path: 'key', code: 'invalid_key' }]),
    ...(LIMIT_KEY.test(input.limitKey) ? [] : [{ path: 'limitKey', code: 'invalid_key' }]),
    ...(input.value !== null && input.value < 0 ? [{ path: 'value', code: 'out_of_range' }] : []),
  ]);
  return changingPlan(context, errors, input.key, async (tx) => {
    await tx.query(
      input.value === null
        ? 'update platform.plans set limits = limits - $2::text where key = $1'
        : `update platform.plans set limits = limits || jsonb_build_object($2::text, $3::bigint)
            where key = $1`,
      input.value === null ? [input.key, input.limitKey] : [input.key, input.limitKey, input.value],
    );
  });
});
