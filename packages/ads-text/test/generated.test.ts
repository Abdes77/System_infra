// @vitest-environment node
// 5,000 generated ad texts (Q41.306): whatever stands in a text and its facts, the checker does not
// throw, answers the same twice, and gives ordered issues with offsets inside their line. The seed is
// fixed and printed, so that a text that fails can be made again.
import { describe, expect, it } from 'vitest';
import {
  type AdsPlatform,
  type AdText,
  type Category,
  checkAdText,
  type TextField,
  type TextIssue,
  type TextKind,
} from '../src/index.ts';

const SEED = 20_261_222;
const BATCHES = 10;
const PER_BATCH = 500;

const FIELDS: TextField[] = [
  'headlines',
  'longHeadlines',
  'descriptions',
  'primaryTexts',
  'paths',
  'businessName',
];
const KINDS: [AdsPlatform, TextKind][] = [
  ['google', 'search'],
  ['google', 'performance_max'],
  ['google', 'demand_gen'],
  ['microsoft', 'search'],
  ['meta', 'feed'],
  ['tiktok', 'feed'],
  ['linkedin', 'feed'],
  ['amazon', 'feed'],
];
/** Pieces that the rules look for, whole and broken, and signs their patterns turn on. */
const PIECES = [
  ...['from $49', 'only $49', '20% off', '24/7', '1,000', 'since 1998', 'free', 'best', '#1', '½'],
  ...['555-0100', '(212) 555', '+1 ', 'five five five ', 'zero ', '1-800-', 'FLOWERS', '٣'],
  ...['example', '.com', 'www.', ' dot com', '@', '://', 'Node.js', 'EE.UU.', 'Norvale', 'Hill'],
  ...['guaranteed', 'sh*t', 'Are you ', 'loan ', ' months', 'APR', 'gratis', 'años', 'S A L E'],
  ...[
    '!',
    '!!',
    '¡',
    '?',
    '.',
    ',',
    '-',
    '–',
    '*',
    '(',
    ')',
    '$',
    '%',
    '&',
    "'",
    '’',
    '´',
    ' ',
    '  ',
  ],
  ...['\n', '\t', '\u0000', '\u200b', '\u200d', '\u202e', '\ufeff', '\u00ad', '\u0301', '\u3000'],
  ...['\ud83d', '\ude00', '\u{1f600}', '\u{1f468}\u200d\u{1f469}', '\u2764\ufe0f', '1\ufe0f\u20e3'],
  ...['\u{1f1fa}\u{1f1f8}', '茶', 'ﾊﾟ', '\ufdfa', 'İ', 'ß', '\u{1d41b}', 'е', '①', '。'],
];

/** mulberry32: a number from 0 up to 1, the same row for the same seed. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Input = Parameters<typeof checkAdText>[0];

function generator(seed: number): () => Input {
  const random = randomFrom(seed);
  const below = (count: number) => Math.floor(random() * count);
  const pick = <T>(all: readonly T[]): T => all[below(all.length)] as T;
  const many = <T>(max: number, make: () => T): T[] => Array.from({ length: below(max + 1) }, make);

  /** One UTF-16 unit or code point, lone halves of a pair included. */
  const character = () =>
    pick([
      () => String.fromCharCode(32 + below(95)),
      () => String.fromCharCode(below(0x3000)),
      () => String.fromCharCode(below(0x1_0000)),
      () => String.fromCharCode(0xd800 + below(0x800)),
      () => String.fromCodePoint(below(0x11_0000)),
    ])();
  const piece = () => (random() < 0.6 ? pick(PIECES) : character());
  const line = (): string => {
    const kind = random();
    if (kind < 0.05) return '';
    if (kind < 0.052)
      return many(6, piece)
        .join('')
        .repeat(1 + below(500));
    return many(9, piece).join(random() < 0.3 ? ' ' : '');
  };

  return () => {
    const [platform, textKind] = pick(KINDS);
    const text: AdText = {
      headlines: [],
      longHeadlines: [],
      descriptions: [],
      primaryTexts: [],
      paths: [],
      businessName: random() < 0.3 ? line() : '',
    };
    const lists = [text.headlines, text.descriptions, text.primaryTexts, text.paths];
    for (const one of many(3, line)) pick([...lists, text.longHeadlines]).push(one);
    /** A part of a line of the text, cut anywhere, so that facts occur and overlap. */
    const fact = (): string => {
      const from = pick([...lists.flat(), text.businessName]).slice(0, 200);
      const start = below(from.length + 1);
      return random() < 0.7 ? from.slice(start, start + below(30)) : line().slice(0, 200);
    };
    return {
      platform,
      textKind,
      language: pick(['en', 'es', 'en-US', 'es-MX', 'EN', 'de', '', '\ud800']),
      categories: many(2, () =>
        pick<Category>(['housing', 'employment', 'credit', 'credit', 'political']),
      ),
      text,
      facts: { proven: many(4, fact), brands: many(3, fact), otherBrands: many(3, fact) },
    };
  };
}

const compare = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);
/** The order of Q41.306: field, index, `from`, code, rule. */
const inOrder = (a: TextIssue, b: TextIssue): number =>
  compare(FIELDS.indexOf(a.field), FIELDS.indexOf(b.field)) ||
  compare(a.index, b.index) ||
  compare(a.from, b.from) ||
  compare(a.code, b.code) ||
  compare(a.ruleId, b.ruleId);

/** Whether an offset stands between the halves of a pair. */
const splitsPair = (line: string, offset: number): boolean =>
  /[\ud800-\udbff]/.test(line[offset - 1] ?? '') && /[\udc00-\udfff]/.test(line[offset] ?? '');

/** What is wrong with the issues of a text, in words; nothing when all is well. */
function problems({ text }: Input, issues: readonly TextIssue[]): string[] {
  const wrong: string[] = [];
  for (const [i, issue] of issues.entries()) {
    const { field, index, from, to, code } = issue;
    const previous = issues[i - 1];
    if (previous !== undefined && inOrder(previous, issue) > 0) wrong.push(`${code}: order`);
    // An issue about the number of lines, or the whole text, names no line there need be.
    const line = field === 'businessName' ? text.businessName : (text[field][index] ?? '');
    if (from < 0 || from > to || to > line.length) wrong.push(`${code}: ${from} to ${to}`);
    if (splitsPair(line, from) || splitsPair(line, to)) wrong.push(`${code}: splits a pair`);
  }
  return wrong;
}

console.log(`generated ad texts: seed ${SEED}, ${BATCHES * PER_BATCH} texts`);

describe(`generated texts, seed ${SEED}`, () => {
  const codes = new Set<string>();

  it.each(Array.from({ length: BATCHES }, (_, batch) => batch))('batch %i', (batch) => {
    const next = generator(SEED + batch);
    for (let i = 0; i < PER_BATCH; i++) {
      const input = next();
      const before = JSON.stringify(input);
      const name = `seed ${SEED + batch}, text ${i}`;
      let issues: TextIssue[] = [];
      try {
        issues = checkAdText(input);
      } catch (error) {
        expect.fail(`${name} throws ${String(error)}: ${before.slice(0, 2000)}`);
      }
      const found = problems(input, issues);
      if (found.length > 0) expect.fail(`${name}: ${found.join('; ')}: ${before.slice(0, 2000)}`);
      if (JSON.stringify(checkAdText(input)) !== JSON.stringify(issues)) {
        expect.fail(`${name} has another answer the second time`);
      }
      if (JSON.stringify(input) !== before) expect.fail(`${name}: the input changed`);
      for (const { code } of issues) codes.add(code);
    }
  });

  it('reach the codes of this step and of the frame', () => {
    for (const code of [
      ...['phone_in_text', 'url_in_text', 'price_unproven', 'number_unproven', 'other_brand'],
      ...['credit_terms_missing', 'superlative_unproven', 'control_character', 'too_long', 'empty'],
    ]) {
      expect(codes, code).toContain(code);
    }
  });
});
