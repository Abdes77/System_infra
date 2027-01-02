// `overrides.*` (docs/ARCHITECTURE.md sections 12 and 13): a tenant's plan, its single feature and
// limit overrides and its non-payment grace period. Everything is written by the admin role to
// `platform.tenants.plan_key` and `platform.tenant_overrides`, in one transaction with the
// `platform.staff_audit` row. The client server reads a tenant's state with a 30 s cache and this
// process cannot reset it, so a change reaches the client server within that time.
// `overrides.get` computes the lock date and the days left (`lockAtOf`, `daysLeft`) from the
// `grace_days` and `grace_until` overrides (else the day counts of the policy the tenant follows,
// design 2.14) and `past_due_since`: `tenant_runtime` has no `grace_days`. The state, the stage and
// both dates come from `platform_api.billing_state`; `shutDays` and `shutUntil` are written like the
// grace fields. `overrides.setStage` (design 4.3) sets the policy, the day counts and the dates of
// a tenant with the reason, the staff id and the time. `settingPreset` is only read here:
// `staff.settingPresets.assign` writes it (setting-presets.ts).
import type { Overrides } from '@erp/api-contract-admin';
import { authDb, platformApi, type SqlRunner } from '@erp/db';
import { daysLeft, lockAtOf } from '@erp/server';
import { storableText } from '../audit.ts';
import { endOf, offerAfterPlanOf } from '../auth/subscription-end.ts';
import { removalBegunSql } from '../lifecycle/operations.ts';
import { lockTenant } from '../tenant-lock.ts';
import { type AdminContext, impl } from './base.ts';
import { LIMIT_KEY } from './limit-key.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The feature of the staff API; a tenant never has it. */
const STAFF_FEATURE = 'admin.core';
/** The pattern of a billing policy key (design 3.3). */
const POLICY_KEY = /^[a-z][a-z0-9_-]{0,39}$/;
const GRACE_DAYS_MAX = 3650;
const REASON_MAX = 500;
/** The day counts of the migration's `default` policy, for a database without that row. */
const FALLBACK_GRACE_DAYS = 14;
const FALLBACK_SHUT_DAYS = 30;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const invalid = (errors: unknown, path: string, code: string): never => {
  throw (errors as Raise).VALIDATION?.({ data: { issues: [{ path, code }] } });
};
/** Throws `VALIDATION` with every issue found. */
const refuseAll = (errors: unknown, issues: { path: string; code: string }[]): void => {
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } });
};
const checkId = (errors: unknown, tenantId: string): void => {
  if (!UUID.test(tenantId)) invalid(errors, 'tenantId', 'invalid_id');
};

/** The reason as stored: NUL characters out, trimmed; `null` when empty. */
export const cleanReason = (text: string): string =>
  storableText(text.replaceAll('\u0000', '')).trim();

/** The issues of a reason that is required: `required` when empty, `too_long` over 500 characters. */
export function reasonIssues(reason: string | undefined): { path: string; code: string }[] {
  const text = reason === undefined ? '' : cleanReason(reason);
  if (text === '') return [{ path: 'reason', code: 'required' }];
  return text.length > REASON_MAX ? [{ path: 'reason', code: 'too_long' }] : [];
}

/** An ISO time as a Date, or the issue code (`invalid_date`; `not_future` when not after `now`). */
export function futureTime(text: string, now: Date): Date | 'invalid_date' | 'not_future' {
  const at = new Date(text);
  if (Number.isNaN(at.getTime())) return 'invalid_date';
  return at.getTime() > now.getTime() ? at : 'not_future';
}

const json = <T>(value: unknown, fallback: T): T => {
  if (value === null || value === undefined) return fallback;
  return (typeof value === 'string' ? JSON.parse(value) : value) as T;
};
const iso = (value: unknown): string | null =>
  value === null || value === undefined ? null : new Date(value as string | Date).toISOString();

/**
 * The grace and shut day counts a tenant follows: its own override, else those of the policy it
 * follows (`billing_state.policy_key`, design 2.14).
 */
export async function effectiveDays(
  policyKey: string,
  override: { graceDays: number | null; shutDays: number | null },
  conn: SqlRunner = authDb('admin'),
): Promise<{ graceDays: number; shutDays: number }> {
  const [policy] = await conn.query<{ grace_days: number; shut_days: number }>(
    'select grace_days, shut_days from platform.billing_policy where key = $1',
    [policyKey],
  );
  return {
    graceDays: override.graceDays ?? policy?.grace_days ?? FALLBACK_GRACE_DAYS,
    shutDays: override.shutDays ?? policy?.shut_days ?? FALLBACK_SHUT_DAYS,
  };
}

/** What the plan and billing tabs show; null for an unknown tenant. */
export async function readOverrides(tenantId: string, now = new Date()): Promise<Overrides | null> {
  const db = authDb('admin');
  const [row] = await db.query<{
    status: string;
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
    billing_policy: string | null;
    override_reason: string | null;
    override_by: string | null;
    override_at: Date | null;
    setting_preset: string | null;
  }>(
    `select t.status, t.plan_key, p.name as plan_name, p.limits as plan_limits, o.features, o.limits,
            o.grace_days, o.grace_until, o.shut_days, o.shut_until, b.past_due_since,
            o.billing_policy, o.override_reason, o.override_by::text as override_by,
            o.override_at, o.setting_preset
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

  const stage = await platformApi('admin').billing_state(tenantId);
  const end = await endOf({ id: tenantId, status: row.status });
  const offerAfterPlan = row.status === 'closed' ? undefined : await offerAfterPlanOf(tenantId);
  const { graceDays, shutDays } = await effectiveDays(stage.policyKey, {
    graceDays: row.grace_days,
    shutDays: row.shut_days,
  });
  const lockAt = lockAtOf(
    { pastDueSince: row.past_due_since, graceUntil: row.grace_until },
    graceDays,
  );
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
    settingPreset: row.setting_preset,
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
      shutDays,
      shutUntil: iso(row.shut_until),
      stage: stage.stage,
      restrictedAt: iso(stage.restrictedAt),
      shutAt: iso(stage.shutAt),
      billingState: stage.state,
      trialEndsAt: iso(stage.trialEndsAt),
      ...end,
      ...(offerAfterPlan ? { offerAfterPlan } : {}),
      policy: row.billing_policy,
      effectivePolicy: stage.policyKey,
      override: row.override_at
        ? { reason: row.override_reason, by: row.override_by, at: iso(row.override_at) as string }
        : null,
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
  context: Pick<AdminContext, 'audit'>,
  errors: unknown,
  tenantId: string,
  change: (tx: SqlRunner) => Promise<void>,
  detail?: Record<string, unknown>,
): Promise<Overrides> {
  checkId(errors, tenantId);
  await authDb('admin').transaction(async (tx) => {
    if (!(await lockTenant(tx, tenantId, 'no key update'))) throw (errors as Raise).NOT_FOUND?.();
    await tx.query(
      'insert into platform.tenant_overrides (tenant_id) values ($1::uuid) on conflict do nothing',
      [tenantId],
    );
    await change(tx);
    await context.audit.record(tx, detail ? { detail } : undefined);
  });
  return current(errors, tenantId);
}

/**
 * Refuses a later end that changes nothing: the tenant was closed by its deletion, or is closed beside one, and that
 * one has begun to remove (docs/RUNBOOK.md, "The line after which nothing stops a deletion"). Under the tenant's lock,
 * which the line takes too: a date saved before it ends the deletion instead.
 */
async function refuseDatesOnceDeleting(
  tx: SqlRunner,
  errors: unknown,
  tenantId: string,
  fields: string[],
): Promise<void> {
  if (fields.length === 0) return;
  const [begun] = await tx.query(
    `select 1 from platform.tenants t
       join platform.tenant_operations o on o.tenant_id = t.id
      where t.id = $1::uuid and t.status = 'closed' and ${removalBegunSql('o')} limit 1`,
    [tenantId],
  );
  if (begun) {
    refuseAll(
      errors,
      fields.map((path) => ({ path, code: 'deletion_started' })),
    );
  }
}

export const overridesGet = impl.overrides.get.handler(async ({ input, errors }) => {
  checkId(errors, input.tenantId);
  return current(errors, input.tenantId);
});

export const overridesSetPlan = impl.overrides.setPlan.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.tenantId);
    return changing(context, errors, input.tenantId, async (tx) => {
      // The plan's row stays as it is until the commit: `plans.save` retires a plan that no workspace is on, so
      // either it waits and counts this one, or this waits and finds the plan retired.
      const [plan] = await tx.query<{ status: string; own: boolean }>(
        `select p.status, exists (select 1 from platform.tenants t
                                   where t.id = $2::uuid and t.plan_key = p.key) as own
           from platform.plans p where p.key = $1 for share of p`,
        [input.planKey, input.tenantId],
      );
      if (!plan) invalid(errors, 'planKey', 'unknown_plan');
      else if (plan.status !== 'active' && !plan.own) invalid(errors, 'planKey', 'plan_retired');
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
    const given = (['graceUntil', 'shutUntil'] as const).filter(
      (f) => typeof input[f] === 'string',
    );
    return changing(context, errors, input.tenantId, async (tx) => {
      await refuseDatesOnceDeleting(tx, errors, input.tenantId, given);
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

/**
 * `overrides.setStage`: the stage rules of one tenant with the reason (design 4.3). An omitted
 * field is left as it is; null returns a field to the policy (`policy`: the plan's; day counts:
 * the policy's) or clears a date. A date needs a reason and lies in the future. The reason, the
 * staff id and the time are stored with the change (`override_reason`, `override_by`,
 * `override_at`); an omitted reason is stored as null.
 * Both dates are cleared when the overdue payment is settled, and a date that passed before the
 * next one began does not count for it (migration 5985); the rest stays. For a workspace whose
 * subscription ended the later of the two is a later end of its access, never an earlier one: it is
 * open at least until its last paid day (5990), and a date to come stays when a debt is settled.
 */
export const overridesSetStage = impl.overrides.setStage.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.tenantId);
    const now = new Date();
    const issues: { path: string; code: string }[] = [];
    if (
      input.policy === undefined &&
      input.graceDays === undefined &&
      input.shutDays === undefined &&
      input.graceUntil === undefined &&
      input.shutUntil === undefined
    ) {
      issues.push({ path: 'policy', code: 'required' });
    }
    if (typeof input.policy === 'string' && !POLICY_KEY.test(input.policy)) {
      issues.push({ path: 'policy', code: 'unknown_policy' });
    }
    for (const field of ['graceDays', 'shutDays'] as const) {
      const value = input[field];
      if (typeof value === 'number' && (value < 0 || value > GRACE_DAYS_MAX)) {
        issues.push({ path: field, code: 'out_of_range' });
      }
    }
    const times: Record<'graceUntil' | 'shutUntil', Date | null | undefined> = {
      graceUntil: undefined,
      shutUntil: undefined,
    };
    for (const field of ['graceUntil', 'shutUntil'] as const) {
      const value = input[field];
      if (value === undefined) continue;
      if (value === null) {
        times[field] = null;
        continue;
      }
      const at = futureTime(value, now);
      if (typeof at === 'string') issues.push({ path: field, code: at });
      else times[field] = at;
    }
    const untilSet = typeof input.graceUntil === 'string' || typeof input.shutUntil === 'string';
    if (untilSet || input.reason !== undefined) issues.push(...reasonIssues(input.reason));
    refuseAll(errors, issues);
    const reason = input.reason === undefined ? null : cleanReason(input.reason);

    return changing(
      context,
      errors,
      input.tenantId,
      async (tx) => {
        const given = (['graceUntil', 'shutUntil'] as const).filter((f) => times[f]);
        await refuseDatesOnceDeleting(tx, errors, input.tenantId, given);
        if (typeof input.policy === 'string') {
          const [policy] = await tx.query(
            'select 1 from platform.billing_policy where key = $1 for key share',
            [input.policy],
          );
          if (!policy) refuseAll(errors, [{ path: 'policy', code: 'unknown_policy' }]);
        }
        await tx.query(
          `update platform.tenant_overrides
              set billing_policy = case when $2::boolean then $3::text else billing_policy end,
                  grace_days = case when $4::boolean then $5::int else grace_days end,
                  shut_days = case when $6::boolean then $7::int else shut_days end,
                  grace_until = case when $8::boolean then $9::timestamptz else grace_until end,
                  shut_until = case when $10::boolean then $11::timestamptz else shut_until end,
                  override_reason = $12::text,
                  override_by = $13::uuid,
                  override_at = now()
            where tenant_id = $1::uuid`,
          [
            input.tenantId,
            input.policy !== undefined,
            input.policy ?? null,
            input.graceDays !== undefined,
            input.graceDays ?? null,
            input.shutDays !== undefined,
            input.shutDays ?? null,
            input.graceUntil !== undefined,
            times.graceUntil?.toISOString() ?? null,
            input.shutUntil !== undefined,
            times.shutUntil?.toISOString() ?? null,
            reason,
            context.staff.staffId,
          ],
        );
      },
      { reason },
    );
  },
);
