// Helpers of the request-path tests.
import { contract, eachProcedure, type ProcedureMeta } from '@erp/api-contract';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';

export const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

export const APP_HOST = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;

/** A plan with exactly these feature keys. */
export async function seedPlan(features: string[]): Promise<string> {
  const key = unique('plan');
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.plans (key, name) values ($1, $1)', [key]);
    for (const feature of features) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        feature,
      ]);
      await c.query('insert into platform.plan_features (plan_key, feature_key) values ($1, $2)', [
        key,
        feature,
      ]);
    }
  });
  return key;
}

/** Starts the non-payment clock far enough back that the grace period is over. */
export async function lockTenant(tenantId: string): Promise<void> {
  const longAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
  await platformApi('migrator').billing_set_past_due(tenantId, longAgo);
}

export async function closeTenant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query("update platform.tenants set status = 'closed' where id = $1", [tenantId]),
  );
}

export interface ContractProcedure {
  /** `records.list`. */
  name: string;
  meta: ProcedureMeta;
}

/**
 * Every procedure of the tenant API with its meta, in the order of `contractToJson` and without the
 * JSON Schema of each input and output, which that also builds and nobody reads here.
 */
export const allProcedures: ContractProcedure[] = [];
eachProcedure(contract, (path, procedure) => {
  const { meta } = (procedure as unknown as { '~orpc': { meta: ProcedureMeta } })['~orpc'];
  allProcedures.push({ name: path.join('.'), meta });
});
