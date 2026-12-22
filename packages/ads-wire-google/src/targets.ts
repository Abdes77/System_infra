// The search for places and interests to aim advertisements at (Q41.612, with C6 of
// docs/research/advertising-wire-google.md).
import { contains, quoted, select } from './gaql.ts';
import { operation } from './operation.ts';
import {
  digitsAt,
  flagAt,
  type JsonObject,
  listAt,
  objectAt,
  optObject,
  optText,
  textAt,
} from './read.ts';
import { refusal, refusalRequest } from './refuse.ts';
import { search } from './request.ts';
import type { WireOperations } from './wire.ts';

const QUERY_LENGTH = 80;
const TARGETS = 25;
/** More than are given: which campaign kinds take an interest cannot be asked in the query. */
const INTERESTS_ASKED = 100;
const COUNTRY = /^[A-Z]{2}$/;

function placesQuery(name: string, country: string | null): string {
  const where = [`geo_target_constant.name LIKE ${contains(name)}`];
  if (country !== null) where.push(`geo_target_constant.country_code = ${quoted(country)}`);
  where.push(`geo_target_constant.status = ${quoted('ENABLED')}`);
  return select({
    fields: ['id', 'canonical_name', 'country_code', 'target_type', 'status'].map(
      (field) => `geo_target_constant.${field}`,
    ),
    from: 'geo_target_constant',
    where,
    limit: TARGETS,
  });
}

function interestsQuery(name: string): string {
  return select({
    fields: ['user_interest_id', 'name', 'taxonomy_type', 'launched_to_all', 'availabilities'].map(
      (field) => `user_interest.${field}`,
    ),
    from: 'user_interest',
    where: [
      `user_interest.name LIKE ${contains(name)}`,
      `user_interest.taxonomy_type IN (${quoted('AFFINITY')}, ${quoted('IN_MARKET')})`,
    ],
    limit: INTERESTS_ASKED,
  });
}

/** Demand Gen is the only kind of campaign we give interests to. */
function fitsDemandGen(interest: JsonObject): boolean {
  if (flagAt(interest, 'launchedToAll')) return true;
  return listAt(interest, 'availabilities').some((availability) => {
    const channel = optObject(availability as JsonObject, 'channel') ?? {};
    return (
      optText(channel, 'availabilityMode') === 'ALL_CHANNELS' ||
      optText(channel, 'advertisingChannelType') === 'DEMAND_GEN'
    );
  });
}

/**
 * Google knows a place by its English name only. A blank text finds nothing: the pattern for it
 * would find everything, so the harmless read is sent instead.
 */
export const findTargets: WireOperations['findTargets'] = operation({
  effect: 'read',
  check(_ctx, { query, country }) {
    if (typeof query !== 'string' || [...query.trim()].length > QUERY_LENGTH) {
      throw new TypeError('query is not a text of at most 80 characters');
    }
    if (country !== null && !COUNTRY.test(country)) {
      throw new TypeError('country is not two capital letters');
    }
  },
  refuse: (_ctx, { kind }) =>
    kind === 'place' || kind === 'interest'
      ? null
      : refusal('not_supported', 'kind', 'Google Ads has no targets of this kind.'),
  build(ctx, { query, kind, country }) {
    const name = query.trim();
    if (name === '') return refusalRequest(ctx);
    return search(ctx, kind === 'place' ? placesQuery(name, country) : interestsQuery(name));
  },
  read(_ctx, { query, kind }, json) {
    if (query.trim() === '') return { ok: true, value: [] };
    const rows = listAt(json, 'results') as JsonObject[];
    if (kind === 'place') {
      const places = rows.map((row) => objectAt(row, 'geoTargetConstant'));
      const value = places.map((place) => ({
        id: digitsAt(place, 'id'),
        label: textAt(place, 'canonicalName'),
      }));
      return { ok: true, value };
    }
    const interests = rows.map((row) => objectAt(row, 'userInterest')).filter(fitsDemandGen);
    const value = interests.slice(0, TARGETS).map((interest) => ({
      id: digitsAt(interest, 'userInterestId'),
      label: textAt(interest, 'name'),
    }));
    return { ok: true, value };
  },
});
