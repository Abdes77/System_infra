// What `pnpm seed:platform --start-values` adds to a new installation (docs/design/part-42.md 4.2):
// for now the first trial offer. The values are a first offer to test, not a rule: staff change them
// in the admin app, and what they made or changed is never written again. They stand here and
// nowhere else. This file imports only `trial-defaults.ts`, so a browser test can read it.
import { TRIAL_DEFAULTS, withTrialGuards } from '../../packages/config/src/trial-defaults.ts';

export const START_OFFERS = [
  {
    scope: 'plan',
    planKey: 'standard',
    code: null,
    days: 14,
    cardRequired: false,
    featuresOff: [...TRIAL_DEFAULTS.featuresOff],
    limits: withTrialGuards({ seats: 10, 'records.count': 10_000 }),
  },
];

/** The first staff owner who is not banned: who the offers are made in the name of. */
async function firstOwner(tx) {
  const [row] = await tx.unsafe(
    `select id from staff."user"
      where role_key = 'owner' and coalesce(banned, false) = false
      order by created_at, id limit 1`,
  );
  return row?.id;
}

/**
 * Adds each offer of `offers` (scope `plan`) whose plan has none, and answers per offer, in the
 * order of `offers`, `added` or `kept`; `{ noOwner: true }` when there is no staff owner, and then
 * it writes nothing. A plan that has a plan offer in whatever status keeps it as it is. `tx` is a
 * postgres.js transaction (anything with `.unsafe`): the lock taken per plan is the one a save of
 * staff takes (`trials.offers.save`) and is held until that transaction ends. `newId` makes the
 * id of an added offer.
 */
export async function seedStartOffers(tx, offers, newId) {
  const createdBy = await firstOwner(tx);
  if (createdBy === undefined) return { noOwner: true };
  const results = [];
  for (const offer of offers) {
    if (offer.scope !== 'plan') throw new Error(`seedStartOffers: unknown scope ${offer.scope}`);
    await tx.unsafe('select pg_advisory_xact_lock(hashtext($1))', [
      `trial_offer_plan:${offer.planKey}`,
    ]);
    const existing = await tx.unsafe(
      `select 1 from platform.trial_offers where scope = 'plan' and plan_key = $1 limit 1`,
      [offer.planKey],
    );
    if (existing.length > 0) {
      results.push('kept');
      continue;
    }
    await tx.unsafe(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, features_off, limits, created_by)
       values ($1, $2, $3, $4, $5, $6, $7::text[], $8::text::jsonb, $9)`,
      [
        newId(),
        offer.scope,
        offer.code,
        offer.planKey,
        offer.days,
        offer.cardRequired,
        offer.featuresOff,
        JSON.stringify(offer.limits),
        createdBy,
      ],
    );
    results.push('added');
  }
  return results;
}
