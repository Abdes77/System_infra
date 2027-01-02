// The versions of an offer (docs/design/part-42.md 4.5): what an offer gives never changes, so a
// save that changes it makes a new version, and all versions of one offer are a family.
// `trials.offers.list` answers every version; here they become one row an offer, the earlier ones
// with what differs, and an answer of a server that knows no versions is an offer with one.
import type { TrialOffer } from '@erp/api-contract-admin';

/** The name of the offer a version is of. */
export const familyOf = (offer: TrialOffer): string => offer.family ?? offer.id;

/** Newest first, then by id: the order in which `trials.offers.list` answers. */
export const inOrder = (a: TrialOffer, b: TrialOffer): number => {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.id < b.id ? -1 : 1;
};

/** An offer as the list shows it: the version visitors get, else the newest, and all of them. */
export type OfferRow = { offer: TrialOffer; versions: TrialOffer[] };

/** One row an offer, in the order of the version that it shows. */
export function rowsOf(offers: readonly TrialOffer[]): OfferRow[] {
  const families = new Map<string, TrialOffer[]>();
  for (const offer of [...offers].sort(inOrder)) {
    const family = familyOf(offer);
    families.set(family, [...(families.get(family) ?? []), offer]);
  }
  return [...families.values()]
    .map((versions) => ({
      offer: versions.find((o) => o.offered) ?? (versions[0] as TrialOffer),
      versions,
    }))
    .sort((a, b) => inOrder(a.offer, b.offer));
}

/** What a version gives: these never change once it is published. */
export const CONTENT = [
  'priceId',
  'days',
  'cardRequired',
  'featuresOff',
  'limits',
  'recordTypes',
  'nextFamily',
  'perPerson',
  'title',
  'description',
] as const;
export type Content = (typeof CONTENT)[number];

/** A value without what has no meaning: the order of keys and of a list, and how "none" is said. */
function meaning(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return JSON.stringify([...value].sort());
  if (typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return entries.length === 0 ? '' : JSON.stringify(entries);
  }
  return JSON.stringify(value);
}

/** What two versions give differently. */
export const differences = (
  a: Partial<Pick<TrialOffer, Content>>,
  b: Partial<Pick<TrialOffer, Content>>,
): Content[] =>
  CONTENT.filter((field) => {
    // No list of kinds is all of them; an empty one would be none.
    if (field === 'recordTypes' && !a[field] !== !b[field]) return true;
    return meaning(a[field]) !== meaning(b[field]);
  });

/** A version that is not the one shown, the next one that was made, and what it gives differently. */
export type Earlier = { version: TrialOffer; next: TrialOffer; differs: Content[] };

/**
 * The versions of a row without the one it shows, newest first. The newest of all has no next one:
 * when an older one is offered again, it is compared with that one.
 */
export const earlierOf = ({ offer, versions }: OfferRow): Earlier[] =>
  versions.flatMap((version, at) => {
    if (version.id === offer.id) return [];
    const next = versions[at - 1] ?? offer;
    return [{ version, next, differs: differences(version, next) }];
  });
