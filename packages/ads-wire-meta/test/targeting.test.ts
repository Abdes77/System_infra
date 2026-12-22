// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createAdGroup } from '../src/ad-group.ts';
import { createCampaign } from '../src/campaign.ts';
import { categoriesOf, findTargets, splitPlaceId, targetingOf } from '../src/targeting.ts';
import type { WireCategory, WireTarget, WireTargeting } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { adGroupInput, bodyOf, campaignInput, place, radius, targeting } from './create-inputs.ts';

const FACETS = ['industry', 'job_function', 'seniority', 'firm_size', 'audience'] as const;
const search = (kind: 'place' | WireTarget['facet'], country: string | null = null) => ({
  query: 'Orlando',
  kind,
  country,
});
const orlando = {
  key: '2430536',
  name: 'Orlando',
  type: 'city',
  country_code: 'US',
  country_name: 'United States',
  region: 'Florida',
  region_id: 3852,
};
const zip = { ...orlando, key: 'US:94304', name: '94304', type: 'zip', region: 'California' };
const found = (...data: unknown[]) => findTargets.parse(ctx, search('place'), respond({ data }));

describe('findTargets', () => {
  it('targets-facet: places and interests are searched, every other facet throws', () => {
    expect(queryOf(findTargets.build(ctx, search('place', 'US')).url)).toMatchObject({
      type: 'adgeolocation',
      country_code: 'US',
    });
    const interests = queryOf(findTargets.build(ctx, search('interest', 'US')).url);
    expect(interests.type).toBe('adinterest');
    expect(interests).not.toHaveProperty('country_code');
    for (const facet of FACETS) {
      expect(() => findTargets.build(ctx, search(facet))).toThrow(TypeError);
      expect(errorOf(findTargets.parse(ctx, search(facet), respond({ data: [] })))).toMatchObject(
        unreadable,
      );
    }
    for (const country of ['', 'us', 'USA']) {
      expect(() => findTargets.build(ctx, search('place', country))).toThrow(TypeError);
    }
  });

  it('targets-facet: labels name region and country, and the key of a zip is not doubled', () => {
    const { region: _, ...noRegion } = { ...orlando, key: '9', name: 'Monaco', country_code: 'MC' };
    expect(goodOf(found(orlando, zip, { ...noRegion, country_name: 'Monaco' }))).toEqual([
      { id: 'city:US:2430536', label: 'Orlando, Florida, United States' },
      { id: 'zip:US:94304', label: '94304, California, United States' },
      { id: 'city:MC:9', label: 'Monaco, Monaco' },
    ]);
  });

  it('targets-facet: every type but country, region, city and zip is left out', () => {
    const types = ['subcity', 'neighborhood', 'geo_market', 'country_group', 'electoral_district'];
    const others = types.map((type) => ({ ...orlando, type }));
    expect(goodOf(found(...others, orlando))).toHaveLength(1);
  });

  it('targets-facet: an entry without a readable key, name or country makes an error', () => {
    for (const more of [
      { key: undefined },
      { key: 'x' },
      { name: undefined },
      { country_code: 'us' },
      { country_name: undefined },
      { type: undefined },
    ]) {
      expect(errorOf(found({ ...orlando, ...more }))).toMatchObject(unreadable);
    }
    expect(errorOf(found({ ...zip, key: '94304' }))).toMatchObject(unreadable);
    expect(errorOf(findTargets.parse(ctx, search('place'), respond({})))).toMatchObject(unreadable);
  });

  it('targets-facet: 5,000 broken answers never throw', () => {
    expectSturdy(findTargets, search('place'), [{ data: [orlando, zip] }]);
    expectSturdy(findTargets, search('interest'), [{ data: [{ id: '6003', name: 'Baseball' }] }]);
  });
});

describe('places', () => {
  it('adset-places: each kind of place goes into its own list', () => {
    const places = [
      ...['country:US', 'country:CA', 'region:US:3847', 'city:US:2430536', 'zip:GB:SW1A 1AA'],
    ].map(place);
    const circle = { latitude: 40.7128, longitude: -74.006, distance_unit: 'kilometer' };
    const all = targetingOf(
      targeting({
        places: [...places, radius(10)],
        excludedPlaces: [place('zip:US:1'), radius(5)],
      }),
    );
    expect(all).toMatchObject({
      geo_locations: {
        countries: ['US', 'CA'],
        regions: [{ key: '3847' }],
        cities: [{ key: '2430536' }],
        zips: [{ key: 'GB:SW1A 1AA' }],
        custom_locations: [{ ...circle, radius: 10 }],
      },
      excluded_geo_locations: {
        zips: [{ key: 'US:1' }],
        custom_locations: [{ ...circle, radius: 5 }],
      },
    });
    expect(JSON.stringify(all)).not.toContain('location_types');
  });

  it('adset-places: any other form of an id throws', () => {
    for (const id of [
      ...['', 'US', 'country:', 'country:us', 'country:USA', 'country:US:1', ' country:US'],
      ...['region:3847', 'region:US:', 'region:US:x', 'city:US', 'city:US:1:2', 'city:US:1\n'],
      ...['zip:94304', 'zip:US:', 'zip:US:US:94304', 'subcity:US:1', 'Country:US'],
    ]) {
      expect(() => splitPlaceId(id), id).toThrow(TypeError);
      expect(() => targetingOf(targeting({ places: [place(id)] })), id).toThrow(TypeError);
      expect(() => targetingOf(targeting({ excludedPlaces: [place(id)] })), id).toThrow(TypeError);
    }
  });

  it('adset-places: no place throws, and so does a radius outside 1 to 80 km', () => {
    expect(() => targetingOf(targeting({ places: [] }))).toThrow(TypeError);
    const only = targeting({ places: [], excludedPlaces: [place('country:US')] });
    expect(() => targetingOf(only)).toThrow(TypeError);
    for (const km of [1, 1.5, 80]) {
      expect(targetingOf(targeting({ places: [radius(km)] }))).toMatchObject({
        geo_locations: { custom_locations: [{ radius: km, distance_unit: 'kilometer' }] },
      });
    }
    for (const km of [0, 0.9, 80.1, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => targetingOf(targeting({ places: [radius(km)] })), `${km}`).toThrow(TypeError);
    }
  });

  it('adset-places: a point that is not on the map throws', () => {
    for (const more of [{ latitude: 90.1 }, { longitude: -181 }, { latitude: Number.NaN }]) {
      const places = [{ ...radius(10), ...more }] as WireTargeting['places'];
      expect(() => targetingOf(targeting({ places }))).toThrow(TypeError);
    }
    const unknown = [{ kind: 'point' }] as unknown as WireTargeting['places'];
    expect(() => targetingOf(targeting({ places: unknown }))).toThrow(TypeError);
  });
});

describe('people', () => {
  it('adset-places: ages 18 to 65, always without the people of unknown age', () => {
    const both = targetingOf(targeting({ ageMin: 18, ageMax: 65 }));
    expect(both).toMatchObject({ age_min: 18, age_max: 65, user_age_unknown: false });
    const least = targetingOf(targeting({ ageMin: 30 }));
    expect(least).toMatchObject({ age_min: 30, user_age_unknown: false });
    expect(least).not.toHaveProperty('age_max');
    const most = targetingOf(targeting({ ageMax: 30 }));
    expect(most).toMatchObject({ age_max: 30, user_age_unknown: false });
    expect(most).not.toHaveProperty('age_min');
    for (const ages of [
      ...[{ ageMin: 17 }, { ageMax: 66 }, { ageMin: 13, ageMax: 17 }, { ageMin: 40, ageMax: 30 }],
      ...[{ ageMin: 20.5 }, { ageMin: Number.NaN }, { ageMax: 0 }],
    ]) {
      expect(() => targetingOf(targeting(ages)), JSON.stringify(ages)).toThrow(TypeError);
    }
  });

  it('adset-places: men, women or all; another word throws', () => {
    expect(targetingOf(targeting({ gender: 'male' }))).toMatchObject({ genders: [1] });
    expect(targetingOf(targeting({ gender: 'female' }))).toMatchObject({ genders: [2] });
    expect(targetingOf(targeting())).not.toHaveProperty('genders');
    const other = { gender: 'other' as 'all' };
    expect(() => targetingOf(targeting(other))).toThrow(TypeError);
  });

  it('adset-language: one language without a number drops the whole limit', () => {
    const limit = (...languages: string[]) => targetingOf(targeting({ languages }));
    expect(limit('de')).toMatchObject({ locales: [5] });
    expect(limit('en-US', 'en-GB', 'en')).toMatchObject({ locales: [6, 24] });
    for (const languages of [['es'], ['en-US', 'es'], ['es', 'de', 'en'], []]) {
      expect(limit(...languages)).not.toHaveProperty('locales');
    }
  });
});

describe('special categories', () => {
  const REAL = ['housing', 'employment', 'credit'] as const;
  /** Both requests, so that neither is the only net. */
  const build = (categories: WireCategory[], more: Partial<WireTargeting> = {}, context = ctx) => {
    const input = { categories, targeting: targeting(more) };
    return [
      () => createCampaign.build(context, campaignInput(input)),
      () => createAdGroup.build(context, adGroupInput(input)),
    ] as const;
  };

  it.each([
    ['the youngest age', { ageMin: 18 }],
    ['the oldest age', { ageMax: 65 }],
    ['a gender', { gender: 'female' }],
    ['an excluded place', { excludedPlaces: [place('country:CA')] }],
    ['a zip', { places: [place('country:US'), place('zip:US:94304')] }],
    ['a city', { places: [place('country:US'), place('city:US:2430536')] }],
    ['a radius under 25 km', { places: [radius(40), radius(24.9)] }],
    ['no place', { places: [] }],
    ['a place that cannot be read', { places: [place('US')] }],
  ] satisfies [string, Partial<WireTargeting>][])(
    'category-net: %s throws in campaign and ad set, for every category',
    (_, more) => {
      for (const category of REAL) {
        for (const make of build([category], more)) expect(make).toThrow(TypeError);
      }
    },
  );

  it('category-net: countries, regions and a radius of 25 km pass', () => {
    const places = [place('country:US'), place('region:US:3847'), radius(25)];
    for (const make of build(['housing'], { places })) expect(make).not.toThrow();
  });

  it('category-net: political and an unknown word throw, also beside another', () => {
    for (const category of ['political', 'gambling', ''] as WireCategory[]) {
      for (const make of [...build([category]), ...build(['housing', category])]) {
        expect(make).toThrow(TypeError);
      }
    }
  });

  it("category-net: Meta's names, once each, with the countries of the places", () => {
    const body = bodyOf(
      build(['credit', 'housing', 'employment', 'credit'], {
        places: [place('region:CA:1'), place('country:US'), place('region:CA:2')],
      })[0](),
    );
    expect(body.special_ad_categories).toEqual([
      ...['FINANCIAL_PRODUCTS_SERVICES', 'HOUSING', 'EMPLOYMENT'],
    ]);
    expect(body.special_ad_category_country).toEqual(['CA', 'US']);
  });

  it("category-net: a radius counts in the zone's country, also beside other places", () => {
    const toronto = { ...ctx, timeZone: 'America/Toronto' };
    const countries = (places: WireTargeting['places'], context = toronto) =>
      categoriesOf(context, targeting({ places }), ['housing']).countries;
    expect(countries([radius(30), radius(40)])).toEqual(['CA']);
    expect(countries([place('country:US'), radius(30)])).toEqual(['US', 'CA']);
    expect(countries([place('country:US')])).toEqual(['US']);
    expect(() => countries([radius(30)], { ...ctx, timeZone: 'UTC' })).toThrow(TypeError);
  });

  it("category-none: Meta's value for none is sent, and no country", () => {
    const body = bodyOf(build([])[0]());
    expect(body.special_ad_categories).toEqual(['NONE']);
    expect(body).not.toHaveProperty('special_ad_category_country');
  });
});
