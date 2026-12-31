// @vitest-environment node
// Counting and fitting a text (autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md, rules 8, 9, 10, 15).
import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { hashtagsIn, mentionsIn } from '../src/finders.ts';
import {
  type ChannelRules,
  countText,
  type FitParts,
  fitText,
  formOf,
  type MediaFacts,
  NETWORKS,
  normalText,
  rulesOf,
} from '../src/index.ts';
import { aiLineDue, MANY_MARKS } from '../src/text.ts';
import { readsOf } from './reads.ts';

const weights: { text: string; weight: number; exact: boolean }[] = JSON.parse(
  readFileSync(new URL('./x-weights.json', import.meta.url), 'utf8'),
);

const file = (kind: 'picture' | 'video', more: Partial<MediaFacts> = {}): MediaFacts => ({
  id: 'm',
  kind,
  format: kind === 'picture' ? 'jpeg' : 'mp4',
  codec: null,
  width: 1080,
  height: 1080,
  bytes: 1000,
  seconds: null,
  ai: false,
  photographic: false,
  marked: false,
  ...more,
});
const LINK = 'https://ours.example.com/a';
const none: FitParts = {
  link: null,
  hashtags: [],
  media: [],
  aiLine: null,
  aiLineAlways: false,
};
const LINE = 'This picture is made by AI.';

describe('countText', () => {
  it('counts every text of x-weights.json never less than X, and equal where marked', () => {
    expect(weights).toHaveLength(112);
    for (const { text, weight, exact } of weights) {
      const got = countText(text, 'x_weighted');
      if (exact) expect(got, text).toBe(weight);
      else expect(got, text).toBeGreaterThanOrEqual(weight);
    }
  });

  it('counts the units of utf16 and the code points', () => {
    expect(countText('a😀', 'utf16')).toBe(3);
    expect(countText('a😀', 'codepoint')).toBe(2);
    expect(countText('e\u0301', 'utf16')).toBe(2);
    expect(countText('', 'codepoint')).toBe(0);
  });

  it('counts at X the text in NFC, one emoji as 2 and the eye in the speech bubble as 2', () => {
    expect(countText('e\u0301', 'x_weighted')).toBe(1);
    expect(countText('👨‍👩‍👧', 'x_weighted')).toBe(2);
    expect(countText('👁️‍🗨️', 'x_weighted')).toBe(2);
  });

  it('counts a certain address 23 and a doubtful one the larger of 23 and itself', () => {
    expect(countText(`https://example.com/${'a'.repeat(60)}`, 'x_weighted')).toBe(23);
    expect(countText('example.com', 'x_weighted')).toBe(23);
    expect(countText(`example.com/${'a'.repeat(30)}`, 'x_weighted')).toBe(42);
  });
});

describe('formOf', () => {
  it.each([
    [[], 'text'],
    [['picture'], 'picture'],
    [['picture', 'picture'], 'pictures'],
    [['video'], 'video'],
    [['video', 'video'], null],
    [['picture', 'video'], null],
  ] as const)('%j is %s', (kinds, want) => {
    expect(formOf(kinds.map((kind) => ({ kind })))).toBe(want);
  });
});

describe('normalText', () => {
  it('composes, joins white space, drops the unseen signs and keeps the case', () => {
    expect(normalText(' E\u0301  a\r\n\tb\u200b\u2060\ufeff\u00ad ')).toBe('É a b');
  });

  it('composes what an unseen sign kept apart', () => {
    expect(normalText('e\u00ad\u0301')).toBe('é');
  });

  it('composes before a run of marks longer than any language writes', () => {
    const marks = '\u0301'.repeat(1000);
    expect(normalText(`a e${marks} e\u0301`)).toBe(`a é${marks.slice(1)} é`);
  });
});

describe('a run of 256 marks', () => {
  /** What `MANY_MARKS` was: the same answer, but it begins anew at each mark of a shorter run. */
  const FROM_ANY_MARK = /\p{M}{256}/u;
  const MARK = '\u0301';
  /** A mark outside the basic plane, and its halves. */
  const FAR_MARK = '\u{1D165}';
  const [HIGH, LOW] = ['\uD834', '\uDD65'];
  const run = (count: number, mark = MARK) => mark.repeat(count);

  const cases: [name: string, text: string, isThere: boolean][] = [
    ['no text', '', false],
    ...[255, 256, 257].flatMap((count): typeof cases => [
      [`${count} alone`, run(count), count > 255],
      [`${count} at the start`, `${run(count)}ab`, count > 255],
      [`${count} in the middle`, `ab${run(count)}cd`, count > 255],
      [`${count} at the end`, `ab${run(count)}`, count > 255],
      [`${count} behind a shorter run`, `a${run(200)}b${run(count)}c`, count > 255],
      [`${count} outside the basic plane`, `a${run(count, FAR_MARK)}b`, count > 255],
      [`${count} outside the basic plane at the start`, run(count, FAR_MARK), count > 255],
      [`${count} behind a sign outside the basic plane`, `😀${run(count)}`, count > 255],
      [`${count} behind a lone high half`, `${HIGH}${run(count)}`, count > 255],
      [`${count} behind a lone low half`, `a${LOW}${run(count)}`, count > 255],
      ...['\n', '\r', '\r\n', '\u2028', '\u2029'].map((end): (typeof cases)[number] => [
        `${count} behind the line break ${JSON.stringify(end)}`,
        `a${end}${run(count)}`,
        count > 255,
      ]),
    ]),
    ['two runs of 200 with a sign between', `a${run(200)}b${run(200)}c`, false],
    ['two runs of 200 with a line break between', `${run(200)}\n${run(200)}`, false],
    ['two runs of 200 with a lone half between', `${run(200)}${HIGH}${run(200)}`, false],
    ['two kinds of marks in one run', `a${run(128)}${run(128, FAR_MARK)}`, true],
    ['two halves that make the 256th mark', `a${run(255)}${HIGH}${LOW}`, true],
  ];

  it.each(cases)('is found as before: %s', (_name, text, isThere) => {
    expect(FROM_ANY_MARK.test(text)).toBe(isThere);
    expect(MANY_MARKS.test(text)).toBe(isThere);
  });

  const signs = fc.oneof(
    fc.constantFrom('a', ' ', '\n', '\r', '\u2028', 'é', '日', '😀', HIGH, LOW, MARK, FAR_MARK),
    fc
      .record({
        count: fc.constantFrom(2, 56, 127, 128, 200, 254, 255, 256, 257),
        mark: fc.constantFrom(MARK, FAR_MARK, '\u0903', '\u20DD', '\uFE0F'),
      })
      .map(({ count, mark }) => run(count, mark)),
  );
  const texts = fc.array(signs, { maxLength: 12 }).map((all) => all.join(''));

  it('is found as before in generated texts', async () => {
    let there = 0;
    await fc.assert(
      fc.property(texts, (text) => {
        const isThere = FROM_ANY_MARK.test(text);
        if (isThere) there += 1;
        expect(MANY_MARKS.test(text)).toBe(isThere);
      }),
      { numRuns: 2000 },
    );
    // Both answers came often enough for the comparison to say something.
    expect(there).toBeGreaterThan(200);
    expect(there).toBeLessThan(1800);
  });

  // The work is counted and not timed: each sign is looked at once as a beginning, once as a part of
  // its run, and once as the end of the run before it.
  const most = (text: string) => 3 * [...text].length;
  const slow: [name: string, text: string][] = [
    ['runs of 255', `a${run(255)}`.repeat(40)],
    ['runs of 255 outside the basic plane', `a${run(255, FAR_MARK)}`.repeat(40)],
    ['runs of 255, the first at the start', `${run(255)}a`.repeat(40)],
    ['runs of 100', `a${run(100)}`.repeat(100)],
    ['single marks', `a${MARK}`.repeat(5000)],
    ['no marks', 'a'.repeat(10_000)],
  ];

  it.each(slow)('is looked for with at most three reads a sign: %s', (_name, text) => {
    const { found, reads } = readsOf(MANY_MARKS, text);
    expect(found).toBe(false);
    expect(reads).toBeLessThanOrEqual(most(text));
  });

  it('is looked for with at most three reads a sign in generated texts', async () => {
    await fc.assert(
      fc.property(texts, (text) => {
        const { found, reads } = readsOf(MANY_MARKS, text);
        expect(found).toBe(MANY_MARKS.test(text));
        expect(reads).toBeLessThanOrEqual(most(text));
      }),
      { numRuns: 300 },
    );
  });

  it('is counted by a count that sees the fault', () => {
    const text = `a${run(255)}`.repeat(40);
    // At `a` one read; at the mark with k marks from it to the end of its run k, and the `a` behind
    // the run, which the last run does not have.
    expect(readsOf(FROM_ANY_MARK, text)).toEqual({
      found: false,
      reads: 40 * (1 + (255 * 256) / 2 + 255) - 255,
    });
    for (const other of [
      /\p{M}+?/u,
      /\p{M}{2,}/u,
      /\p{L}{2}/u,
      /(?=\p{M})/u,
      /\uD834\uDD65/u,
      /a/u,
      new RegExp(MANY_MARKS.source),
    ]) {
      expect(() => readsOf(other, text)).toThrow('not counted');
    }
    expect(() => readsOf(/\p{M}/gu, text)).toThrow('not counted');
  });
});

describe('fitText: the link', () => {
  const forms = {
    text: [],
    picture: [file('picture')],
    pictures: [file('picture'), file('picture')],
    video: [file('video')],
  } as const;
  const cases = NETWORKS.flatMap((network) =>
    (Object.keys(forms) as (keyof typeof forms)[]).map((form) => ({ network, form })),
  );

  it.each(cases)('$network, $form', ({ network, form }) => {
    const rules = rulesOf(network);
    const way = rules.link[form];
    const parts = { ...none, link: LINK, media: forms[form] };
    const without = fitText('Hello', rules, parts);
    expect(without.text).toBe(way === 'in_text' ? `Hello\n\n${LINK}` : 'Hello');
    expect(without.leftOut).toEqual(way === 'none' ? ['link'] : []);
    expect(without.cut).toBe(way === 'none');
    const within = fitText(`See ${LINK}.`, rules, parts);
    expect(within.text).toBe(`See ${LINK}.`);
    expect(within.leftOut).toEqual(way === 'none' ? ['link'] : []);
  });

  it('takes only that very address for the link', () => {
    for (const text of [`${LINK}/more`, `x${LINK}`, 'ours.example.com/a']) {
      expect(fitText(text, rulesOf('x'), { ...none, link: LINK }).text).toBe(`${text}\n\n${LINK}`);
    }
  });

  it('puts a link that rule 1 does not read whole only once', () => {
    const parts = { ...none, link: 'https://example.com/a(1)' };
    const once = fitText('Hello', rulesOf('x'), parts);
    expect(fitText(once.text, rulesOf('x'), parts).text).toBe(once.text);
  });

  it('does not take a longer address for a link that rule 1 does not read whole', () => {
    for (const link of ['https://пример.рф/a', 'http://localhost:3000/a', 'ours.example.com/a']) {
      const fit = (text: string) => fitText(text, rulesOf('x'), { ...none, link }).text;
      for (const text of [`See ${link}bc`, `See ${link}/b`, `See ${link}.html`, `See x${link}`]) {
        expect(fit(text)).toBe(`${text}\n\n${link}`);
      }
      for (const text of [
        link,
        `See ${link} now`,
        `See ${link}.`,
        `(${link}).`,
        `${link}bc ${link}`,
      ]) {
        expect(fit(text)).toBe(text);
      }
    }
  });

  it('treats a mix of files as pictures', () => {
    const media = [file('picture'), file('video')];
    const got = fitText('Hello', rulesOf('linkedin'), { ...none, link: LINK, media });
    expect(got.text).toBe(`Hello\n\n${LINK}`);
  });
});

describe('fitText: hashtags', () => {
  const few = (most: number): ChannelRules => ({
    ...rulesOf('x'),
    text: { ...rulesOf('x').text, hashtags: most },
  });

  it('adds those not there yet, without regard to case', () => {
    const got = fitText('#Boats now', rulesOf('x'), { ...none, hashtags: ['boats', 'sea'] });
    expect(got.text).toBe('#Boats now\n\n#sea');
    expect(got.leftOut).toEqual([]);
  });

  it('adds a doubled one once', () => {
    const got = fitText('Hi', rulesOf('x'), { ...none, hashtags: ['sea', '#Sea', 'sea'] });
    expect(got.text).toBe('Hi\n\n#sea');
    expect(got.cut).toBe(false);
  });

  it('adds up to the number with those already there', () => {
    const got = fitText('#a #b', few(3), { ...none, hashtags: ['c', 'd', 'a'] });
    expect(got.text).toBe('#a #b\n\n#c');
    expect(got.leftOut).toEqual(['hashtag']);
    expect(got.cut).toBe(true);
  });

  it('keeps the text whole when it has too many already', () => {
    const got = fitText('#a #b #c', few(1), { ...none, hashtags: ['d'] });
    expect(got.text).toBe('#a #b #c');
    expect(got.leftOut).toEqual(['hashtag']);
  });

  it('leaves out what is no hashtag', () => {
    const got = fitText('Hi', rulesOf('x'), { ...none, hashtags: ['1', 'two words', ''] });
    expect(got.text).toBe('Hi');
    expect(got.leftOut).toEqual(['hashtag']);
  });
});

describe('fitText: the AI line', () => {
  const photo = [file('picture', { ai: true, photographic: true })];
  const drawn = [file('picture', { ai: true })];

  it.each([
    ['facebook, a photographic AI picture', 'facebook', photo, false, true],
    ['facebook, a drawn one', 'facebook', drawn, false, false],
    ['facebook, a drawn one, always', 'facebook', drawn, true, true],
    ['x, a photographic one', 'x', photo, false, false],
    ['x, always, an AI video', 'x', [file('video', { ai: true })], true, true],
    [
      'facebook, a photographic AI video',
      'facebook',
      [file('video', { ai: true, photographic: true })],
      false,
      false,
    ],
    ['x, always, nothing by AI', 'x', [file('picture')], true, false],
  ] as const)('%s', (_name, network, media, always, due) => {
    expect(aiLineDue(rulesOf(network), media, always)).toBe(due);
  });

  it('adds the line last, and only once', () => {
    const parts = { ...none, hashtags: ['sea'], media: photo, aiLine: LINE };
    const got = fitText('Hi', rulesOf('facebook'), parts);
    expect(got.text).toBe(`Hi\n\n#sea\n\n${LINE}`);
    expect(fitText(got.text, rulesOf('facebook'), parts).text).toBe(got.text);
  });

  it('leaves it out where it is not due', () => {
    const got = fitText('Hi', rulesOf('x'), { ...none, media: photo, aiLine: LINE });
    expect(got.text).toBe('Hi');
    expect(got.leftOut).toEqual([]);
  });

  it('says so when a due line has no words', () => {
    const got = fitText('Hi', rulesOf('facebook'), { ...none, media: photo });
    expect(got.text).toBe('Hi');
    expect(got.leftOut).toEqual(['ai_line']);
    expect(got.cut).toBe(true);
  });
});

describe('fitText: the whole', () => {
  it('cuts nothing and says how much is too much', () => {
    const got = fitText('a'.repeat(300), rulesOf('x'), none);
    expect(got).toMatchObject({ length: 300, over: 20, cut: false, leftOut: [] });
    expect(got.text).toHaveLength(300);
  });

  it('puts a part alone under an empty text', () => {
    expect(fitText('', rulesOf('x'), { ...none, link: LINK }).text).toBe(LINK);
  });

  const sign = fc.constantFrom(
    ...['a', 'B', ' ', '\n', '#', '＃', '@', '.', '-', '/', ':', '_', '&', '(', '?', '1'],
    ...['é', '\u0301', '\u200b', '日', '😀', '\ud800', 'https://', '.com', LINK, LINE],
  );
  const words = fc.array(sign, { maxLength: 30 }).map((signs) => signs.join(''));
  const media = fc.array(
    fc
      .record({ kind: fc.constantFrom('picture', 'video'), ai: fc.boolean(), real: fc.boolean() })
      .map(({ kind, ai, real }) => file(kind as 'picture', { ai, photographic: real })),
    { maxLength: 2 },
  );
  const given = fc.record({
    link: fc.option(fc.oneof(fc.constant(LINK), words)),
    hashtags: fc.array(words, { maxLength: 4 }),
    media,
    aiLine: fc.option(fc.oneof(fc.constant(LINE), words)),
    aiLineAlways: fc.boolean(),
  });

  it.each(NETWORKS)('fitted twice is fitted once at %s', async (network) => {
    const rules = rulesOf(network);
    await fc.assert(
      fc.property(words, given, (text, parts) => {
        const once = fitText(text, rules, parts);
        expect(fitText(once.text, rules, parts).text).toBe(once.text);
        expect(once.text).toContain(text.trimEnd());
      }),
      { numRuns: 150 },
    );
  });
});

describe('the work is linear in the length', () => {
  const work = (text: string) => {
    countText(text, 'x_weighted');
    hashtagsIn(text);
    mentionsIn(text);
    normalText(text);
    fitText(text, rulesOf('x'), { ...none, link: LINK, hashtags: ['sea'] });
  };
  const timeOf = (text: string) => {
    const start = performance.now();
    work(text);
    return performance.now() - start;
  };

  it.each(['@', '#', '.', '-', 'a.', 'a-', '#a', '@a.', 'a@', 'https://', 'a.com/.', 'a.com:'])(
    'for a long run of %j',
    (unit) => {
      const of = (signs: number) => unit.repeat(Math.ceil(signs / unit.length));
      work(of(100_000));
      const [few, many] = [of(20_000), of(200_000)];
      let [short, long] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
      // At least a millisecond for the short one, so that the noise of the clock decides nothing. The
      // fastest of three runs each; of more, up to ten, only while a busy machine is in the way.
      const most = () => 40 * Math.max(1, short);
      for (let run = 0; run < 3 || (run < 10 && long >= most()); run += 1) {
        short = Math.min(short, timeOf(few));
        long = Math.min(long, timeOf(many));
      }
      expect(long).toBeLessThan(most());
    },
  );
});
