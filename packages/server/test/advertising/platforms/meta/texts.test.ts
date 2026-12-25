// @vitest-environment node
// The text limits of the binding against both text checks in `main`, read by path as the wire is.
import { describe, expect, it } from 'vitest';
import { CAPABILITIES } from '../../../../../ads/src/capabilities.ts';
import type { PlanAd } from '../../../../../ads/src/model.ts';
import { lengthRules } from '../../../../../ads-text/src/lengths.ts';
import { refuseTexts, TEXT_LIMITS } from '../../../../src/advertising/platforms/meta/texts.ts';

type Numbers = Readonly<Record<string, number>>;
/** Both have it and Meta is never sent it (Q41.1550, 5). */
const NOT_SENT = 'businessName';

const kernel: Numbers = Object.fromEntries(
  Object.entries(CAPABILITIES.meta.texts.feed ?? {}).map(([field, rule]) => [field, rule.chars]),
);
const rules = lengthRules('meta', 'feed');
/** The first rule of a field is its main one. */
const ofText: Numbers = Object.fromEntries([...rules].reverse().map((r) => [r.field, r.chars]));

/** Every field both checks know and we send, with the smaller of their numbers. */
function smaller(one: Numbers, other: Numbers): Numbers {
  return Object.fromEntries(
    Object.keys(one)
      .filter((field) => field !== NOT_SENT && Object.hasOwn(other, field))
      .map((field) => [field, Math.min(one[field] as number, other[field] as number)]),
  );
}

describe('TEXT_LIMITS', () => {
  it('is the smaller number of both checks, for every field both have', () => {
    expect(Object.keys(CAPABILITIES.meta.texts)).toEqual(['feed']);
    expect(rules.map((r) => r.count)).toEqual(rules.map(() => 'characters'));
    expect(smaller(kernel, ofText)).toEqual(TEXT_LIMITS);
    expect([kernel[NOT_SENT], ofText[NOT_SENT]]).toEqual([75, 75]);
  });

  it.each(Object.keys(TEXT_LIMITS))('fails on the day one of them changes %s', (field) => {
    const planted = { ...kernel, [field]: 10 };
    expect(smaller(planted, ofText)).not.toEqual(TEXT_LIMITS);
    expect(smaller(kernel, { ...ofText, [field]: 10 })).not.toEqual(TEXT_LIMITS);
  });

  it('fails when both get a field we do not judge', () => {
    const one = { ...kernel, paths: 15 };
    expect(smaller(one, { ...ofText, paths: 15 })).not.toEqual(TEXT_LIMITS);
  });
});

const empty = { headlines: [], descriptions: [], primaryTexts: [] };
const fields = Object.entries(TEXT_LIMITS) as [keyof typeof TEXT_LIMITS, number][];

describe('refuseTexts', () => {
  it.each(fields)('%s: passes %i code points and refuses one more', (field, limit) => {
    for (const one of ['a', '😀']) {
      expect(refuseTexts({ ...empty, [field]: [one.repeat(limit)] })).toBeNull();
      expect(refuseTexts({ ...empty, [field]: [one.repeat(limit + 1)] })).toBe('text_too_long');
    }
  });

  it('judges every text of a list, also behind one that another rule refuses', () => {
    const headlines = [' ', 'Fresh coffee', 'a'.repeat(256)];
    expect(refuseTexts({ ...empty, headlines })).toBe('text_too_long');
  });

  it('takes the ad of the plan', () => {
    const ofPlan = (ad: PlanAd) => refuseTexts(ad);
    const ad = { headlines: ['a'], descriptions: [], primaryTexts: ['b'.repeat(1500)] };
    expect(ofPlan(ad as unknown as PlanAd)).toBe('text_too_long');
  });
});
