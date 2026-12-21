// `billingPolicies.*` (docs/design/part-06.md 2.14, 3.3 and 4.3, requirement Q6.33): the stage
// rules of `platform.billing_policy` as data. `list` needs `tenants.read`, `save` `plans.write`.
// `save` creates a policy or edits one; the key is its identity and never changes, and there is no
// delete, so `default` (inserted by migration 0640) can be edited but never removed or renamed.
// The checks of the table are `VALIDATION` issues before any database work. `expectedUpdatedAt`
// guards two staff editing the same policy: `new` for a policy that does not exist yet, else the
// `updatedAt` it was read with. The write is one transaction of `authDb('admin')` with its
// `platform.staff_audit` row (target `billing_policy:<key>`), and the answer is the policy after it.
import type { BillingPolicy, BillingPolicySaveInput } from '@erp/api-contract-admin';
import { FEATURES } from '@erp/config';
import { authDb, type SqlRunner } from '@erp/db';
import { impl } from './base.ts';
import { cleanName, conflict, type Issue, PLAN_KEY, refuse } from './plans.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The feature keys a policy may keep on while read-only: every key but the staff API's. */
const TENANT_FEATURES: ReadonlySet<string> = new Set(
  FEATURES.map((f) => f.key).filter((key) => key !== 'admin.core'),
);
const NAME_MAX = 200;
const DAYS_MAX = 365;
const SHUT_DAYS_MAX = 730;
const REMINDERS_MAX = 20;
/** `updated_at` to the millisecond, as `updatedAt` shows it and `expectedUpdatedAt` is compared. */
const UPDATED_AT = `to_char(b.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

type PolicyRow = {
  key: string;
  name: string;
  grace_days: number;
  shut_days: number;
  trial_readonly_days: number;
  reminder_days: number[];
  trial_reminder_days: number[];
  readonly_features: string[] | null;
  updated_at: string;
  updated_by: string | null;
  plans: string[] | null;
};

const POLICY_SELECT = `
  select b.key, b.name, b.grace_days, b.shut_days, b.trial_readonly_days, b.reminder_days,
         b.trial_reminder_days, b.readonly_features, ${UPDATED_AT} as updated_at,
         b.updated_by::text as updated_by,
         coalesce((select array_agg(p.key order by p.key) from platform.plans p
                    where p.billing_policy = b.key
                       or (b.key = 'default' and p.billing_policy is null)), '{}') as plans
    from platform.billing_policy b`;

const toPolicy = (row: PolicyRow): BillingPolicy => ({
  key: row.key,
  name: row.name,
  graceDays: row.grace_days,
  shutDays: row.shut_days,
  trialReadonlyDays: row.trial_readonly_days,
  reminderDays: row.reminder_days,
  trialReminderDays: row.trial_reminder_days,
  readonlyFeatures: row.readonly_features,
  updatedAt: row.updated_at,
  updatedBy: row.updated_by,
  plans: row.plans ?? [],
});

/** Every policy, `default` first, then by key. */
export async function listPolicies(conn: SqlRunner = authDb('admin')): Promise<BillingPolicy[]> {
  const rows = await conn.query<PolicyRow>(`${POLICY_SELECT} order by b.key <> 'default', b.key`);
  return rows.map(toPolicy);
}

/** One policy, or null. */
export async function readPolicy(
  key: string,
  conn: SqlRunner = authDb('admin'),
): Promise<BillingPolicy | null> {
  const [row] = await conn.query<PolicyRow>(`${POLICY_SELECT} where b.key = $1`, [key]);
  return row ? toPolicy(row) : null;
}

const between = (n: number, min: number, max: number): boolean => n >= min && n <= max;

/** The issues of a `billingPolicies.save` input (the checks of design 3.3), each with its field. */
export function policySaveIssues(input: BillingPolicySaveInput): Issue[] {
  const issues: Issue[] = [];
  if (!PLAN_KEY.test(input.key)) issues.push({ path: 'key', code: 'invalid_key' });
  const name = cleanName(input.name);
  if (name === '') issues.push({ path: 'name', code: 'required' });
  else if (name.length > NAME_MAX) issues.push({ path: 'name', code: 'too_long' });
  if (!between(input.graceDays, 0, DAYS_MAX)) {
    issues.push({ path: 'graceDays', code: 'out_of_range' });
  }
  if (!between(input.shutDays, Math.max(0, input.graceDays), SHUT_DAYS_MAX)) {
    issues.push({ path: 'shutDays', code: 'out_of_range' });
  }
  if (!between(input.trialReadonlyDays, 0, DAYS_MAX)) {
    issues.push({ path: 'trialReadonlyDays', code: 'out_of_range' });
  }
  for (const field of ['reminderDays', 'trialReminderDays'] as const) {
    const days = input[field];
    if (days.length > REMINDERS_MAX) issues.push({ path: field, code: 'too_many' });
    days.forEach((day, i) => {
      if (!between(day, 0, DAYS_MAX)) issues.push({ path: `${field}.${i}`, code: 'out_of_range' });
    });
  }
  input.readonlyFeatures?.forEach((key, i) => {
    if (!TENANT_FEATURES.has(key)) {
      issues.push({ path: `readonlyFeatures.${i}`, code: 'unknown_feature' });
    }
  });
  if (input.expectedUpdatedAt !== 'new' && Number.isNaN(Date.parse(input.expectedUpdatedAt))) {
    issues.push({ path: 'expectedUpdatedAt', code: 'invalid_date' });
  }
  return issues;
}

export const billingPoliciesList = impl.billingPolicies.list.handler(async () => ({
  policies: await listPolicies(),
}));

export const billingPoliciesSave = impl.billingPolicies.save.handler(
  async ({ input, context, errors }) => {
    refuse(errors, policySaveIssues(input));
    const values = [
      input.key,
      cleanName(input.name),
      input.graceDays,
      input.shutDays,
      input.trialReadonlyDays,
      // Reminders after a failed payment ascending, before a trial ends descending, each day once.
      [...new Set(input.reminderDays)].sort((a, b) => a - b),
      [...new Set(input.trialReminderDays)].sort((a, b) => b - a),
      input.readonlyFeatures === null ? null : [...new Set(input.readonlyFeatures)].sort(),
      UUID.test(context.staff.staffId) ? context.staff.staffId : null,
    ];
    await authDb('admin').transaction(async (tx) => {
      const [current] = await tx.query<{ updated_at: string }>(
        `select ${UPDATED_AT} as updated_at from platform.billing_policy b where b.key = $1
            for update`,
        [input.key],
      );
      if (input.expectedUpdatedAt === 'new') {
        if (current) conflict(errors, 'policy_exists');
        const [made] = await tx.query(
          `insert into platform.billing_policy
                  (key, name, grace_days, shut_days, trial_readonly_days, reminder_days,
                   trial_reminder_days, readonly_features, updated_by)
           values ($1, $2, $3, $4, $5, $6::int[], $7::int[], $8::text[], $9::uuid)
           on conflict (key) do nothing
           returning key`,
          values,
        );
        if (!made) conflict(errors, 'policy_exists');
      } else {
        if (!current) refuse(errors, [{ path: 'key', code: 'unknown_policy' }]);
        const expected = new Date(input.expectedUpdatedAt).toISOString();
        if (current?.updated_at !== expected) conflict(errors, 'stale');
        await tx.query(
          `update platform.billing_policy
              set name = $2, grace_days = $3, shut_days = $4, trial_readonly_days = $5,
                  reminder_days = $6::int[], trial_reminder_days = $7::int[],
                  readonly_features = $8::text[], updated_by = $9::uuid, updated_at = now()
            where key = $1`,
          values,
        );
      }
      await context.audit.record(tx, { target: `billing_policy:${input.key}` });
    });
    const saved = await readPolicy(input.key);
    if (!saved) throw new Error(`billing policy ${input.key} is gone after its save`);
    return saved;
  },
);
