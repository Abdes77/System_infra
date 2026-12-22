// The ids an ad group can be aimed at: places and interests (Q41.914).
import { at, idAt, listAt, readAnswer, textAt } from './answer.ts';
import { missing } from './errors.ts';
import { operation } from './operation.ts';
import { checkId, refuse } from './refuse.ts';
import { get, post } from './request.ts';
import { PLACEMENTS } from './targeting.ts';
import type { WireAnswer, WireTarget } from './wire.ts';

interface FindInput {
  query: string;
  kind: 'place' | WireTarget['facet'];
  country: string | null;
}
type Found = { id: string; label: string }[];

/** TikTok's kinds of places in words. Not `ZIP_CODE`: its ids belong in another field. */
const PLACE_KINDS: Readonly<Record<string, string>> = {
  COUNTRY: 'country',
  PROVINCE: 'state or province',
  CITY: 'city or county',
  DISTRICT: 'district or city',
  DMA: 'DMA',
};
/** The levels above a place: district, city, province, country. */
const MAX_LEVELS = 4;
const MAX_KEYWORD = 100;

function checkQuery(query: string): string {
  if (typeof query !== 'string' || query.trim() === '') refuse('text_not_supported', 'query');
  return query;
}

function regionsOf(country: string | null): string[] | undefined {
  if (country === null) return undefined;
  if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) {
    refuse('not_supported', 'country');
  }
  return [country];
}

/** Null under a name that is there: TikTok has nothing to list. */
const rowsAt = (row: unknown, key: string): unknown[] | undefined =>
  at(row, key) === null ? [] : listAt(row, key);

/** The places that can be used, each with the places it lies in: there are many Springfields. */
function readPlaces(data: unknown): WireAnswer<Found> {
  const rows = rowsAt(data, 'targeting_tag_list');
  if (rows === undefined) return { ok: false, error: missing('targeting_tag_list') };
  const parents = new Map(
    (listAt(data, 'parent_tags') ?? []).map((row) => [idAt(at(row, 'geo'), 'geo_id'), row]),
  );
  const value: Found = [];
  for (const row of rows) {
    const geo = at(row, 'geo');
    const kind = textAt(geo, 'geo_type') ?? '';
    const usable = textAt(at(row, 'status_info'), 'status') === 'ENABLED';
    if (!usable || !Object.hasOwn(PLACE_KINDS, kind)) continue;
    const id = idAt(geo, 'geo_id');
    if (id === undefined) return { ok: false, error: missing('geo_id') };
    const name = textAt(row, 'name');
    if (name === undefined) return { ok: false, error: missing('name') };
    const region = textAt(geo, 'region_code');
    if (region === undefined) return { ok: false, error: missing('region_code') };
    const names = [name, ...namesAbove(geo, parents)];
    value.push({ id, label: `${names.join(', ')} (${PLACE_KINDS[kind]}, ${region})` });
  }
  return { ok: true, value };
}

/** The names of the places around `geo`, from the smallest up, without the country. */
function namesAbove(geo: unknown, parents: ReadonlyMap<string | undefined, unknown>): string[] {
  const names: string[] = [];
  let place = geo;
  for (let level = 0; level < MAX_LEVELS; level++) {
    const parent = parents.get(idAt(place, 'parent_id') ?? '0');
    const name = textAt(parent, 'name');
    place = at(parent, 'geo');
    if (name === undefined || textAt(place, 'geo_type') === 'COUNTRY') break;
    names.push(name);
  }
  return names;
}

/** `search_result` is a map from each keyword to its list. We sent one, so every list is ours. */
function readInterests(data: unknown): WireAnswer<Found> {
  const result = at(at(data, 'general_interest'), 'search_result');
  if (typeof result !== 'object' || Array.isArray(result)) {
    return { ok: false, error: missing('search_result') };
  }
  const value: Found = [];
  for (const keyword of Object.keys(result ?? {})) {
    const rows = rowsAt(result, keyword);
    if (rows === undefined) return { ok: false, error: missing('search_result') };
    for (const row of rows) {
      const id = idAt(row, 'id');
      if (id === undefined) return { ok: false, error: missing('id') };
      const label = textAt(row, 'name');
      if (label === undefined) return { ok: false, error: missing('name') };
      value.push({ id, label });
    }
  }
  return { ok: true, value };
}

export const findTargets = operation<FindInput, Found>({
  // The search for places is a `POST` only because a URL can be too short for its keywords.
  effect: 'read',
  build(ctx, { query, kind, country }) {
    const advertiser_id = checkId(ctx.accountId, 'accountId');
    const keyword = checkQuery(query);
    if (kind === 'place') {
      return post('/tool/targeting/search/', {
        advertiser_id,
        // Required, but the input names no goal: the pair of a lead form.
        objective_type: 'LEAD_GENERATION',
        promotion_type: 'LEAD_GENERATION',
        placements: PLACEMENTS,
        search_type: 'FUZZY_SEARCH',
        keywords: [keyword],
        geo_types: Object.keys(PLACE_KINDS),
        region_codes: regionsOf(country),
      });
    }
    if (kind !== 'interest') refuse('not_supported', 'kind');
    if (keyword.length > MAX_KEYWORD) refuse('too_long', 'query');
    return get('/targeting/search/', {
      advertiser_id,
      targeting_type: 'INTEREST_AND_BEHAVIOR',
      sub_targeting_types: ['GENERAL_INTEREST'],
      search_keywords: [keyword],
    });
  },
  parse(_ctx, { kind }, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    return kind === 'place' ? readPlaces(answer.data) : readInterests(answer.data);
  },
});
