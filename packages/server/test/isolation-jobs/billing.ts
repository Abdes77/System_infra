// Isolation entry of the job `billing.price-notice` (packages/server/src/jobs/billing-price-notice.ts; see
// README.md). Staff gave A, B and C a price each, of a plan of this file's own. The events name A's, B's and
// C's row; `produced` asserts that A's owner was told of A's, and B's and C's rows are as they were: nobody was
// told of them, and the suite compares everything else of B and C.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { readFakeInbox } from '../../src/adapters/email.ts';
import type { JobCaseEvent, JobInputs } from './types.ts';

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** The row of each tenant. */
const grants = new Map<string, string>();
const grantOf = (tenantId: string): string => grants.get(tenantId) ?? '';
/** Who was responsible for payment in A before the case, which is put back after it. */
let payerBefore: string | null = null;

async function plant(tenantId: string): Promise<void> {
  const [tenant] = await sql('select plan_key from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  const [line, id] = [newId(), newId()];
  await sql(
    `select platform_api.plan_price_add(
       $1::uuid, $2, 'us', false, 'EUR', 900, 'month', 'exclusive', null)`,
    [line, tenant?.plan_key],
  );
  await sql('select platform_api.plan_price_ready($1::uuid, $2)', [line, `price_${line}`]);
  const [runs] = await sql('select platform.tenant_subscription_now($1::uuid) as id', [tenantId]);
  await sql(
    `insert into platform.tenant_prices
       (id, tenant_id, price_id, stripe_subscription_id, reason, given_by)
     values ($1::uuid, $2::uuid, $3::uuid, $4, 'isolation', $1::uuid)`,
    [id, tenantId, line, runs?.id ?? null],
  );
  grants.set(tenantId, id);
}

async function told(tenantId: string): Promise<unknown> {
  const text = 'select told_at is not null as told from platform.tenant_prices where id = $1::uuid';
  return (await sql(text, [grantOf(tenantId)]))[0]?.told;
}

const notice = (tenantId: string, subscriptionId: string | null): JobCaseEvent => ({
  topic: 'billing.price_notice',
  payload: {
    grantId: grantOf(tenantId),
    subscriptionId,
    what: 'new',
    paid: { amountMinor: 1200, currency: 'EUR', interval: 'month', tax: 'exclusive' },
    users: 1,
  },
});

let subscription: string | null = null;
export const jobs: JobInputs = {
  'billing.price-notice': {
    setup: async ({ a, b, c }) => {
      for (const t of [a, b, c]) await plant(t.tenantId);
      const [row] = await sql(
        'select stripe_subscription_id as id from platform.tenant_prices where id = $1::uuid',
        [grantOf(a.tenantId)],
      );
      subscription = (row?.id as string | null | undefined) ?? null;
    },
    prepare: async ({ a }) => {
      const [was] = await sql(
        'select billing_user_id::text as "user" from platform.tenant_billing where tenant_id = $1::uuid',
        [a.tenantId],
      );
      payerBefore = (was?.user as string | null | undefined) ?? null;
      await sql(
        `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
         on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
        [a.tenantId, a.ownerId],
      );
    },
    events: ({ a, b, c }) => [
      notice(a.tenantId, subscription),
      notice(b.tenantId, subscription),
      notice(c.tenantId, null),
    ],
    produced: async ({ a, b, c }) => {
      const [owner] = await sql('select email from auth."user" where id = $1::uuid', [a.ownerId]);
      const mails = (await readFakeInbox(String(owner?.email))).filter((m) =>
        m.text.includes('€9.00'),
      );
      const seen = [await told(a.tenantId), await told(b.tenantId), await told(c.tenantId)];
      await sql(
        'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
        [a.tenantId, payerBefore],
      );
      if (mails.length !== 1 || seen.join() !== 'true,false,false') {
        throw new Error(`billing.price-notice told ${seen.join()}, ${mails.length} mails to A`);
      }
      return mails;
    },
  },
};
