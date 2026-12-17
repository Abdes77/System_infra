// `overrides.*` (docs/ARCHITECTURE.md sections 12 and 13): a tenant's plan, its single feature and
// limit overrides and its non-payment grace period. Everything is written by the admin role to
// `platform.tenants.plan_key` and `platform.tenant_overrides`, in one transaction with the
// `platform.staff_audit` row. The client server reads a tenant's state with a 30 s cache and this
// process cannot reset it, so a change reaches the client server within that time.
// `overrides.get` computes the lock date and the days left (`lockAtOf`, `daysLeft`) from the
// `grace_days` and `grace_until` overrides and `past_due_since`: `tenant_runtime` has no
// `grace_days`. The stage and both dates come from `platform_api.billing_stage`; `shutDays` and
// `shutUntil` are written like the grace fields.
import type { Overrides } from '@erp/api-contract-admin';
import { authDb, platformApi, type SqlRunner } from '@erp/db';
import { DEFAULT_GRACE_DAYS, DEFAULT_SHUT_DAYS, daysLeft, lockAtOf } from '@erp/server';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * A limit key: segments separated by dots, each starting with a lower-case letter and holding
 * letters, digits and `_`, at most 64 characters in all. Capital letters inside a segment are part
 * of the fair-use and workflow keys (`roles.perUser`, `config.rolesPerItem`, `org.unitsPerUser`,
 * `email.perDay`, `workflows.runsPerMonth`).
 */
const LIMIT_KEY = /^(?=.{1,64}$)[a-z][A-Za-z0-9_]*(?:\.[a-z][A-Za-z0-9_]*)*$/;
/** The feature of the staff API; a tenant never has it. */
const STAFF_FEATURE = 'admin.core';
const GRACE_DAYS_MAX = 3650;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const invalid = (errors: unknown, path: string, code: string): never => {
  throw (errors as Raise).VALIDATION?.({ data: { issues: [{ path, code }] } });
};
const checkId = (errors: unknown, tenantId: string): void => {
  if (!UUID.test(tenantId)) invalid(errors, 'tenantId', 'invalid_id');
};

const json = <T>(value: unknown, fallback: T): T => {
  if (value === null || value === undefined) return fallback;
  return (typeof value === 'string' ? JSON.parse(value) : value) as T;
};
const iso = (value: unknown): string | null =>
  value === null || value === undefined ? null : new Date(value as string | Date).toISOString();

/** What the plan and billing tabs show; null for an unknown tenant. */
export async function readOverrides(tenantId: string, now = new Date()): Promise<Overrides | null> {
  const db = authDb('admin');
  const [row] = await db.query<{
    plan_key: string;
    plan_name: string;
    plan_limits: unknown;
    features: unknown;
    limits: unknown;
    grace_days: number | null;
    grace_until: Date | null;
    shut_days: number | null;
    shut_until: Date | null;
    past_due_since: Date | null;
  }>(
    `select t.plan_key, p.name as plan_name, p.limits as plan_limits, o.features, o.limits,
            o.grace_days, o.grace_until, o.shut_days, o.shut_until, b.past_due_since
       from platform.tenants t
       join platform.plans p on p.key = t.plan_key
       left join platform.tenant_overrides o on o.tenant_id = t.id
       left join platform.tenant_billing b on b.tenant_id = t.id
      where t.id = $1::uuid`,
    [tenantId],
  );
  if (!row) return null;
  const runtime = await platformApi('admin').tenant_runtime(tenantId);
  if (!runtime) return null;

  const known = await db.query<{ key: string; description: string | null }>(
    'select key, description from platform.features where key <> $1 order by key',
    [STAFF_FEATURE],
  );
  const inPlan = new Set(
    (
      await db.query<{ feature_key: string }>(
        'select feature_key from platform.plan_features where plan_key = $1',
        [row.plan_key],
      )
    ).map((r) => r.feature_key),
  );
  const overrideOf = json<Record<string, unknown>>(row.features, {});
  const on = new Set(runtime.features);
  const features = known.map((f) => {
    const override = typeof overrideOf[f.key] === 'boolean' ? (overrideOf[f.key] as boolean) : null;
    return {
      key: f.key,
      description: f.description,
      inPlan: inPlan.has(f.key),
      override,
      enabled: on.has(f.key),
      source:
        override === null
          ? ('plan' as const)
          : override
            ? ('override_on' as const)
            : ('override_off' as const),
    };
  });

  const planLimits = json<Record<string, number>>(row.plan_limits, {});
  const overrideLimits = json<Record<string, number>>(row.limits, {});
  const limits = [...new Set([...Object.keys(planLimits), ...Object.keys(overrideLimits)])]
    .sort()
    .map((key) => ({
      key,
      plan: planLimits[key] ?? null,
      override: overrideLimits[key] ?? null,
      effective: overrideLimits[key] ?? planLimits[key] ?? 0,
    }));

  const graceDays = row.grace_days ?? DEFAULT_GRACE_DAYS;
  const lockAt = lockAtOf(
    { pastDueSince: row.past_due_since, graceUntil: row.grace_until },
    graceDays,
  );
  const stage = await platformApi('admin').billing_stage(tenantId);
  const state =
    stage.stage === 'ok'
      ? 'ok'
      : stage.stage === 'past_due'
        ? 'grace'
        : stage.stage === 'restricted'
          ? 'restricted'
          : 'shut';
  return {
    tenantId,
    planKey: row.plan_key,
    planName: row.plan_name,
    features,
    limits,
    billing: {
      state,
      pastDueSince: iso(row.past_due_since),
      graceDays,
      graceUntil: iso(row.grace_until),
      lockAt: iso(lockAt),
      daysLeft: lockAt
        ? stage.stage === 'restricted' || stage.stage === 'shut'
          ? 0
          : daysLeft(lockAt, now)
        : null,
      locked: stage.stage === 'shut',
      shutDays: row.shut_days ?? DEFAULT_SHUT_DAYS,
      shutUntil: iso(row.shut_until),
      stage: stage.stage,
      restrictedAt: iso(stage.restrictedAt),
      shutAt: iso(stage.shutAt),
    },
  };
}

/** The current overrides, or the answer for an unknown tenant. */
async function current(errors: unknown, tenantId: string): Promise<Overrides> {
  const found = await readOverrides(tenantId);
  if (!found) throw (errors as Raise).NOT_FOUND?.();
  return found;
}

/**
 * Runs `change` in one transaction on the admin role with the override row present, writes the
 * audit row in it, and answers with the overrides after the change.
 */
async function changing(
  context: { audit: { record(conn?: SqlRunner): Promise<void> } },
  errors: unknown,
  tenantId: string,
  change: (tx: SqlRunner) => Promise<void>,
): Promise<Overrides> {
  checkId(errors, tenantId);
  await authDb('admin').transaction(async (tx) => {
    const [tenant] = await tx.query('select 1 from platform.tenants where id = $1::uuid', [
      tenantId,
    ]);
    if (!tenant) throw (errors as Raise).NOT_FOUND?.();
    await tx.query(
      'insert into platform.tenant_overrides (tenant_id) values ($1::uuid) on conflict do nothing',
      [tenantId],
    );
    await change(tx);
    await context.audit.record(tx);
  });
  return current(errors, tenantId);
}

export const overridesGet = impl.overrides.get.handler(async ({ input, errors }) => {
  checkId(errors, input.tenantId);
  return current(errors, input.tenantId);
});

export const overridesSetPlan = impl.overrides.setPlan.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.tenantId);
    const [plan] = await authDb('admin').query('select 1 from platform.plans where key = $1', [
      input.planKey,
    ]);
    if (!plan) invalid(errors, 'planKey', 'unknown_plan');
    return changing(context, errors, input.tenantId, async (tx) => {
      await tx.query('update platform.tenants set plan_key = $2 where id = $1::uuid', [
        input.tenantId,
        input.planKey,
      ]);
    });
  },
);

export const overridesSetFeature = impl.overrides.setFeature.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.tenantId);
    const [feature] = await authDb('admin').query(
      'select 1 from platform.features where key = $1 and key <> $2',
      [input.key, STAFF_FEATURE],
    );
    if (!feature) invalid(errors, 'key', 'unknown_feature');
    return changing(context, errors, input.tenantId, async (tx) => {
      await tx.query(
        input.enabled === null
          ? 'update platform.tenant_overrides set features = features - $2::text where tenant_id = $1::uuid'
          : `update platform.tenant_overrides
                set features = features || jsonb_build_object($2::text, $3::boolean)
              where tenant_id = $1::uuid`,
        input.enabled === null
          ? [input.tenantId, input.key]
          : [input.tenantId, input.key, input.enabled],
      );
    });
  },
);

export const overridesSetLimit = impl.overrides.setLimit.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.tenantId);
    if (!LIMIT_KEY.test(input.key)) invalid(errors, 'key', 'invalid_key');
    if (input.value !== null && input.value < 0) invalid(errors, 'value', 'out_of_range');
    return changing(context, errors, input.tenantId, async (tx) => {
      await tx.query(
        input.value === null
          ? 'update platform.tenant_overrides set limits = limits - $2::text where tenant_id = $1::uuid'
          : `update platform.tenant_overrides
                set limits = limits || jsonb_build_object($2::text, $3::bigint)
              where tenant_id = $1::uuid`,
        input.value === null
          ? [input.tenantId, input.key]
          : [input.tenantId, input.key, input.value],
      );
    });
  },
);

export const overridesSetGrace = impl.overrides.setGrace.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.tenantId);
    if (
      input.graceDays === undefined &&
      input.graceUntil === undefined &&
      input.shutDays === undefined &&
      input.shutUntil === undefined
    ) {
      invalid(errors, 'graceDays', 'required');
    }
    if (input.shutDays !== undefined && input.shutDays > GRACE_DAYS_MAX) {
      invalid(errors, 'shutDays', 'out_of_range');
    }
    if (input.graceDays !== undefined && input.graceDays > GRACE_DAYS_MAX) {
      invalid(errors, 'graceDays', 'out_of_range');
    }
    let until: string | null = null;
    if (typeof input.graceUntil === 'string') {
      const at = new Date(input.graceUntil);
      if (Number.isNaN(at.getTime())) invalid(errors, 'graceUntil', 'invalid_date');
      until = at.toISOString();
    }
    let shutUntil: string | null = null;
    if (typeof input.shutUntil === 'string') {
      const at = new Date(input.shutUntil);
      if (Number.isNaN(at.getTime())) invalid(errors, 'shutUntil', 'invalid_date');
      shutUntil = at.toISOString();
    }
    return changing(context, errors, input.tenantId, async (tx) => {
      await tx.query(
        `update platform.tenant_overrides
            set grace_days = coalesce($2::int, grace_days),
                grace_until = case when $3::boolean then $4::timestamptz else grace_until end,
                shut_days = coalesce($5::int, shut_days),
                shut_until = case when $6::boolean then $7::timestamptz else shut_until end
          where tenant_id = $1::uuid`,
        [
          input.tenantId,
          input.graceDays ?? null,
          input.graceUntil !== undefined,
          until,
          input.shutDays ?? null,
          input.shutUntil !== undefined,
          shutUntil,
        ],
      );
    });
  },
);
