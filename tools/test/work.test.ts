// The matcher of `work.ts` against the engine: the same place of a match for each expression and
// text, and the same steps whether the text is the first one it reads or not (it remembers what a
// try costs that ends at its first character). What it does not know it refuses.
import { describe, expect, it } from 'vitest';
import { matchOf } from './work.ts';

const EMOJI = '\u{1f600}';
/** Where the first match is and the steps it took. */
const searched = (re: RegExp, text: string) => {
  let steps = 0;
  const found = matchOf(re, text, 0, (some) => {
    steps += some;
  });
  return { found, steps };
};
const engine = (re: RegExp, text: string) => {
  const found = new RegExp(re.source, re.flags).exec(text);
  return found && { index: found.index, end: found.index + found[0].length };
};

describe('the matcher of the work counter', () => {
  it.each<[RegExp, string[]]>([
    // An end behind the first character: what fails in the middle of a text holds at its end.
    [/a$/, ['xaaa', 'xxaaxa', 'aaab', 'xxab', 'xxa']],
    [/['’]?s$/u, ['tests', 'buses', 'bus', 'xx’s', 'ssst']],
    [/\p{Ps}$/u, ['fee (net', 'fee (', 'fee ((']],
    [/ab?$/, ['xaxab', 'xxaab', 'xxaabb']],
    [/a(?:$|c)/, ['xxabac', 'xxaba']],
    [/a\b/, ['xxab a', 'xxaba', 'xxabab']],
    [/a(?=b)/, ['xxacab', 'xxac']],
    [/a(?!b)/, ['xxabac', 'xxab', 'xxaba']],
    [/(?<=xa)b/, ['aabxab', 'xxaab']],
    [/(?<!\d[-.]?)\d+%/, ['1-20% 30%', '5%', '1.5%']],
    // A group a look ahead or behind has found is there behind it.
    [/(?=(ab))\1/, ['xab', 'xxabab', 'xa']],
    [/(?=(a+))\1b/, ['xaab', 'aac', 'xxaacab']],
    [/(?<=(a|b))\1/, ['xaba', 'xabb', 'xxaa']],
    [/([.-])x(?:\1x)*/, ['a-x-x.x', '.x']],
    [/([ab])\1+/, ['abba', 'xxabab', 'aaab']],
    // A pair is one character with the flags `u` and `v`, and two without.
    [new RegExp(`${EMOJI}+x`, 'u'), [EMOJI.repeat(3), `a${EMOJI.repeat(3)}x`, '\ude00x']],
    [new RegExp(`${EMOJI}+x`), [EMOJI.repeat(3), `${EMOJI}x`, `${EMOJI}\ude00x`]],
    [/\ud83d\ude00+x/u, [EMOJI.repeat(3), `a${EMOJI.repeat(3)}x`]],
    [/[^a]b/u, [`${EMOJI}b`, `aab${EMOJI}b`]],
    [/^(?:\p{RGI_Emoji}|a)+$/v, ['a👨‍👩‍👧a', '👍🏽', 'a\u200d']],
  ])('%s finds what the engine finds, in as many steps after other texts', (re, texts) => {
    // In both orders, so that each text comes after the other ones.
    for (const text of [...texts, ...texts.toReversed()]) {
      const mine = searched(re, text);
      expect(mine.found, text).toEqual(engine(re, text));
      expect(mine.steps, text).toBe(searched(new RegExp(re.source, re.flags), text).steps);
    }
  });

  it('counts a way back over pairs as one over single characters', () => {
    const of = (one: string) => searched(new RegExp(`${one}+x`, 'u'), one.repeat(300)).steps;
    expect(of(EMOJI)).toBe(of('a'));
    expect(of(EMOJI)).toBeGreaterThan(300 * 300);
  });

  it.each([
    // The engine forgets what a group found at every turn.
    [/(?:(a)|b)*\1/, 'ab'],
    [/(?:(?=(a))a|b)*\1/, 'ab'],
    [/(?<=\1(a))b/, 'aab'],
    [/(a)\1/i, 'aA'],
    [/(?<one>a)/, 'a'],
    [/a.c/s, 'abc'],
    [/[[a-c]--[b]]/v, 'b'],
    [/[\p{RGI_Emoji}]/v, EMOJI],
    [/[a\q{bc}]/v, 'bc'],
    [/\p{Basic_Emoji}/v, EMOJI],
  ])('refuses %s', (re, text) => {
    expect(() => searched(re, text)).toThrow(/not know/);
  });
});
