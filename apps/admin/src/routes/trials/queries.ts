// The queries of `/trials`, the filters of its address, the values of its form (what the fields
// hold, how an offer becomes them and how they become the input of `trials.offers.save`) and the
// signup link of a campaign.
import type { TrialOffer, TrialOfferSaveInput } from '@erp/api-contract-admin';
import { TRIAL_DEFAULTS } from '@erp/config';
import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { api } from '../../api';
import { wholeNumber } from '../plans/queries';

export const SCOPES = ['campaign', 'plan', 'prospect'] as const;
export const STATUSES = ['active', 'ended'] as const;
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

/** The search parameters of `/trials`; empty and unknown values are dropped. */
export type TrialsSearch = { scope?: Scope; status?: TrialOffer['status']; plan?: string };

export function validateTrialsSearch(raw: Record<string, unknown>): TrialsSearch {
  const out: TrialsSearch = {};
  const scope = SCOPES.find((value) => value === raw.scope);
  if (scope) out.scope = scope;
  const status = STATUSES.find((value) => value === raw.status);
  if (status) out.status = status;
  // The router reads `?plan=2024` from a hand-written address as the number 2024; keep it as text.
  const plan = typeof raw.plan === 'number' ? String(raw.plan) : raw.plan;
  if (typeof plan === 'string' && plan.trim() !== '') out.plan = plan;
  return out;
}

const OFFERS = ['trials', 'offers'] as const;

/**
 * The offers, each by the version a new visitor gets: the server answers the older ones too, which the
 * page does not show yet (TOF1S08a).
 */
export const offersQuery = (filter: TrialsSearch) =>
  queryOptions({
    queryKey: [...OFFERS, filter],
    queryFn: async () => {
      const { offers } = await api.trials.offers.list({
        ...(filter.scope ? { scope: filter.scope } : {}),
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.plan ? { planKey: filter.plan } : {}),
      });
      return { offers: offers.filter((offer) => offer.offered !== false) };
    },
  });

/** Two versions of one offer, or the same one. */
export const sameOffer = (a: TrialOffer, b: TrialOffer): boolean =>
  a.id === b.id || (a.family !== undefined && a.family === b.family);

const matches = (offer: TrialOffer, filter: TrialsSearch): boolean =>
  (!filter.scope || offer.scope === filter.scope) &&
  (!filter.status || offer.status === filter.status) &&
  (!filter.plan || offer.planKey === filter.plan);

/** Newest first, then by id: the order in which `trials.offers.list` answers. */
const inOrder = (a: TrialOffer, b: TrialOffer): number => {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.id < b.id ? -1 : 1;
};

/**
 * Puts an offer answered by a change, new or changed, in every cached list whose filter it matches
 * and takes it out of the others, so no read is needed after it. A list that is on its way may have
 * been read before the change and would undo it here: that one is asked for again.
 */
export function storeOffer(client: QueryClient, offer: TrialOffer): void {
  for (const [key, data] of client.getQueriesData<{ offers: TrialOffer[] }>({ queryKey: OFFERS })) {
    if (!data) continue;
    // A new version takes the place of the one before it.
    const others = data.offers.filter((o) => !sameOffer(o, offer));
    const offers = matches(offer, key[2] as TrialsSearch) ? [...others, offer] : others;
    client.setQueryData(key, { offers: offers.sort(inOrder) });
  }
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
  days: string;
  cardRequired: boolean;
  /** Feature keys that are off during the trial, sorted. */
  featuresOff: string[];
  limits: Record<string, string>;
  maxUses: string;
  /** As a `datetime-local` field holds it: in the time zone of the browser; '' is no end. */
  validUntil: string;
};

/** A moment as a `datetime-local` field holds it, in the browser's time zone. */
export function localInput(iso: string | null): string {
  if (iso === null) return '';
  const at = new Date(iso);
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** The values of an offer; a new one starts with what the server holds back by default in a trial. */
export const valuesOf = (offer: TrialOffer | null): OfferValues => ({
  scope: offer?.scope ?? 'campaign',
  code: offer?.code ?? '',
  email: offer?.email ?? '',
  planKey: offer?.planKey ?? '',
  days: offer?.days === undefined ? '' : String(offer.days),
  cardRequired: offer?.cardRequired ?? false,
  featuresOff: [...(offer ?? TRIAL_DEFAULTS).featuresOff].sort(),
  limits: Object.fromEntries(
    Object.entries((offer ?? TRIAL_DEFAULTS).limits)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => [key, String(value)]),
  ),
  maxUses: offer?.maxUses == null ? '' : String(offer.maxUses),
  validUntil: localInput(offer?.validUntil ?? null),
});

/** The limits every trial has that are not among `limits`: the server stores them at a save. */
export const missingGuards = (limits: Readonly<Record<string, unknown>>): [string, number][] =>
  Object.entries(TRIAL_DEFAULTS.limits).filter(([key]) => !Object.hasOwn(limits, key));

/** The name a field of a limit has in the form and in its refusals: a dot would end the name. */
export const limitField = (key: string): string => `limits_${key.replaceAll('.', '_')}`;

/** The offer the form was opened with, or the newest after `stale`; no id for a new one. */
export type Opened = {
  id: string | null;
  version: string;
  validUntil: string | null;
  status: TrialOffer['status'];
  values: OfferValues;
};

export const openedWith = (offer: TrialOffer | null): Opened => ({
  id: offer?.id ?? null,
  version: offer?.version ?? '',
  validUntil: offer?.validUntil ?? null,
  status: offer?.status ?? 'active',
  values: valuesOf(offer),
});

/**
 * The input of `trials.offers.save`, or the fields that are wrong before the server sees them with
 * their codes (a number that is none, a moment that is none). Every field is sent at each save,
 * because the server clears an omitted `maxUses` and `validUntil`; a change names the version of
 * the values the form was opened with.
 */
export function readValues(
  values: OfferValues,
  from: Opened,
): { input: TrialOfferSaveInput } | { codes: Record<string, string> } {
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
    if (values.validUntil === from.values.validUntil) validUntil = from.validUntil;
    else {
      const at = new Date(values.validUntil);
      if (Number.isNaN(at.getTime())) codes.validUntil = 'invalid_date';
      else validUntil = at.toISOString();
    }
  }
  const input: TrialOfferSaveInput = {
    ...(from.id === null ? {} : { id: from.id, expectedVersion: from.version }),
    scope: values.scope,
    code: values.scope === 'campaign' ? values.code.trim() : null,
    email: values.scope === 'prospect' ? values.email.trim() : null,
    planKey: values.planKey,
    days: number('days', values.days),
    cardRequired: values.cardRequired,
    featuresOff: values.featuresOff,
    limits: Object.fromEntries(
      Object.entries(values.limits).map(([key, text]) => [key, number(limitField(key), text)]),
    ),
    maxUses: values.maxUses.trim() === '' ? null : number('maxUses', values.maxUses),
    validUntil,
  };
  return Object.keys(codes).length > 0 ? { codes } : { input };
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
