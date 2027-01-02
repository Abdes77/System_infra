// What offer-state.test.ts and offer-state-all.test.ts share (migration 5998): a plan, a policy and offers.
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid } from '../../src/testing.ts';

export type Row = Record<string, unknown>;
export const PLAN = 'offer_state_plan';
export const POLICY = 'offer-state-policy';
/** Overage on, an allowance of 100 tokens a month. */
export const OVERAGE = { 'ai.overage': 1, 'ai.tokens_month': 100 };
export const LIMITS = { seats: 3, 'records.count': 40 };

export interface OfferInput {
  days?: number | null;
  card?: boolean;
  limits?: Record<string, number>;
  featuresOff?: string[];
  kinds?: string[];
  nextFamily?: string;
}
/** One version of a card-less offer without an end, unless said otherwise; its id. */
export async function offer(c: SqlRunner, o: OfferInput = {}): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, features_off, limits, record_types,
        next_family, created_by)
     values ($1::uuid, 'campaign', $2, $3, $4::int, $5, $6::text[], $7::jsonb, $8::text[], $9::uuid,
             $10::uuid)`,
    [
      id,
      `state-${id.slice(-12)}`,
      PLAN,
      o.days === undefined ? null : o.days,
      o.card ?? false,
      o.featuresOff ?? ['domains.custom'],
      JSON.stringify(o.limits ?? LIMITS),
      o.kinds ?? null,
      o.nextFamily ?? null,
      uuid(),
    ],
  );
  return id;
}
/** The plan of the companies here, and a policy that one of two of them follows. */
export async function ground(c: SqlRunner): Promise<void> {
  await c.query('insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)', [
    PLAN,
    JSON.stringify(OVERAGE),
  ]);
  await c.query(
    `insert into platform.billing_policy
       (key, name, grace_days, shut_days, trial_readonly_days, reminder_days, readonly_features)
     values ($1, 'P', 5, 10, 7, '{1,2}', '{records.read}')`,
    [POLICY],
  );
}
