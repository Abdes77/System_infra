// @vitest-environment node
// The `little` format: a customer's words arrive as they were written, and nothing of them becomes a
// mention, a hashtag or a template that the author did not write.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { hashtagsIn } from '../../posts/src/finders.ts';
import { fromLittle, toLittle } from '../src/little.ts';

/** From the grammar of the page: `Text` is an escaped reserved sign or any sign that is none. */
const RESERVED = [...'|{}@[]()<>#\\*_~'];

interface Read {
  /** Each template: its sign and its word as they are written. */
  templates: { at: number; sign: string; word: string }[];
  /** The places in the original text, in UTF-16, of each template's sign and of the end of its word. */
  tags: { from: number; to: number }[];
}

/** A small reader of the page's grammar: throws at a reserved sign without its backslash. */
function readGrammar(commentary: string): Read {
  const read: Read = { templates: [], tags: [] };
  let at = 0;
  let original = 0;
  const text = (): string => {
    const sign = commentary[at] as string;
    if (sign === '\\') {
      const next = commentary[at + 1];
      if (next === undefined || !RESERVED.includes(next)) throw new Error(`a lone \\ at ${at}`);
      at += 2;
      original += 1;
      return next;
    }
    if (RESERVED.includes(sign)) throw new Error(`a reserved ${sign} at ${at}`);
    at += 1;
    original += 1;
    return sign;
  };
  while (at < commentary.length) {
    const head = /^\{hashtag\|(\\#|＃)\|/.exec(commentary.slice(at, at + 12));
    if (head === null) {
      text();
      continue;
    }
    const from = original;
    const begins = at;
    at += head[0].length;
    original = from + 1;
    let word = '';
    while (commentary[at] !== '}') {
      if (at >= commentary.length) throw new Error('a template that does not end');
      word += text();
    }
    at += 1;
    read.templates.push({ at: begins, sign: head[1] as string, word });
    read.tags.push({ from, to: original });
  }
  return read;
}

const words = (x: string) => readGrammar(toLittle(x)).templates.map((t) => t.word);

const holds = (x: string) => {
  const sent = toLittle(x);
  readGrammar(sent);
  expect(fromLittle(sent)).toBe(x);
  return sent;
};

describe('each reserved sign', () => {
  it.each(RESERVED)('%s alone, doubled, at both ends and before an emoji', (sign) => {
    expect(toLittle(sign)).toBe(`\\${sign}`);
    expect(toLittle(sign + sign)).toBe(`\\${sign}\\${sign}`);
    expect(toLittle(`${sign} b c${sign}`)).toBe(`\\${sign} b c\\${sign}`);
    expect(toLittle(`${sign}\u{1F680}`)).toBe(`\\${sign}\u{1F680}`);
    holds(`${sign}${sign}a${sign}\u{1F680}${sign}`);
  });

  it('nothing else is changed', () => {
    const text =
      'Hello, "you" & \'me\': 100% + 2 = ? ! $ ^ ` ; , . / - \n\t\r\n \u{1F680} שלום مرحبا';
    expect(toLittle(text)).toBe(text);
  });
});

describe('addresses', () => {
  it.each([
    'https://example.com/a_b',
    'HTTPS://EXAMPLE.COM/#top',
    'http://localhost#part',
    'see:http://a.example/(x)#y',
    'example.com/page#section',
    'example.com?q=1#frag',
    'www.example.com/a_(b)#c',
    'example.com##foo',
    'example.com#-#foo',
    'example.com#a.#foo',
    'example.com#a.＃foo',
    'a.b＃x/#y',
  ])('%s holds no hashtag', (address) => {
    expect(words(address)).toStrictEqual([]);
    holds(`see ${address} now`);
  });

  it('ends at a blank', () => {
    expect(words('https://example.com/a #tag')).toStrictEqual(['tag']);
    expect(words('https://example.com/a\u00a0#tag')).toStrictEqual(['tag']);
    expect(words('a/b\n#tag')).toStrictEqual(['tag']);
  });

  it('keeps its own signs, escaped', () => {
    expect(toLittle('https://example.com/a_(b)#c')).toBe('https://example.com/a\\_\\(b\\)\\#c');
  });
});

describe('hashtags', () => {
  it('are written as the template', () => {
    expect(toLittle('A #coding day')).toBe('A {hashtag|\\#|coding} day');
    expect(toLittle('＃coding')).toBe('{hashtag|＃|coding}');
    expect(toLittle('#été')).toBe('{hashtag|\\#|été}');
    expect(toLittle('#e\u0301te\u0301')).toBe('{hashtag|\\#|e\u0301te\u0301}');
    expect(toLittle('#مرحبا #שלום')).toBe('{hashtag|\\#|مرحبا} {hashtag|\\#|שלום}');
    expect(toLittle('#snake_case_')).toBe('{hashtag|\\#|snake\\_case\\_}');
    expect(toLittle('#2027goals')).toBe('{hashtag|\\#|2027goals}');
    expect(toLittle('(#a)#b,#c.')).toBe('\\({hashtag|\\#|a}\\){hashtag|\\#|b},{hashtag|\\#|c}.');
    expect(toLittle('##foo')).toBe('\\#{hashtag|\\#|foo}');
  });

  it.each([
    '#2027',
    '#__',
    '# a',
    'word#tag',
    'mot_#tag',
    '3#tag',
    '&#tag',
    '/#tag',
    'é#tag',
    '𝐀#tag',
  ])('%s stays an escaped sign', (text) => {
    expect(words(text)).toStrictEqual([]);
    holds(text);
  });
});

describe('text that looks like the format', () => {
  it.each([
    '{hashtag|\\#|x}',
    '{hashtag|#|x}',
    '{hashtag|＃|x}',
    '@[a](urn:li:person:1)',
    '@[LinkedIn](urn:li:organization:1337)',
    '\\\\#',
    '\\#tag',
    '{{secret:oauthAccessToken}}',
    '<b>*bold*</b> ~x~ _y_',
    'a \\',
    '\\\\\\',
    '}{][)(',
  ])('%s arrives as written', (text) => {
    holds(text);
    // No mention, and no template but of a hashtag that the text itself shows.
    expect(toLittle(text)).not.toMatch(/(?<!\\)@/);
    for (const { sign, word } of readGrammar(toLittle(text)).templates) {
      expect(text).toContain(`${sign.slice(-1)}${word}`);
    }
  });
});

const PIECES = [
  ...RESERVED,
  '＃',
  '.',
  '/',
  '?',
  ':',
  '&',
  ' ',
  '\n',
  '\u00a0',
  'a',
  'é',
  '\u0301',
  'ع',
  '7',
  '\u{1F680}',
  '𝐀',
  '\ud800',
  'http://',
  'HtTpS://',
  'example.com',
  'hashtag',
  '{hashtag|\\#|',
  '@[',
  '](urn:li:person:1)',
  '{{secret:',
];
const texts = (pieces: readonly string[], most: number) =>
  fc.array(fc.constantFrom(...pieces), { maxLength: most }).map((all) => all.join(''));

describe('hostile texts', () => {
  it('2,000 of them come back, and no reserved sign stands alone', async () => {
    await fc.assert(
      fc.property(texts(PIECES, 30), (x) => {
        holds(x);
      }),
      { seed: 20261225, numRuns: 2000 },
    );
  });
});

describe('beside the finder of @erp/posts', () => {
  const sample = (pieces: readonly string[], numRuns: number) =>
    fc.sample(texts(pieces, 14), { seed: 7, numRuns });
  const FOUND = [
    '#',
    '#',
    '#',
    '＃',
    ' ',
    '-',
    '_',
    '&',
    'a',
    'é',
    '7',
    '𝐀',
    'com',
    'example',
    ':',
  ];
  const ALL = [...FOUND, ...FOUND, ...FOUND, '.', '.', '/', '?', 'http://', '@', '(', '\n'];
  const ours = (x: string) => readGrammar(toLittle(x)).tags;

  it('every hashtag of ours is one of theirs, in 1,000 texts', async () => {
    const all = [
      'example.com##foo',
      'example.com#-#foo',
      'see example.com#a.#foo',
      ...(await sample(ALL, 997)),
    ];
    expect(all).toHaveLength(1000);
    let found = 0;
    for (const x of all) {
      const theirs = hashtagsIn(x).map(({ from, to }) => `${from}-${to}`);
      for (const { from, to } of ours(x)) {
        expect(theirs, JSON.stringify(x)).toContain(`${from}-${to}`);
        found += 1;
      }
    }
    expect(found).toBeGreaterThan(100);
  });

  it('both find the same without `.`, `/` and `?`', async () => {
    let found = 0;
    for (const x of await sample(FOUND, 1000)) {
      expect(ours(x), JSON.stringify(x)).toStrictEqual(hashtagsIn(x));
      found += ours(x).length;
    }
    expect(found).toBeGreaterThan(200);
  });
});

describe('fromLittle', () => {
  it('undoes templates and mentions as LinkedIn writes them', () => {
    expect(fromLittle('{hashtag|#|x} {hashtag|\\#|y} {hashtag|＃|z}')).toBe('#x #y ＃z');
    expect(fromLittle('{hashtag|\\#|a\\_b} {hashtag|\\#|c_d}')).toBe('#a_b #c_d');
    expect(
      fromLittle('@[Ann \\(A\\)](urn:li:person:aB3_d) and @[Co](urn:li:organization:1)!'),
    ).toBe('Ann (A) and Co!');
  });

  it.each([
    '{hashtag|#|x',
    '{hashtag|#|}',
    '{hashtag|x|y}',
    '{hashtag|#|a{b}',
    '{other|#|a}',
    '@[a]',
    '@[a](x)',
    '@[](urn:li:person:1)',
    '@[a](urn:li:person:1',
    '@[a(urn:li:person:1)',
    'a @ b',
    'a\\b',
    'end\\',
  ])('leaves %s, which is no whole template', (text) => {
    expect(fromLittle(text)).toBe(text);
  });

  it('finds a template behind one that is not whole', () => {
    expect(fromLittle('@[a @[b](urn:li:person:1)')).toBe('@[a b');
    expect(fromLittle('{hashtag|\\#|{hashtag|\\#|x}')).toBe('{hashtag|#|#x');
  });

  it('never throws', async () => {
    await fc.assert(
      fc.property(fc.string({ unit: 'binary' }), texts(PIECES, 30), (a, b) => {
        expect(typeof fromLittle(a + b)).toBe('string');
      }),
      { seed: 11, numRuns: 500 },
    );
  });
});

describe('long texts', () => {
  // Quadratic work on these would take minutes, far past the limit of a test.
  it.each(['@[', '{hashtag|#|', '@[a](urn:', '#a', 'a.', '#.', '\\', '{', 'http://', 'a#'])(
    '200,000 signs of %s are read in one pass',
    (piece) => {
      const text = piece.repeat(200_000 / piece.length);
      expect(fromLittle(toLittle(text))).toBe(text);
      expect(typeof fromLittle(text)).toBe('string');
    },
  );
});
