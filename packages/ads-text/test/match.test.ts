// @vitest-environment node
// The matcher (Q41.308): what counts as the same word, its borders, and offsets into the line given.
import { describe, expect, it } from 'vitest';
import { foldLine, wordFinder } from '../src/match.ts';

/** What of the line is found, cut out of the line as given. */
const find = (line: string, words: string[], match: 'word' | 'phrase' | 'start' = 'word') =>
  wordFinder(words, match)(foldLine(line)).map(({ from, to }) => line.slice(from, to));

describe('borders', () => {
  it.each([
    ['free bread', ['free']],
    ['Bread is free', ['free']],
    ['(free)', ['free']],
    ['"free", they said', ['free']],
    ['gluten-free', ['free']],
    ['free_bread', ['free']],
    ['free', ['free']],
    ['freedom', []],
    ['carefree', []],
    ['free2go', []],
    ['4free', []],
    ['éfree', []],
    ['freeé', []],
    ['free\u0301', []],
    ['free\u{1d41a}', []],
    ['\u{10428}free', []],
    ['', []],
  ])('a word in "%s"', (line, found) => {
    expect(find(line, ['free'])).toEqual(found);
  });

  it('"best" is not in "Bestway" or "asbestos"', () => {
    expect(find('Bestway removes asbestos', ['best'])).toEqual([]);
    expect(find('Bestway removes asbestos best', ['best'])).toEqual(['best']);
  });

  it('a phrase needs them around the whole phrase', () => {
    expect(find('The money back offer', ['money back'], 'phrase')).toEqual(['money back']);
    expect(find('The money backup', ['money back'], 'phrase')).toEqual([]);
    expect(find('Hot-money back', ['money back'], 'phrase')).toEqual(['money back']);
    expect(find('Mmoney back', ['money back'], 'phrase')).toEqual([]);
  });

  it('a start needs one before it only, and its place is the whole word', () => {
    expect(find('Guaranteed, guarantees and a guarantee', ['guarante'], 'start')).toEqual([
      'Guaranteed',
      'guarantees',
      'guarantee',
    ]);
    expect(find('Preguaranteed', ['guarante'], 'start')).toEqual([]);
    expect(find('guarante\u{1d41a}\u{1d41b}!', ['guarante'], 'start')).toEqual([
      'guarante\u{1d41a}\u{1d41b}',
    ]);
  });

  it('a word may begin and end with a sign', () => {
    expect(find('We are #1!', ['#1'])).toEqual(['#1']);
    expect(find('Unit #12', ['#1'])).toEqual([]);
    expect(find('rated A+ here', ['a+'])).toEqual(['A+']);
  });
});

describe('what counts as the same', () => {
  it('ignores case', () => {
    expect(find('FREE Free fReE', ['free'])).toEqual(['FREE', 'Free', 'fReE']);
    expect(find('free', ['FREE'])).toEqual(['free']);
  });

  it('takes accents as written', () => {
    expect(find('Con garantía', ['garantia'])).toEqual([]);
    expect(find('Con garantia', ['garantía'])).toEqual([]);
    expect(find('Con garantía y garantia', ['garantía', 'garantia'])).toEqual([
      'garantía',
      'garantia',
    ]);
  });

  it('takes a letter with its accent apart as the same letter', () => {
    expect(find('Con GARANTI\u0301A total', ['garantía'])).toEqual(['GARANTI\u0301A']);
    expect(find('Con garantía total', ['garanti\u0301a'])).toEqual(['garantía']);
  });

  it.each(["can't", 'can’t', 'can‘t', 'canʼt', 'can´t', 'can`t', 'can＇t', 'can′t'])(
    'knows one apostrophe: %s',
    (word) => {
      expect(find(`You ${word} lose`, ["can't lose"], 'phrase')).toEqual([`${word} lose`]);
      expect(find("You can't lose", [`${word} lose`], 'phrase')).toEqual(["can't lose"]);
    },
  );

  it('knows one hyphen, also the one that does not break a line, and the short dashes', () => {
    const forms = ['risk\u2011free', 'risk\u2010free', 'risk\u2012free', 'risk\u2013free'];
    expect(find(forms.join(', '), ['risk-free'])).toEqual(forms);
    expect(find('risk \u2013 free', ['risk-free'])).toEqual([]);
  });

  it('takes a run of white space as one space', () => {
    expect(find('get  \u00a0\n rich', ['get rich'], 'phrase')).toEqual(['get  \u00a0\n rich']);
    expect(find('getrich', ['get rich'], 'phrase')).toEqual([]);
  });
});

describe('offsets into the line as given', () => {
  const places = (line: string, words: string[]) => wordFinder(words, 'word')(foldLine(line));

  it('hold when NFKC makes the text longer', () => {
    // "ﬃ" becomes three letters, "½" three characters, "㎏" two.
    expect(places('Oﬃce ½ ㎏ free', ['free'])).toEqual([{ from: 9, to: 13 }]);
    expect(places('an oﬃce', ['office'])).toEqual([{ from: 3, to: 7 }]);
  });

  it('stand before "™" and "℠", which are no letters of the word', () => {
    expect(places('Free™ free℠', ['free'])).toEqual([
      { from: 0, to: 4 },
      { from: 6, to: 10 },
    ]);
    expect(places('Freetm', ['free'])).toEqual([]);
  });

  it('hold when NFKC makes it shorter, or the letters are pairs', () => {
    expect(places('Cafe\u0301 free', ['free'])).toEqual([{ from: 6, to: 10 }]);
    expect(places('\u{1f600} \u{1d41f}\u{1d42b}\u{1d41e}\u{1d41e}!', ['free'])).toEqual([
      { from: 3, to: 11 },
    ]);
    expect(places('ＦＲＥＥ', ['free'])).toEqual([{ from: 0, to: 4 }]);
  });

  it('hold when lower case is longer', () => {
    expect(places('İİ free', ['free'])).toEqual([{ from: 3, to: 7 }]);
  });
});

describe('several words', () => {
  it('finds words side by side', () => {
    expect(find('free free, FREE', ['free'])).toEqual(['free', 'free', 'FREE']);
    expect(find('best free best', ['free', 'best'])).toEqual(['best', 'free', 'best']);
  });

  it('gives the longest one, and none that lies inside another', () => {
    expect(find('no cost at all', ['no', 'no cost', 'cost', 'at'], 'phrase')).toEqual([
      'no cost',
      'at',
    ]);
  });

  it('gives both of two that overlap', () => {
    expect(find('best price ever', ['best price', 'price ever'], 'phrase')).toEqual([
      'best price',
      'price ever',
    ]);
  });

  it('finds nothing with no words or blank ones', () => {
    expect(find('free', [])).toEqual([]);
    expect(find('free', ['', ' '])).toEqual([]);
  });
});

describe('any line', () => {
  it('throws for no string', () => {
    for (const line of ['\ud83d', '\ude00free', '\u0301', `a${'\u0301\u0316'.repeat(500)}`]) {
      expect(() => find(line, ['free', '\ud83d'], 'start')).not.toThrow();
    }
  });

  it('gives in a long line every place, at the right offset', () => {
    const line = 'ﬁne free '.repeat(5_000);
    const found = wordFinder(['free'], 'word')(foldLine(line));
    expect(found).toHaveLength(5_000);
    expect(found.at(-1)).toEqual({ from: line.length - 5, to: line.length - 1 });
  });
});
