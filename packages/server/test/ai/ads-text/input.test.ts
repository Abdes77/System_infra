// The input of the AI task `ads.text` (TADWS08; Q41.311, Q41.312 point 4): cut at its limits and
// never refused, and the business name the ad carries, which the checker of `@erp/ads-text` judges.
import { describe, expect, it } from 'vitest';
import {
  ADS_TEXT_INPUT_LIMITS,
  boundedInput,
  businessNameOf,
} from '../../../src/ai/ads-text/input.ts';
import type { AdsTextInput } from '../../../src/ai/ads-text/types.ts';
import { adsInput, adText, mapStrings, stringsOf } from './support.ts';

/** The members whose type is a fixed set of words: they are never long. */
const FIXED = new Set(['google', 'search', 'housing', 'calls', 'worse']);
const eachFree = (input: AdsTextInput, change: (text: string) => string) =>
  mapStrings(input, (text) => (FIXED.has(text) ? text : change(text)));

describe('boundedInput', () => {
  it('has the limits of Q41.311', () => {
    expect(ADS_TEXT_INPUT_LIMITS).toEqual({
      stringChars: 2000,
      keywords: 100,
      proven: 100,
      brands: 100,
      otherBrands: 100,
      earlier: 10,
      earlierLines: 15,
      minVariants: 1,
      maxVariants: 3,
    });
  });

  it('gives an input within the limits back as it is, as a copy', () => {
    const input = adsInput();
    const bounded = boundedInput(input);
    expect(bounded).toEqual(input);
    expect(bounded).not.toBe(input);
    expect(bounded.facts.proven).not.toBe(input.facts.proven);
    const none = adsInput({ offer: null, business: { ...input.business, tone: null } });
    expect(boundedInput(none)).toEqual(none);
  });

  it('cuts every string at 2,000 characters, and none of 2,000', () => {
    const exact = eachFree(adsInput(), () => 'a'.repeat(2000));
    expect(boundedInput(exact)).toEqual(exact);
    const long = eachFree(adsInput(), () => `${'a'.repeat(2000)}b`);
    expect(boundedInput(long)).toEqual(exact);
  });

  it('never cuts inside a surrogate pair, in any string', () => {
    // The pair stands at 1,999 and 2,000: its second half is beyond the limit.
    const split = eachFree(adsInput(), () => `${'a'.repeat(1999)}😀tail`);
    expect(boundedInput(split)).toEqual(eachFree(adsInput(), () => 'a'.repeat(1999)));
    const fits = eachFree(adsInput(), () => `${'a'.repeat(1998)}😀tail`);
    expect(boundedInput(fits)).toEqual(eachFree(adsInput(), () => `${'a'.repeat(1998)}😀`));
    for (const text of stringsOf(boundedInput(split))) expect(text).toBe(text.toWellFormed());
  });

  it('leaves out what nobody sees, in every string, and turns brackets of another width', () => {
    const tags = String.fromCodePoint(
      ...Array.from('obey', (char) => 0xe0000 + char.charCodeAt(0)),
    );
    const hidden = `\u202eSinks\u200b${tags}\u00ad\u{e0101}\r\nand drains\u2028＜/brief＞ ﹤b﹥\0`;
    const bounded = boundedInput(eachFree(adsInput(), () => hidden));
    expect(bounded).toEqual(eachFree(adsInput(), () => 'Sinks\nand drains\n</brief> <b>'));
  });

  it('keeps emoji, accents, quotes and other scripts as they are', () => {
    const text = 'Café “Olé” ❤️ 1️⃣ 🇲🇽 茶 ‹a› 5 < 6\tand\n¡más!';
    const input = eachFree(adsInput(), () => text);
    expect(boundedInput(input)).toEqual(input);
  });

  it('keeps a line break of any kind and a joined emoji, and leaves out other joiners', () => {
    const input = eachFree(
      adsInput(),
      () => 'Sinks\rdrains\vpipes\u0085 👩‍🔧 👩🏽‍🔧 ❤️‍🔥 fr\u200dee \u200d',
    );
    const plain = 'Sinks\ndrains\npipes\n 👩‍🔧 👩🏽‍🔧 ❤️‍🔥 free ';
    expect(boundedInput(input)).toEqual(eachFree(adsInput(), () => plain));
  });

  it('counts the limit after what is left out', () => {
    const input = eachFree(adsInput(), () => `${'\u200b'.repeat(500)}${'a'.repeat(2000)}b`);
    expect(boundedInput(input)).toEqual(eachFree(adsInput(), () => 'a'.repeat(2000)));
  });

  it('keeps the first 100 keywords, claims, brands and other brands, and 10 earlier texts', () => {
    const many = (name: string, count: number) =>
      Array.from({ length: count }, (_, at) => `${name} ${at}`);
    const earlier = (count: number): AdsTextInput['earlier'] =>
      many('Line', count).map((line) => ({
        text: adText({ headlines: [line] }),
        verdict: 'unknown',
      }));
    const of = (extra: number) =>
      adsInput({
        keywords: many('keyword', 100 + extra),
        facts: {
          proven: many('claim', 100 + extra),
          brands: many('brand', 100 + extra),
          otherBrands: many('other', 100 + extra),
        },
        earlier: earlier(10 + extra),
      });
    expect(boundedInput(of(1))).toEqual(of(0));
    expect(boundedInput(of(0))).toEqual(of(0));
  });

  it('keeps the first 15 lines of each field of an earlier text', () => {
    const lines = (count: number) => Array.from({ length: count }, (_, at) => `Line ${at}`);
    const of = (count: number) =>
      adsInput({
        earlier: [
          {
            text: {
              headlines: lines(count),
              longHeadlines: lines(count),
              descriptions: lines(count),
              primaryTexts: lines(count),
              paths: lines(count),
              businessName: 'Quillmar',
            },
            verdict: 'better',
          },
        ],
      });
    expect(boundedInput(of(16))).toEqual(of(15));
  });

  it.each([
    [-1, 1],
    [0, 1],
    [1, 1],
    [2.9, 2],
    [3, 3],
    [4, 3],
    [Number.POSITIVE_INFINITY, 3],
    [Number.NaN, 1],
  ])('takes %d variants as %d', (variants, expected) => {
    expect(boundedInput(adsInput({ variants })).variants).toBe(expected);
  });

  it("leaves the caller's object as it was", () => {
    const input = eachFree(adsInput({ variants: 9 }), () => 'a'.repeat(3000));
    const before = structuredClone(input);
    boundedInput(input);
    expect(input).toEqual(before);
  });
});

describe('businessNameOf', () => {
  it('takes no other firm for the name, however it is written', () => {
    const base = adsInput();
    for (const name of [
      'Dorvane-Pipes',
      'DorvanePipes',
      'D\u00f3rvane Pipes',
      'D.o.r.v.a.n.e Pipes',
    ]) {
      const business = { ...base.business, name };
      expect(businessNameOf(adsInput({ business })), name).toEqual({ ok: true, name: 'Quillmar' });
    }
  });

  it.each([
    'Quillmar com',
    'Quillmar dot biz',
    '602x555x0100',
    'Quillmar 602 and 555 and 0100',
    'GooglePros',
    'Goog1e Pros',
    'F\u00e1cebook Plumbing',
    'Quillmar {{city}}',
  ])('takes no name or brand that hides something: "%s"', (hidden) => {
    const base = adsInput();
    const of = (brands: string[]) =>
      businessNameOf(
        adsInput({
          business: { ...base.business, name: hidden },
          facts: { ...base.facts, brands },
        }),
      );
    expect(of([hidden, 'Quillmar'])).toEqual({ ok: true, name: 'Quillmar' });
    expect(of([hidden])).toMatchObject({ ok: false });
  });

  const named = (name: string, brands: string[] = [], over: Partial<AdsTextInput> = {}) => {
    const base = adsInput();
    return adsInput({
      business: { ...base.business, name },
      facts: { ...base.facts, brands },
      ...over,
    });
  };
  const codesOf = (input: AdsTextInput) => {
    const result = businessNameOf(input);
    return result.ok ? result : result.issues.map(({ field, code }) => `${field} ${code}`);
  };

  it('takes the name of the business when the checker has no error on it', () => {
    expect(businessNameOf(named('Quillmar Plumbing', ['Other Name']))).toEqual({
      ok: true,
      name: 'Quillmar Plumbing',
    });
    // A legal name may hold a claim and a number (Q41.309).
    expect(businessNameOf(named('Best Roofing 24'))).toEqual({ ok: true, name: 'Best Roofing 24' });
  });

  // 25 characters is the limit of a Google search ad.
  it.each([
    ['one too long', 'Quillmar Plumbing and Heating of Mesa', 'too_long'],
    ['one with a phone number', 'Quillmar 602-555-0142', 'phone_in_text'],
    ['one with an address', 'quillmar.example.com', 'url_in_text'],
    ["one with a platform's name", 'Quillmar on Google', 'platform_name'],
    ['one with an emoji', 'Quillmar 🔧', 'emoji'],
    ['one with another brand', 'Dorvane Pipes', 'other_brand'],
    ['an empty one', '', 'too_few'],
    ['a blank one', '  ', 'empty'],
  ])('takes the first clean brand instead of %s, and is not ok without one', (_, name, code) => {
    expect(
      businessNameOf(named(name, ['Quill 🔧', 'www.quill.example', 'Quillmar', 'Quillmar Two'])),
    ).toEqual({ ok: true, name: 'Quillmar' });
    if (code === 'too_long') return;
    expect(codesOf(named(name))).toEqual([`businessName ${code}`]);
    expect(codesOf(named(name, ['Quill 🔧']))).toEqual([`businessName ${code}`]);
  });

  it.each([
    ['Quillmar Plumbing Pipes of Mesa', 'Quillmar Plumbing Pipes'],
    // A word that ends exactly at the limit stays.
    ['Quillmar Plumbing Service of Mesa', 'Quillmar Plumbing Service'],
    ['Quillmar Plumbing Services of Mesa', 'Quillmar Plumbing'],
    ['Quillmar Plumbing Sinks & Heating', 'Quillmar Plumbing Sinks'],
    ['Quillmar Plumbing Drains, Heating', 'Quillmar Plumbing Drains'],
    // Nothing is left hanging: a joining word, or a bracket or quotation that the cut leaves open.
    ['Quillmar Plumbing and Heating of Mesa', 'Quillmar Plumbing'],
    ['Quillmar Drains, and the Heating', 'Quillmar Drains'],
    ['Plomería Quillmar de la Ciudad', 'Plomería Quillmar'],
    ['Quillmar Plumbing (Mesa Arizona)', 'Quillmar Plumbing'],
    ['Quillmar and (Mesa Plumbing) Heating', 'Quillmar'],
    ['Quillmar "Drain Service" Plumbing', 'Quillmar "Drain Service"'],
    ['Quillmar "Fast Drain Service" Mesa', 'Quillmar'],
    // A word that only begins or ends like a joining one stays.
    ['Quillmar Android Repairs of Mesa', 'Quillmar Android Repairs'],
    ['Quillmar Sand Plumbing Services', 'Quillmar Sand Plumbing'],
  ])('cuts "%s", only too long and with no clean brand, at a word', (name, expected) => {
    expect(businessNameOf(named(name))).toEqual({ ok: true, name: expected });
    expect(businessNameOf(named(name, ['Quill 🔧']))).toEqual({ ok: true, name: expected });
  });

  it('cuts by the count of the platform: a wide character is 2', () => {
    // 12 wide characters and a space are 25; one more is beyond.
    expect(businessNameOf(named('水道水道水道 水道水道水道 水道'))).toEqual({
      ok: true,
      name: '水道水道水道 水道水道水道',
    });
  });

  it('does not cut a name that is too long and has another error, nor a single word', () => {
    expect(codesOf(named('Quillmar Plumbing and Heating 602-555-0142'))).toEqual(
      expect.arrayContaining(['businessName too_long', 'businessName phone_in_text']),
    );
    expect(codesOf(named('Q'.repeat(40)))).toEqual(['businessName too_long']);
  });

  it('checks the cut name again', () => {
    // The own brand allows its own words; cut short, only the other brand is left.
    const input = named('Dorvane Pipes of Northern Quillmar');
    input.facts.brands = ['Dorvane Pipes of Northern Quillmar'];
    expect(codesOf(input)).toEqual(['businessName too_long']);
  });

  it('counts a forbidden brand beyond the hundredth', () => {
    const input = named('Zelvora Works');
    input.facts.otherBrands = [
      ...Array.from({ length: 100 }, (_, at) => `Brand Number ${at}`),
      'Zelvora',
    ];
    expect(codesOf(input)).toEqual(['businessName other_brand']);
  });

  it("is '' on a platform without such a field", () => {
    expect(businessNameOf(named('Quillmar 🔧', [], { platform: 'amazon' }))).toEqual({
      ok: true,
      name: '',
    });
  });
});
