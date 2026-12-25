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
  const [first = '', ...rest] = [...form];
  const [head = '', ...tail] = [...first.toLocaleUpperCase(language)];
  return head + tail.join('').toLocaleLowerCase(language) + rest.join('');
}

function naive(words: Raw | undefined, language: string) {
  const base = language.split('-')[0] as string;
  return Object.fromEntries(
    TABLE.map(([key, en, sv]) => {
      const neutral: Record<string, WordForms> = { en: five(en), sv: five(sv) };
      const view: Record<string, string> = {};
      for (const name of NAMES) {
        const candidates: [unknown, string][] = [
          [words?.[key]?.[language]?.[name], language],
          [words?.[key]?.[base]?.[name], base],
          [neutral[language]?.[name], language],
          [neutral[base]?.[name], base],
          [words?.[key]?.en?.[name], 'en'],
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
  fc.constantFrom('', 'ärta', 'ß', 'ilk', '7up'),
  fc.string({ minLength: 1, maxLength: 8 }),
  fc.constantFrom<unknown>(null, 3, {}),
);
const forms = fc.record(
  { one: form, many: form, a: form, the: form, theMany: form },
  { requiredKeys: [] },
);
const languages = fc.record(
  { en: forms, sv: forms, de: forms, 'sv-FI': forms },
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
    for (const bad of [' a', 'a ', '\u00a0a', '   ']) expect(wordFormFault(bad)).toBe('format');
    for (const good of ['a b', 'säljare', 'a-b', '$', '{a}'])
      expect(wordFormFault(good)).toBeNull();
  });
});

describe('wordsFor', () => {
  it('total: every word and every form equals the plain way, for random packs', async () => {
    await fc.assert(
      fc.property(
        randomWords,
        fc.constantFrom('en', 'sv', 'de', 'sv-FI', 'de-AT'),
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
