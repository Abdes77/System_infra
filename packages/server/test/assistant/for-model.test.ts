// `forModel` (TAS8S06r): an output as the JSON text a model is given. No mark-up, no half
// characters, bounded texts and a bounded whole that says when something is missing.
import { describe, expect, it } from 'vitest';
import { forModel } from '../../src/assistant/index.ts';

const parsed = (output: unknown): unknown => JSON.parse(forModel(output));
const HALF = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('forModel', () => {
  it('gives plain values as JSON', () => {
    const output = { a: 1, b: [true, null, 'x'], c: { d: 'é "quoted"\n' } };
    expect(forModel(output)).toBe(JSON.stringify(output));
    expect(forModel(null)).toBe('null');
    expect(forModel(undefined)).toBe('null');
    expect(parsed({ at: new Date(0), gone: undefined, big: 12n })).toEqual({
      at: '1970-01-01T00:00:00.000Z',
      big: '12',
    });
  });

  it('takes < and > out of every text and every key, however deep', () => {
    const output = { '<a>': [{ '</file>': '<b>hi</b>', deep: { '<': { '>': '>' } } }] };
    expect(forModel(output)).not.toMatch(/[<>]/);
    expect(parsed(output)).toEqual({
      '‹a›': [{ '‹/file›': '‹b›hi‹/b›', deep: { '‹': { '›': '›' } } }],
    });
    expect(parsed('<x>')).toBe('‹x›');
  });

  it('keeps both members when two keys become the same', () => {
    expect(parsed({ '<a>': 1, '‹a›': 2, '‹a› (2)': 3 })).toEqual({
      '‹a›': 1,
      '‹a› (2)': 2,
      '‹a› (2) (2)': 3,
    });
    const long = 'k'.repeat(600);
    expect(Object.values(parsed({ [`${long}x`]: 1, [`${long}y`]: 2 }) as object)).toEqual([1, 2]);
    expect(parsed(JSON.parse('{"__proto__": 1}'))).toEqual(JSON.parse('{"__proto__": 1}'));
  });

  it('replaces half a surrogate pair, in a text and in a key', () => {
    expect(parsed({ 'k\uD83D': 'a\uDE00b\uD83Dc', ok: '😀' })).toEqual({
      'k\uFFFD': 'a\uFFFDb\uFFFDc',
      ok: '😀',
    });
  });

  it('F-68: writes what no person sees as an escape, in a text and in a key', () => {
    const hidden = ['\u{E0041}', '\u202E', '\u200B', '\u2066', '\u00AD', '\uFEFF', '\u0007'];
    for (const char of hidden) {
      const text = forModel({ [`a${char}`]: `x${char}y` });
      expect(text.includes(char), JSON.stringify(char)).toBe(false);
      const [[key, value]] = Object.entries(JSON.parse(text)) as [[string, string]];
      expect(`${key} ${value}`).toMatch(/^a\\u\S+ x\\u\S+y$/);
    }
    // Lines, tabs, and what holds an emoji or a script together stay.
    const plain = 'a\tb\r\nc \u{1F468}\u200D\u{1F469} \u2764\uFE0F \u0645\u06CC\u200C\u0634';
    expect(parsed(plain)).toBe(plain);
  });

  it('cuts a text at 500 characters and shows it', () => {
    const full = 'a'.repeat(500);
    expect(parsed(full)).toBe(full);
    const cut = parsed(`${full}b`) as string;
    expect(cut).toHaveLength(500);
    expect(cut).toBe(`${'a'.repeat(499)}…`);
    expect(Object.keys(parsed({ [`${full}b`]: 1 }) as object)[0]).toHaveLength(500);
    // The cut falls inside the pair: the whole character goes.
    const pair = parsed(`${'a'.repeat(498)}😀bc`) as string;
    expect(pair).toBe(`${'a'.repeat(498)}…`);
  });

  it('cuts the whole at 8,000 characters with a mark, never inside a pair', () => {
    const rows = (count: number, text: string) => Array.from({ length: count }, () => text);
    const small = rows(10, 'x'.repeat(400));
    expect(forModel(small)).toBe(JSON.stringify(small));
    const text = forModel(rows(18, 'x'.repeat(497)));
    expect(JSON.stringify(rows(18, 'x'.repeat(497))).length).toBe(9001);
    expect(text).toHaveLength(8000);
    expect(text.endsWith('… [cut: the output is longer]')).toBe(true);
    for (const shift of ['', 'y']) {
      const emoji = forModel([shift, ...rows(40, '😀'.repeat(200))]);
      expect(emoji.length).toBeLessThanOrEqual(8000);
      expect(emoji.length).toBeGreaterThanOrEqual(7999);
      expect(emoji).not.toMatch(HALF);
    }
  });
});
