// What `pnpm seed:platform --start-values` adds to a new installation (docs/design/part-42.md 4.2): a
// plan without a price, the first trial offer, and an offer without an end as a draft, which is given
// to nobody until staff publish it. The values are first offers to test, not a rule: staff change them
// in the admin app, and what they made or changed is never written again. They stand here and
// nowhere else. This file imports only `trial-defaults.ts`, so a browser test can read it.
import { TRIAL_DEFAULTS, withTrialGuards } from '../../packages/config/src/trial-defaults.ts';

export const START_PLANS = [
  {
    key: 'limited',
    name: 'Limited',
    public: false,
    // `billing.self_service`: whoever pays chooses a paid plan on `/billing` without asking anybody.
    features: ['core', 'billing.self_service', 'records.csv', 'records.search'],
  },
];

/** `days` null: no end. What an offer leaves out is the default of its column. */
export const START_OFFERS = [
  {
    scope: 'plan',
    planKey: 'standard',
    code: null,
    days: 14,
    cardRequired: false,
    featuresOff: [...TRIAL_DEFAULTS.featuresOff],
    limits: withTrialGuards({ seats: 10, 'records.count': 10_000 }),
    status: 'active',
  },
  {
    scope: 'campaign',
    planKey: 'limited',
    code: 'start-free',
    days: null,
    cardRequired: false,
    featuresOff: [],
    limits: withTrialGuards({
      'limits.enforce_quotas': 1,
      seats: 2,
      'records.count': 500,
      'storage.bytes': 1_073_741_824,
      'email.external': 0,
      'ai.tokens_month': 0,
    }),
    recordTypes: ['contact', 'task'],
    title: { en: 'Free' },
    description: {
      en: 'For two people, with up to 500 records. It has no end and needs no card.',
    },
    status: 'draft',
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
 * Adds each plan of `plans` whose key is new, with its features, and answers per plan `added` or
 * `kept`. A plan that is there stays as staff made it, its features too. The features must exist.
 */
export async function seedStartPlans(tx, plans) {
  const results = [];
  for (const plan of plans) {
    const [made] = await tx.unsafe(
      `insert into platform.plans (key, name, public) values ($1, $2, $3)
       on conflict (key) do nothing returning key`,
      [plan.key, plan.name, plan.public],
    );
    if (made !== undefined) {
      await tx.unsafe(
        `insert into platform.plan_features (plan_key, feature_key)
         select $1, f.key from unnest($2::text[]) as f (key)`,
        [plan.key, plan.features],
      );
    }
    results.push(made === undefined ? 'kept' : 'added');
  }
  return results;
}

/** What makes an offer of this scope one of its kind: the lock a save of staff takes, and the rows. */
const SAME = {
  plan: (offer) => ({
    lock: `trial_offer_plan:${offer.planKey}`,
    where: `scope = 'plan' and plan_key = $1`,
    value: offer.planKey,
  }),
  campaign: (offer) => ({
    lock: `trial_offer_code:${offer.code}`,
    where: 'code = $1',
    value: offer.code,
  }),
};

const json = (value) => (value == null ? null : JSON.stringify(value));

/**
 * Adds each offer of `offers` that is missing and answers per offer, in the order of `offers`,
 * `added` or `kept`; `{ noOwner: true }` when there is no staff owner, and then it writes nothing. A
 * plan offer is there when its plan has one, a campaign's when an offer has its code: in whatever
 * status, and it stays as it is. `tx` is a postgres.js transaction (anything with `.unsafe`): the
 * locks are the ones a save of staff takes (`trials.offers.save`), all of plans before those of codes
 * (the order of `4201_offers.sql`), and are held until that transaction ends. `newId` makes the id of
 * an added offer.
 */
export async function seedStartOffers(tx, offers, newId) {
  const createdBy = await firstOwner(tx);
  if (createdBy === undefined) return { noOwner: true };
  const unknown = offers.find((offer) => !Object.hasOwn(SAME, offer.scope));
  if (unknown) throw new Error(`seedStartOffers: unknown scope ${unknown.scope}`);
  const results = new Map();
  const ordered = Object.keys(SAME).flatMap((scope) => offers.filter((o) => o.scope === scope));
  for (const offer of ordered) {
    const same = SAME[offer.scope](offer);
    await tx.unsafe('select pg_advisory_xact_lock(hashtext($1))', [same.lock]);
    const existing = await tx.unsafe(
      `select 1 from platform.trial_offers where ${same.where} limit 1`,
      [same.value],
    );
    if (existing.length > 0) {
      results.set(offer, 'kept');
      continue;
    }
    await tx.unsafe(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, features_off, limits, record_types, title,
          description, status, created_by)
       values ($1, $2, $3, $4, $5, $6, $7::text[], $8::text::jsonb, $9::text[], $10::text::jsonb,
               $11::text::jsonb, $12, $13)`,
      [
        newId(),
        offer.scope,
        offer.code,
        offer.planKey,
        offer.days,
        offer.cardRequired,
        offer.featuresOff,
        JSON.stringify(offer.limits),
        offer.recordTypes ?? null,
        json(offer.title),
        json(offer.description),
        offer.status,
        createdBy,
      ],
    );
    results.set(offer, 'added');
  }
  return offers.map((offer) => results.get(offer));
}
