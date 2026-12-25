// A tenant the meter job can report for (`platform_api.meter_subscribed`): one current subscription
// with a customer and an id at the payment provider. For the tests of the callers of a model.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';

/** The limits of a plan whose AI use beyond `allowance` tokens a month is billed. */
export const billedBeyond = (allowance: number) => ({
  'ai.tokens_month': allowance,
  'ai.overage': 1,
  'limits.enforce': 1,
});

/** Gives the tenant a paid subscription. */
export async function subscribe(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into auth.subscription (id, plan, reference_id, stripe_customer_id,
                                      stripe_subscription_id, status, seats, period_start)
       values ($1::uuid, 'standard', $2::uuid, $3, $4, 'active', 1, now() - interval '1 day')`,
      [newId(), tenantId, `cus_${newId()}`, `sub_${newId()}`],
    ),
  );
}
