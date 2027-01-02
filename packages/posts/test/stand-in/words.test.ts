// @vitest-environment node
// Two patterns of the pretended networks whose work once grew faster than the text: the same answers as
// before, and the signs read are counted, with no clock (`../reads.ts`).
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HOST_END, isEmpty, NOTHING_SHOWN, placesIn } from '../../src/stand-in/words.ts';
import { readsOf } from '../reads.ts';

const BOM = '\uFEFF';
/** Mixes of `signs`, among them long runs of one of them. */
const textsOf = (...signs: string[]) =>
  fc
    .array(
      fc
        .tuple(fc.constantFrom(...signs), fc.constantFrom(1, 1, 1, 2, 7))
        .map(([sign, count]) => sign.repeat(count)),
      { maxLength: 12 },
    )
    .map((all) => all.join(''));

describe('a text that shows nothing', () => {
  /** What `NOTHING_SHOWN` was: `\s` holds U+FEFF too, so each one was read in two ways. */
  const NAMED_TWICE = /^(?:\s|\u200B|\u2060|\uFEFF|\u00AD)*$/;

  // Both patterns are one unit, any number of times, from the start to the end: with the same answer for
  // each unit alone they have the same answer for every text.
  it('is the same as before for each of the 65,536 units', () => {
    const units = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code));
    const before = units.filter((unit) => NAMED_TWICE.test(unit));
    expect(units.filter((unit) => isEmpty(unit))).toEqual(before);
    expect(before).toContain(BOM);
    expect(before).toHaveLength(28);
  });

  const texts = textsOf(BOM, ' ', '\n', '\u2028', '\u200B', '\u2060', '\u00AD', '\u200D', '\uD834');

  /** So many U+FEFF the old pattern reads in about 1 ms; each one more doubles that, 30 take over 10 s. */
  const MOST_BOMS = 14;
  /**
   * What the old pattern says. Of a text with more U+FEFF it is asked for each unit alone, which is the same
   * answer, and for the text with only the first ones of them left in it.
   */
  const wasEmpty = (text: string): boolean => {
    const all = text.split('');
    const byUnit = all.every((unit) => NAMED_TWICE.test(unit));
    let boms = 0;
    const few = all.filter((unit) => unit !== BOM || ++boms <= MOST_BOMS).join('');
    expect(NAMED_TWICE.test(few)).toBe(byUnit);
    return byUnit;
  };

  const isAsBefore = (text: string) => expect(isEmpty(text)).toBe(wasEmpty(text));

  it('is the same as before in generated texts', async () => {
    let empty = 0;
    await fc.assert(
      fc.property(texts, (text) => {
        if (wasEmpty(text)) empty += 1;
        isAsBefore(text);
      }),
      { numRuns: 1000 },
    );
    expect(empty).toBeGreaterThan(100);
    expect(empty).toBeLessThan(900);
  });

  it('is the same as before in texts as long as the longest that are generated, or longer', () => {
    for (const last of ['', 'a', '\u200D', '\uD834', ' ']) {
      isAsBefore(BOM.repeat(12 * 7) + last);
      isAsBefore(`${BOM.repeat(7)} `.repeat(12) + last);
    }
  });

  it.each([
    ['U+FEFF and a letter', `${BOM.repeat(14)}a`],
    ['U+FEFF and spaces, then a letter', `${`${BOM} `.repeat(14)}a`],
    ['U+FEFF alone', BOM.repeat(1000)],
    ['spaces and a letter', `${' '.repeat(1000)}a`],
    ['no text', ''],
  ])('is looked for with one read a sign: %s', (_name, text) => {
    const { found, reads } = readsOf(NOTHING_SHOWN, text);
    expect(found).toBe(!text.endsWith('a'));
    expect(reads).toBeLessThanOrEqual(text.length);
  });

  it('is looked for with one read a sign in generated texts', async () => {
    await fc.assert(
      fc.property(texts, (text) => {
        const { found, reads } = readsOf(NOTHING_SHOWN, text);
        expect(found).toBe(isEmpty(text));
        expect(reads).toBeLessThanOrEqual(text.length);
      }),
      { numRuns: 300 },
    );
  });

  it('is counted by a count that sees the fault', () => {
    // Each U+FEFF more: all that follows twice, and the four ways that do not fit once.
    const readsBefore = (count: number) => readsOf(NAMED_TWICE, `${BOM.repeat(count)}a`).reads;
    expect([0, 1, 2, 3].map(readsBefore)).toEqual([5, 15, 35, 75]);
    expect(readsBefore(14)).toBe(10 * 2 ** 14 - 5);
  });
});

describe('the end of a mail host', () => {
  /** What `HOST_END` was: the same end, but looked for anew at each sign of a run. */
  const FROM_ANY_SIGN = /[.-]+$/;
  const cases = [
    '',
    '.',
    '-',
    '.-.',
    'b',
    'b.se',
    'b.se.',
    'b.se-',
    'b.se.-.-',
    '..b.se',
    'b..se',
    'b--c.se--',
    `b${'.'.repeat(300)}se`,
    `b.se${'.-'.repeat(300)}`,
    'b.se.\n',
    '日.日.',
    '\u{20000}.',
    '\uD834.',
    'b.\u0301.',
  ];

  it.each(cases)('is cut off as before: %j', (host) => {
    expect(host.split(HOST_END)).toEqual(host.split(FROM_ANY_SIGN));
  });

  const texts = textsOf('.', '-', '.-', 'b', 'é', '日', '\u0301', '\u{20000}', '\uD834', '\n');

  it('is cut off as before in generated texts', async () => {
    let cut = 0;
    await fc.assert(
      fc.property(texts, (host) => {
        const before = host.split(FROM_ANY_SIGN);
        if (before.length > 1) cut += 1;
        expect(host.split(HOST_END)).toEqual(before);
      }),
      { numRuns: 1000 },
    );
    expect(cut).toBeGreaterThan(100);
    expect(cut).toBeLessThan(900);
  });

  it('ends the mail address that is found', () => {
    for (const end of ['', '.', '-', '...', '.-.-']) {
      expect(placesIn(`a@b.se${end}`).mails).toEqual([{ from: 0, to: 6 }]);
      expect(placesIn(`a@b.se${end} b`).mails).toEqual([{ from: 0, to: 6 }]);
    }
    expect(placesIn(`a@b.se${'.'.repeat(300)}c`).mails).toEqual([]);
  });

  // Each sign once behind a beginning, once as a beginning or in its run, once as the end of the run before.
  const most = (text: string) => 3 * text.length;

  it.each([
    ['dots and a letter', `b${'.'.repeat(1000)}c`],
    ['dots and hyphens and a letter', `b${'.-'.repeat(500)}c`],
    ['runs of 100', `b${'-'.repeat(100)}`.repeat(20)],
    ['single dots', 'b.'.repeat(500)],
    ['letters', 'b'.repeat(1000)],
  ])('is looked for with at most three reads a sign: %s', (_name, text) => {
    const { found, reads } = readsOf(HOST_END, text);
    expect(found).toBe(FROM_ANY_SIGN.test(text));
    expect(reads).toBeLessThanOrEqual(most(text));
  });

  it('is looked for with at most three reads a sign in generated texts', async () => {
    await fc.assert(
      fc.property(texts, (text) => {
        const { found, reads } = readsOf(HOST_END, text);
        expect(found).toBe(FROM_ANY_SIGN.test(text));
        expect(reads).toBeLessThanOrEqual(most(text));
      }),
      { numRuns: 300 },
    );
  });

  it('is counted by a count that sees the fault', () => {
    // `b`, then from each dot all dots to the end of the run and the `c` behind it, then `c`.
    expect(readsOf(FROM_ANY_SIGN, `b${'.'.repeat(1000)}c`)).toEqual({
      found: false,
      reads: 1 + (1000 * 1001) / 2 + 1000 + 1,
    });
  });
});
