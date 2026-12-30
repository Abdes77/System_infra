// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bytesOf, MARKET_TERMS, type MarketTerms, termsBytes } from '../src/index.ts';

const DAY = 86_400_000;

/** What is wrong with a list of versions. */
function wrong(all: readonly MarketTerms[]): string[] {
  return all.flatMap((terms, i) => {
    const before = all[i - 1];
    if (before === undefined) return [];
    return [
      ...(terms.graceDays >= 30 ? [] : ['grace']),
      ...(terms.version > before.version ? [] : ['version']),
      ...(terms.from > before.from ? [] : ['from']),
    ];
  });
}

const first = MARKET_TERMS[0] as MarketTerms;

describe('the terms', () => {
  it('start with version 1, in English only, on 30 December 2026', () => {
    expect(first.version).toBe(1);
    expect(first.from).toBe(Date.UTC(2026, 11, 30));
    expect(first.graceDays).toBe(0);
    expect(Object.keys(first.text)).toEqual(['en']);
    expect(Object.keys(first.publicText)).toEqual(['en']);
  });

  it('give every later version 30 days, a higher number and a later time', () => {
    expect(wrong(MARKET_TERMS)).toEqual([]);
    const later = { ...first, version: 2, from: first.from + DAY, graceDays: 30 };
    expect(wrong([first, later])).toEqual([]);
    expect(wrong([first, { ...first, graceDays: 29 }])).toEqual(['grace', 'version', 'from']);
  });

  it('give the bytes of a whole entry, and null for a version that is not there', () => {
    expect(termsBytes(1)).toBe(bytesOf(first));
    for (const version of [0, 2, 1.5, -1]) expect(termsBytes(version)).toBeNull();
  });

  // A published version is never changed: a change of the text is a new version.
  it('keep the text of version 1 as it was published', () => {
    const hash = createHash('sha256')
      .update(String(termsBytes(1)))
      .digest('hex');
    expect(hash).toBe('358befcad86895cb9ce664f8afe8d01bb4be18812c39df59d411eb3ffdf8317c');
  });

  it('say first that they are a draft a lawyer has to confirm', () => {
    for (const text of [first.text.en, first.publicText.en]) {
      const line = String(text).split('\n')[0];
      expect(line).toMatch(/^DRAFT, not in force: /);
      expect(line).toContain('a lawyer has to confirm');
      expect(line).toContain('before anybody can turn the market on');
    }
  });

  const points = String(first.text.en)
    .split(/\n(?=\d\. )/)
    .slice(1);

  it('have eight points', () => {
    expect(points.map((point) => point.slice(0, 2))).toEqual([
      '1.',
      '2.',
      '3.',
      '4.',
      '5.',
      '6.',
      '7.',
      '8.',
    ]);
  });

  it.each([
    [1, ['48 hours', 'ten minutes']],
    [2, ['bid', '60 times', 'not yet reached']],
    [3, ['shown as a number', 'hide the name']],
    [4, ['identity numbers', 'legal details']],
    [5, ['EU', 'no fee', 'directly']],
    [6, ['turn it off', 'settled first']],
    [7, ['both sides', '14 days', '30 days']],
    [8, ['appeal']],
  ])('say point %i', (number, words) => {
    for (const word of words) expect(points[number - 1]).toContain(word);
  });

  it('say of an auction without a lowest price what others read and what the end is', () => {
    expect(points[1]).toContain(
      'without such a price says so, and its highest bid is an agreement',
    );
  });

  // The rule counts 14 days from the last quiet hour on, so a quiet day is not only left out.
  it('say that the 14 days start again after a quiet day', () => {
    expect(points[6]).toContain('The 14 days start again after a day on which');
    expect(points[6]).not.toContain('do not count');
  });

  it('say what the public marketplace shows', () => {
    for (const word of [
      'public marketplace',
      'ask for the price',
      'auction',
      'visitor',
      'appeal',
    ]) {
      expect(first.publicText.en).toContain(word);
    }
  });
});
