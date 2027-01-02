// The queries of `/trials`, the filters of its address, the values of its form (what the fields
// hold, how an offer becomes them and how they become the input of `trials.offers.save`) and the
// signup link of a campaign.
import type { TrialOffer, TrialOfferSaveInput } from '@erp/api-contract-admin';
import { TRIAL_DEFAULTS, withTrialGuards } from '@erp/config';
import { SWITCH_LANGUAGES } from '@erp/i18n';
import { infiniteQueryOptions, type QueryClient, queryOptions } from '@tanstack/react-query';
import { api } from '../../api';
import { changedFields } from '../../views/page-parts';
import { wholeNumber } from '../plans/queries';
import { differences, familyOf, inOrder } from './versions';

export const SCOPES = ['campaign', 'plan', 'prospect'] as const;
export const STATUSES = ['draft', 'active', 'ended'] as const;
export type Scope = TrialOffer['scope'];

/**
 * What an offer is shown as. The list's `status` stays `active` when signup refuses the offer for
 * its time or its uses; the boundaries are those of `trial_offer_resolve` (0642_billing_offers.sql):
 * good only while `validUntil` is later than now and `uses` below `maxUses`. For display only.
 */
export function offerState(
  offer: Pick<TrialOffer, 'status' | 'validUntil' | 'uses' | 'maxUses'>,
  now: number,
): TrialOffer['status'] | 'expired' | 'usedUp' {
  if (offer.status !== 'active') return offer.status;
  if (offer.validUntil !== null && Date.parse(offer.validUntil) <= now) return 'expired';
  if (offer.maxUses !== null && offer.uses >= offer.maxUses) return 'usedUp';
  return 'active';
}

/** What the list of offers is filtered by. */
export type OffersFilter = { scope?: Scope; status?: TrialOffer['status']; plan?: string };
/**
 * The search parameters of `/trials`; empty and unknown values are dropped. `view` absent: the offers.
 * `offer` (the `family` of one) and `card` filter the running trials.
 */
export type TrialsSearch = OffersFilter & { view?: 'running'; offer?: string; card?: 'yes' | 'no' };

/** Of an address what the list of offers is read by. */
export function offersFilter({ scope, status, plan }: TrialsSearch): OffersFilter {
  return { ...(scope && { scope }), ...(status && { status }), ...(plan && { plan }) };
}

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function validateTrialsSearch(raw: Record<string, unknown>): TrialsSearch {
  const out: TrialsSearch = {};
  const scope = SCOPES.find((value) => value === raw.scope);
  if (scope) out.scope = scope;
  const status = STATUSES.find((value) => value === raw.status);
  if (status) out.status = status;
  // The router reads `?plan=2024` from a hand-written address as the number 2024; keep it as text.
  const plan = typeof raw.plan === 'number' ? String(raw.plan) : raw.plan;
  if (typeof plan === 'string' && plan.trim() !== '') out.plan = plan;
  if (raw.view === 'running') out.view = 'running';
  if (typeof raw.offer === 'string' && ID.test(raw.offer)) out.offer = raw.offer.toLowerCase();
  if (raw.card === 'yes' || raw.card === 'no') out.card = raw.card;
  return out;
}

/** What the key of every list of offers begins with, whatever its filter. */
export const OFFERS = ['trials', 'offers'] as const;

/** Every version of every offer; `rowsOf` makes one row an offer of them. */
export const offersQuery = (filter: OffersFilter) =>
  queryOptions({
    queryKey: [...OFFERS, filter],
    queryFn: () =>
      api.trials.offers.list({
        ...(filter.scope ? { scope: filter.scope } : {}),
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.plan ? { planKey: filter.plan } : {}),
      }),
  });

const FIGURES = ['trials', 'figures'] as const;

/** What came of every offer and of each of its versions, in one answer. */
export const figuresQuery = () =>
  queryOptions({ queryKey: FIGURES, queryFn: () => api.trials.offers.figures({}) });

/** The running trials of an address, the nearest last day first, in pages of the server's size. */
export const runningQuery = ({ offer, card }: TrialsSearch) =>
  infiniteQueryOptions({
    queryKey: ['trials', 'running', { offer, card }],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.trials.running({
        ...(pageParam ? { cursor: pageParam } : {}),
        ...(offer ? { offerFamily: offer } : {}),
        ...(card ? { cardRequired: card === 'yes' } : {}),
      }),
    getNextPageParam: (last) => last.next ?? undefined,
  });

const DAY_MS = 86_400_000;
/** The day of a moment in the reader's own zone, as a number that grows by one a day. */
const dayOf = (at: Date): number =>
  Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / DAY_MS;
/**
 * How many days after today the last day is, by the calendar of the reader, in which it is shown too;
 * null: the trial is over, also when it ended earlier today.
 */
export const daysLeft = (lastDay: string, now: number): number | null =>
  Date.parse(lastDay) <= now ? null : dayOf(new Date(lastDay)) - dayOf(new Date(now));

const matches = (offer: TrialOffer, filter: OffersFilter): boolean =>
  (!filter.scope || offer.scope === filter.scope) &&
  (!filter.status || offer.status === filter.status) &&
  (!filter.plan || offer.planKey === filter.plan);

/** An older version after a change of its offer: these five are the same for all its versions. */
const besides = (older: TrialOffer, answer: TrialOffer): TrialOffer => ({
  ...older,
  status: answer.status,
  uses: answer.uses,
  maxUses: answer.maxUses,
  validUntil: answer.validUntil,
  ...(answer.offered ? { offered: false } : {}),
});

/**
 * Puts an offer answered by a change, new or changed, in every cached list whose filter it matches
 * and takes it out of the others, so no read is needed after it. It goes by the offer and not by the
 * id: an answer may be a new version, and the ones before it are then earlier ones. A list that is
 * on its way may have been read before the change and would undo it here: that one is asked for again.
 */
export function storeOffer(client: QueryClient, offer: TrialOffer): void {
  for (const [key, data] of client.getQueriesData<{ offers: TrialOffer[] }>({ queryKey: OFFERS })) {
    if (!data) continue;
    const family = familyOf(offer);
    const others = data.offers.filter((o) => familyOf(o) !== family);
    const versions = data.offers.filter((o) => familyOf(o) === family && o.id !== offer.id);
    const offers = matches(offer, key[2] as OffersFilter)
      ? [...others, ...versions.map((older) => besides(older, offer)), offer]
      : others;
    client.setQueryData(key, { offers: offers.sort(inOrder) });
  }
  // A new offer and a new version have no numbers yet in an answer of before.
  void client.invalidateQueries({ queryKey: FIGURES });
  const late = client.getQueryCache().findAll({ queryKey: OFFERS, fetchStatus: 'fetching' });
  for (const { queryKey, state } of late) {
    const again = () => client.refetchQueries({ queryKey, exact: true });
    // A list with data is asked for anew at once; a first read cannot be, so its end is awaited.
    void (state.data === undefined ? again().then(again) : again());
  }
}

/** What the form holds: all as typed; a limit's value is text. */
export type OfferValues = {
  scope: Scope;
  code: string;
  email: string;
  planKey: string;
  /** A price of that plan; '' is the plan's own. */
  priceId: string;
  noEnd: boolean;
  days: string;
  /** Of an offer without an end. */
  perPerson: string;
  cardRequired: boolean;
  /** Feature keys that are off during the trial, sorted. */
  featuresOff: string[];
  limits: Record<string, string>;
  allKinds: boolean;
  /** The keys of the kinds of record it gives, unless it gives all. */
  recordTypes: string[];
  /** A key that is typed and not yet in the list. */
  newKind: string;
  /** The `family` of the offer that follows; '' is none. */
  nextFamily: string;
  maxUses: string;
  /** As a `datetime-local` field holds it: in the time zone of the browser; '' is no end. */
  validUntil: string;
  /** One of each a language: `title_en`. */
  [words: `title_${string}` | `description_${string}`]: string;
};

/** The texts of an offer for a visitor, in the order of the form. */
export const WORDS = ['title', 'description'] as const;
type Words = (typeof WORDS)[number];

/** The languages the form has fields for, in the order of its values. */
export const languagesOf = (values: OfferValues): string[] =>
  Object.keys(values)
    .filter((field) => field.startsWith('title_'))
    .map((field) => field.slice('title_'.length));

/** A moment as a `datetime-local` field holds it, in the browser's time zone. */
export function localInput(iso: string | null): string {
  if (iso === null) return '';
  const at = new Date(iso);
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/**
 * The values of an offer; a new one starts with what the server holds back by default in a trial.
 * The texts: the app's languages and every other one the offer holds.
 */
export function valuesOf(offer: TrialOffer | null): OfferValues {
  const values: OfferValues = {
    scope: offer?.scope ?? 'campaign',
    code: offer?.code ?? '',
    email: offer?.email ?? '',
    planKey: offer?.planKey ?? '',
    priceId: offer?.priceId ?? '',
    noEnd: offer !== null && offer.days === undefined,
    days: offer?.days === undefined ? '' : String(offer.days),
    perPerson: String(offer?.perPerson ?? 1),
    cardRequired: offer?.cardRequired ?? false,
    featuresOff: [...(offer ?? TRIAL_DEFAULTS).featuresOff].sort(),
    limits: Object.fromEntries(
      Object.entries((offer ?? TRIAL_DEFAULTS).limits)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, value]) => [key, String(value)]),
    ),
    allKinds: !offer?.recordTypes,
    recordTypes: [...(offer?.recordTypes ?? [])].sort(),
    newKind: '',
    nextFamily: offer?.nextFamily ?? '',
    maxUses: offer?.maxUses == null ? '' : String(offer.maxUses),
    validUntil: localInput(offer?.validUntil ?? null),
  };
  const held = WORDS.flatMap((field) => Object.keys(offer?.[field] ?? {}));
  for (const tag of new Set<string>([...SWITCH_LANGUAGES, ...held])) {
    for (const field of WORDS) values[`${field}_${tag}`] = offer?.[field]?.[tag] ?? '';
  }
  return values;
}

/** The limits every trial has that are not among `limits`: the server stores them at a save. */
export const missingGuards = (limits: Readonly<Record<string, unknown>>): [string, number][] =>
  Object.entries(TRIAL_DEFAULTS.limits).filter(([key]) => !Object.hasOwn(limits, key));

/** The name a field of a limit has in the form and in its refusals: a dot would end the name. */
export const limitField = (key: string): string => `limits_${key.replaceAll('.', '_')}`;

/** What the form was opened with, or the newest after `stale`; no offer for a new one. */
export type Opened = { offer: TrialOffer | null; values: OfferValues };

export const openedWith = (offer: TrialOffer | null): Opened => ({
  offer,
  values: valuesOf(offer),
});

/** A published offer: whom it is for and its plan are fixed, and other content is a new version. */
export const isPublished = (offer: TrialOffer | null): boolean =>
  offer !== null && offer.status !== 'draft';

/** What cannot be changed once an offer is published. */
const FIXED = ['scope', 'code', 'email', 'planKey'] as const satisfies (keyof OfferValues)[];

/** The fields that only mean something under one answer of a choice, by that choice. */
const UNDER = {
  noEnd: ['days', 'perPerson', 'cardRequired', 'nextFamily'],
  allKinds: ['recordTypes', 'newKind'],
} as const satisfies Partial<Record<keyof OfferValues, (keyof OfferValues)[]>>;

/** The fields under a choice; none for any other field. */
export const fieldsUnder = (choice: keyof OfferValues): readonly (keyof OfferValues)[] =>
  choice === 'noEnd' || choice === 'allKinds' ? UNDER[choice] : [];

/** The choice a field stands under, or none. */
export const choiceOf = (field: keyof OfferValues): keyof typeof UNDER | undefined =>
  (Object.keys(UNDER) as (keyof typeof UNDER)[]).find((choice) =>
    (UNDER[choice] as readonly string[]).includes(field as string),
  );

/**
 * The values of the form after `stale` (what was typed stays, the rest is the newest), the fields
 * typed until now, and whether a typed one had to go. A choice and the fields under it stay
 * together: where the newest has the other answer, all of them stay as they were typed, so that nothing
 * typed is hidden and then not sent. An offer that is published by now has its fixed fields as they
 * were published: no save could change them. A price is one of its plan, so it goes with the plan that
 * stays: with the typed one the typed price, with another newest one that one's. `priceGone`: a price
 * that was chosen had to go for that.
 */
export function afterStale(
  typed: OfferValues,
  opened: OfferValues,
  newest: TrialOffer,
  before: (keyof OfferValues)[],
): {
  values: OfferValues;
  mine: (keyof OfferValues)[];
  fixed: boolean;
  priceGone: boolean;
} {
  const next = valuesOf(newest);
  const fixed: readonly (keyof OfferValues)[] = isPublished(newest) ? FIXED : [];
  const all = [...new Set([...before, ...changedFields(typed, opened)])];
  const otherPlan = typed.planKey !== next.planKey;
  const planStays = all.includes('planKey') && !(otherPlan && fixed.includes('planKey'));
  const withPlan = new Set(all);
  // Also where they chose the same plan: the plan's price was read beside it, and theirs is said there.
  if (planStays) withPlan.add('priceId');
  else if (otherPlan) withPlan.delete('priceId');
  const mine = [...withPlan].filter((field) => !fixed.includes(field));
  const together = (Object.keys(UNDER) as (keyof typeof UNDER)[])
    .filter((choice) => typed[choice] !== next[choice])
    .map((choice): (keyof OfferValues)[] => [choice, ...UNDER[choice]])
    .filter((group) => group.some((field) => mine.includes(field)))
    .flat();
  const kept = [...mine, ...together].map((field) => [field, typed[field]]);
  return {
    values: { ...next, ...Object.fromEntries(kept) },
    mine,
    fixed: all.some((field) => fixed.includes(field) && typed[field] !== next[field]),
    priceGone: otherPlan && !planStays && all.includes('priceId') && typed.priceId !== '',
  };
}

/** A text by language: a language without one is left out; null: none at all. */
function wordsOf(values: OfferValues, field: Words): Record<string, string> | null {
  const typed = languagesOf(values).map((tag) => [tag, values[`${field}_${tag}`]?.trim() ?? '']);
  const kept = typed.filter(([, text]) => text !== '');
  return kept.length > 0 ? Object.fromEntries(kept) : null;
}

/**
 * The input of `trials.offers.save`, and the fields that are wrong before the server sees them with
 * their codes (a number that is none, a moment that is none). Every field is sent at each save,
 * because the server clears an omitted `maxUses` and `validUntil`; a change names the version of
 * the values the form was opened with. What an offer without an end cannot have is not sent: a card
 * and an offer that follows; only such an offer has a number for one person.
 */
export function readValues(
  values: OfferValues,
  { offer, values: opened }: Opened,
): { input: TrialOfferSaveInput; codes: Record<string, string> } {
  const codes: Record<string, string> = {};
  const number = (field: string, text: string): number => {
    const value = wholeNumber(text.trim());
    if (typeof value === 'number') return value;
    codes[field] = value;
    return 0;
  };
  let validUntil: string | null = null;
  if (values.validUntil !== '') {
    // An untouched moment goes back as it was read: the field drops its seconds.
    if (values.validUntil === opened.validUntil) validUntil = offer?.validUntil ?? null;
    else {
      const at = new Date(values.validUntil);
      if (Number.isNaN(at.getTime())) codes.validUntil = 'invalid_date';
      else validUntil = at.toISOString();
    }
  }
  if (!values.allKinds && values.newKind.trim() !== '') codes.recordTypes = 'not_added';
  const input: TrialOfferSaveInput = {
    ...(offer === null ? {} : { id: offer.id, expectedVersion: offer.version }),
    scope: values.scope,
    code: values.scope === 'campaign' ? values.code.trim() : null,
    email: values.scope === 'prospect' ? values.email.trim() : null,
    planKey: values.planKey,
    priceId: values.priceId === '' ? null : values.priceId,
    days: values.noEnd ? null : number('days', values.days),
    cardRequired: !values.noEnd && values.cardRequired,
    featuresOff: values.featuresOff,
    limits: Object.fromEntries(
      Object.entries(values.limits).map(([key, text]) => [key, number(limitField(key), text)]),
    ),
    recordTypes: values.allKinds ? null : values.recordTypes,
    nextFamily: values.noEnd || values.nextFamily === '' ? null : values.nextFamily,
    ...(values.noEnd ? { perPerson: number('perPerson', values.perPerson) } : {}),
    title: wordsOf(values, 'title'),
    description: wordsOf(values, 'description'),
    maxUses: values.maxUses.trim() === '' ? null : number('maxUses', values.maxUses),
    validUntil,
  };
  return { input, codes };
}

/** The fields that change no content: a save of only these makes no version. */
const NO_CONTENT = new Set(['code', 'email', 'planKey', 'maxUses', 'validUntil']);

/** Whether saving these values makes a new version of a published offer, as the server decides it. */
export function makesVersion(values: OfferValues, from: Opened): boolean {
  const { offer } = from;
  if (offer?.status !== 'active') return false;
  const { input, codes } = readValues(values, from);
  if (Object.keys(codes).some((field) => !NO_CONTENT.has(field))) return true;
  const { days, perPerson = offer.perPerson, limits = {}, ...content } = input;
  const next = {
    ...content,
    ...(days === null ? {} : { days }),
    ...(perPerson === undefined ? {} : { perPerson }),
    // The server fills in the guards an old offer lacks, which is other content too.
    limits: withTrialGuards(limits),
  };
  return differences(offer, next).length > 0;
}

/**
 * The signup link of a campaign: on `app.` of the domain whose `admin.` this page is on, with the
 * port kept. The server finds an offer only together with its plan, so the link carries both.
 * Without a host that starts with `admin.` only the path is given.
 */
export function signupLink(
  code: string,
  planKey: string,
  location: { protocol: string; hostname: string; port: string },
): string {
  const path = `/signup?offer=${encodeURIComponent(code)}&plan=${encodeURIComponent(planKey)}`;
  if (!location.hostname.startsWith('admin.')) return path;
  const host = `app.${location.hostname.slice('admin.'.length)}`;
  return `${location.protocol}//${host}${location.port ? `:${location.port}` : ''}${path}`;
}
