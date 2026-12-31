// @vitest-environment node
// The frame of the checker and the structural codes (Q41.306). The lines here are made to break one
// structural rule and are no good ad text ("xxxx", an emoji in a name), so `check` leaves out what the
// rules of style and claims say about them; `checkAll` leaves out nothing.
import { describe, expect, it } from 'vitest';
import {
  type AdsPlatform,
  type AdText,
  CHECKED_LANGUAGES,
  checkAdText,
  type TextField,
  type TextIssue,
  type TextIssueCode,
  type TextKind,
} from '../src/index.ts';
import { STRUCTURAL_CODES } from './examples.ts';

const NONE: AdText = {
  headlines: [],
  longHeadlines: [],
  descriptions: [],
  primaryTexts: [],
  paths: [],
  businessName: '',
};
const SEARCH: AdText = {
  ...NONE,
  headlines: ['Fresh bread', 'Baked every morning', 'Order online'],
  descriptions: ['Bread and cakes from our own oven.', 'Pick up in the shop.'],
  businessName: 'Corner Bakery',
};
const FEED: AdText = {
  ...NONE,
  headlines: ['Fresh bread'],
  primaryTexts: ['Bread and cakes from our own oven.'],
  businessName: 'Corner Bakery',
};
const PMAX: AdText = { ...SEARCH, longHeadlines: ['See what comes out of the oven today'] };

function checkAll(
  platform: AdsPlatform,
  textKind: TextKind,
  text: AdText,
  language = 'en',
): TextIssue[] {
  return checkAdText({
    platform,
    textKind,
    language,
    categories: [],
    text,
    facts: { proven: [], brands: [], otherBrands: [] },
  });
}
const check = (...input: Parameters<typeof checkAll>): TextIssue[] =>
  checkAll(...input).filter(({ code }) => STRUCTURAL_CODES.includes(code));
const search = (change: Partial<AdText>) => check('google', 'search', { ...SEARCH, ...change });
const feed = (change: Partial<AdText>) => check('meta', 'feed', { ...FEED, ...change });

/** An issue of the frame itself: an error, `core.<code>`. */
const core = (
  code: TextIssueCode,
  field: TextField,
  index: number,
  from: number,
  to: number,
  params: TextIssue['params'] = {},
): TextIssue => ({
  code,
  severity: 'error',
  field,
  index,
  from,
  to,
  ruleId: `core.${code}`,
  params,
});

describe('checkAdText', () => {
  it('finds nothing in a good text', () => {
    expect(checkAll('google', 'search', SEARCH)).toEqual([]);
    expect(checkAll('meta', 'feed', FEED)).toEqual([]);
    expect(checkAll('google', 'performance_max', PMAX)).toEqual([]);
  });

  it('changes nothing it is given and answers the same twice', () => {
    const text = { ...SEARCH, headlines: ['\u200b', 'x'.repeat(31)], businessName: ' ' };
    const before = structuredClone(text);
    const first = checkAll('google', 'search', text);
    expect(checkAll('google', 'search', text)).toEqual(first);
    expect(text).toEqual(before);
  });
});

describe('too_long', () => {
  it('starts at the first character beyond the limit', () => {
    expect(search({ descriptions: ['Good bread.', `${'x'.repeat(90)}yz`] })).toEqual([
      {
        code: 'too_long',
        severity: 'error',
        field: 'descriptions',
        index: 1,
        from: 90,
        to: 92,
        ruleId: 'google.search.descriptions',
        params: { length: 92, max: 90 },
      },
    ]);
    expect(search({ descriptions: ['Good bread.', 'x'.repeat(90)] })).toEqual([]);
  });

  it("uses the platform's own count and does not split a pair", () => {
    const [wide] = search({ businessName: '茶'.repeat(13) });
    expect(wide).toMatchObject({ from: 12, to: 13, params: { length: 26, max: 25 } });
    const [emoji] = search({ businessName: '\u{1f600}'.repeat(13) });
    expect(emoji).toMatchObject({ from: 24, to: 26, params: { length: 26, max: 25 } });
    expect(feed({ businessName: '\u{1f600}'.repeat(75) })).toEqual([]);
    const [points] = feed({ businessName: '\u{1f600}'.repeat(76) });
    expect(points).toMatchObject({ from: 150, to: 152, params: { length: 76, max: 75 } });
  });
});

describe('too_long_advised', () => {
  it('is a warning between the advised and the largest length', () => {
    expect(feed({ headlines: ['x'.repeat(27)] })).toEqual([]);
    for (const length of [28, 255]) {
      expect(feed({ headlines: ['x'.repeat(length)] })).toEqual([
        {
          code: 'too_long_advised',
          severity: 'warning',
          field: 'headlines',
          index: 0,
          from: 27,
          to: length,
          ruleId: 'meta.feed.headlines',
          params: { length, max: 27 },
        },
      ]);
    }
  });

  it('gives way to too_long', () => {
    expect(feed({ headlines: ['x'.repeat(256)] })).toEqual([
      expect.objectContaining({ code: 'too_long', from: 255, params: { length: 256, max: 255 } }),
    ]);
  });
});

describe('too_few and too_many', () => {
  const count = (
    code: 'too_few' | 'too_many',
    field: TextField,
    index: number,
    ruleId: string,
    params: TextIssue['params'],
  ): TextIssue => ({ ...core(code, field, index, 0, 0, params), ruleId });

  it('says too few at index 0', () => {
    expect(search({ headlines: ['One', 'Two'] })).toEqual([
      count('too_few', 'headlines', 0, 'google.search.headlines', { count: 2, min: 3 }),
    ]);
    expect(search({ descriptions: [] })).toEqual([
      count('too_few', 'descriptions', 0, 'google.search.descriptions', { count: 0, min: 2 }),
    ]);
  });

  it('says too many at the first line too many', () => {
    const headlines = Array.from({ length: 17 }, (_, i) => `Bread ${i}`);
    expect(search({ headlines })).toEqual([
      count('too_many', 'headlines', 15, 'google.search.headlines', { count: 17, max: 15 }),
    ]);
    expect(search({ headlines: headlines.slice(0, 15) })).toEqual([]);
  });

  it('counts a business name of no characters as no line', () => {
    expect(search({ businessName: '' })).toEqual([
      count('too_few', 'businessName', 0, 'google.search.business_name', { count: 0, min: 1 }),
    ]);
  });

  it('says too few when the second rule of a field fails', () => {
    const long = 'x'.repeat(61);
    const short = 'x'.repeat(60);
    const pmax = (descriptions: string[]) =>
      check('google', 'performance_max', { ...PMAX, descriptions });
    const issue = count('too_few', 'descriptions', 0, 'google.performance_max.descriptions.short', {
      count: 0,
      min: 1,
      chars: 60,
    });
    expect(pmax([long, long])).toEqual([issue]);
    expect(pmax([long, short])).toEqual([]);
    // A blank line is not the short line that is asked for.
    expect(pmax([long, long, ' '])).toEqual([issue, core('empty', 'descriptions', 2, 0, 1)]);
  });
});

describe('empty', () => {
  it('covers the whole line', () => {
    expect(search({ paths: ['', ' \u00a0\u3000'] })).toEqual([
      core('empty', 'paths', 0, 0, 0),
      core('empty', 'paths', 1, 0, 3),
    ]);
    expect(search({ businessName: '  ' })).toEqual([core('empty', 'businessName', 0, 0, 2)]);
  });
});

describe('not_supported', () => {
  it('covers each line of a field the platform does not have', () => {
    expect(search({ primaryTexts: ['Hello', 'You \u{1f600}'] })).toEqual([
      core('not_supported', 'primaryTexts', 0, 0, 5),
      core('not_supported', 'primaryTexts', 1, 0, 6),
    ]);
  });

  const broken: AdText = { ...NONE, headlines: ['', '\u200b'] };

  it('is one issue for a platform and kind without rules, and nothing else runs', () => {
    for (const [platform, textKind] of [
      ['amazon', 'search'],
      ['meta', 'search'],
      ['__proto__', 'constructor'],
    ] as [AdsPlatform, TextKind][]) {
      expect(checkAll(platform, textKind, broken, 'fr')).toEqual([
        core('not_supported', 'businessName', 0, 0, 0, { platform, textKind }),
      ]);
    }
  });

  it.each(['fr', 'FR-ca', '', '-en', 'eng', 'en_US', ' en', 'x-en', '\ud83d'])(
    'is one issue for the language "%s"',
    (language) => {
      expect(checkAll('google', 'search', broken, language)).toEqual([
        core('not_supported', 'businessName', 0, 0, 0, { language }),
      ]);
    },
  );

  it.each(['en', 'es', 'EN', 'en-US', 'es-MX', 'ES-419', 'en-Latn-GB'])(
    'reads the language %s by its first subtag',
    (language) => {
      expect(checkAll('google', 'search', SEARCH, language)).toEqual([]);
    },
  );

  it('knows English and Spanish, and the list is frozen', () => {
    expect(CHECKED_LANGUAGES).toEqual(['en', 'es']);
    expect(Object.isFrozen(CHECKED_LANGUAGES)).toBe(true);
  });
});

describe('control_character', () => {
  const hidden = (index: number, from: number, to: number, code: string, field: TextField) =>
    core('control_character', field, index, from, to, { code });

  it.each([
    ['a null', '\u0000', '0000'],
    ['a tab', '\t', '0009'],
    ['a line feed', '\n', '000A'],
    ['a carriage return', '\r', '000D'],
    ['a next line', '\u0085', '0085'],
    ['a soft hyphen', '\u00ad', '00AD'],
    ['a zero-width space', '\u200b', '200B'],
    ['a joiner', '\u200d', '200D'],
    ['a direction mark (RLM)', '\u200f', '200F'],
    ['a line separator', '\u2028', '2028'],
    ['a paragraph separator', '\u2029', '2029'],
    ['a direction override (RLO)', '\u202e', '202E'],
    ['a word joiner', '\u2060', '2060'],
    ['a direction isolate', '\u2066', '2066'],
    ['a Hangul filler', '\u3164', '3164'],
    ['a variation selector', '\ufe0f', 'FE0F'],
    ['a byte order mark', '\ufeff', 'FEFF'],
    ['a high surrogate alone', '\ud83d', 'D83D'],
    ['a low surrogate alone', '\ude00', 'DE00'],
    ['a tag', '\u{e0041}', 'E0041'],
  ])('finds %s', (_name, char, code) => {
    expect(search({ headlines: ['Bread', `Te${char}a`, 'Cakes'] })).toEqual([
      hidden(1, 2, 2 + char.length, code, 'headlines'),
    ]);
  });

  it('allows a line feed in primary texts, and only that', () => {
    expect(feed({ primaryTexts: ['Bread\n\nCakes'] })).toEqual([]);
    expect(feed({ primaryTexts: ['Bread\r\nCakes\u2028'] })).toEqual([
      hidden(0, 5, 6, '000D', 'primaryTexts'),
      hidden(0, 12, 13, '2028', 'primaryTexts'),
    ]);
    expect(feed({ descriptions: ['a\nb'] })).toEqual([hidden(0, 1, 2, '000A', 'descriptions')]);
  });

  it.each([
    ['a family', '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'],
    ['a skin tone and a joiner', '\u{1f469}\u{1f3fd}\u200d\u{1f4bb}'],
    ['a heart', '\u2764\ufe0f'],
    ['a heart on fire', '\u2764\ufe0f\u200d\u{1f525}'],
    ['a heart on fire without its selector', '\u2764\u200d\u{1f525}'],
    ['a star with a selector it does not need', '\u2b50\ufe0f'],
    ['a thumb with a selector it does not need', '\u{1f44d}\ufe0f'],
    ['a telephone as text', '\u260e\ufe0e'],
    ['a keycap', '1\ufe0f\u20e3'],
    ['a flag', '\u{1f1ea}\u{1f1f8}'],
    ['the flag of Scotland', '\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}'],
    ['two in a row', '\u2764\ufe0f\u2764\ufe0f'],
  ])('allows the hidden parts of one emoji: %s', (_name, emoji) => {
    expect(search({ businessName: `Tea ${emoji}!` })).toEqual([]);
  });

  it.each([
    ['a joiner between letters', 'a\u200db', [[1, '200D']]],
    ['a selector on a digit', '5\ufe0f0', [[1, 'FE0F']]],
    ['a joiner after an emoji', '\u{1f600}\u200d', [[2, '200D']]],
    ['a joiner after a joined emoji', '\u{1f468}\u200d\u{1f467}\u200d', [[5, '200D']]],
    ['a joiner between emoji that do not join', '\u{1f600}\u200d\u{1f34e}', [[2, '200D']]],
    ['a second selector', '\u2764\ufe0f\ufe0f', [[2, 'FE0F']]],
    ['a second selector on a star', '\u2b50\ufe0f\ufe0f', [[2, 'FE0F']]],
    [
      'a joiner after a star and its selector',
      '\u2b50\ufe0f\u200d',
      [
        [1, 'FE0F'],
        [2, '200D'],
      ],
    ],
    ['a selector on half a flag', '\u{1f1ea}\ufe0f', [[2, 'FE0F']]],
    ['a joiner before an emoji', '\u200d\u2764\ufe0f', [[0, '200D']]],
  ] as [string, string, [number, string][]][])('finds %s', (_name, businessName, expected) => {
    expect(search({ businessName })).toEqual(
      expected.map(([from, code]) => hidden(0, from, from + 1, code, 'businessName')),
    );
  });
});

describe('the order of issues', () => {
  it('is field, index, from, code, rule', () => {
    const issues = check('google', 'performance_max', {
      headlines: [`${'x'.repeat(30)}\u200b`, '\t'],
      longHeadlines: ['a\u200bb\u200b'],
      descriptions: [],
      primaryTexts: ['', 'b'],
      paths: ['a', 'b', '\n'],
      businessName: '',
    });
    expect(
      issues.map((i) => `${i.field} ${i.index} ${i.from}-${i.to} ${i.code} ${i.ruleId}`),
    ).toEqual([
      'headlines 0 0-0 too_few google.performance_max.headlines',
      'headlines 0 0-0 too_few google.performance_max.headlines.short',
      'headlines 0 30-31 control_character core.control_character',
      'headlines 0 30-31 too_long google.performance_max.headlines',
      'headlines 1 0-1 control_character core.control_character',
      'headlines 1 0-1 empty core.empty',
      'longHeadlines 0 1-2 control_character core.control_character',
      'longHeadlines 0 3-4 control_character core.control_character',
      'descriptions 0 0-0 too_few google.performance_max.descriptions',
      'descriptions 0 0-0 too_few google.performance_max.descriptions.short',
      'primaryTexts 0 0-0 empty core.empty',
      'primaryTexts 0 0-0 not_supported core.not_supported',
      'primaryTexts 1 0-1 not_supported core.not_supported',
      'paths 2 0-1 control_character core.control_character',
      'paths 2 0-1 empty core.empty',
      'paths 2 0-0 too_many google.performance_max.paths',
      'businessName 0 0-0 too_few google.performance_max.business_name',
    ]);
  });
});

describe('any strings', () => {
  /** A fixed sequence, so that a failure can be repeated. */
  function* numbers(): Generator<number, never> {
    let seed = 41_306;
    for (;;) {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      yield seed;
    }
  }
  const PIECES = ['a', '5', ' ', '\n', '茶', '\u0301', '\u200d', '\ufe0f', '\u{1f468}', '\u2764'];
  PIECES.push('\ud83d', '\ude00', '\u{1f1ea}', '\u{1f3fd}', '\u20e3', '\u{e0067}', '\u202e');
  PIECES.push('!', '$', '*', '«', 'F.', 'SALE', 'free ', '´', 'ﬁ', '²', '½', ':)', '‼', 'İ', '𝐁');

  it('never throw, and no offset leaves the line or splits a pair', () => {
    const next = numbers();
    const pick = (max: number) => Math.floor((next.next().value / 2_147_483_648) * max);
    const line = () => Array.from({ length: pick(45) }, () => PIECES[pick(PIECES.length)]).join('');
    for (let round = 0; round < 500; round++) {
      const text: AdText = {
        headlines: [line(), line()],
        longHeadlines: [line()],
        descriptions: [line()],
        primaryTexts: [line()],
        paths: [line()],
        businessName: line(),
      };
      for (const issue of checkAll(
        round % 2 ? 'meta' : 'google',
        round % 2 ? 'feed' : 'search',
        text,
      )) {
        const own = issue.field === 'businessName' ? [text.businessName] : text[issue.field];
        const given = own[issue.index] ?? '';
        expect(issue.from).toBeLessThanOrEqual(issue.to);
        expect(issue.to).toBeLessThanOrEqual(given.length);
        for (const offset of [issue.from, issue.to]) {
          const around = offset === 0 ? '' : given.slice(offset - 1, offset + 1);
          expect(around).not.toMatch(/^[\ud800-\udbff][\udc00-\udfff]$/);
        }
      }
    }
  });
});
