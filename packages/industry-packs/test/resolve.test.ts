import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  resolveWords,
  WORD_FORMS,
  WORD_KEYS,
  type Words,
  wordsFor,
  wordsIn,
} from '../src/index.ts';

const words = wordsFor(null, 'en');
const resolve = (text: string) => resolveWords(text, words);
const unchanged = (text: string): void => {
  expect(resolve(text), text).toBe(text);
};
/** A table whose unit is called `form`. */
const called = (form: string): Words =>
  ({ unit: { ...words.unit, one: form } }) as unknown as Words;

// Pieces that make placeholders, whole and broken, when they are put together.
const piece = fc.constantFrom(
  '$t(words:',
  '$t(',
  'words:',
  ...WORD_KEYS.slice(0, 2),
  'nothing',
  'constructor',
  '__proto__',
  'toString',
  '.',
  ')',
  ...WORD_FORMS.slice(0, 2),
  ' ',
  '$',
);
const texts = fc.array(piece, { maxLength: 30 }).map((list) => list.join(''));

describe('resolveWords', () => {
  it('resolve: one placeholder', () => {
    expect(resolve('$t(words:unit.one)')).toBe('unit');
    expect(resolve('Add $t(words:equipment.a) now.')).toBe('Add a piece of equipment now.');
  });

  it('resolve: several placeholders, also side by side', () => {
    expect(resolve('$t(words:seller.theCap) and $t(words:buyer.the)$t(words:unit.manyCap).')).toBe(
      'The seller and the buyerUnits.',
    );
  });

  it('resolve: an unknown word stays', () => {
    unchanged('$t(words:nothing.one)');
    unchanged('$t(words:Unit.one)');
    unchanged(`$t(words:${'a'.repeat(100)}.one)`);
  });

  it('resolve: an unknown form stays', () => {
    unchanged('$t(words:unit.two)');
    unchanged('$t(words:unit.one.many)');
    unchanged('$t(words:unit.)');
    unchanged('$t(words:unit)');
  });

  it('resolve: a broken placeholder stays, and a whole one inside it is replaced', () => {
    for (const text of [
      '$t(words:unit.one',
      '$t(word:unit.one)',
      't(words:unit.one)',
      '$t(words:',
    ]) {
      unchanged(text);
    }
    expect(resolve('$t(words:$t(words:unit.one)')).toBe('$t(words:unit');
    expect(resolve('$t(words:x $t(words:unit.one))')).toBe('$t(words:x unit)');
  });

  it('resolve: what was put in is never looked at', () => {
    expect(resolveWords('<$t(words:unit.one)>', called('$t(words:unit.many)'))).toBe(
      '<$t(words:unit.many)>',
    );
    expect(resolveWords('$t(words:unit.one)unit.one)', called('$t(words:'))).toBe(
      '$t(words:unit.one)',
    );
  });

  it('resolve: a place inside a replaced one is not replaced again', () => {
    const odd = { ...words, '$t(words:unit': { ...words.unit, one: 'x' } } as unknown as Words;
    expect(resolveWords('<$t(words:$t(words:unit.one)> $t(words:unit.one)', odd)).toBe('<x> unit');
  });

  it('resolve: the signs of a replacement text come out as they are', () => {
    for (const form of ['$&', '$1', '$$', "$'", '$`']) {
      expect(resolveWords('a $t(words:unit.one) b', called(form))).toBe(`a ${form} b`);
    }
  });

  it('resolve: names of the prototype are unknown as word and as form', () => {
    for (const name of ['constructor', 'toString', '__proto__']) {
      unchanged(`$t(words:${name}.one)`);
      unchanged(`$t(words:${name}.name)`);
      unchanged(`$t(words:unit.${name})`);
    }
    unchanged('$t(words:constructor.name)');
  });

  it('resolve: a text without the opening is unchanged, and only unknown uses are left', async () => {
    await fc.assert(
      fc.property(
        fc.string().filter((s) => !s.includes('$t(words:')),
        (text) => unchanged(text),
      ),
    );
    // Every unknown use is left, and nothing else, whatever the pieces make together.
    await fc.assert(
      fc.property(texts, (text) => {
        const unknown = wordsIn(text).filter((use) => !use.known);
        expect(wordsIn(resolve(text))).toHaveLength(unknown.length);
      }),
      { numRuns: 500 },
    );
    // Without one placeholder inside another, what is left is what was unknown.
    const apart = fc.constantFrom(
      '$t(words:unit.one)',
      '$t(words:seller.theCap)',
      '$t(words:nothing.one)',
      '$t(words:unit.toString)',
      '$t(words:unit)',
      ' and ',
      '.',
      ')',
    );
    await fc.assert(
      fc.property(fc.array(apart, { maxLength: 20 }), (list) => {
        const text = list.join('');
        const strip = (uses: ReturnType<typeof wordsIn>) => uses.map(({ at, ...use }) => use);
        expect(strip(wordsIn(resolve(text)))).toEqual(
          strip(wordsIn(text).filter((use) => !use.known)),
        );
      }),
    );
  });
});

describe('wordsIn', () => {
  it('uses: every place in order with its index, word and form', () => {
    expect(wordsIn('A $t(words:unit.one) of $t(words:no.one.two)!')).toEqual([
      { at: 2, word: 'unit', form: 'one', known: true },
      { at: 24, word: 'no', form: 'one.two', known: false },
    ]);
    expect(wordsIn('nothing $t(here) words:')).toEqual([]);
  });

  it('uses: without a dot the form is empty, without a bracket the rest is read', () => {
    expect(wordsIn('$t(words:unit) a.b')).toEqual([
      { at: 0, word: 'unit', form: '', known: false },
    ]);
    expect(wordsIn('$t(words:unit.one and')).toEqual([
      { at: 0, word: 'unit', form: 'one and', known: false },
    ]);
    expect(wordsIn('$t(words:')).toEqual([{ at: 0, word: '', form: '', known: false }]);
  });

  it('uses: a place inside another is listed too', () => {
    expect(wordsIn('$t(words:$t(words:unit.one)')).toEqual([
      { at: 0, word: '$t(words:unit', form: 'one', known: false },
      { at: 9, word: 'unit', form: 'one', known: true },
    ]);
  });

  it('uses: known says what resolveWords replaces', async () => {
    for (const word of WORD_KEYS) {
      for (const form of WORD_FORMS) {
        const text = `$t(words:${word}.${form})`;
        expect(wordsIn(text)[0]?.known).toBe(true);
        expect(resolve(text)).toBe(words[word]?.[form]);
      }
    }
    await fc.assert(
      fc.property(texts, (text) => {
        for (const use of wordsIn(text)) {
          const rest = text.slice(use.at);
          const only = rest.slice(0, rest.indexOf(')') + 1);
          // Replaced means that the text no longer begins with the opening.
          expect(use.known).toBe(only !== '' && !resolve(only).startsWith('$t(words:'));
        }
      }),
    );
  });
});

/** The characters `indexOf` reads of texts as long as `text` while `work` runs. */
function searched(text: string, work: () => void): number {
  const original = String.prototype.indexOf;
  let count = 0;
  String.prototype.indexOf = function (this: string, sign: string, from = 0) {
    const found = original.call(this, sign, from);
    if (this.length === text.length) {
      count += (found === -1 ? this.length : found + sign.length) - from;
    }
    return found;
  };
  try {
    work();
  } finally {
    String.prototype.indexOf = original;
  }
  return count;
}

describe('the time they take', () => {
  it('linear: placeholders without a closing bracket are read a fixed number of times', () => {
    const shapes = ['$t(words:', '$t(words:unit.', '$t(words:.'];
    for (const shape of shapes) {
      for (const tail of ['', ').', '.one)']) {
        const costs = [25_000, 100_000].map((n) => {
          const text = shape.repeat(n) + tail;
          let out = '';
          let uses = 0;
          const cost = searched(text, () => {
            out = resolve(text);
            uses = wordsIn(text).length;
          });
          expect(uses).toBe(n);
          expect(out.length).toBeGreaterThan(text.length - 40);
          // Both functions together, with a sign each for the opening, the dot and the bracket.
          expect(cost).toBeGreaterThan(text.length);
          expect(cost).toBeLessThan(8 * text.length);
          return cost;
        });
        expect(costs[1]).toBeLessThan(5 * (costs[0] as number));
      }
    }
  });
});
