import { describe, expect, it } from 'vitest';
import { cleanText, readLocation } from '../../../src/advertising/business-profile/facts.ts';
import { answerById, bodyOf, casesOf } from './cases/cases.ts';

const NAME = 'locations/4711000000000000001';
/** The facts of a location with a title and the given members. */
const factsOf = (members: Record<string, unknown>) =>
  readLocation({ name: NAME, title: 'Harbour Bikes', ...members }).facts;
const freeForm = (displayName: unknown, description?: unknown) => ({
  freeFormServiceItem: { label: { displayName, description } },
});

describe('the cases of the facts', () => {
  it.each(casesOf('TADQS03a'))('[$id] $title', (profile) => {
    const body = bodyOf(profile);
    if (profile.expect === 'refused') expect(() => readLocation(body)).toThrow(RangeError);
    else expect(readLocation(body)).toStrictEqual(profile.expect);
  });
});

describe('the rules without a case', () => {
  it.each([
    ['U+0085', '\u0085'],
    ['U+2028', '\u2028'],
    ['U+2029', '\u2029'],
    ['U+00A0', '\u00a0'],
  ])('%s between two words is a space', (_, space) => {
    expect(cleanText(`Harbour${space}Bikes`, 200)).toBe('Harbour Bikes');
    expect(cleanText(`Harbour ${space} Bikes${space}`, 200)).toBe('Harbour Bikes');
  });

  it('a cut that falls behind a space takes the space away', () => {
    expect(cleanText('Harbour Bikes', 8)).toBe('Harbour');
    expect(factsOf({ title: `${'a'.repeat(199)} b` }).title).toBe('a'.repeat(199));
  });

  it('a joiner that a cut leaves at the end goes too', () => {
    // A Persian word cut behind its non-joiner, which belongs to the letter before it.
    expect(cleanText('می\u200cرویم', 3)).toBe('می');
  });

  it('a street over its limit is cut once, as a whole: no later line is joined to a cut one', () => {
    const streetOf = (first: string) =>
      factsOf({ storefrontAddress: { addressLines: [first, 'Suite 4'] } }).address?.street;
    expect(streetOf(`${'a'.repeat(199)} b`)).toBe('a'.repeat(199));
    expect(streetOf(`${'a'.repeat(192)}👨‍👩‍👧‍👦 b`)).toBe('a'.repeat(192));
  });

  it('a half of a surrogate pair goes', () => {
    expect(cleanText('Harbour\ud800 Bikes', 200)).toBe('Harbour Bikes');
  });

  it('a value that is no string is no text', () => {
    expect([
      cleanText(7, 10),
      cleanText(null, 10),
      cleanText(['a'], 10),
      cleanText('', 10),
    ]).toEqual([null, null, null, null]);
  });

  it('a free service without a name is left out', () => {
    const items = [
      freeForm(undefined, 'Nameless'),
      freeForm(' ', 'Blank'),
      { freeFormServiceItem: {} },
      freeForm('Tube change'),
    ];
    expect(factsOf({ serviceItems: items }).services).toStrictEqual([
      { name: 'Tube change', text: null },
    ]);
  });

  it('a service that comes twice is kept twice', () => {
    const items = [freeForm('Tube change', 'Fast'), freeForm('Tube change', 'Fast')];
    expect(factsOf({ serviceItems: items }).services).toStrictEqual([
      { name: 'Tube change', text: 'Fast' },
      { name: 'Tube change', text: 'Fast' },
    ]);
  });

  it.each([
    ['24:30', { openTime: { hours: 8 }, closeTime: { hours: 24, minutes: 30 } }],
    ['8:75', { openTime: { hours: 8, minutes: 75 }, closeTime: { hours: 17 } }],
    ['no closeTime', { openTime: { hours: 8 } }],
  ])('a period with %s is left out, and its neighbour stays', (_, times) => {
    const day = { openDay: 'MONDAY', closeDay: 'MONDAY' };
    const periods = [
      { ...day, ...times },
      { ...day, openTime: { hours: 9 }, closeTime: { hours: 10 } },
    ];
    expect(factsOf({ regularHours: { periods } }).hours).toStrictEqual(['MONDAY 09:00-10:00']);
  });

  it('a website with a space inside is no fact', () => {
    expect(factsOf({ websiteUri: 'https://harbour-bikes.example/our shop' }).website).toBeNull();
    expect(factsOf({ websiteUri: 'https://harbour-bikes.example/\u200ashop' }).website).toBeNull();
  });

  it('a website with a user name alone, or with half of a surrogate pair, is no fact', () => {
    expect(factsOf({ websiteUri: 'https://marta@harbour-bikes.example' }).website).toBeNull();
    expect(factsOf({ websiteUri: 'https://harbour-bikes.example/\ud800' }).website).toBeNull();
  });

  it('a website with spaces around it is kept as written, trimmed', () => {
    expect(factsOf({ websiteUri: '  https://Harbour-Bikes.example \n' }).website).toBe(
      'https://Harbour-Bikes.example',
    );
  });
});

describe('what comes out and what does no harm', () => {
  it('keeps no price, person, coordinate, place id, label or store code of the full answer', () => {
    const answer = answerById('location-full').body;
    const out = JSON.stringify(readLocation(answer));
    const never = [
      '7315',
      '6120',
      'Jonas Berg',
      'Berg Holding',
      '45.523064',
      '122.676483',
      'ChIJ',
      'top-dealer-2026',
      'HB-PORTLAND-01',
    ];
    for (const text of never) {
      expect(JSON.stringify(answer)).toContain(text);
      expect(out).not.toContain(text);
    }
  });

  // Each of these takes minutes or more when a step grows with the square of the length.
  it.each([
    ['one long description', { profile: { description: 'word '.repeat(200_000) } }],
    ['one long run of joiners', { profile: { description: `a${'\u200d'.repeat(1_000_000)}` } }],
    ['one long run of combining marks', { title: `a${'\u0301'.repeat(1_000_000)}bc` }],
    [
      'many services',
      { serviceItems: Array.from({ length: 15_000 }, () => freeForm(' ', 'x'.repeat(20))) },
    ],
    [
      'many areas',
      {
        serviceArea: {
          places: { placeInfos: Array.from({ length: 40_000 }, () => ({ placeName: 'Salem' })) },
        },
      },
    ],
    ['one long website', { websiteUri: `https://harbour-bikes.example/${'a'.repeat(1_000_000)}` }],
  ])('reads an answer of 1 MB in one go: %s', (_, members) => {
    const body = { name: NAME, title: 'Harbour Bikes', ...members };
    expect(JSON.stringify(body).length).toBeGreaterThan(500_000);
    const read = () => readLocation(body);
    // A title of one character a reader sees, longer than the limit, cannot be cut: there is no title.
    if ('title' in members) expect(read).toThrow(RangeError);
    else expect(read().id).toBe('4711000000000000001');
  });

  it('takes __proto__ and constructor as the names they are', () => {
    const body: unknown =
      JSON.parse(`{"name":"${NAME}","title":"__proto__","__proto__":{"languageCode":"xx"},
      "categories":{"primaryCategory":{"displayName":"constructor","serviceTypes":[{"serviceTypeId":"__proto__","displayName":"__proto__"}]}},
      "serviceItems":[{"structuredServiceItem":{"serviceTypeId":"__proto__"}},{"structuredServiceItem":{"serviceTypeId":"toString"}}]}`);
    const { facts } = readLocation(body);
    expect(facts.title).toBe('__proto__');
    expect(facts.categories).toStrictEqual(['constructor']);
    expect(facts.services).toStrictEqual([{ name: '__proto__', text: null }]);
    expect(facts.language).toBeNull();
    expect(Object.hasOwn(Object.prototype, 'languageCode')).toBe(false);
  });

  it('refuses with a code and never with a text of the answer', () => {
    const refusalOf = (body: unknown) => {
      try {
        readLocation(body);
      } catch (error) {
        return error instanceof RangeError ? error.message : 'another error';
      }
      return 'none';
    };
    expect(refusalOf(null)).toBe('location_body');
    expect(refusalOf('secret words')).toBe('location_body');
    expect(refusalOf({ name: 'secret words', title: 'Harbour Bikes' })).toBe('location_name');
    expect(refusalOf({ name: NAME, title: ' ' })).toBe('location_title');
  });
});
