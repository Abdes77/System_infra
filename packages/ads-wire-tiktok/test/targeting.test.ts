// @vitest-environment node
// Whom an ad group is shown to (Q41.910): in which mode TikTok gets the targeting, so that it
// obeys it, and that nothing asked for is left out. The refusals of `targetingOf` for a campaign
// stand in create-campaign.test.ts; here they are asked of the ad group.
import { describe, expect, it } from 'vitest';
import type { Refusal } from '../src/refuse.ts';
import { targetingFields, targetingOf } from '../src/targeting.ts';
import type { WireCategory, WireContext, WireTargeting } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2027-01-05T15:00:00.000Z',
};
const targeting: WireTargeting = {
  places: [{ kind: 'platform', id: '6252001', label: 'United States' }],
  excludedPlaces: [],
  languages: [],
  ageMin: null,
  ageMax: null,
  gender: 'all',
  targets: [],
};
const ADULTS = ['AGE_18_24', 'AGE_25_34', 'AGE_35_44', 'AGE_45_54', 'AGE_55_100'];
const place = { location_ids: ['6252001'] };

const of = (changes: object = {}, categories: WireCategory[] = []) =>
  targetingFields(targetingOf(ctx, { targeting: { ...targeting, ...changes }, categories }));
const refused = (changes: object, code: Refusal, field: string, categories: WireCategory[] = []) =>
  expectRefusal(() => of(changes, categories), code, field);
const target = (facet: string, id = '26100') => ({ facet, id, label: 'Made up' });

const automatic = (spc_audience_age: string, more: object = {}) => ({
  targeting_optimization_mode: 'AUTOMATIC',
  suggestion_audience_enabled: false,
  targeting_spec: { ...place, ...more, spc_audience_age },
});
const manual = (more: object = {}) => ({
  targeting_optimization_mode: 'MANUAL',
  targeting_spec: { ...place, age_groups: ADULTS, gender: 'GENDER_UNLIMITED', ...more },
});

describe('the automatic mode', () => {
  it('is for no age, gender or target, for 18 and older, and for 25 and older', () => {
    for (const ages of [{}, { ageMin: 18 }, { ageMax: 100 }, { ageMin: 18, ageMax: 100 }]) {
      expect(of(ages)).toEqual(automatic('OVER_EIGHTEEN'));
    }
    expect(of({ ageMin: 25 })).toEqual(automatic('OVER_TWENTY_FIVE'));
    expect(of({ ageMin: 25, ageMax: 100 })).toEqual(automatic('OVER_TWENTY_FIVE'));
  });

  it('obeys languages too', () => {
    expect(of({ languages: ['es-US', 'en'] })).toEqual(
      automatic('OVER_EIGHTEEN', { languages: ['es', 'en'] }),
    );
  });
});

describe('the manual mode', () => {
  it('always has ages and gender', () => {
    expect(of({ gender: 'female' })).toEqual(manual({ gender: 'GENDER_FEMALE' }));
    expect(of({ gender: 'male', ageMin: 25 })).toEqual(
      manual({ gender: 'GENDER_MALE', age_groups: ADULTS.slice(1) }),
    );
    expect(of({ ageMin: 35 })).toEqual(manual({ age_groups: ADULTS.slice(2) }));
    // As many groups as "25 and older", but not the same people.
    expect(of({ ageMax: 54 })).toEqual(manual({ age_groups: ADULTS.slice(0, 4) }));
  });

  it('has the targets, and lets TikTok go beyond none of them', () => {
    const interests = { interest_category_ids: ['26100'], smart_interest_behavior_enabled: false };
    const audiences = { audience_ids: ['7'], smart_audience_enabled: false };
    expect(of({ targets: [target('interest')] })).toEqual(manual(interests));
    expect(of({ targets: [target('audience', '7')] })).toEqual(manual(audiences));
    expect(
      of({ languages: ['en'], targets: [target('interest'), target('audience', '7')] }),
    ).toEqual(manual({ languages: ['en'], ...interests, ...audiences }));
  });

  it('is for every restricted category, with all adults and every gender', () => {
    for (const category of ['housing', 'employment', 'credit'] as const) {
      expect(of({}, [category])).toEqual(manual());
      for (const changes of [
        { ageMin: 18 },
        { ageMin: 25 },
        { ageMax: 100 },
        { gender: 'female' },
        { targets: [target('interest')] },
        { targets: [target('audience')] },
      ]) {
        refused(changes, 'restricted_targeting', 'targeting', [category]);
      }
    }
    refused({}, 'political_not_allowed', 'categories', ['political']);
  });
});

describe('the ages', () => {
  const GROUPS = [
    [18, 24],
    [25, 34],
    [35, 44],
    [45, 54],
    [55, 100],
  ] as const;

  /** The groups that together are exactly the span, or null when there are none such. */
  function expected(min: number, max: number): string[] | null {
    const inside = GROUPS.filter(([from, to]) => from >= min && to <= max);
    const years = inside.reduce((sum, [from, to]) => sum + to - from + 1, 0);
    return inside.length > 0 && years === max - min + 1
      ? inside.map(([from, to]) => `AGE_${from}_${to}`)
      : null;
  }

  it('from 13 to 100 are sent exactly or refused', () => {
    const years = Array.from({ length: 88 }, (_, i) => 13 + i);
    let allowed = 0;
    for (const ageMin of [null, ...years]) {
      for (const ageMax of [null, ...years]) {
        if (ageMin === null && ageMax === null) continue;
        const span = `${ageMin} to ${ageMax}`;
        const groups = expected(ageMin ?? 18, ageMax ?? 100);
        if (groups === null) {
          const field = GROUPS.some(([from]) => from === (ageMin ?? 18)) ? 'ageMax' : 'ageMin';
          refused({ ageMin, ageMax }, 'age_range', field);
          continue;
        }
        allowed++;
        const body = of({ ageMin, ageMax });
        if (groups.length === 5) expect(body, span).toEqual(automatic('OVER_EIGHTEEN'));
        else if (groups.length === 4 && groups[0] === 'AGE_25_34') {
          expect(body, span).toEqual(automatic('OVER_TWENTY_FIVE'));
        } else expect(body, span).toEqual(manual({ age_groups: groups }));
      }
    }
    // 15 spans with both years, 5 without the last and 5 without the first.
    expect(allowed).toBe(25);
  });

  it('never hold a minor, whatever is asked', () => {
    for (const ageMin of [null, 18, 25, 35, 45, 55]) {
      for (const gender of ['all', 'female'] as const) {
        const text = JSON.stringify(of({ ageMin, gender }));
        expect(text).not.toMatch(/AGE_13|"ALL"/);
        expect(text).toMatch(/OVER_EIGHTEEN|OVER_TWENTY_FIVE|AGE_55_100/);
      }
    }
  });
});
