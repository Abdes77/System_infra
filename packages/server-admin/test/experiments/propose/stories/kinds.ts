// The stand-in kinds of the stories and of the generated answers: one of each family that the AI treats
// in its own way. All of it is data and pure functions, so every home wraps the same kind.
// Each has four limits: a `never` and a `most` of the code, a `never` and a `most` of the staff.
import type { Json, Scope } from '@erp/experiments';
import type { Facts, FactValue, Family, LimitSpec } from '@erp/server/experiments';
import { type ZodType, z } from 'zod';
import type { Amount } from './home.ts';

/** `free` never needs a confirmation. `price` and `offer` do, on the platform. `plan`: who made it counts. */
export const SORTS = ['free', 'price', 'offer', 'plan'] as const;
export type Sort = (typeof SORTS)[number];

/** `complete`: confirmed, a value for every code. `incomplete`: one has none. `empty`: nobody wrote one. */
export const LISTS = ['complete', 'incomplete', 'empty'] as const;
export type ListState = (typeof LISTS)[number];

export type Content = Readonly<Record<string, FactValue>>;

export interface StandIn {
  sort: Sort;
  family: Family;
  confirmsMissing: boolean;
  /** Every limit is one of the act `use`. */
  limits: readonly LimitSpec[];
  /** The currencies in use. */
  currencies: readonly string[];
  /** The staff's list; the engine's own `test_share_most` and `tests_at_once_most` may stand in it. */
  list: { values: Readonly<Record<string, FactValue>>; confirmed: boolean };
  /**
   * `normal`: half as much again is found within the longest time. `too_small`: it is not. `failing`:
   * the figures cannot be read.
   */
  figures: 'normal' | 'failing' | 'too_small';
  /** Strict in its members, but a fact may be missing or of another type: that is for the limits to find. */
  shape: ZodType;
  /** Answers from the content alone. */
  facts(content: Json): Facts;
  /** Where the kind confirms. */
  amounts?(content: Json): Amount;
  /** Family `plan` only. */
  madeByStaff?(content: Json): boolean;
  /** What is in use for every subject until a story says otherwise. */
  inUse: { ref: string; content: Content };
}

const words = z.string().min(1).max(500);
const fact = z.union([z.number(), z.string(), z.boolean(), z.array(z.string())]).optional();

const limit = (
  code: string,
  kind: LimitSpec['kind'],
  factName: string,
  op: LimitSpec['op'],
  value: LimitSpec['value'],
): LimitSpec => ({ code, kind, act: 'use', fact: factName, op, value });
const byStaff = (type: 'number' | 'switch' | 'list') => ({ staff: true, type }) as const;

interface Sketch {
  family: Family;
  shape: ZodType;
  inUse: Content;
  limits: readonly LimitSpec[];
  /** The values of a complete list: the staff's `never`, then its `most`. */
  values: readonly [FactValue, FactValue];
}

const SKETCHES: Readonly<Record<Sort, Sketch>> = {
  free: {
    family: 'text',
    shape: z.strictObject({ words, links: fact, lines: fact, terms: fact, exclaims: fact }),
    inUse: { words: 'The words in use', links: 0, lines: 2, terms: ['calm'], exclaims: 0 },
    limits: [
      limit('text_links_never', 'never', 'links', 'at_most', { fixed: 0 }),
      limit('text_lines_most', 'most', 'lines', 'at_most', { fixed: 10 }),
      limit('text_words_never', 'never', 'terms', 'none_of', byStaff('list')),
      limit('text_exclaims_most', 'most', 'exclaims', 'at_most', byStaff('number')),
    ],
    values: [['cheapest', 'guaranteed'], 1],
  },
  price: {
    family: 'price',
    shape: z.strictObject({
      words,
      currency: z.literal('EUR'),
      priceMinor: fact,
      months: fact,
      changePercent: fact,
    }),
    inUse: {
      words: 'The price in use',
      currency: 'EUR',
      priceMinor: 2_900,
      months: 1,
      changePercent: 0,
    },
    limits: [
      limit('price_whole', 'never', 'priceMinor', 'at_least', { fixed: 1 }),
      limit('price_months_most', 'most', 'months', 'at_most', { fixed: 12 }),
      limit('price_floor', 'never', 'priceMinor', 'at_least', {
        ...byStaff('number'),
        per: 'currency',
      }),
      limit('price_change_most', 'most', 'changePercent', 'at_most', byStaff('number')),
    ],
    values: [900, 30],
  },
  offer: {
    family: 'offer',
    shape: z.strictObject({
      words,
      currency: z.literal('EUR'),
      priceMinor: z.int().positive(),
      trialDays: fact,
      discountPercent: fact,
      needsCard: fact,
    }),
    inUse: {
      words: 'The offer in use',
      currency: 'EUR',
      priceMinor: 2_900,
      trialDays: 14,
      discountPercent: 0,
      needsCard: false,
    },
    limits: [
      limit('offer_trial_real', 'never', 'trialDays', 'at_least', { fixed: 0 }),
      limit('offer_discount_most', 'most', 'discountPercent', 'at_most', { fixed: 90 }),
      limit('offer_card', 'never', 'needsCard', 'is', byStaff('switch')),
      limit('offer_trial_days_most', 'most', 'trialDays', 'at_most', byStaff('number')),
    ],
    values: [false, 30],
  },
  plan: {
    family: 'plan',
    shape: z.strictObject({
      words,
      plan: z.string().min(1).max(80),
      features: fact,
      seats: fact,
      extras: fact,
    }),
    inUse: {
      words: 'The plan in use',
      plan: 'staff.team',
      features: ['core', 'crm'],
      seats: 5,
      extras: 0,
    },
    limits: [
      limit('plan_own_never', 'never', 'features', 'none_of', { fixed: ['staff', 'admin.core'] }),
      limit('plan_seats_most', 'most', 'seats', 'at_most', { fixed: 10_000 }),
      limit('plan_features_always', 'never', 'features', 'all_of', byStaff('list')),
      limit('plan_extras_most', 'most', 'extras', 'at_most', byStaff('number')),
    ],
    values: [['core'], 3],
  },
};

const amountOf = (content: Json): Amount => {
  const { priceMinor, currency } = content as { priceMinor: number; currency: string };
  return { lowMinor: priceMinor, highMinor: priceMinor, currency };
};

/** The key under which staff write the value of a limit. */
const keyOf = ({ code, value }: LimitSpec): string =>
  'staff' in value && value.per === 'currency' ? `${code}:EUR` : code;

/** A kind of the sort. A tenant's never confirms and has no limit per currency, as `defineTestKind` asks. */
export function standIn(
  sort: Sort,
  scope: Scope,
  {
    list = 'complete',
    more = {},
    figures = 'normal',
  }: {
    list?: ListState;
    more?: Readonly<Record<string, FactValue>>;
    figures?: StandIn['figures'];
  } = {},
): StandIn {
  const { family, shape, inUse, limits: all, values } = SKETCHES[sort];
  const confirmsMissing = scope === 'platform' && (sort === 'price' || sort === 'offer');
  const limits = all.map((spec): LimitSpec => {
    if (scope === 'platform' || !('staff' in spec.value)) return spec;
    const { per: _, ...value } = spec.value;
    return { ...spec, value };
  });
  const [never, most] = limits.filter((spec) => 'staff' in spec.value).map(keyOf) as [
    string,
    string,
  ];
  const written: Readonly<Record<ListState, Record<string, FactValue>>> = {
    complete: { [never]: values[0], [most]: values[1] },
    incomplete: { [most]: values[1] },
    empty: {},
  };
  return {
    sort,
    family,
    confirmsMissing,
    limits,
    currencies: ['EUR'],
    list: { values: { ...written[list], ...more }, confirmed: list !== 'empty' },
    figures,
    shape,
    facts: (content) => content as Facts,
    ...(confirmsMissing ? { amounts: amountOf } : {}),
    ...(family === 'plan'
      ? { madeByStaff: (content) => (content as { plan: string }).plan.startsWith('staff.') }
      : {}),
    inUse: { ref: `${sort}-in-use`, content: inUse },
  };
}

/** The codes without a value, in the order of the limits. */
export const missingOf = ({ limits, list }: Pick<StandIn, 'limits' | 'list'>): string[] =>
  limits
    .filter((spec) => 'staff' in spec.value)
    .map(keyOf)
    .filter((key) => !Object.hasOwn(list.values, key));

/** A version of the sort that keeps every limit, with these members of its own. */
export const versionOf = (sort: Sort, own: Content): Content => ({
  ...SKETCHES[sort].inUse,
  ...own,
});

/** What the model hands in for a version. */
export const handedIn = (content: Json, reason = 'Shorter words may be read by more.'): string =>
  JSON.stringify({ content, reason });
