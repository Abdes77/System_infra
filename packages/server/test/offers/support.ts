// Offers of these suites' own (TOF1S07a): a company on a trial of an offer with these kinds of
// record, limits and features, written as staff and the signup would leave it.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { forgetOfferKinds } from '../../src/limits/offer-kinds.ts';

const DAY_MS = 86_400_000;

export interface OfferOfTest {
  kinds?: readonly string[] | null;
  limits?: Record<string, number>;
  featuresOff?: readonly string[];
  planKey?: string;
  /** Null: without an end. */
  days?: number | null;
}

/** Stores an offer without a card, of 14 days where `days` says nothing else; its id. */
export async function offerOf(offer: OfferOfTest): Promise<string> {
  const id = newId();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, features_off, limits, record_types, created_by)
       values ($1::uuid, 'campaign', $2, $3, $8::int, false, $4::text[], $5::jsonb, $6::text[], $7::uuid)`,
      [
        id,
        `offer-${id.slice(-12)}`,
        offer.planKey ?? 'standard',
        [...(offer.featuresOff ?? [])],
        JSON.stringify(offer.limits ?? {}),
        offer.kinds ? [...offer.kinds] : null,
        newId(),
        offer.days === undefined ? 14 : offer.days,
      ],
    ),
  );
  return id;
}

/** Puts the company on a running trial of the offer `id`, or off every offer (null). */
export async function putOn(tenantId: string, id: string | null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id, updated_at)
       values ($1::uuid, $2, $3::uuid, now())
       on conflict (tenant_id) do update
         set trial_ends_at = $2, trial_offer_id = $3::uuid, updated_at = now()`,
      [tenantId, id === null ? null : new Date(Date.now() + 10 * DAY_MS), id],
    ),
  );
  forgetOfferKinds(tenantId);
}

/** A running trial whose offer names these kinds of record; its id. */
export async function onKinds(tenantId: string, kinds: readonly string[]): Promise<string> {
  const id = await offerOf({ kinds });
  await putOn(tenantId, id);
  return id;
}
