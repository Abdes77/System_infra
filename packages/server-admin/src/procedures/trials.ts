// `trials.*` (docs/design/part-06.md 2.15, 3.3 and 4.3, requirements Q6.34 and Q6.35): staff make
// and end trial offers and extend a card-less trial. Reads need `tenants.read`; offer writes need
// `plans.write`; `extend` needs `billing.override`. Each write is one transaction of
// `authDb('admin')` with its `platform.staff_audit` row (target `trial_offer:<id>`, or
// `tenant:<id>` for `extend`, the detail holding the reason), as `plans.ts` does. The checks of
// an offer are `VALIDATION` issues; the second active offer of a plan is `CONFLICT`
// (`plan_offer_exists`), a code that is taken `CONFLICT` (`code_taken`). `uses` belongs to the
// signup and is never written here. An edit with `expectedVersion` (../row-version.ts) is compared
// under the offer's locks: `CONFLICT` with reason `stale` when somebody changed the offer since
// it was read; without it the edit overwrites. No save leaves an offer without a guard against abuse
// of a trial: a limit of `TRIAL_DEFAULTS` that is absent is stored with its default, because in a
// trial an absent limit is the plan's own value (`applyTrial`), often none at all.
//
// A row is a version of an offer (TOF1S06b, docs/design/part-42.md 3.4): what a published one gives is
// never changed, and the database refuses it (4202). A save with other content inserts a version, which
// takes `offered` from the one before it; `reoffer` gives `offered` back to an earlier one. `maxUses`,
// `validUntil` and the end are written to one row, and the triggers of 4201 write them to the family.
// The price of an offer (TOF3S04c) is content too. Stripe is asked about it before the transaction, by a save
// that publishes, changes or opens an offer again and by `reoffer`; either is `stale` when the price under the
// lock is another than the one asked about. A save of the numbers alone asks nothing.
//
// Locks (the header of 4201 is the order): the plan's row, `trial_offer_plan:<plan>`,
// `trial_offer_code:<code>`, the family, its rows. The input names the first three; the family is read
// without a lock first, which is safe because no row ever changes its family. Everything else is read
// under the locks.
import type { Overrides, TrialOffer, TrialOfferSaveInput } from '@erp/api-contract-admin';
import { FEATURES, KEY_PATTERN, TRIAL_DEFAULTS, withTrialGuards } from '@erp/config';
import { authDb, platformApi, type SqlRunner, storedMap } from '@erp/db';
import { newId } from '@erp/db/id';
import { sameValue } from '@erp/settings-registry';
import { storableText } from '../audit.ts';
import { type OfferPriceProblem, offerPriceProblem } from '../prices/index.ts';
import { type OfferContent, offerContent, offerFields, offerVersion } from '../row-version.ts';
import { lockTenant } from '../tenant-lock.ts';
import { impl } from './base.ts';
import { LIMIT_KEY } from './limit-key.ts';
import { cleanReason, futureTime, readOverrides, reasonIssues } from './overrides.ts';
import { conflict, type Issue, LANGUAGE_TAG, PLAN_KEY, refuse } from './plans.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The pattern of a campaign code (design 3.3). */
const CODE = /^[a-z0-9-]{4,40}$/;
/**
 * The shortest code staff may give an offer now (TUI08S14): four characters are guessed. A shorter one
 * that is stored goes on working and may stay when its offer is edited; the column takes it as before.
 */
const NEW_CODE_MIN = 8;
/** An address: one `@`, no spaces, a dot in the domain; the sign-in library checks the rest. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX = 254;
const DAYS_MIN = 1;
const DAYS_MAX = 90;
const MAX_USES_MAX = 1_000_000;
const LIMIT_MAX = Number.MAX_SAFE_INTEGER;
const KINDS_MAX = 50;
const PER_PERSON_MAX = 1000;
const TITLE_MAX = 80;
const DESCRIPTION_MAX = 600;
/** The feature keys an offer may switch off: every key but the staff API's. */
const TENANT_FEATURES: ReadonlySet<string> = new Set(
  FEATURES.map((f) => f.key).filter((key) => key !== 'admin.core'),
);
/** The export of records: an offer without an end is made only where it stays possible. */
const EXPORT_FEATURE = 'records.csv';
type OfferRow = {
  id: string;
  scope: TrialOffer['scope'];
  code: string | null;
  plan_key: string;
  email: string | null;
  days: number | null;
  card_required: boolean;
  features_off: string[];
  limits: unknown;
  max_uses: number | null;
  uses: number;
  valid_until: Date | null;
  status: TrialOffer['status'];
  created_by: string;
  created_at: Date;
  family: string;
  offered: boolean;
  record_types: string[] | null;
  next_family: string | null;
  per_person: number;
  title: Record<string, string> | null;
  description: Record<string, string> | null;
  price_id: string | null;
  price: TrialOffer['price'];
};
/** An offer as it is read here: with the fields an answer may leave out. */
type Version = TrialOffer & { family: string; offered: boolean };

const OFFER_SELECT = `
  select id::text as id, scope, code, plan_key, email, days, card_required, features_off, limits,
         max_uses, uses, valid_until, status, created_by::text as created_by, created_at,
         family::text as family, offered, record_types, next_family::text as next_family, per_person,
         title, description, price_id::text as price_id,
         (select jsonb_build_object('id', l.id, 'amountMinor', l.amount_minor, 'currency', l.currency,
                                    'interval', l."interval", 'tax', l.tax, 'inUse', l.in_use)
            from platform.plan_prices l where l.id = trial_offers.price_id) as price
    from platform.trial_offers`;

const iso = (value: Date | null): string | null => (value === null ? null : value.toISOString());

/** The limits as a trial takes them (`applyTrial`): of a value that is no map, the guards too. */
const limitsOf = (row: OfferRow): Record<string, number> => {
  const { map, sound } = storedMap<number>(row.limits, 'trial_offers.limits', row.id);
  return sound && map ? map : withTrialGuards(map ?? {});
};

const toOffer = (row: OfferRow): Version => {
  const offer = {
    id: row.id,
    scope: row.scope,
    code: row.code,
    planKey: row.plan_key,
    email: row.email,
    // Left out: no end. The contract says it so, since its type is not to say null as well.
    ...(row.days === null ? {} : { days: row.days }),
    cardRequired: row.card_required,
    featuresOff: row.features_off,
    limits: limitsOf(row),
    maxUses: row.max_uses,
    uses: Number(row.uses),
    validUntil: iso(row.valid_until),
    status: row.status,
    createdBy: row.created_by,
    createdAt: new Date(row.created_at).toISOString(),
    family: row.family,
    offered: row.offered,
    recordTypes: row.record_types,
    nextFamily: row.next_family,
    perPerson: row.per_person,
    title: row.title,
    description: row.description,
    priceId: row.price_id,
    price: row.price ?? null,
  };
  return { ...offer, version: offerVersion(offer) };
};

/** The version `id`, read without a lock; null when there is none. */
async function findOffer(id: string, conn: SqlRunner): Promise<Version | null> {
  const [row] = await conn.query<OfferRow>(`${OFFER_SELECT} where id = $1::uuid`, [id]);
  return row ? toOffer(row) : null;
}

async function readOffer(id: string, conn: SqlRunner): Promise<Version> {
  const offer = await findOffer(id, conn);
  if (!offer) throw new Error(`trial offer ${id} is gone in its own transaction`);
  return offer;
}

/**
 * The version `id`, with the family and all its rows locked until the transaction ends (10 and 11 of
 * the order in 4201); null when there is none. The plan and the code are locked before, by the caller.
 */
async function lockOffer(tx: SqlRunner, id: string): Promise<Version | null> {
  const [known] = await tx.query<{ family: string }>(
    'select family::text as family from platform.trial_offers where id = $1::uuid',
    [id],
  );
  if (!known) return null;
  await tx.query('select platform.trial_offer_family_lock($1::uuid)', [known.family]);
  const rows = await tx.query<OfferRow>(
    `${OFFER_SELECT} where family = $1::uuid order by id for no key update`,
    [known.family],
  );
  const row = rows.find((r) => r.id === id.toLowerCase());
  return row ? toOffer(row) : null;
}

/** Makes `id` the version of its family that a new visitor gets: first none is, then this one. */
async function offerOnly(tx: SqlRunner, family: string, id: string | null): Promise<void> {
  await tx.query(
    `update platform.trial_offers set offered = false
      where family = $1::uuid and offered and id is distinct from $2::uuid`,
    [family, id],
  );
  if (id === null) return;
  await tx.query(
    'update platform.trial_offers set offered = true where id = $1::uuid and not offered',
    [id],
  );
}

/** What differs between two versions, or between an offer before and after a save, by field. */
function differences(before: Version, after: Version): Record<string, unknown> {
  const [from, to] = [offerFields(before), offerFields(after)];
  return Object.fromEntries(
    (Object.keys(to) as (keyof typeof to)[])
      .filter((field) => !sameValue(from[field], to[field]))
      .map((field) => [field, { from: from[field], to: to[field] }]),
  );
}

export const trialsOffersList = impl.trials.offers.list.handler(async ({ input }) => {
  const rows = await authDb('admin').query<OfferRow>(
    `${OFFER_SELECT}
      where ($1::text is null or scope = $1)
        and ($2::text is null or status = $2)
        and ($3::text is null or plan_key = $3)
      order by created_at desc, id`,
    [input.scope ?? null, input.status ?? null, input.planKey ?? null],
  );
  return { offers: rows.map(toOffer) };
});

/** The issues of a `trials.offers.save` input that need no database. */
function offerIssues(input: TrialOfferSaveInput): Issue[] {
  const issues: Issue[] = [];
  const code = input.code == null ? null : input.code.trim().toLowerCase();
  if (input.scope === 'campaign') {
    if (code === null || code === '') issues.push({ path: 'code', code: 'required' });
    else if (!CODE.test(code)) issues.push({ path: 'code', code: 'invalid_code' });
  } else if (code !== null && code !== '') issues.push({ path: 'code', code: 'not_allowed' });
  const email = input.email == null ? null : input.email.trim().toLowerCase();
  if (input.scope === 'prospect') {
    if (email === null || email === '') issues.push({ path: 'email', code: 'required' });
    else if (email.length > EMAIL_MAX || !EMAIL.test(email)) {
      issues.push({ path: 'email', code: 'invalid_email' });
    }
  } else if (email !== null && email !== '') issues.push({ path: 'email', code: 'not_allowed' });
  if (!PLAN_KEY.test(input.planKey)) issues.push({ path: 'planKey', code: 'unknown_plan' });
  if (input.days === null) {
    // A card is charged at the end of the days, so an offer with one has an end.
    if (input.cardRequired) issues.push({ path: 'days', code: 'required' });
  } else if (input.days < DAYS_MIN || input.days > DAYS_MAX) {
    issues.push({ path: 'days', code: 'out_of_range' });
  }
  for (const key of input.featuresOff ?? []) {
    if (!TENANT_FEATURES.has(key)) issues.push({ path: 'featuresOff', code: 'unknown_feature' });
  }
  for (const [key, value] of Object.entries(input.limits ?? {})) {
    if (!LIMIT_KEY.test(key)) issues.push({ path: `limits.${key}`, code: 'invalid_key' });
    else if (value < 0 || value > LIMIT_MAX) {
      issues.push({ path: `limits.${key}`, code: 'out_of_range' });
    }
  }
  if (input.maxUses != null && (input.maxUses < 1 || input.maxUses > MAX_USES_MAX)) {
    issues.push({ path: 'maxUses', code: 'out_of_range' });
  }
  if (typeof input.validUntil === 'string' && Number.isNaN(new Date(input.validUntil).getTime())) {
    issues.push({ path: 'validUntil', code: 'invalid_date' });
  }
  const kinds = input.recordTypes;
  if (kinds != null) {
    if (kinds.length === 0) issues.push({ path: 'recordTypes', code: 'required' });
    if (kinds.length > KINDS_MAX) issues.push({ path: 'recordTypes', code: 'too_many' });
    if (new Set(kinds).size < kinds.length) issues.push({ path: 'recordTypes', code: 'duplicate' });
    if (!kinds.every((key) => KEY_PATTERN.test(key))) {
      issues.push({ path: 'recordTypes', code: 'invalid_key' });
    }
  }
  if (input.nextFamily != null && !UUID.test(input.nextFamily)) {
    issues.push({ path: 'nextFamily', code: 'invalid_id' });
  }
  if (input.priceId != null && !UUID.test(input.priceId)) {
    issues.push({ path: 'priceId', code: 'invalid_id' });
  }
  if (input.perPerson !== undefined && (input.perPerson < 1 || input.perPerson > PER_PERSON_MAX)) {
    issues.push({ path: 'perPerson', code: 'out_of_range' });
  }
  for (const [field, max] of [
    ['title', TITLE_MAX],
    ['description', DESCRIPTION_MAX],
  ] as const) {
    for (const [tag, text] of Object.entries(input[field] ?? {})) {
      const path = `${field}.${tag}`;
      if (!LANGUAGE_TAG.test(tag)) issues.push({ path, code: 'invalid_language' });
      else if (text.trim().length > max) issues.push({ path, code: 'too_long' });
    }
  }
  return [...new Map(issues.map((i) => [`${i.path}:${i.code}`, i])).values()];
}

/** A text by language as it is stored: trimmed, a language without a text left out; null: none. */
function cleanWords(words: Record<string, string> | null): Record<string, string> | null {
  const kept = Object.entries(words ?? {})
    .map(([tag, text]) => [tag, storableText(text.trim())] as const)
    .filter(([, text]) => text !== '');
  return kept.length > 0 ? Object.fromEntries(kept) : null;
}

/** What the offer gives after the save: what is left out an edit keeps, and a new offer has the default. */
function contentOf(input: TrialOfferSaveInput, existing: Version | null): OfferContent {
  const { recordTypes, nextFamily, title, description, priceId } = input;
  // `[]` is a decision of staff; a missing guard is not.
  const featuresOff = input.featuresOff ?? existing?.featuresOff ?? TRIAL_DEFAULTS.featuresOff;
  const kinds = recordTypes === undefined ? existing?.recordTypes : recordTypes;
  return {
    ...(input.days === null ? {} : { days: input.days }),
    cardRequired: input.cardRequired,
    featuresOff: [...new Set(featuresOff)].sort(),
    limits: withTrialGuards(input.limits ?? existing?.limits ?? {}),
    recordTypes: kinds ? [...kinds].sort() : null,
    nextFamily:
      (nextFamily === undefined ? existing?.nextFamily : nextFamily)?.toLowerCase() ?? null,
    perPerson: input.perPerson ?? existing?.perPerson ?? 1,
    title: title === undefined ? (existing?.title ?? null) : cleanWords(title),
    description:
      description === undefined ? (existing?.description ?? null) : cleanWords(description),
    priceId: (priceId === undefined ? existing?.priceId : priceId)?.toLowerCase() ?? null,
  };
}

type Column = [name: string, value: unknown, type: string];

const contentColumns = (content: OfferContent): Column[] => [
  ['days', content.days ?? null, 'int'],
  ['card_required', content.cardRequired, 'boolean'],
  ['features_off', content.featuresOff, 'text[]'],
  ['limits', JSON.stringify(content.limits), 'text::jsonb'],
  ['record_types', content.recordTypes ?? null, 'text[]'],
  ['next_family', content.nextFamily ?? null, 'uuid'],
  ['per_person', content.perPerson ?? 1, 'int'],
  ['title', content.title ? JSON.stringify(content.title) : null, 'text::jsonb'],
  ['description', content.description ? JSON.stringify(content.description) : null, 'text::jsonb'],
  ['price_id', content.priceId ?? null, 'uuid'],
];

async function insertOffer(tx: SqlRunner, columns: Column[]): Promise<void> {
  await tx.query(
    `insert into platform.trial_offers (${columns.map((c) => c[0]).join(', ')})
     values (${columns.map((c, i) => `$${i + 1}::${c[2]}`).join(', ')})`,
    columns.map((c) => c[1]),
  );
}

async function updateOffer(tx: SqlRunner, id: string, columns: Column[]): Promise<void> {
  await tx.query(
    `update platform.trial_offers
        set ${columns.map((c, i) => `${c[0]} = $${i + 2}::${c[2]}`).join(', ')}
      where id = $1::uuid`,
    [id, ...columns.map((c) => c[1])],
  );
}

/** What of an offer never changes once it is published, for an edit that names another value. */
function immutableIssues(
  before: Version,
  after: Pick<TrialOffer, 'scope' | 'code' | 'email' | 'planKey' | 'status'>,
): Issue[] {
  const fixed =
    before.scope === after.scope ? (['code', 'email', 'planKey'] as const) : (['scope'] as const);
  return [
    ...fixed.filter((field) => before[field] !== after[field]),
    ...(after.status === 'draft' ? ['status'] : []),
  ].map((path) => ({ path, code: 'immutable' }));
}

/** The issues of what an offer is to give that need the database; the plan's row is locked. */
async function contentIssues(
  tx: SqlRunner,
  planKey: string,
  content: OfferContent,
  family: string | null,
): Promise<Issue[]> {
  const issues = await planIssues(tx, planKey, content);
  if (content.nextFamily != null) {
    const [next] = await tx.query(
      `select 1 from platform.trial_offers where family = $1::uuid and status = 'active' limit 1`,
      [content.nextFamily],
    );
    if (content.nextFamily === family) issues.push({ path: 'nextFamily', code: 'not_allowed' });
    else if (!next) issues.push({ path: 'nextFamily', code: 'unknown_offer' });
  }
  return issues;
}

/**
 * What an offer may not give on its plan as that is now, so it is asked each time an offer, or a version
 * of it, is to be given to new visitors:
 *
 * - One without an end always leaves the export (`no_export`): a company may stay on it for good.
 * - One with a card is sold with the seats it allows, never with more users than the fewest seats its plan
 *   sells: whoever buys that many would be refused at the signup (`offer_seats`). One without a card, or
 *   without a number of users of its own, is free of this.
 */
async function planIssues(
  tx: SqlRunner,
  planKey: string,
  content: Pick<OfferContent, 'days' | 'featuresOff' | 'cardRequired' | 'limits'>,
): Promise<Issue[]> {
  const issues: Issue[] = [];
  const [plan] = await tx.query<{ seat_min: number; exports: boolean }>(
    `select p.seat_min, exists (select 1 from platform.plan_features f
                                 where f.plan_key = p.key and f.feature_key = $2) as exports
       from platform.plans p where p.key = $1`,
    [planKey, EXPORT_FEATURE],
  );
  if (content.days === undefined) {
    if (!plan?.exports || content.featuresOff.includes(EXPORT_FEATURE)) {
      issues.push({ path: 'days', code: 'no_export' });
    }
  }
  const { seats } = content.limits;
  if (content.cardRequired && typeof seats === 'number' && plan && seats > plan.seat_min) {
    issues.push({ path: 'limits.seats', code: 'card_seats' });
  }
  return issues;
}

/** What a save makes of the offer it finds. */
function planned(input: TrialOfferSaveInput, existing: Version | null) {
  const content = contentOf(input, existing);
  const status = input.status ?? existing?.status ?? 'active';
  const published = existing !== null && existing.status !== 'draft';
  const same = existing !== null && sameValue(offerContent(existing), offerContent(content));
  // One that had ended is to be given again, on a plan and at a price nobody looked at since.
  const opened = existing?.status === 'ended' && status === 'active';
  // What a published version gives already is not looked at again: it stays what it is.
  const kept = published && same && !opened;
  const priceDue = kept ? null : (content.priceId ?? null);
  return { content, status, published, same, opened, kept, priceDue };
}

/** The price that was asked about before the transaction, and what came of it; null: none was. */
interface PriceAsked {
  priceId: string | null;
  problem: OfferPriceProblem | null;
}

const askPrice = async (planKey: string, priceId: string | null): Promise<PriceAsked> => ({
  priceId,
  problem: priceId === null ? null : await offerPriceProblem(planKey, priceId),
});

/** The issue of the price that is due under the lock; `stale` when another one was asked about, or none. */
function priceIssues(
  errors: unknown,
  due: string | null,
  asked: PriceAsked,
  path: string,
): Issue[] {
  if (due === null) return [];
  if (due !== asked.priceId) conflict(errors, 'stale');
  return asked.problem ? [{ path, code: asked.problem }] : [];
}

/** For the log, what the two price ids under `changed` come to; nothing when the price stays. */
const priceChange = (before: Version | null, after: Version): Record<string, unknown> =>
  (before?.priceId ?? null) === (after.priceId ?? null)
    ? {}
    : { price: { from: before?.price ?? null, to: after.price ?? null } };

export const trialsOffersSave = impl.trials.offers.save.handler(
  async ({ input, context, errors }) => {
    if (input.id !== undefined && !UUID.test(input.id)) {
      refuse(errors, [{ path: 'id', code: 'invalid_id' }]);
    }
    if (input.id === undefined && input.expectedVersion !== undefined) {
      // A new offer has no version: whoever sends one means to edit an offer.
      refuse(errors, [{ path: 'expectedVersion', code: 'not_allowed' }]);
    }
    refuse(errors, offerIssues(input));
    const code = input.scope === 'campaign' ? (input.code as string).trim().toLowerCase() : null;
    const email = input.scope === 'prospect' ? (input.email as string).trim().toLowerCase() : null;
    const validUntil =
      typeof input.validUntil === 'string' ? new Date(input.validUntil).toISOString() : null;

    const before = input.id === undefined ? null : await findOffer(input.id, authDb('admin'));
    const asked = await askPrice(input.planKey, planned(input, before).priceDue);

    return authDb('admin').transaction(async (tx) => {
      // The plan row stays `active` while the offer is saved (a retire waits for this transaction).
      const [plan] = await tx.query<{ status: string }>(
        'select status from platform.plans where key = $1 for share',
        [input.planKey],
      );
      if (!plan) refuse(errors, [{ path: 'planKey', code: 'unknown_plan' }]);
      else if (plan.status !== 'active')
        refuse(errors, [{ path: 'planKey', code: 'plan_retired' }]);

      // The plan row's share lock does not keep two saves apart; these two do, so the second of two
      // concurrent saves sees the first and answers CONFLICT instead of hitting the unique indexes
      // `trial_offers_plan_offered_key` and `trial_offers_code_offered_key`. Taken before the offer is
      // read, whatever its status: a draft may be published while this save waits for its family.
      if (input.scope === 'plan') {
        await tx.query('select pg_advisory_xact_lock(hashtext($1))', [
          `trial_offer_plan:${input.planKey}`,
        ]);
      }
      if (code !== null) {
        await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`trial_offer_code:${code}`]);
      }

      let existing: Version | null = null;
      if (input.id !== undefined) {
        // The lock waits for another save of the offer and then reads what that save wrote, so of
        // two saves with one `expectedVersion` the second is stale.
        existing = await lockOffer(tx, input.id);
        if (!existing) refuse(errors, [{ path: 'id', code: 'unknown_offer' }]);
        if (
          input.expectedVersion !== undefined &&
          (existing?.version !== input.expectedVersion || !existing.offered)
        ) {
          conflict(errors, 'stale');
        }
      }
      const { content, status, published, same, opened, kept, priceDue } = planned(input, existing);
      if (existing && published) {
        const after = { scope: input.scope, code, email, planKey: input.planKey, status };
        refuse(errors, immutableIssues(existing, after));
      }
      if (code !== null && code.length < NEW_CODE_MIN && code !== existing?.code) {
        refuse(errors, [{ path: 'code', code: 'invalid_code' }]);
      }
      // One offer for a plan, and one for a code, among those a visitor can get.
      if (status === 'active') {
        const [other] = await tx.query(
          `select 1 from platform.trial_offers
            where status = 'active' and offered and family is distinct from $1::uuid
              and (code = $2::text or ($3::boolean and scope = 'plan' and plan_key = $4))
            limit 1`,
          [existing?.family ?? null, code, input.scope === 'plan', input.planKey],
        );
        if (other) conflict(errors, code === null ? 'plan_offer_exists' : 'code_taken');
      }

      // Making one version active makes its whole family so, and new visitors get the offered one: it is
      // that one which is looked at, so no other can be sent for it.
      if (opened && !existing?.offered) conflict(errors, 'stale');
      const ofPrice = priceIssues(errors, priceDue, asked, 'priceId');
      const ofContent = kept
        ? []
        : await contentIssues(tx, input.planKey, content, existing?.family ?? null);
      refuse(errors, [...ofContent, ...ofPrice]);
      const identity: Column[] = [
        ['scope', input.scope, 'text'],
        ['code', code, 'text'],
        ['plan_key', input.planKey, 'text'],
        ['email', email, 'text'],
      ];
      const numbers: Column[] = [
        ['max_uses', input.maxUses ?? null, 'int'],
        ['valid_until', validUntil, 'timestamptz'],
      ];
      const offerId = existing && (same || !published) ? existing.id : newId();
      if (existing && !published) {
        // First as it was sent, then published: the statement that does that changes nothing else.
        await updateOffer(tx, offerId, [...identity, ...contentColumns(content), ...numbers]);
        if (status !== 'draft') await updateOffer(tx, offerId, [['status', status, 'text']]);
      } else {
        if (offerId !== existing?.id) {
          if (existing) await offerOnly(tx, existing.family, null);
          await insertOffer(tx, [
            ['id', offerId, 'uuid'],
            ...identity,
            ...contentColumns(content),
            ...numbers,
            ['status', existing?.status ?? status, 'text'],
            ['created_by', context.staff.staffId, 'uuid'],
            // A new offer is the first version of a family of its own.
            ...(existing ? ([['family', existing.family, 'uuid']] as Column[]) : []),
          ]);
        }
        // A new version came with the numbers of its family; these go to all its versions.
        if (existing) await updateOffer(tx, offerId, [...numbers, ['status', status, 'text']]);
      }
      // Read before the commit, so the answered version is that of this save, never of a later one.
      const saved = await readOffer(offerId, tx);
      // The input in the audit row says neither the values of `limits` nor what was filled in.
      await context.audit.record(tx, {
        target: `trial_offer:${offerId}`,
        detail: {
          stored: { featuresOff: saved.featuresOff, limits: saved.limits },
          version: { from: existing?.id ?? null, to: offerId },
          ...(existing ? { changed: differences(existing, saved) } : {}),
          ...priceChange(existing, saved),
        },
      });
      return saved;
    });
  },
);

export const trialsOffersReoffer = impl.trials.offers.reoffer.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.id)) refuse(errors, [{ path: 'id', code: 'invalid_id' }]);
    // The version offered now is sold as it is: nothing is asked about its price.
    const priceDue = (of: Version | null) =>
      of?.status === 'active' && !of.offered ? (of.priceId ?? null) : null;
    const known = await findOffer(input.id, authDb('admin'));
    const asked = await askPrice(known?.planKey ?? '', priceDue(known));
    return authDb('admin').transaction(async (tx) => {
      // The plan and the code are those of the version offered now, so the locks that keep two saves apart
      // are not needed. The plan's row is held, before the family, for what is asked of it below.
      await tx.query(
        `select 1 from platform.plans where key =
           (select plan_key from platform.trial_offers where id = $1::uuid) for share`,
        [input.id],
      );
      const version = await lockOffer(tx, input.id);
      if (!version) throw errors.NOT_FOUND();
      if (version.status !== 'active') refuse(errors, [{ path: 'id', code: 'not_active' }]);
      refuse(errors, priceIssues(errors, priceDue(version), asked, 'id'));
      const [row] = await tx.query<OfferRow>(
        `${OFFER_SELECT} where family = $1::uuid and offered`,
        [version.family],
      );
      const before = row ? toOffer(row) : null;
      // Its plan may be another than when the version was made. What follows it is not asked for: the
      // signup names a next offer only while somebody can go on with it.
      if (before?.id !== version.id) {
        refuse(errors, await planIssues(tx, version.planKey, version));
      }
      await offerOnly(tx, version.family, version.id);
      await context.audit.record(tx, {
        target: `trial_offer:${version.id}`,
        detail: {
          version: { from: before?.id ?? null, to: version.id },
          changed: before ? differences(before, version) : {},
          ...priceChange(before, version),
        },
      });
      return readOffer(version.id, tx);
    });
  },
);

export const trialsOffersEnd = impl.trials.offers.end.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.id)) refuse(errors, [{ path: 'id', code: 'invalid_id' }]);
    return authDb('admin').transaction(async (tx) => {
      const version = await lockOffer(tx, input.id);
      if (!version) throw errors.NOT_FOUND();
      // One row: the trigger of 4201 ends the other versions with it.
      await updateOffer(tx, version.id, [['status', 'ended', 'text']]);
      await context.audit.record(tx, { target: `trial_offer:${version.id}` });
      return readOffer(version.id, tx);
    });
  },
);

/** A trial is extended to at most this long from now: 365 days. (`tenants.reopen` keeps to it too.) */
export const EXTEND_MAX_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * `trials.extend`: sets the end of a card-less trial to `until` with the reason: no earlier than its present
 * end (`before_end`) and at most 365 days from now (`too_far`).
 * Only a tenant that is not closed and whose trial is card-less (`trial_ends_at` set, never a row
 * in `auth.subscription` but for one whose first payment never came: `billing_state` rule 3), running
 * or just ended, is accepted (`VALIDATION`, `tenantId`, `no_trial`). The `override_*` columns of
 * the tenant's overrides row record who, when and why. A stored fixed shut date that is not after
 * `until` is cleared with it, and the audit row names it (`clearedShutUntil`): it would close the
 * workspace for good at the very end of the longer trial. A later one stays.
 */
export const trialsExtend = impl.trials.extend.handler(async ({ input, context, errors }) => {
  const now = new Date();
  const issues: Issue[] = [];
  if (!UUID.test(input.tenantId)) issues.push({ path: 'tenantId', code: 'invalid_id' });
  const until = futureTime(input.until, now);
  if (typeof until === 'string') issues.push({ path: 'until', code: until });
  else if (until.getTime() > now.getTime() + EXTEND_MAX_MS) {
    issues.push({ path: 'until', code: 'too_far' });
  }
  issues.push(...reasonIssues(input.reason));
  refuse(errors, issues);
  const reason = cleanReason(input.reason);

  await authDb('admin').transaction(async (tx) => {
    const tenant = await lockTenant(tx, input.tenantId);
    if (!tenant) throw errors.NOT_FOUND();
    await tx.query(
      'insert into platform.tenant_overrides (tenant_id) values ($1::uuid) on conflict do nothing',
      [input.tenantId],
    );
    const [trial] = await tx.query<{ trial_ends_at: Date | null }>(
      'select trial_ends_at from platform.tenant_billing where tenant_id = $1::uuid for update',
      [input.tenantId],
    );
    // `billing_state` rule 3 (design 3.3) is the card-less trial: it alone gives `trialing` or
    // `restricted` with the dates of the trial (`restricted_at`, and `close_at` once it ended),
    // and it applies only to a tenant that never paid (no `auth.subscription` row, but for one
    // whose first payment never came). Reading the state keeps this procedure out of the sign-in
    // tables (the `auth-imports` check).
    const bs = await platformApi('admin').billing_state(input.tenantId);
    const cardless =
      (bs.state === 'trialing' && bs.restrictedAt !== null) ||
      (bs.state === 'restricted' && bs.closeAt !== null);
    if (tenant.status === 'closed' || !trial?.trial_ends_at || !cardless) {
      refuse(errors, [{ path: 'tenantId', code: 'no_trial' }]);
    }
    // Ending a trial early is another act, not an extension with an earlier date.
    if (trial?.trial_ends_at && (until as Date) < trial.trial_ends_at) {
      refuse(errors, [{ path: 'until', code: 'before_end' }]);
    }
    const [dates] = await tx.query<{ shut_until: Date | null }>(
      'select shut_until from platform.tenant_overrides where tenant_id = $1::uuid for update',
      [input.tenantId],
    );
    const shutUntil = dates?.shut_until ?? null;
    const cleared = shutUntil !== null && shutUntil <= (until as Date) ? shutUntil : null;
    await tx.query(
      `update platform.tenant_overrides
          set override_reason = $2, override_by = $3::uuid, override_at = now(),
              shut_until = case when $4::boolean then null else shut_until end
        where tenant_id = $1::uuid`,
      [input.tenantId, reason, context.staff.staffId, cleared !== null],
    );
    // Last: its trigger takes the lock of the AI meter (0670), after which no row is waited for.
    await tx.query(
      'update platform.tenant_billing set trial_ends_at = $2::timestamptz where tenant_id = $1::uuid',
      [input.tenantId, (until as Date).toISOString()],
    );
    await context.audit.record(tx, {
      detail: {
        reason,
        until: (until as Date).toISOString(),
        ...(cleared ? { clearedShutUntil: cleared.toISOString() } : {}),
      },
    });
  });
  return (await readOverrides(input.tenantId)) as Overrides;
});
