// A plan fixture for browser tests that need a workspace without a feature. `withPlan` moves the
// tenant of a host to a plan of its own with exactly the given features, runs the test body, and
// puts the tenant back (the same pattern as `builder-gates.spec.ts`). The server reads a tenant's
// plan with a delay of up to 30 s, so both moves wait until `me.get` shows the new feature list.
// A feature override of the tenant (the seed gives globex `builder.role_preview`,
// `builder.role_apps` and `builder.theme` that way) would add to the plan's list, so the
// tenant's feature overrides are set aside for the run and put back afterwards.
import { expect, type Page } from '@playwright/test';
import { literal, psql } from '../tools/db/lib.mjs';
import { call, tenantHost, unique } from './helpers';

const db = { db: 'erp_e2e' };

/** The features `me.get` lists for the signed-in user of `page` on `host`, sorted. */
async function featuresOf(page: Page, host: string): Promise<string[]> {
  const me = (await call(page, host, 'me.get')).data as { features?: string[] } | undefined;
  return [...(me?.features ?? [])].sort();
}

async function waitForFeatures(page: Page, host: string, features: string[]): Promise<void> {
  const wanted = [...features].sort();
  await expect
    .poll(() => featuresOf(page, host), { timeout: 45_000, intervals: [1000] })
    .toEqual(wanted);
}

/**
 * Runs `run` while the tenant of `host` is on a new plan with exactly `features`. `page` must be
 * signed in on `host`. Afterwards the tenant is back on its plan with its feature overrides, the
 * new plan is gone, and `me.get` lists the old features again.
 */
export async function withPlan(
  page: Page,
  host: string,
  features: string[],
  run: () => Promise<void>,
): Promise<void> {
  const hostname = host.split(':')[0] ?? host;
  const tenant = `(select tenant_id from platform.tenant_domains where hostname = ${literal(hostname)})`;
  const previous = psql(`select plan_key from platform.tenants where id = ${tenant}`, db);
  expect(previous).not.toBe('');
  const before = await featuresOf(page, host);
  const overrides = psql(
    `select features::text from platform.tenant_overrides where tenant_id = ${tenant}`,
    db,
  );
  const plan = unique('plan');
  try {
    psql(
      `update platform.tenant_overrides set features = '{}'::jsonb where tenant_id = ${tenant};
       insert into platform.plans (key, name) values (${literal(plan)}, 'Fixture');
       ${features
         .map(
           (f) =>
             `insert into platform.plan_features (plan_key, feature_key) values (${literal(plan)}, ${literal(f)});`,
         )
         .join('\n')}
       update platform.tenants set plan_key = ${literal(plan)} where id = ${tenant};`,
      db,
    );
    await waitForFeatures(page, host, features);
    await run();
  } finally {
    psql(
      `update platform.tenants set plan_key = ${literal(previous)} where id = ${tenant};
       ${overrides === '' ? '' : `update platform.tenant_overrides set features = ${literal(overrides)}::jsonb where tenant_id = ${tenant};`}
       delete from platform.plan_features where plan_key = ${literal(plan)};
       delete from platform.plans where key = ${literal(plan)};`,
      db,
    );
    await waitForFeatures(page, host, before);
  }
}

/**
 * Asserts that `page`, signed in on the workspace `basic`, has exactly the features of its plan
 * (e2e/README.md): `builder`, `core` and `org.units`. A test that needs no other set works there
 * and waits for no plan.
 */
export async function expectBasicPlan(page: Page): Promise<void> {
  expect(await featuresOf(page, tenantHost('basic'))).toEqual(['builder', 'core', 'org.units']);
}
