// Adapted from the pure cases of packages/knowledge/src/knowledge/retriever.db.test.ts of the
// owner's repository (THIRD_PARTY.md): the ranking without the database, on the same facts.
import { describe, expect, it } from 'vitest';

import {
  askedCategories,
  byDisplayOrder,
  INTENT_BONUS,
  PER_INTENT,
  type RankRow,
  rankFacts,
  searchTerms,
} from '../src/index.ts';

const row = (
  id: string,
  category: string,
  origin = 'manual',
  position = 0,
  rank?: number,
): RankRow =>
  rank === undefined
    ? { id, category, origin, position }
    : { id, category, origin, position, rank };

describe('searchTerms', () => {
  it('keeps the words worth searching for, once each', () => {
    expect(searchTerms('Do you do METAL roofs?! The roofs, please.')).toEqual(['metal', 'roofs']);
  });

  it('gives nothing for filler and symbols', () => {
    expect(searchTerms('ok thanks!')).toEqual([]);
    expect(searchTerms('?!')).toEqual([]);
    expect(searchTerms('')).toEqual([]);
  });

  it('keeps at most 24 words', () => {
    const text = Array.from({ length: 40 }, (_, i) => `word${String(i)}`).join(' ');
    expect(searchTerms(text)).toHaveLength(24);
  });

  it('survives text that looks like search syntax', () => {
    for (const text of ['roof & | ! :* (((', "'; drop table knowledge_items; --", 'a:b <-> c']) {
      expect(() => searchTerms(text)).not.toThrow();
    }
    expect(searchTerms('roof & | ! :* (((')).toEqual(['roof']);
  });
});

describe('askedCategories', () => {
  it('names the kinds of fact a message asks about, most specific first', () => {
    expect(askedCategories('How much? Do you finance?')).toEqual(['financing', 'pricing']);
    expect(askedCategories('can I pay monthly?')).toEqual(['financing']);
    expect(askedCategories('is it guaranteed?')).toEqual(['warranties']);
    expect(askedCategories('are you guys insured')).toEqual(['licenses']);
    expect(askedCategories('are you open on saturday')).toContain('hours');
    expect(askedCategories('do you come out to Golden?')[0]).toBe('service_area');
    expect(askedCategories('who owns the business')).toEqual(['team']);
    expect(askedCategories('what do people say about you, any reviews?')).toContain('reviews');
  });

  it('names none for a message that asks about nothing', () => {
    expect(askedCategories('ok thanks!')).toEqual([]);
    expect(askedCategories('')).toEqual([]);
  });
});

describe('byDisplayOrder', () => {
  const facts = [
    row('9', 'faq', 'website', 0),
    row('8', 'faq', 'manual', 1),
    row('7', 'pricing'),
    row('6', 'services', 'import', 1),
    row('5', 'services', 'manual', 0),
    row('4', 'services', 'website', 0),
    row('3', 'unknown'),
    row('2', 'services', 'manual', 0),
  ];

  it('is category order, manual and import before website, position, then id', () => {
    expect([...facts].sort(byDisplayOrder).map((f) => f.id)).toEqual([
      '2',
      '5',
      '6',
      '4',
      '7',
      '8',
      '9',
      '3',
    ]);
  });

  it('is own facts, then website, then public, whatever positions and ids say', () => {
    const rows = [
      row('a', 'faq', 'public', 0),
      row('b', 'faq', 'website', 1),
      row('c', 'faq', 'manual', 2),
      row('f', 'faq', 'answer', 3),
      row('d', 'faq', 'file', 4),
      row('e', 'faq', 'import', 5),
    ];
    expect([...rows].sort(byDisplayOrder).map((f) => f.id)).toEqual(['c', 'f', 'd', 'e', 'b', 'a']);
  });

  it('does not depend on the order it is given', () => {
    expect([...facts].reverse().sort(byDisplayOrder)).toEqual([...facts].sort(byDisplayOrder));
  });
});

describe('rankFacts', () => {
  const metal = row('metal', 'services', 'manual', 1);
  const services = row('services', 'services', 'manual', 0);
  const warranty = row('warranty', 'warranties');
  const financing = row('financing', 'financing');

  it('puts the best word match first and shares the rest by their rank', () => {
    const ids = rankFacts(
      [
        { ...services, rank: 0.1 },
        { ...metal, rank: 0.4 },
      ],
      [],
      [],
      8,
    );
    expect(ids).toEqual(['metal', 'services']);
  });

  it('adds the bonus for an asked category: both signals lead', () => {
    // "what warranty do you give on a metal roof replacement": the metal fact matches best by
    // words, the warranty fact matches less but is of the asked kind.
    const ids = rankFacts(
      [
        { ...metal, rank: 0.5 },
        { ...warranty, rank: 0.45 },
      ],
      [warranty],
      ['warranties'],
      8,
    );
    expect(ids).toEqual(['warranty', 'metal']);
    // Without the ask the same rows rank by words alone.
    expect(
      rankFacts(
        [
          { ...metal, rank: 0.5 },
          { ...warranty, rank: 0.45 },
        ],
        [],
        [],
        8,
      ),
    ).toEqual(['metal', 'warranty']);
    expect(INTENT_BONUS).toBe(0.4);
  });

  it('finds a fact by what is asked even when no word matches, below a good word match', () => {
    expect(rankFacts([], [financing], ['financing'], 8)).toEqual(['financing']);
    expect(rankFacts([{ ...metal, rank: 0.5 }], [financing], ['financing'], 8)).toEqual([
      'metal',
      'financing',
    ]);
  });

  it('counts a fact found both ways once', () => {
    expect(
      rankFacts([{ ...warranty, rank: 1 }], [warranty, financing], ['warranties', 'financing'], 8),
    ).toEqual(['warranty', 'financing']);
  });

  it('takes at most PER_INTENT intent facts of one category', () => {
    expect(PER_INTENT).toBe(6);
    const many = Array.from({ length: 9 }, (_, i) => row(`f${String(i)}`, 'faq', 'manual', i));
    const ids = rankFacts([], many, ['faq'], 30);
    expect(ids).toEqual(['f0', 'f1', 'f2', 'f3', 'f4', 'f5']);
  });

  it('lets in no intent fact of a category that was not asked', () => {
    // Without the guard a row outside `asked` (indexOf -1) would score above every asked fact.
    expect(rankFacts([], [row('stray', 'team'), financing], ['financing'], 8)).toEqual([
      'financing',
    ]);
    expect(rankFacts([{ ...metal, rank: 0.5 }], [row('stray', 'team')], [], 8)).toEqual(['metal']);
  });

  it('keeps the earlier asked category and the earlier fact first', () => {
    const ids = rankFacts(
      [],
      [
        row('p', 'pricing'),
        row('f1', 'financing', 'manual', 1),
        row('f0', 'financing', 'manual', 0),
      ],
      ['financing', 'pricing'],
      8,
    );
    expect(ids).toEqual(['f0', 'f1', 'p']);
  });

  it('breaks a tie by origin: hand-written and imported before website, then display order', () => {
    const site = { ...row('skylights', 'faq', 'website', 0), rank: 0.2 };
    const hand = { ...row('gutters', 'faq', 'manual', 1), rank: 0.2 };
    const imported = { ...row('chimney', 'faq', 'import', 2), rank: 0.2 };
    expect(rankFacts([site, hand, imported], [], [], 8)).toEqual([
      'gutters',
      'chimney',
      'skylights',
    ]);
    expect(rankFacts([imported, hand, site], [], [], 8)).toEqual([
      'gutters',
      'chimney',
      'skylights',
    ]);
  });

  it('breaks a tie by origin: website before public, and the limit leaves out public', () => {
    const rows = [
      { ...row('a', 'faq', 'public', 0), rank: 0.2 },
      { ...row('b', 'faq', 'website', 1), rank: 0.2 },
      { ...row('c', 'faq', 'manual', 2), rank: 0.2 },
    ];
    expect(rankFacts(rows, [], [], 8)).toEqual(['c', 'b', 'a']);
    expect(rankFacts(rows, [], [], 2)).toEqual(['c', 'b']);
  });

  it('honours the limit and returns nothing for none', () => {
    const rows = ['a', 'b', 'c'].map((id, i) => ({ ...row(id, 'faq', 'manual', i), rank: 0.3 }));
    expect(rankFacts(rows, [], [], 2)).toEqual(['a', 'b']);
    expect(rankFacts(rows, [], [], 0)).toEqual([]);
    expect(rankFacts([], [], [], 8)).toEqual([]);
  });

  it('scores a match without a rank as no word match', () => {
    expect(
      rankFacts([row('x', 'faq'), { ...row('y', 'faq', 'manual', 1), rank: 0.2 }], [], [], 8),
    ).toEqual(['y', 'x']);
  });
});
