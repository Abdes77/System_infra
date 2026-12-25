// @vitest-environment node
// A faster checker gives the same answers. `fixtures/same-answers.input.json` holds lines: those of
// the examples and of the other tests of this package, and the shapes of the timing test.
// `fixtures/same-answers.txt` holds what the checker said of them before it was made faster (after
// the timing test failed on a slow runner). Work on the speed alone must leave that file as it is.
// Only a change of the rules, which is meant to change answers, may record it again (`-u`), and then
// its difference shows what the change does.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  type AdsPlatform,
  type AdText,
  type Category,
  checkAdText,
  type TextFacts,
  type TextIssue,
  type TextKind,
} from '../src/index.ts';

const input: { shapes: string[]; lines: string[]; pairDigits: string[] } = JSON.parse(
  readFileSync(new URL('./fixtures/same-answers.input.json', import.meta.url), 'utf8'),
);
const ANSWERS = './fixtures/same-answers.txt';
const PAIR_DIGIT_ANSWERS = './fixtures/same-answers.pair-digits.txt';

const PAIRS: [AdsPlatform, TextKind][] = [
  ['google', 'search'],
  ['google', 'performance_max'],
  ['google', 'demand_gen'],
  ['microsoft', 'search'],
  ['meta', 'feed'],
  ['tiktok', 'feed'],
  ['linkedin', 'feed'],
  // No rules: refused as a whole.
  ['amazon', 'feed'],
];
const NO_FACTS: TextFacts = { proven: [], brands: [], otherBrands: [] };
const FACTS: TextFacts = {
  proven: ['from $49', 'free estimates', 'since 1998', '24/7', 'the best tacos in Reno'],
  brands: ['Norvale', 'a a a a a', '1st Street', 'TopTile', '寿司屋'],
  otherBrands: ['Coca-Cola', 'FitHarbor', 'aaaa bbbb', 'Rapid Rooter', 'AT&T', 'Peinália', 'Nike'],
};

const hash = () => createHash('sha256');
/** An issue in one line, with everything it says. */
const said = ({ code, severity, field, index, from, to, ruleId, params }: TextIssue): string =>
  JSON.stringify([code, severity, field, index, from, to, ruleId, params]);
const briefly = ({ code, from, to, ruleId }: TextIssue): string =>
  `${code} ${from}-${to} ${ruleId}`;
/** ASCII only, so that no editor and no Git setting changes a hidden character. */
const plain = (text: string): string =>
  text.replace(/[^\n -~]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** The line in every field, before and after another one, whole and in two halves. */
function everywhere(line: string, other: string): AdText {
  const half = line.length >> 1;
  return {
    headlines: [line, other, line.slice(0, half), line.slice(half)],
    longHeadlines: [other, line],
    descriptions: [line, other],
    primaryTexts: [other, line],
    paths: [line, other],
    businessName: line,
  };
}

/**
 * What the checker says of line number `at` in every field: with no facts, with those above, and with
 * facts made of the line itself. The platforms and languages take turns from line to line.
 */
function answersOf(line: string, other: string, at: number): string {
  const digest = hash();
  const text = everywhere(line, other);
  const add = (turn: number, facts: TextFacts, categories: Category[]) => {
    const [platform, textKind] = PAIRS[(at + turn) % PAIRS.length] as [AdsPlatform, TextKind];
    const language = (at >> 3) % 2 === turn % 2 ? 'en-US' : 'es';
    const issues = checkAdText({ platform, textKind, language, categories, text, facts });
    digest.update(`${issues.map(said).join('\n')}\n\n`);
  };
  const own: TextFacts = { proven: [line], brands: [other], otherBrands: [line.slice(0, 24)] };
  for (const turn of [0, 1, 4]) add(turn, NO_FACTS, []);
  add(3, FACTS, ['credit', 'housing', 'employment']);
  add(6, own, at % 5 === 0 ? ['political'] : ['housing']);
  const alone = checkAdText({
    platform: 'google',
    textKind: 'search',
    language: 'en',
    categories: ['credit'],
    text: { ...everywhere('', ''), headlines: [line], paths: [], businessName: '' },
    facts: NO_FACTS,
  }).filter(({ field, code }) => field === 'headlines' && code !== 'too_few');
  return `${JSON.stringify(line)}\n  ${digest.digest('hex').slice(0, 32)} ${alone.map(briefly).join(', ')}`;
}

/** Lines of two to nine pieces from everywhere, the same ones in each run. */
function mixtures(count: number): string[] {
  const pieces = [
    ...input.shapes,
    ...[
      'Ж',
      'ελ',
      '漢字',
      'かな',
      'مجاني',
      'é',
      'e\u0301',
      '\u0130',
      'ẞ',
      'ŉ',
      '½',
      '㎏',
      '\t',
      '\u00a0',
    ],
    ...[
      '“',
      '’',
      '—',
      '…',
      '™',
      '®',
      '\udc00',
      '👩‍💻',
      '❤️',
      '1️⃣',
      '$',
      '%',
      '#1',
      '!',
      '?!',
      '*',
      '{{',
    ],
    ...[
      'free',
      'best',
      'guaran',
      'teed',
      'FREE',
      'Google',
      'no',
      '-',
      '.',
      "'",
      ' ',
      ' ',
      ' ',
      ' ',
    ],
    ...[
      'fr3e',
      'be$t',
      '$49',
      '4,900',
      '20% off',
      'www',
      '.com',
      ' dot ',
      '555',
      '0142',
      'MCM',
      'ur',
    ],
  ];
  let state = 41;
  const next = (below: number): number => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fff_ffff;
    return (state >> 8) % below;
  };
  return Array.from({ length: count }, () =>
    Array.from({ length: 2 + next(8) }, () => pieces[next(pieces.length)]).join(''),
  );
}

/** The shapes in the three fields of the timing test, at a short and at a long length. */
function shapeAnswers(length: number): string[] {
  const { shapes } = input;
  return shapes.map((piece) => {
    const line = piece.repeat(Math.ceil(length / piece.length)).slice(0, length);
    const digest = hash();
    const none = { ...everywhere('', 'See our work'), businessName: 'Cedar Lane Studio' };
    let count = 0;
    const places: [AdsPlatform, TextKind, Partial<AdText>][] = [
      ['google', 'search', { descriptions: [line] }],
      ['google', 'search', { businessName: line }],
      ['meta', 'feed', { primaryTexts: [line] }],
    ];
    for (const [platform, textKind, change] of places) {
      const issues = checkAdText({
        platform,
        textKind,
        language: 'en',
        categories: ['credit', 'housing', 'employment'],
        text: { ...none, ...change },
        facts: FACTS,
      });
      count += issues.length;
      digest.update(`${issues.map(said).join('\n')}\n\n`);
    }
    return `${JSON.stringify(piece)} x ${length}: ${count} ${digest.digest('hex').slice(0, 32)}`;
  });
}

/** What is said of a line as a business name, on each platform, with no facts. */
function nameAnswers(line: string): string {
  const said = PAIRS.map(([platform, textKind]) => {
    const issues = checkAdText({
      platform,
      textKind,
      language: 'en',
      categories: [],
      text: { ...everywhere('', ''), businessName: line },
      facts: NO_FACTS,
    }).filter(({ field }) => field === 'businessName');
    return `  ${platform} ${textKind}: ${issues.map(briefly).join(', ')}`;
  });
  return said.join('\n');
}

it('the answers are those from before', { timeout: 180_000 }, async () => {
  const lines = [...input.lines, ...mixtures(1_500)];
  const answers = [
    ...shapeAnswers(300),
    ...shapeAnswers(20_000),
    ...lines.map((line, at) => answersOf(line, lines[(at * 7 + 1) % lines.length] as string, at)),
  ];
  await expect(`${plain(answers.join('\n'))}\n`).toMatchFileSnapshot(ANSWERS);
});

// Digits of scripts beyond the first 65,536 characters take two units each. A short cut that looks
// at one unit and a table that marks both units differ on them. Kept apart from the lines above, so
// that the record of those stays as it is.
it('the answers for digits of two units are those from before', async () => {
  const lines = input.pairDigits;
  const answers = lines.map((line, at) => {
    const other = lines[(at * 7 + 1) % lines.length] as string;
    return `${answersOf(line, other, at)}\n${nameAnswers(line)}`;
  });
  await expect(`${plain(answers.join('\n'))}\n`).toMatchFileSnapshot(PAIR_DIGIT_ANSWERS);
});
