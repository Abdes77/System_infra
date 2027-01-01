// The places a plan may name (Q41.1406): the address of the business, and those the AI found in its
// facts, each proven by a quotation. Pure. Nothing comes from a model's own knowledge: a name that
// does not stand in the fact, or whose English form we do not know, gives no place.
import type { PlanPlace } from '@erp/ads';
import { comparable } from '@erp/knowledge';
import { englishPlace, type Place } from './place-names.ts';
import { quoteHolds } from './quote.ts';

/** A fact `service_area`, whole. */
export interface AreaFact {
  id: string;
  title: string;
  content: string;
  /** The content without the sentences that hold a person: no quotation is taken from those. */
  withoutPersons: string;
}
/** An entry of the AI's answer (`areas` of Q41.1415) with the fact's id in place of its number. */
export interface NamedArea extends Place {
  factId: string;
  /** Word for word, with the names as they stand there. */
  quote: string;
}
/** The answer's entries under the ids of the facts that were numbered; an unknown number goes. */
export function namedAreas(
  answered: readonly (Place & { n: number; quote: string })[],
  areaFacts: readonly { n: number; factId: string }[],
): NamedArea[] {
  const ids = new Map(areaFacts.map(({ n, factId }) => [n, factId]));
  return answered.flatMap(({ n, quote, region, city, postalCode }) => {
    const factId = ids.get(n);
    return factId === undefined ? [] : [{ factId, quote, region, city, postalCode }];
  });
}

export interface PlacesFound {
  /** With English names; the address first, when it gives one. */
  places: PlanPlace[];
  /** Beside each place the fact that names it; null: the address. */
  factIds: (string | null)[];
  /** The areas whose quotation holds, as they were given. */
  proven: NamedArea[];
  /** For staff: places that were dropped because we do not know their English name, as read. */
  unknown: string[];
}

const MOST_PLACES = 100;

const given = (name: string | null | undefined): string | null => name?.trim() || null;
const keyOf = ({ region, city, postalCode }: Place) =>
  JSON.stringify([region, city, postalCode].map((name) => name && comparable(name)));

export function placesFrom(input: {
  /** Of the default entity, as `country` is. */
  address: { region?: string; city?: string; postalCode?: string };
  country: string | null;
  areaFacts: readonly AreaFact[];
  areas: readonly NamedArea[];
  /** In a restricted trade no postal code may be named. */
  restricted: boolean;
}): PlacesFound {
  const { address, country, areaFacts, areas, restricted } = input;
  const found: PlacesFound = { places: [], factIds: [], proven: [], unknown: [] };
  if (country === null) return found;

  const seen = new Set<string>();
  const add = (read: Place, factId: string | null) => {
    const place = restricted ? { ...read, postalCode: null } : read;
    // A bare country is never targeted.
    if (place.region === null && place.city === null && place.postalCode === null) return;
    const english = englishPlace({ ...place, country });
    if (english === null) {
      const name = [read.city, read.region, read.postalCode].filter(Boolean).join(', ');
      if (!found.unknown.includes(name)) found.unknown.push(name);
      return;
    }
    const key = keyOf(english);
    if (seen.has(key) || found.places.length === MOST_PLACES) return;
    seen.add(key);
    found.places.push({ country, ...english, radiusKm: null, latitude: null, longitude: null });
    found.factIds.push(factId);
  };

  const own = {
    region: given(address.region),
    city: given(address.city),
    postalCode: given(address.postalCode),
  };
  // An address of a postal code alone is none (Q41.1407).
  if (own.region !== null || own.city !== null) add(own, null);

  const factOf = new Map(areaFacts.map((fact) => [fact.id, fact]));
  for (const area of areas) {
    const { factId, quote, region, city, postalCode } = area;
    const fact = factOf.get(factId);
    if (!fact?.withoutPersons.includes(quote)) continue;
    if (!quoteHolds(fact, quote, { region, city, postalCode })) continue;
    found.proven.push(area);
    add({ region: region ?? (city === null ? null : own.region), city, postalCode }, factId);
  }
  return found;
}

/** What staff set, each name in English where we know it, else as it is: staff answer for it. */
export function placesOfStaff(places: readonly PlanPlace[]): PlanPlace[] {
  return places.map((place) => {
    const { country, region, city } = place;
    const nameless = { country, region: null, city: null, postalCode: null };
    return {
      ...place,
      region: englishPlace({ ...nameless, region })?.region ?? region,
      city: englishPlace({ ...nameless, city })?.city ?? city,
    };
  });
}
