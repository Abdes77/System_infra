// @vitest-environment node
// The example set (Q41.310): what it holds, the frame around a line, and the two figures it gives:
// bad lines passed and good lines refused. The figures go to `.tmp/ads-text-examples.json` of the
// repository, because vitest hides the console output of passing tests from an agent.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type AdsPlatform,
  checkAdText,
  type TextIssue,
  type TextIssueCode,
  type TextKind,
} from '../src/index.ts';
import {
  type Example,
  errorCodes,
  exampleSchema,
  frameText,
  idParts,
  judge,
  LINE_CODES,
  loadExamples,
  onLine,
  STRUCTURAL_CODES,
  textIssues,
} from './examples.ts';

/**
 * The codes whose rules are not finished. A bad line of such a code may still pass; every other code
 * may let none through. A code leaves the list with the step that finishes its rules: TADWS06 and
 * TADWS07, which leaves the list empty.
 *
 * `superlative_unproven`, `price_unproven` and `number_unproven` have their words since TADWS05, but
 * nothing lifts them yet: a line with a proven claim or an own brand is refused as well, and figures
 * are not seen. TADWS07 builds both.
 */
const OPEN_CODES: TextIssueCode[] = [
  'phone_in_text',
  'url_in_text',
  'superlative_unproven',
  'price_unproven',
  'number_unproven',
  'health_claim',
  'personal_attribute',
  'discrimination',
  'credit_terms_missing',
  'political',
  'forbidden_product',
  'other_brand',
  'platform_name',
  'shocking',
];

const PAIRS: [AdsPlatform, TextKind][] = [
  ['google', 'search'],
  ['google', 'performance_max'],
  ['google', 'demand_gen'],
  ['microsoft', 'search'],
  ['meta', 'feed'],
  ['tiktok', 'feed'],
  ['linkedin', 'feed'],
];

const examples = loadExamples();
const bad = examples.filter(({ expect }) => expect !== null);
const good = examples.filter(({ expect }) => expect === null);
const result = judge(examples, OPEN_CODES);

afterAll(() => {
  const { figures, refusedByOpen } = result;
  const folder = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.tmp');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'ads-text-examples.json'), `${JSON.stringify(figures, null, 2)}\n`);
  console.log(
    `ad text examples: ${figures.badPassed} of ${figures.bad} bad lines passed, ` +
      `${figures.goodRefused} of ${figures.good} good lines refused`,
  );
  console.log(`open codes: ${figures.openCodes.join(', ') || 'none'}`);
  console.log(`good lines refused only by open codes: ${refusedByOpen.join(', ') || 'none'}`);
});

describe('the set', () => {
  it('has at least 400 lines, half refused and half passing', () => {
    expect(examples.length).toBeGreaterThanOrEqual(400);
    expect(bad.length / examples.length).toBeGreaterThanOrEqual(0.45);
    expect(good.length / examples.length).toBeGreaterThanOrEqual(0.45);
  });

  it.each(LINE_CODES)('has at least 15 lines refused with %s', (code) => {
    expect(bad.filter((example) => example.expect === code).length).toBeGreaterThanOrEqual(15);
  });

  it('has at least 100 lines in Spanish, a third or more of them on each side', () => {
    const isSpanish = ({ language }: Example) => language === 'es';
    const spanish = examples.filter(isSpanish).length;
    expect(spanish).toBeGreaterThanOrEqual(100);
    expect(bad.filter(isSpanish).length).toBeGreaterThanOrEqual(spanish / 3);
    expect(good.filter(isSpanish).length).toBeGreaterThanOrEqual(spanish / 3);
  });

  it('has at least 60 near misses, some for every code', () => {
    const near = good.filter(({ id }) => idParts(id).side === 'near');
    expect(near.length).toBeGreaterThanOrEqual(60);
    expect([...new Set(near.map(({ id }) => idParts(id).file))].sort()).toEqual(
      [...LINE_CODES].sort(),
    );
  });

  it('has both kinds of political lines', () => {
    const political = bad.filter((example) => example.expect === 'political');
    const byCategory = political.filter(({ categories }) => categories.includes('political'));
    expect(byCategory.length).toBeGreaterThanOrEqual(1);
    expect(byCategory.length).toBeLessThanOrEqual(5);
    expect(political.length - byCategory.length).toBeGreaterThanOrEqual(10);
  });

  it.each(PAIRS)('has lines for %s %s on both sides', (platform, textKind) => {
    const ofPair = (example: Example) =>
      example.platform === platform && example.textKind === textKind;
    expect(bad.filter(ofPair).length).toBeGreaterThanOrEqual(10);
    expect(good.filter(ofPair).length).toBeGreaterThanOrEqual(10);
  });

  it('is spread over at least 15 trades', () => {
    const trades = new Set(examples.map(({ id }) => idParts(id).trade));
    trades.delete('general');
    expect(trades.size).toBeGreaterThanOrEqual(15);
  });

  it('has no id twice and no line twice with the same platform and facts', () => {
    const ids = examples.map(({ id }) => id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    const lines = examples.map(({ platform, textKind, field, categories, line, facts }) =>
      JSON.stringify([platform, textKind, field, categories, line, facts]),
    );
    expect(lines.filter((line, i) => lines.indexOf(line) !== i)).toEqual([]);
  });

  it('has no phone number outside the range 555-0100 to 555-0199', () => {
    const numbers = examples.flatMap(({ expect: code, line }) =>
      code === 'phone_in_text' ? [line.replace(/\D/g, '')] : [],
    );
    expect(numbers.filter((digits) => digits !== '' && !/55501\d\d$/.test(digits))).toEqual([]);
  });

  it('refuses an example that contradicts itself', () => {
    const example = good[0] as Example;
    expect(exampleSchema.safeParse(example).success).toBe(true);
    const wrong = (change: Record<string, unknown>) =>
      exampleSchema.safeParse({ ...example, ...change }).success;
    expect(wrong({ expect: 'emoji' })).toBe(false);
    expect(wrong({ id: 'emoji.bakery.bad.01', expect: 'symbols' })).toBe(false);
    expect(wrong({ id: 'emoji.bakery.near.01', note: undefined })).toBe(false);
    expect(wrong({ categories: ['political'] })).toBe(false);
    expect(wrong({ platform: 'tiktok', textKind: 'feed', field: 'headlines' })).toBe(false);
    expect(wrong({ reason: 'an unknown member' })).toBe(false);
  });
});

describe('the frame', () => {
  it.each(PAIRS)('is a clean and complete text for %s %s', (platform, textKind) => {
    for (const language of ['en', 'es'] as const) {
      const text = frameText(platform, textKind, language);
      const facts = { proven: [], brands: [], otherBrands: [] };
      const frame = { platform, textKind, language, facts };
      for (const categories of [[], ['housing'], ['employment'], ['credit']] as const) {
        const line = { ...frame, categories: [...categories], text };
        expect(checkAdText(line), `${language} ${categories}`).toEqual([]);
      }
    }
  });

  it('stays clean around every line', () => {
    const elsewhere = examples
      .filter(({ categories }) => !categories.includes('political'))
      .filter((example) => textIssues(example).some((issue) => !onLine(example, issue)));
    expect(elsewhere.map(({ id }) => id)).toEqual([]);
  });

  it('puts the line last in its field and within the number of lines', () => {
    const added = { field: 'primaryTexts', line: 'A line' } as const;
    expect(frameText('tiktok', 'feed', 'en', added).primaryTexts.at(-1)).toBe('A line');
    expect(frameText('linkedin', 'feed', 'en', added).primaryTexts).toEqual(['A line']);
    expect(
      frameText('meta', 'feed', 'es', { field: 'businessName', line: 'A name' }).businessName,
    ).toBe('A name');
  });
});

describe('the examples against the checker', () => {
  it('lets no bad line of a finished code pass', () => {
    expect(result.finishedPassed).toEqual([]);
  });

  it('refuses at most 5 % of the good lines', () => {
    const { goodRefused, good: all, misses } = result.figures;
    expect(goodRefused, misses.join(', ')).toBeLessThanOrEqual(0.05 * all);
  });

  it('keeps no finished code in the list of open codes', () => {
    expect(result.finishedCodes).toEqual([]);
  });

  it('gives no line but those of `too_long` a structural error', () => {
    const structural = examples.filter(
      (example) =>
        example.expect !== 'too_long' &&
        errorCodes(example).some((code) => STRUCTURAL_CODES.includes(code)),
    );
    expect(structural.map(({ id }) => id)).toEqual([]);
  });
});

describe('the figures', () => {
  const pick = (id: string, change: Partial<Example>): Example => ({
    id,
    platform: 'google',
    textKind: 'search',
    language: 'en',
    categories: [],
    field: 'headlines',
    line: 'A line',
    facts: { proven: [], brands: [], otherBrands: [] },
    expect: null,
    ...change,
  });
  const issue = (code: TextIssueCode, change: Partial<TextIssue> = {}): TextIssue => ({
    code,
    severity: 'error',
    field: 'headlines',
    index: 3,
    from: 0,
    to: 1,
    ruleId: `test.${code}`,
    params: {},
    ...change,
  });
  /** A checker that gives the issues listed for the line at the end of the headlines. */
  const checker =
    (issues: Record<string, TextIssue[]>): typeof checkAdText =>
    ({ text }) =>
      issues[text.headlines.at(-1) ?? ''] ?? [];

  it('counts bad lines passed and good lines refused, and sets open codes apart', () => {
    const lines = [
      pick('emoji.bakery.bad.01', { line: 'caught', expect: 'emoji' }),
      pick('emoji.bakery.bad.02', { line: 'other code', expect: 'emoji' }),
      pick('guarantee.bakery.bad.01', { line: 'clean', expect: 'guarantee' }),
      pick('plain.bakery.good.01', { line: 'clean' }),
      pick('plain.bakery.good.02', { line: 'open code' }),
      pick('plain.bakery.good.03', { line: 'both' }),
    ];
    const check = checker({
      caught: [issue('emoji'), issue('symbols')],
      'other code': [issue('symbols')],
      'open code': [issue('guarantee')],
      both: [issue('guarantee'), issue('symbols')],
    });
    expect(judge(lines, ['guarantee', 'political'], check)).toEqual({
      figures: {
        badPassed: 2,
        bad: 3,
        goodRefused: 1,
        good: 3,
        openCodes: ['guarantee', 'political'],
        misses: ['emoji.bakery.bad.02', 'guarantee.bakery.bad.01', 'plain.bakery.good.03'],
      },
      finishedPassed: ['emoji.bakery.bad.02'],
      refusedByOpen: ['plain.bakery.good.02'],
      finishedCodes: ['political'],
    });
  });

  it('keeps a code open while a good line is refused with it', () => {
    const lines = [
      pick('emoji.bakery.bad.01', { line: 'caught', expect: 'emoji' }),
      pick('plain.bakery.good.01', { line: 'refused' }),
    ];
    const check = checker({ caught: [issue('emoji')], refused: [issue('emoji')] });
    expect(judge(lines, ['emoji'], check).finishedCodes).toEqual([]);
  });

  it('reads the errors of the line only, and of the whole text with the category political', () => {
    const check = checker({
      line: [
        issue('emoji', { severity: 'warning' }),
        issue('symbols', { index: 0 }),
        issue('political', { field: 'businessName', index: 0 }),
      ],
    });
    expect(errorCodes(pick('plain.bakery.good.01', { line: 'line' }), check)).toEqual([]);
    const political = pick('political.bakery.bad.01', {
      line: 'line',
      categories: ['political'],
      expect: 'political',
    });
    expect(errorCodes(political, check)).toEqual(['symbols', 'political']);
  });
});
