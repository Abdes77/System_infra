// Helpers of the plan and billing-policy tests: unique keys, reads of the platform tables on the
// migrator role, and the removal of what a test made (the track adds no plan, Q6.46).
import { withConn } from '@erp/db/testing';
import { expect } from 'vitest';

export { staffAuditRows, unique } from '../overrides/support.ts';

export const sql = <T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => withConn('migrator', 'platform', (c) => c.query(text, params)) as Promise<T[]>;

/** A key a test may use for a plan or a policy: lower case, unique, at most 40 characters. */
export const testKey = (prefix: string): string =>
  `${prefix}-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** The issues of a `VALIDATION` answer. */
export function issuesOf(res: { status: number; data: unknown }): { path: string; code: string }[] {
  expect(res.status, JSON.stringify(res.data)).toBe(422);
  return (res.data as { data: { issues: { path: string; code: string }[] } }).data.issues;
}

/**
 * Removes the plans and policies a test made: tenants on those plans move to `standard`, plans
 * stop naming the policies, then the rows go.
 */
export async function removeTestRows(plans: string[], policies: string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    // A new test database has no plan yet, unless another file made it.
    await c.query(
      `insert into platform.plans (key, name, public) values ('standard', 'Standard', true)
       on conflict (key) do nothing`,
    );
    await c.query('begin');
    try {
      await c.query(
        `update platform.tenants set plan_key = 'standard' where plan_key = any($1::text[])`,
        [plans],
      );
      await c.query('delete from platform.plan_features where plan_key = any($1::text[])', [plans]);
      await c.query('delete from platform.plans where key = any($1::text[])', [plans]);
      await c.query(
        'update platform.plans set billing_policy = null where billing_policy = any($1::text[])',
        [policies],
      );
      await c.query(
        'update platform.tenant_overrides set billing_policy = null where billing_policy = any($1::text[])',
        [policies],
      );
      await c.query('delete from platform.billing_policy where key = any($1::text[])', [policies]);
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}
