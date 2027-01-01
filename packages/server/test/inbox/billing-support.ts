// The billing states in which a company keeps its plan and loses features for now: a running trial whose
// offer switches some off (`trial_features_off`), and an unpaid bill under a policy that keeps only some
// (`readonly_features`). For the tests of what the open doors do meanwhile.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';

const DAY_MS = 86_400_000;
const offers: string[] = [];
const policies: string[] = [];

const platform = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

async function setBilling(
  tenantId: string,
  b: { trialEnds?: Date; offer?: string; pastDueSince?: Date } = {},
): Promise<void> {
  await platform(
    `insert into platform.tenant_billing
       (tenant_id, trial_ends_at, trial_offer_id, past_due_since, updated_at)
     values ($1::uuid, $2, $3::uuid, $4, now())
     on conflict (tenant_id) do update
       set trial_ends_at = excluded.trial_ends_at, trial_offer_id = excluded.trial_offer_id,
           past_due_since = excluded.past_due_since, updated_at = now()`,
    [tenantId, b.trialEnds ?? null, b.offer ?? null, b.pastDueSince ?? null],
  );
}

/** A trial runs for a week more, without `features` and with `limits` over the plan's; the plan and what was granted stay. */
export async function startTrialWithout(
  tenantId: string,
  features: readonly string[],
  limits: Record<string, number> = {},
): Promise<void> {
  const offer = newId();
  offers.push(offer);
  await platform(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, features_off, limits, created_by)
     values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3::text[], $5::jsonb, $4::uuid)`,
    [offer, `inbd-${offer.slice(-12)}`, [...features], newId(), JSON.stringify(limits)],
  );
  await setBilling(tenantId, { trialEnds: new Date(Date.now() + 7 * DAY_MS), offer });
}

/** The trial is over and the company pays: every feature is back. */
export const endTrial = (tenantId: string): Promise<void> => setBilling(tenantId);

/** A bill unpaid for so many days: 15 is read-only, 31 is shut. */
export const unpaidFor = (tenantId: string, days: number): Promise<void> =>
  setBilling(tenantId, { pastDueSince: new Date(Date.now() - days * DAY_MS) });

/** A read-only workspace of this tenant keeps only `features` (null: the default policy, all). */
export async function keepWhenReadOnly(
  tenantId: string,
  features: readonly string[] | null,
): Promise<void> {
  let key: string | null = null;
  if (features !== null) {
    key = `inbd-${newId().slice(-12)}`;
    policies.push(key);
    await platform(
      'insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2::text[])',
      [key, [...features]],
    );
  }
  await platform(
    `insert into platform.tenant_overrides (tenant_id, billing_policy) values ($1::uuid, $2)
     on conflict (tenant_id) do update set billing_policy = excluded.billing_policy`,
    [tenantId, key],
  );
}

/** Takes away the offers and policies made here (a file's `afterAll`). */
export async function removeOffers(): Promise<void> {
  const [ids, keys] = [offers.splice(0), policies.splice(0)];
  await platform(
    `update platform.tenant_billing set trial_offer_id = null, trial_ends_at = null
      where trial_offer_id = any($1::uuid[])`,
    [ids],
  );
  await platform('delete from platform.trial_offers where id = any($1::uuid[])', [ids]);
  await platform(
    'update platform.tenant_overrides set billing_policy = null where billing_policy = any($1::text[])',
    [keys],
  );
  await platform('delete from platform.billing_policy where key = any($1::text[])', [keys]);
}
