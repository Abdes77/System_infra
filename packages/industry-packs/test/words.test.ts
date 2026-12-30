import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  defineWord,
  type IndustryPack,
  WORD_FORMS,
  WORD_KEYS,
  WORDS,
  type WordForms,
  wordFormFault,
  wordsFor,
} from '../src/index.ts';
import { samplePack } from '../src/testing.ts';
import { hasControlSign } from '../src/words/define.ts';
import { wordTable } from '../src/words/index.ts';

const NAMES = ['one', 'many', 'a', 'the', 'theMany'] as const;
const five = (list: string): WordForms => {
  const [one, many, a, the, theMany] = list.split(', ') as [string, string, string, string, string];
  return { one, many, a, the, theMany };
};

const TABLE: [string, string, string][] = [
  [
    'unit',
    'unit, units, a unit, the unit, the units',
    'enhet, enheter, en enhet, enheten, enheterna',
  ],
  [
    'seller',
    'seller, sellers, a seller, the seller, the sellers',
    'säljare, säljare, en säljare, säljaren, säljarna',
  ],
  [
    'buyer',
    'buyer, buyers, a buyer, the buyer, the buyers',
    'köpare, köpare, en köpare, köparen, köparna',
  ],
  [
    'owner',
    'owner, owners, an owner, the owner, the owners',
    'ägare, ägare, en ägare, ägaren, ägarna',
  ],
  [
    'branch',
    'branch, branches, a branch, the branch, the branches',
    'filial, filialer, en filial, filialen, filialerna',
  ],
  [
    'identifier',
    'serial number, serial numbers, a serial number, the serial number, the serial numbers',
    'serienummer, serienummer, ett serienummer, serienumret, serienumren',
  ],
  [
    'intake',
    'intake, intakes, an intake, the intake, the intakes',
    'inleverans, inleveranser, en inleverans, inleveransen, inleveranserna',
  ],
  [
    'usage',
    'usage, usages, a usage, the usage, the usages',
    'användning, användningar, en användning, användningen, användningarna',
  ],
  [
    'price',
    'price, prices, a price, the price, the prices',
    'pris, priser, ett pris, priset, priserna',
  ],
  [
    'equipment',
    'equipment, equipment, a piece of equipment, the equipment, the equipment',
    'utrustning, utrustningar, en utrustning, utrustningen, utrustningarna',
  ],
];

/** A pack no check has seen: only what `wordsFor` reads. */
const packOf = (words: unknown): IndustryPack => ({ words }) as unknown as IndustryPack;

// ---------- the same rules written the plain way ----------

type Raw = Record<string, Record<string, Record<string, unknown>>>;

function naiveCapital(form: string, language: string): string {
  const [base = ''] = language.toLowerCase().split('-');
  if (base === 'nl' && /^ij/.test(form)) return form.replace('ij', 'IJ');
  const [first = '', ...rest] = [...form];
  if (/\p{Lt}/u.test(first)) return form;
  const code = first.codePointAt(0) ?? 0;
  // The title-case letter stands just before the small one.
  if (['1c6', '1c9', '1cc', '1f3'].includes(code.toString(16))) {
    return String.fromCodePoint(code - 1) + rest.join('');
  }
  const rule = /^(tr|az|lt)$/.test(base) ? base : 'en';
  const [head = '', ...tail] = [...first.toLocaleUpperCase(rule)];
  const georgian = (head.codePointAt(0) ?? 0) >= 0x1c90 && (head.codePointAt(0) ?? 0) <= 0x1cbf;
  if (georgian) return form;
  return head + tail.join('').toLocaleLowerCase(rule) + rest.join('');
}

/** The languages of a table under a tag: as written, else the first that is equal without case. */
function under<T>(table: Record<string, T> | undefined, tag: string): T | undefined {
  const entries = Object.entries(table ?? {});
  const same = entries.filter(([key]) => key.toLowerCase() === tag.toLowerCase());
  return (same.find(([key]) => key === tag) ?? same[0])?.[1];
}

function naive(words: Raw | undefined, language: string) {
  const parts = language.split('-');
  const tags = parts.map((_, i) => parts.slice(0, parts.length - i).join('-'));
  return Object.fromEntries(
    TABLE.map(([key, en, sv]) => {
      const neutral: Record<string, WordForms> = { en: five(en), sv: five(sv) };
      const view: Record<string, string> = {};
      for (const name of NAMES) {
        const candidates: [unknown, string][] = [
          ...tags.map((tag): [unknown, string] => [under(words?.[key], tag)?.[name], tag]),
          ...tags.map((tag): [unknown, string] => [under(neutral, tag)?.[name], tag]),
          [under(words?.[key], 'en')?.[name], 'en'],
          [neutral.en?.[name], 'en'],
        ];
        const [form, from] = candidates.find(([f]) => typeof f === 'string' && f !== '') as [
          string,
          string,
        ];
        view[name] = form;
        view[`${name}Cap`] = naiveCapital(form, from);
      }
      return [key, view];
    }),
  );
}

// Every member can be there or not; a form can also be empty or no text.
const form = fc.oneof(
  fc.constantFrom('', 'ärta', 'ß', 'ilk', '7up', 'ijs', 'όχημα', 'ჩაი', '\u01c6ep', '\u01c5ep'),
  fc.string({ minLength: 1, maxLength: 8 }),
  fc.constantFrom<unknown>(null, 3, {}),
);
const forms = fc.record(
  { one: form, many: form, a: form, the: form, theMany: form },
  { requiredKeys: [] },
);
const languages = fc.record(
  { en: forms, sv: forms, de: forms, 'sv-FI': forms, 'SV-fi': forms, 'nl-BE': forms, TR: forms },
  { requiredKeys: [] },
);
const randomWords = fc.record(Object.fromEntries(TABLE.map(([key]) => [key, languages])), {
  requiredKeys: [],
}) as fc.Arbitrary<Raw>;

describe('the ten words', () => {
  it('forms: the ten words and their neutral forms in English and Swedish', () => {
    expect(WORD_KEYS).toEqual(TABLE.map(([key]) => key));
    expect(Object.keys(WORDS)).toEqual(WORD_KEYS);
    for (const [key, en, sv] of TABLE) {
      expect(WORDS[key]).toEqual({ key, neutral: { en: five(en), sv: five(sv) } });
    }
    expect(WORD_FORMS).toEqual([...NAMES, ...NAMES.map((n) => `${n}Cap`)]);
  });
});

describe('a word and its form', () => {
  it('define: a word is frozen all through and holds the five forms only', () => {
    const given = { ...five('a, b, c, d, e'), extra: 'x' };
    const word = defineWord('a_1', { en: given, sv: given });
    expect(word).toEqual({
      key: 'a_1',
      neutral: { en: five('a, b, c, d, e'), sv: five('a, b, c, d, e') },
    });
    for (const part of [word, word.neutral, word.neutral.en, word.neutral.sv, WORDS, WORD_KEYS]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
  });

  it('define: a bad key, a bad form and a key twice are refused', () => {
    const good = five('a, b, c, d, e');
    const neutral = { en: good, sv: good };
    for (const key of ['', 'A', '1a', '_a', 'a-b', '__proto__', 'a'.repeat(41)]) {
      expect(() => defineWord(key, neutral), key).toThrow(TypeError);
    }
    expect(defineWord('a'.repeat(40), neutral).key).toHaveLength(40);
    for (const bad of ['', ' a', 3 as unknown as string]) {
      expect(() => defineWord('a', { en: good, sv: { ...good, the: bad } })).toThrow(TypeError);
    }
    const word = defineWord('a', neutral);
    expect(() => wordTable([[word], [word]])).toThrow(TypeError);
  });

  it('define: the fault of a form', () => {
    expect(wordFormFault('')).toBe('empty');
    expect(wordFormFault('a'.repeat(41))).toBe('long');
    expect(wordFormFault('a'.repeat(100_000))).toBe('long');
    expect(wordFormFault('𝔞'.repeat(40))).toBeNull();
    expect(wordFormFault('a'.repeat(40))).toBeNull();
    expect(wordFormFault('$t(x)')).toBe('placeholder');
    expect(wordFormFault('{{x}}')).toBe('placeholder');
    const marks = [
      0, 9, 10, 13, 0x1f, 0x7f, 0x85, 0x9f, 0x61c, 0x200e, 0x200f, 0x2028, 0x2029, 0x202a, 0x202e,
      0x2066, 0x2069,
    ];
    for (const code of marks) {
      expect(wordFormFault(`a${String.fromCodePoint(code)}b`), `${code}`).toBe('format');
    }
    for (const bad of [' a', 'a ', '\u00a0a']) expect(wordFormFault(bad)).toBe('format');
    for (const empty of ['   ', '$']) expect(wordFormFault(empty)).toBe('empty');
    for (const good of ['a b', 'säljare', 'a-b', '{a}']) expect(wordFormFault(good)).toBeNull();
  });
});

describe('wordsFor', () => {
  it('total: every word and every form equals the plain way, for random packs', async () => {
    await fc.assert(
      fc.property(
        randomWords,
        fc.constantFrom('en', 'sv', 'de', 'sv-FI', 'de-AT', 'sv-fi', 'SV', 'nl-be-x', 'tr-TR'),
        (words, language) => {
          const answer = wordsFor(packOf(words), language);
          expect(Object.keys(answer)).toEqual(WORD_KEYS);
          for (const view of Object.values(answer)) {
            expect(Object.keys(view).sort()).toEqual([...WORD_FORMS].sort());
            for (const text of Object.values(view)) expect(text).not.toBe('');
          }
          expect(answer).toEqual(naive(words, language));
        },
      ),
      { numRuns: 200 },
    );
  });

  it('total: any language text and any pack give an answer, and nothing is thrown', async () => {
    await fc.assert(
      fc.property(fc.anything(), fc.string(), (words, language) => {
        for (const pack of [packOf(words), words as IndustryPack]) {
          expect(Object.keys(wordsFor(pack ?? null, language))).toEqual(WORD_KEYS);
        }
      }),
    );
    for (const language of ['', '-', '_', '__proto__', 'constructor', 'toString', 'x y']) {
      expect(wordsFor(null, language).unit?.one, language).toBe('unit');
    }
    // A malformed tag still has a base language before its first hyphen.
    expect(wordsFor(null, 'sv-').unit?.one).toBe('enhet');
  });

  it('total: a member that cannot be read counts as missing', () => {
    const refuse = (): never => {
      throw new Error('not readable');
    };
    const closed = new Proxy({}, { getOwnPropertyDescriptor: refuse, get: refuse });
    const getter = Object.defineProperty({}, 'unit', { enumerable: true, get: refuse });
    for (const pack of [closed, packOf(closed), packOf(getter), packOf({ unit: closed })]) {
      expect(wordsFor(pack as IndustryPack, 'sv')).toEqual(wordsFor(null, 'sv'));
    }
  });

  it('total: the answer is frozen, inherited members count as missing, other words are left out', () => {
    const inherited = packOf(
      Object.create({ unit: { en: { one: 'no' } } }, { extra: { value: {}, enumerable: true } }),
    );
    const answer = wordsFor(inherited, 'en');
    expect(answer).toEqual(wordsFor(null, 'en'));
    expect(wordsFor(packOf({ unit: { en: Object.create({ one: 'no' }) } }), 'en').unit?.one).toBe(
      'unit',
    );
    expect(wordsFor(packOf({ extra: { en: { one: 'x' } } }), 'en').extra).toBeUndefined();
    expect(Object.isFrozen(answer)).toBe(true);
    expect(Object.values(answer).every((view) => Object.isFrozen(view))).toBe(true);
    expect(wordsFor(samplePack(), 'sv').unit?.theMany).toBe('maskinerna');
  });
});

describe('the order in which a form is looked for', () => {
  const one = (words: unknown, language: string) => wordsFor(packOf(words), language).unit?.one;
  const given = (...tags: string[]) => ({
    unit: Object.fromEntries(tags.map((tag) => [tag, { one: `pack ${tag}` }])),
  });

  it("fallback: the pack's word in the language comes first", () => {
    expect(one(given('sv-FI', 'sv', 'en'), 'sv-FI')).toBe('pack sv-FI');
  });

  it("fallback: then the pack's word in the base language", () => {
    expect(one(given('sv', 'en'), 'sv-FI')).toBe('pack sv');
  });

  it('fallback: then the neutral word in the language, before the English of the pack', () => {
    expect(one(given('en'), 'sv')).toBe('enhet');
  });

  it('fallback: then the neutral word in the base language', () => {
    expect(one(given('en'), 'sv-FI')).toBe('enhet');
  });

  it("fallback: then the pack's English", () => {
    expect(one(given('en'), 'de')).toBe('pack en');
  });

  it('fallback: then the neutral English, and each form falls back by itself', () => {
    expect(one(given('sv'), 'de')).toBe('unit');
    const mixed = wordsFor(packOf({ unit: { sv: { one: 'x' }, en: { many: 'y' } } }), 'sv').unit;
    expect([mixed?.one, mixed?.many]).toEqual(['x', 'enheter']);
  });
});

describe('the capital first letter', () => {
  const cap = (language: string, text: string) =>
    wordsFor(packOf({ unit: { [language]: { one: text } } }), language).unit?.oneCap;

  it('capital: English and Swedish, the rest unchanged, a digit stays', () => {
    expect(cap('en', 'iPad case')).toBe('IPad case');
    expect(cap('en', '7up')).toBe('7up');
    expect(wordsFor(null, 'sv').owner?.oneCap).toBe('Ägare');
    expect(wordsFor(null, 'en').equipment?.aCap).toBe('A piece of equipment');
  });

  it('capital: by the rule of the language the form came from', () => {
    expect(cap('tr', 'ilan')).toBe('İlan');
    // Turkish is asked for, but the form is the neutral English one.
    expect(wordsFor(null, 'tr').intake?.oneCap).toBe('Intake');
    expect(wordsFor(null, 'tr').identifier?.one).toBe('serial number');
  });

  it('capital: a tag the runtime refuses', () => {
    expect(() => 'a'.toLocaleUpperCase('not a tag')).toThrow(RangeError);
    expect(cap('not a tag', 'ilan')).toBe('Ilan');
  });

  it('capital: a whole character, and only the first of several stays a capital', () => {
    expect(cap('de', 'ß')).toBe('Ss');
    expect(cap('de', 'ßa')).toBe('Ssa');
    // A character outside the first plane is two UTF-16 units.
    expect(cap('en', '𐐨x')).toBe('𐐀x');
  });
});

// ---------- TIP1S16 ----------

/** First and last of every range of signs that no text may hold. */
const CONTROL_RANGES: readonly (readonly [number, number])[] = [
  [0x0, 0x1f],
  [0x7f, 0x9f],
  [0x61c, 0x61c],
  [0x200e, 0x200f],
  [0x2028, 0x202e],
  [0x2066, 0x2069],
];
const CONTROL_SIGNS = CONTROL_RANGES.flatMap(([first, last]) =>
  Array.from({ length: last - first + 1 }, (_, i) => String.fromCodePoint(first + i)),
);
const hex = (text: string) => [...text].map((c) => c.codePointAt(0)?.toString(16)).join(' ');

describe('a sign that no text may hold', () => {
  it('finish control: each sign is found, and the neighbours of each range are not', () => {
    expect(CONTROL_SIGNS).toHaveLength(32 + 33 + 1 + 2 + 7 + 4);
    for (const sign of CONTROL_SIGNS) {
      for (const text of [sign, `${sign}a`, `a${sign}`, `${'a'.repeat(600)}${sign}b`]) {
        expect(hasControlSign(text), hex(sign)).toBe(true);
      }
    }
    for (const [first, last] of CONTROL_RANGES) {
      for (const code of [first - 1, last + 1].filter((c) => c >= 0)) {
        expect(hasControlSign(`a${String.fromCodePoint(code)}b`), code.toString(16)).toBe(false);
      }
    }
    // The neighbours of the surrogates.
    for (const sign of ['\ud7ff', '\ue000']) expect(hasControlSign(sign), hex(sign)).toBe(false);
  });

  it('finish control: a clean text of 600 characters has none', () => {
    const text = 'Så här 😀 '.repeat(70);
    expect([...text].length).toBeGreaterThanOrEqual(600);
    expect(hasControlSign(text)).toBe(false);
    expect(hasControlSign('')).toBe(false);
  });

  it('finish control: each sign between two letters is a fault of the format', () => {
    for (const sign of CONTROL_SIGNS) expect(wordFormFault(`a${sign}b`), hex(sign)).toBe('format');
  });

  it('finish control: a lone surrogate is refused wherever it stands, a whole pair is good', () => {
    for (const lone of ['\ud800', '\udbff', '\udc00', '\udfff']) {
      for (const text of [`${lone}ab`, `a${lone}b`, `ab${lone}`]) {
        expect(hasControlSign(text), hex(text)).toBe(true);
        expect(wordFormFault(text), hex(text)).toBe('format');
      }
    }
    // The two halves in the wrong order are two lone ones.
    expect(wordFormFault('a\ude00\ud83db')).toBe('format');
    for (const text of ['😀ab', 'a😀b', 'ab😀', '𝔞']) {
      expect(hasControlSign(text)).toBe(false);
      expect(wordFormFault(text)).toBeNull();
    }
  });
});

describe('a form that shows nothing', () => {
  it('finish empty: marks, signs, blanks and white space alone', () => {
    const blank = ['\u200b', '\u00ad', '\u2060', '\u3164', '\u2800', '\u0301', '\u{e0041}'];
    for (const text of [...blank, '\ud800', '\udc00', ' ', '\u00a0', '\n', '$', '{{']) {
      expect(wordFormFault(text), hex(text)).toBe('empty');
      expect(wordFormFault(text.repeat(3)), hex(text)).toBe('empty');
    }
    expect(wordFormFault(blank.join(' '))).toBe('empty');
    // Empty comes before long.
    expect(wordFormFault('$'.repeat(100))).toBe('empty');
  });

  it('finish empty: one letter or digit is enough, whatever stands beside it', () => {
    const persian = '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645';
    for (const text of ['7', 'a\u0301', persian, '$7', '٣', '車']) {
      expect(wordFormFault(text), hex(text)).toBeNull();
    }
  });
});

/** The capital that `wordsFor` makes of a form that a pack gives in a language. */
const capitalIn = (language: string, text: string) =>
  wordsFor(packOf({ unit: { [language]: { one: text } } }), language).unit?.oneCap;

describe('the length of a form with its capital', () => {
  it('finish long: a letter whose capital is longer counts as what it becomes', () => {
    const cases: [string, number][] = [
      ['ß', 38],
      ['ŉ', 38],
      ['ΐ', 37],
    ];
    for (const [letter, letters] of cases) {
      expect(wordFormFault(letter + 'a'.repeat(letters)), letter).toBeNull();
      expect([...(capitalIn('de', letter + 'a'.repeat(letters)) ?? '')], letter).toHaveLength(40);
      expect(wordFormFault(letter + 'a'.repeat(letters + 1)), letter).toBe('long');
    }
    expect(wordFormFault('a'.repeat(1_000_000))).toBe('long');
  });

  it('finish long: no form of a good pack has more than 40 characters', async () => {
    const start = fc.constantFrom('ß', 'ŉ', 'ΐ', 'ﬃ', 'ΰ', 'ij', 'i', '\u01c6', 'ჩ', 'և', 'ᾳ', '');
    const sign = fc.constantFrom('a', 'i', 'ß', 'ΐ', '𝔞', '7', '-');
    // Every second form has about as many characters as it may, where a longer capital shows.
    const rest = fc.oneof(
      fc.array(sign, { maxLength: 40 }),
      fc.array(sign, { minLength: 36, maxLength: 40 }),
    );
    const good = fc
      .tuple(start, rest)
      .map(([head, tail]) => head + tail.join(''))
      .filter((text) => wordFormFault(text) === null);
    await fc.assert(
      fc.property(
        fc.record({ one: good, many: good, a: good, the: good, theMany: good }),
        fc.constantFrom('en', 'de', 'el', 'nl', 'tr', 'az', 'lt', 'ka'),
        (given, language) => {
          const view = wordsFor(packOf({ unit: { [language]: given } }), language).unit;
          expect(view).toMatchObject(given);
          for (const text of Object.values(view ?? {})) {
            expect([...text].length, `${language} ${text}`).toBeLessThanOrEqual(40);
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe('the capital of each language', () => {
  it('finish capital: only Turkish, Azerbaijani and Lithuanian have a rule of the runtime', () => {
    for (const language of ['el', 'el-GR', 'en']) {
      expect(capitalIn(language, 'όχημα'), language).toBe('Όχημα');
    }
    // The Lithuanian rule is about the marks after a letter, so its first letters are the plain ones.
    expect(capitalIn('lt', 'ieva')).toBe('Ieva');
    expect(capitalIn('lt', '\u01f0a')).toBe('J\u030ca');
  });

  it('finish capital: Georgian writes no capital at the start of a word', () => {
    for (const language of ['ka', 'en', 'tr']) {
      expect(capitalIn(language, 'ჩაი'), language).toBe('ჩაი');
    }
    for (const letter of ['\u10d0', '\u10ff']) expect(capitalIn('ka', letter)).toBe(letter);
  });

  it('finish capital: the Dutch ij is one letter', () => {
    for (const language of ['nl', 'nl-BE', 'NL']) {
      expect(capitalIn(language, 'ijszeiler'), language).toBe('IJszeiler');
      expect(capitalIn(language, 'fiets'), language).toBe('Fiets');
      expect(capitalIn(language, 'bij'), language).toBe('Bij');
    }
    expect(capitalIn('de', 'ijszeiler')).toBe('Ijszeiler');
    expect(capitalIn('nld', 'ijszeiler')).toBe('Ijszeiler');
  });

  it('finish capital: a digraph letter gets its title-case letter, which stays', () => {
    const pairs = [
      ['\u01c6', '\u01c5'],
      ['\u01c9', '\u01c8'],
      ['\u01cc', '\u01cb'],
      ['\u01f3', '\u01f2'],
    ] as const;
    for (const [small, title] of pairs) {
      for (const language of ['hr', 'tr']) {
        expect(capitalIn(language, `${small}ep`), hex(small)).toBe(`${title}ep`);
        expect(capitalIn(language, `${title}ep`), hex(title)).toBe(`${title}ep`);
      }
    }
    expect(capitalIn('el', '\u1f88')).toBe('\u1f88');
  });

  it('finish capital: of several characters only the first stays a capital', () => {
    expect(capitalIn('de', 'ß')).toBe('Ss');
    expect(capitalIn('en', 'ﬃx')).toBe('Ffix');
    expect(capitalIn('hy', 'և')).toBe('Եւ');
    expect(capitalIn('en', 'ŉa')).toBe('ʼna');
  });

  it('finish capital: the Turkish dot, by the first part of the tag without case', () => {
    for (const language of ['tr', 'tr-TR', 'TR', 'az', 'AZ-latn']) {
      expect(capitalIn(language, 'ilan'), language).toBe('İlan');
    }
    for (const language of ['en', 'sv', 'de', 'lt', 'nl', 'trx', 'not a tag', 'x-tr', '']) {
      expect(capitalIn(language, 'ilan'), language).toBe('Ilan');
    }
  });
});

describe('the tag of a language', () => {
  const one = (words: unknown, language: string) => wordsFor(packOf(words), language).unit?.one;
  const given = (...tags: string[]) => ({
    unit: Object.fromEntries(tags.map((tag) => [tag, { one: `pack ${tag}` }])),
  });

  it('finish language: one part at a time is dropped from the end', () => {
    const tags = ['zh-Hant-TW', 'zh-Hant', 'zh'];
    for (const [i, tag] of tags.entries()) {
      expect(one(given('en', ...tags.slice(i).reverse()), 'zh-Hant-TW')).toBe(`pack ${tag}`);
      expect(one(given(tag), 'zh-Hant-TW')).toBe(`pack ${tag}`);
    }
    expect(one(given('en'), 'zh-Hant-TW')).toBe('pack en');
    expect(one({}, 'zh-Hant-TW')).toBe('unit');
    // Never a longer tag than the one asked for, and no part from the middle.
    expect(one(given('zh-Hant-TW', 'zh-TW', 'Hant'), 'zh-Hant')).toBe('unit');
  });

  it('finish language: tags are compared without case', () => {
    for (const language of ['SV', 'sv-fi', 'Sv-Se']) expect(one({}, language)).toBe('enhet');
    expect(one(given('sv-FI', 'sv'), 'sv-fi')).toBe('pack sv-FI');
    expect(one(given('sv-FI'), 'SV')).toBe('enhet');
    expect(one(given('ZH-hant'), 'zh-Hant-TW')).toBe('pack ZH-hant');
    expect(one(given('EN'), 'de')).toBe('pack EN');
  });

  it('finish language: of two that differ only in case the exact one wins, else the first', () => {
    const words = given('SV-fi', 'sv-FI', 'sv');
    expect(one(words, 'sv-FI')).toBe('pack sv-FI');
    expect(one(words, 'SV-fi')).toBe('pack SV-fi');
    expect(one(words, 'sv-fi')).toBe('pack SV-fi');
    expect(one(given('sv-FI', 'SV-fi'), 'sv-fi')).toBe('pack sv-FI');
  });

  it('finish language: the capital follows the tag the form was found under', () => {
    const words = packOf({ unit: { TR: { one: 'ilan' }, en: { many: 'ilanlar' } } });
    const view = wordsFor(words, 'tr-CY').unit;
    expect([view?.oneCap, view?.manyCap]).toEqual(['İlan', 'Ilanlar']);
  });

  it('finish language: keys that cannot be read and a text without an end are no harm', () => {
    let reads = 0;
    const closed = new Proxy({ sv: { one: 'x' } } as Record<string, unknown>, {
      ownKeys: () => {
        throw new Error('not readable');
      },
      getOwnPropertyDescriptor: (target, key) => {
        reads += 1;
        return Object.getOwnPropertyDescriptor(target, key);
      },
    });
    // The keys cannot be listed, but a tag written exactly so is still found.
    expect(one({ unit: closed }, 'sv-FI')).toBe('x');
    expect(one({ unit: closed }, 'SV')).toBe('enhet');
    reads = 0;
    expect(one({ unit: closed }, `sv${'-'.repeat(1_000_000)}`)).toBe('x');
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThan(500);
    // Only the first 100 characters are looked at.
    expect(one(given('sv-a'), `sv-a-${'b'.repeat(1000)}`)).toBe('pack sv-a');
    const long = `sv-${'b'.repeat(98)}`;
    expect(one(given(long), long)).toBe('enhet');
    expect(one(given(long.slice(0, 100)), long)).toBe(`pack ${long.slice(0, 100)}`);
  });
});
