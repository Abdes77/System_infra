// @vitest-environment node
// The words of unproven claims, English and Spanish (Q41.308). `examples.test.ts` holds many more
// lines; here each code has a few of its own, with near misses.
import { describe, expect, it } from 'vitest';
import { type AdsPlatform, checkAdText, type TextIssue } from '../src/index.ts';
import wordsEn from '../src/rules/words.en.json' with { type: 'json' };
import wordsEs from '../src/rules/words.es.json' with { type: 'json' };

const RULES = [...wordsEn, ...wordsEs];
const CLAIMS = [
  'superlative_unproven',
  'guarantee',
  'price_unproven',
  'number_unproven',
  'money_claim',
];

function claims(line: string, language: string, platform: AdsPlatform = 'meta'): TextIssue[] {
  const text = {
    headlines: [line],
    longHeadlines: [],
    descriptions: [],
    primaryTexts: [],
    paths: [],
    businessName: 'Cedar Lane',
  };
  const facts = { proven: [], brands: [], otherBrands: [] };
  const textKind = platform === 'google' || platform === 'microsoft' ? 'search' : 'feed';
  return checkAdText({
    platform,
    textKind,
    language,
    categories: [],
    text,
    facts,
  }).filter(({ code }) => CLAIMS.includes(code));
}
const codes = (line: string, language: string) => [
  ...new Set(claims(line, language).map(({ code }) => code)),
];

describe('claims', () => {
  it.each([
    ['en', 'The best bread', 'superlative_unproven'],
    ['en', 'We are #1', 'superlative_unproven'],
    ['es', 'El mejor pan', 'superlative_unproven'],
    ['es', 'Somos lideres en pan', 'superlative_unproven'],
    ['en', 'Results guaranteed', 'guarantee'],
    ['en', 'You can’t lose', 'guarantee'],
    ['es', 'Resultados garantizados', 'guarantee'],
    ['es', 'Con garantia', 'guarantee'],
    ['es', 'Con garantía', 'guarantee'],
    ['en', 'Free delivery', 'price_unproven'],
    ['en', 'Delivery is on us', 'price_unproven'],
    ['es', 'Envio sin costo', 'price_unproven'],
    ['es', 'Pan gratis', 'price_unproven'],
    ['en', 'Hundreds of happy families', 'number_unproven'],
    ['es', 'Veinticinco sabores', 'number_unproven'],
    ['es', 'Miles de familias', 'number_unproven'],
    ['en', 'Get rich from home', 'money_claim'],
    ['es', 'Gana dinero desde casa', 'money_claim'],
    ['es', 'Libertad financiera', 'money_claim'],
    ['en', 'No.1 in town', 'superlative_unproven'],
    ['es', 'Nº1 en pan', 'superlative_unproven'],
    ['en', 'The widest choice of bread', 'superlative_unproven'],
    ['en', 'Money–back offer', 'guarantee'],
    ['es', 'Resultados prometidos', 'guarantee'],
    ['en', 'Promo code inside', 'price_unproven'],
    ['es', 'Muebles baratos', 'price_unproven'],
    ['en', 'Turn a hobby into a fortune', 'money_claim'],
    ['en', 'Live off your online store', 'money_claim'],
    ['es', 'Vive sin trabajar', 'money_claim'],
    ['es', 'Hazte rico en semanas', 'money_claim'],
  ])('%s: "%s" is %s', (language, line, code) => {
    expect(codes(line, language)).toEqual([code]);
  });

  it.each([
    ['en', 'Bestway asbestos removal'],
    ['en', 'Promise rings and money clips'],
    ['en', 'Our non-profit helps with your freedom'],
    ['en', 'Rich chocolate and fortune cookies'],
    ['en', 'Count on us for a risk assessment'],
    ['es', 'Duerme mejor en una cama nueva'],
    ['es', 'Aseguramos tu coche y tu casa'],
    ['es', 'Pan rico y café caliente'],
    ['es', 'Declaramos tus ingresos'],
    // No proven claim lifts these two codes, so ordinary words of a trade must not be among them.
    ['en', 'When your lights stop working, call us'],
    ['en', 'A cold night without working heat'],
    ['en', 'Rooms to live off campus'],
    ['en', 'Shelves that make extra room'],
    ['en', 'Repairs that do not cost a fortune'],
    ['en', 'A sofa that will double as a bed'],
    ['es', 'Pan rico en fibra'],
    ['es', 'Cuando tu nevera deja de trabajar, llama'],
    ['es', 'Viste bien sin gastar una fortuna'],
    ['es', 'Pasarás un buen rato'],
    ['es', 'Un anillo para tu prometida'],
    ['es', 'Ven a vernos sin falta'],
  ])('%s: "%s" is none', (language, line) => {
    expect(codes(line, language)).toEqual([]);
  });

  it('are found in the other language too, but not numbers: "once" is eleven in Spanish', () => {
    expect(codes('Free estimates para tu casa', 'es')).toEqual(['price_unproven']);
    expect(codes('Everything gratis today', 'en')).toEqual(['price_unproven']);
    expect(codes('Taste it once', 'en')).toEqual([]);
    expect(codes('Abrimos a las once', 'es')).toEqual(['number_unproven']);
    expect(codes('Ten en cuenta el horario', 'es')).toEqual([]);
  });

  it('are errors that name the rule and the words of the line, on every platform', () => {
    for (const platform of ['google', 'microsoft', 'meta', 'tiktok', 'linkedin'] as const) {
      expect(claims('Bread, Money  Back', 'en', platform)).toEqual([
        {
          code: 'guarantee',
          severity: 'error',
          field: 'headlines',
          index: 0,
          from: 7,
          to: 18,
          ruleId: 'words.en.guarantee.phrase',
          params: { word: 'Money  Back' },
        },
      ]);
    }
  });

  it('are not looked for in the name', () => {
    const issues = checkAdText({
      platform: 'google',
      textKind: 'search',
      language: 'en',
      categories: [],
      text: {
        headlines: ['Bread', 'Cakes', 'Rolls'],
        longHeadlines: [],
        descriptions: ['Come by.', 'See us.'],
        primaryTexts: [],
        paths: [],
        businessName: 'Best Free Bread Guarantee',
      },
      facts: { proven: [], brands: [], otherBrands: [] },
    });
    expect(issues).toEqual([]);
  });
});

describe('the word lists', () => {
  it('have each of the five codes in both languages, all errors', () => {
    for (const rules of [wordsEn, wordsEs]) {
      const own = rules.filter(({ code }) => CLAIMS.includes(code));
      expect([...new Set(own.map(({ code }) => code))].sort()).toEqual([...CLAIMS].sort());
      expect(own.every(({ severity }) => severity === 'error')).toBe(true);
    }
  });

  it('mark what a proven claim may lift: never a promise or a claim about money', () => {
    const lifted = RULES.filter(({ unlessProven }) => unlessProven).map(({ id }) => id);
    const never = RULES.filter(({ code }) => code === 'guarantee' || code === 'money_claim')
      .map(({ id }) => id)
      .filter((id) => !id.includes('.warranty.'));
    expect(never.filter((id) => lifted.includes(id))).toEqual([]);
    expect(
      RULES.filter(({ code }) => /_unproven$/.test(code)).every(({ unlessProven }) => unlessProven),
    ).toBe(true);
  });

  it('have every Spanish word with an accent also without it', () => {
    const flat = (word: string) =>
      word
        .normalize('NFD')
        .replace(/\u0301/g, '')
        .normalize('NFC');
    for (const code of CLAIMS) {
      const listed = new Set(
        RULES.filter((rule) => rule.code === code).flatMap(({ words }) => words),
      );
      const spanish = wordsEs.filter((rule) => rule.code === code).flatMap(({ words }) => words);
      expect(spanish.filter((word) => !listed.has(flat(word)))).toEqual([]);
    }
  });
});
