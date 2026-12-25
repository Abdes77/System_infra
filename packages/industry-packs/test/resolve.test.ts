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
  '\n',
  '\u00a0',
  '$t( words:',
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
          const inner = only.indexOf('$t(', 1);
          if (inner === -1) {
            // Replaced means that the text changed.
            expect(use.known).toBe(resolve(only) !== only);
          } else {
            // Only the place inside can change; what stands before it is left.
            expect(use.known).toBe(false);
            expect(resolve(only).startsWith(only.slice(0, inner))).toBe(true);
          }
        }
      }),
    );
  });
});

/** The characters `indexOf` and `charAt` read of texts as long as `text` while `work` runs. */
function searched(text: string, work: () => void): number {
  const original = String.prototype.indexOf;
  const originalAt = String.prototype.charAt;
  let count = 0;
  String.prototype.indexOf = function (this: string, sign: string, from = 0) {
    const found = original.call(this, sign, from);
    if (this.length === text.length) {
      count += (found === -1 ? this.length : found + sign.length) - from;
    }
    return found;
  };
  String.prototype.charAt = function (this: string, index: number) {
    if (this.length === text.length) count += 1;
    return originalAt.call(this, index);
  };
  try {
    work();
  } finally {
    String.prototype.indexOf = original;
    String.prototype.charAt = originalAt;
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

// ---------- TIP1S16 ----------

describe('white space after the bracket, which i18next takes away', () => {
  it('finish space: it is listed as unknown and left as it is', () => {
    for (const space of [' ', '\n', '\u00a0', ' \t\r\n\u2003\ufeff ']) {
      const text = `A $t(${space}words:unit.one)!`;
      expect(wordsIn(text)).toEqual([{ at: 2, word: 'unit', form: 'one', known: false }]);
      unchanged(text);
      expect(wordsIn(`$t(${space}word:unit.one) $t(${space}`)).toEqual([]);
    }
    // No white space to a regular expression, so i18next would not take it away either.
    expect(wordsIn('$t(\u200bwords:unit.one)')).toEqual([]);
  });

  it('finish space: a good placeholder inside is still replaced', () => {
    const text = '$t( words:$t(words:unit.one).many)';
    expect(wordsIn(text)).toEqual([
      { at: 0, word: '$t(words:unit', form: 'one', known: false },
      { at: 10, word: 'unit', form: 'one', known: true },
    ]);
    expect(resolve(text)).toBe('$t( words:unit.many)');
    expect(resolve('$t( $t(words:unit.one)')).toBe('$t( unit');
  });

  it('finish space: white space elsewhere makes an unknown word or form, as before', () => {
    expect(wordsIn('$t(words: unit.one)')).toEqual([
      { at: 0, word: ' unit', form: 'one', known: false },
    ]);
    for (const text of ['$t(words: unit.one)', '$t(words:unit.one )', '$t(words:unit .one)']) {
      expect(wordsIn(text)[0]?.known, text).toBe(false);
      unchanged(text);
    }
    expect(wordsIn('$t (words:unit.one) $t(words :unit.one)')).toEqual([]);
  });
});

/** Both functions over `n` and `4n` pieces: read a fixed number of times, `most` per character. */
function provesLinear(make: (n: number) => string, most: number, uses: (n: number) => number) {
  const costs = [25_000, 100_000].map((n) => {
    const text = make(n);
    let out = '';
    let count = 0;
    const cost = searched(text, () => {
      out = resolve(text);
      count = wordsIn(text).length;
    });
    expect(count).toBe(uses(n));
    expect(out === text).toBe(true);
    // At least once by each function, so the reading is seen by the count.
    expect(cost).toBeGreaterThanOrEqual(2 * text.length);
    expect(cost).toBeLessThan(most * text.length);
    return cost;
  });
  expect(costs[1]).toBeLessThan(5 * (costs[0] as number));
}

describe('the time they take for a text made to be slow', () => {
  it('finish linear: many openings without a bracket, and with one at the very end', () => {
    for (const tail of ['', ')', 'unit.two)']) {
      provesLinear(
        (n) => '$t(words:'.repeat(n) + tail,
        8,
        (n) => n,
      );
    }
  });

  it('finish linear: white space is read once, in one long run and in many short ones', () => {
    provesLinear(
      (n) => `$t(${' '.repeat(n)}`,
      5,
      () => 0,
    );
    provesLinear(
      (n) => `$t(${' '.repeat(n)}words:unit.one)`,
      8,
      () => 1,
    );
    provesLinear(
      (n) => '$t( \n\u00a0 '.repeat(n),
      5,
      () => 0,
    );
    provesLinear(
      (n) => '$t(   words:'.repeat(n),
      8,
      (n) => n,
    );
    provesLinear(
      (n) => '$t('.repeat(n) + ' '.repeat(n),
      5,
      () => 0,
    );
  });

  it('finish linear: a long word or form is unknown without a lookup', () => {
    const asked: PropertyKey[] = [];
    const table = new Proxy({} as Words, {
      getOwnPropertyDescriptor: (_, key) => {
        asked.push(key);
        return undefined;
      },
    });
    for (const text of [
      `$t(words:${'a'.repeat(41)}.one)`,
      `$t(words:unit.${'a'.repeat(41)})`,
      `$t(words:${'a'.repeat(1_000_000)}.one)`,
    ]) {
      expect(resolveWords(text, table) === text).toBe(true);
      expect(wordsIn(text)[0]?.known).toBe(false);
    }
    expect(asked).toEqual([]);
    resolveWords(`$t(words:${'a'.repeat(40)}.one)`, table);
    expect(asked).toEqual(['a'.repeat(40)]);
  });
});

describe('one placeholder inside another', () => {
  it('finish nested: the inner one is replaced and the outer one left open', () => {
    expect(resolve('$t(words:$t(words:unit.one)')).toBe('$t(words:unit');
  });

  it('finish nested: the outer one is not looked at again', () => {
    expect(resolve('$t(words:$t(words:unit.one).many)')).toBe('$t(words:unit.many)');
  });

  it('finish nested: exactly the known uses of the text are replaced', async () => {
    const whole = fc.constantFrom(
      '$t(words:unit.one)',
      '$t(words:seller.theCap)',
      '$t( words:unit.one)',
      '$t(\nwords:',
    );
    const mixed = fc
      .array(fc.oneof(piece, whole), { maxLength: 30 })
      .map((pieces) => pieces.join(''));
    let replaced = 0;
    await fc.assert(
      fc.property(mixed, (text) => {
        let expected = '';
        let rest = 0;
        for (const { at, word, form } of wordsIn(text).filter((use) => use.known)) {
          const cut = `$t(words:${word}.${form})`;
          expect(text.slice(at, at + cut.length)).toBe(cut);
          expect(at).toBeGreaterThanOrEqual(rest);
          expected += text.slice(rest, at) + words[word]?.[form as 'one'];
          rest = at + cut.length;
          replaced += 1;
        }
        expect(resolve(text)).toBe(expected + text.slice(rest));
      }),
      { numRuns: 1000 },
    );
    // The random texts do hold known uses.
    expect(replaced).toBeGreaterThan(500);
  });
});
