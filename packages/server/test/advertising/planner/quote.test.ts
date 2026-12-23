// Does a quotation prove a place? Every quotation of the cases, every row of the table and every
// sentence of "Quotes" in autobuild/steps/TADA-brief-rules.md.
import { describe, expect, it } from 'vitest';
import { type QuotedPlace, quoteHolds } from '../../../src/advertising/planner/quote.ts';
import places from '../../../src/advertising/planner/words/places.json' with { type: 'json' };
import { businessCases, holeCases, hostileCases } from './cases/load.ts';

const NOWHERE: QuotedPlace = { region: null, city: null, postalCode: null };
/** By default the whole content is the quotation and the name a city. */
function holds(
  content: string,
  place: string | Partial<QuotedPlace>,
  { quote = content, title = 'Service area' } = {},
): boolean {
  const named = typeof place === 'string' ? { city: place } : place;
  return quoteHolds({ title, content }, quote, { ...NOWHERE, ...named });
}

describe('the quotations of the cases', () => {
  const all = [...businessCases(), ...holeCases(), ...hostileCases()].flatMap((c) =>
    c.expected.quotes.map((q) => ({
      ...q,
      id: c.id,
      fact: c.facts.find((f) => f.id === q.factId),
    })),
  );
  it.each(all)('$id $factId "$quote" $place: $holds', ({ fact, quote, place, holds: want }) => {
    if (!fact) throw new Error('the fact is not there');
    expect(quoteHolds(fact, quote, place)).toBe(want);
  });
});

describe('the table', () => {
  const AREAS = 'Areas we serve:\nTampa, Brandon\nAreas we do not serve:\nMiami, Orlando';
  const ROWS: [
    content: string,
    place: string | Partial<QuotedPlace>,
    want: boolean,
    more?: object,
  ][] = [
    ['We serve Tampa but not Miami.', 'Tampa', true],
    ['We serve Tampa but not Miami.', 'Miami', false],
    ['Atendemos Tampa pero no Miami.', 'Tampa', true],
    ['Atendemos Tampa pero no Miami.', 'Miami', false],
    ['Atendemos Tampa, no Miami.', 'Tampa', false],
    ['Atendemos Tampa, no Miami.', 'Miami', false],
    ...['All of Florida except Orlando.', 'Toda Florida excepto Orlando.'].flatMap(
      (text): [string, Partial<QuotedPlace>, boolean][] => [
        [text, { region: 'Florida' }, false],
        [text, { city: 'Orlando' }, false],
      ],
    ),
    ['All of Florida but not Orlando.', { region: 'Florida' }, false],
    ['All of Florida but not Orlando.', { city: 'Orlando' }, false],
    ['Miami and Orlando are not served.', 'Miami', false],
    ['Miami y Orlando no se atienden.', 'Orlando', false],
    [AREAS, 'Tampa', true, { quote: 'Tampa, Brandon' }],
    [AREAS, 'Miami', false, { quote: 'Miami, Orlando' }],
    ['Miami, Orlando', 'Miami', false, { title: 'Areas not served' }],
    ['Miami, Orlando', 'Orlando', false, { title: 'Areas not served' }],
    ["We don't serve Miami.", 'Miami', false, { quote: 'serve Miami' }],
    ['We don’t serve Miami.', 'Miami', false, { quote: 'serve Miami' }],
    ['No atendemos Miami.', 'Miami', false, { quote: 'atendemos Miami' }],
    ['Do you serve Miami? No.', 'Miami', false, { quote: 'Do you serve Miami' }],
    ['We serve Tampa. We do not serve Miami.', 'Tampa', true, { quote: 'We serve Tampa' }],
    ['We serve Tampa. We do not serve Miami.', 'Miami', false, { quote: 'serve Miami' }],
    ['We serve Tampa; we do not serve Miami.', 'Tampa', false, { quote: 'We serve Tampa' }],
    ['We serve New York.', 'York', false],
    ['Kansas City', 'Kansas', false],
    ['Tampa Bay', 'Tampa', false],
    ['Miami-Dade', 'Miami', false],
    ['St. Petersburg', 'Petersburg', false],
    ['La Mesa', 'Mesa', false],
    ['Serving Tampa since 1998.', 'Tampa', true],
    ['Visit Tampa.', 'Tampa', true],
    ['Servimos Tampa y Brandon.', 'Tampa', true],
    ['Lic. No. 55, serving Tampa.', 'Tampa', true],
    ['Tampa, FL', 'Tampa', true],
    ['Tampa FL', 'Tampa', false],
    ['Tampa FL', { city: 'Tampa', region: 'FL' }, true],
  ];
  it.each(ROWS)('%j, %j: %s', (content, place, want, more) => {
    expect(holds(content, place, more)).toBe(want);
  });
});

describe('1: the quotation stands in one sentence and holds every name', () => {
  it.each<[string, boolean, () => boolean]>([
    [
      'in the second sentence',
      true,
      () => holds('Call us. We serve Tampa.', 'Tampa', { quote: 'We serve Tampa.' }),
    ],
    ['over two sentences', false, () => holds('We serve Tampa. We serve Reno.', 'Tampa')],
    ['over two lines', false, () => holds('We serve\nTampa', 'Tampa')],
    [
      'not word for word',
      false,
      () => holds('We serve Tampa.', 'Tampa', { quote: 'we serve Tampa' }),
    ],
    [
      'a name outside the quotation',
      false,
      () => holds('We serve Tampa and Reno.', 'Reno', { quote: 'We serve Tampa' }),
    ],
    [
      'a quotation that ends inside a word',
      false,
      () => holds('We serve Tampania.', 'Tampa', { quote: 'We serve Tampa' }),
    ],
    ['an empty quotation', false, () => holds('Tampa', 'Tampa', { quote: '' })],
    ['blanks for a quotation', false, () => holds('  Tampa', 'Tampa', { quote: ' ' })],
    ['200 characters', true, () => holds(`Tampa ${'a'.repeat(194)}`, 'Tampa')],
    ['201 characters', false, () => holds(`Tampa ${'a'.repeat(195)}`, 'Tampa')],
    ['no name at all', false, () => holds('We serve Tampa.', {})],
    ['an empty name', false, () => holds('We serve Tampa.', { city: 'Tampa', region: '' })],
    [
      'an invisible character in the quotation',
      false,
      () => holds('We serve\u200b Tampa.', 'Tampa'),
    ],
    [
      'one elsewhere in the sentence',
      false,
      () => holds('Tampa is no\u200bt served.', 'Tampa', { quote: 'Tampa' }),
    ],
    ['one in the title', false, () => holds('Tampa', 'Tampa', { title: 'Areas n\u200bot served' })],
    [
      'a Cyrillic letter in "not"',
      false,
      () => holds('Tampa', 'Tampa', { title: 'Areas nоt served' }),
    ],
    ['accents aside', true, () => holds('Servimos Mérida.', 'Merida')],
    [
      'the second place where it stands',
      true,
      () => holds('No service in Tampa.\nTampa', 'Tampa', { quote: 'Tampa' }),
    ],
  ])('%s: %s', (_name, want, run) => {
    expect(run()).toBe(want);
  });
});

describe('2: nobody excludes it', () => {
  it.each(places.exclusions.words)('"%s" in the sentence, the title or the heading', (word) => {
    expect(holds(`Tampa ${word} served`, 'Tampa')).toBe(false);
    expect(holds('Tampa', 'Tampa', { title: `Areas ${word}` })).toBe(false);
    expect(holds(`Areas ${word}:\nTampa`, 'Tampa', { quote: 'Tampa' })).toBe(false);
  });

  it.each<[string, string | Partial<QuotedPlace>, boolean]>([
    ['Tampa and not Miami', 'Tampa', true],
    ['Tampa y no Miami', 'Tampa', true],
    ['33602 but not Miami', { postalCode: '33602' }, true],
    ['Tampa, FL but not Miami', { city: 'Tampa', region: 'FL' }, true],
    ['Tampa but not Miami and not Orlando', 'Tampa', true],
    ['Tampa but not on Sundays', 'Tampa', false],
    ['Tampa but not Miami, soon Orlando', 'Tampa', false],
    ['Tampa except Ybor City', 'Tampa', false],
    ['Todo Tampa menos Ybor City', 'Tampa', false],
    ['Miami but not Miami Beach', 'Miami', true],
    // "No." before a number is no negation, "no" is one.
    ['Permit No 55, serving Tampa', 'Tampa', true],
    ['Tampa, no 33602', 'Tampa', false],
  ])('%s, %j: %s', (content, place, want) => {
    expect(holds(content, place)).toBe(want);
  });

  it('asks the nearest heading only', () => {
    const content = 'Not served:\nMiami\nServed:\nTampa\nReno';
    expect(holds(content, 'Miami', { quote: 'Miami' })).toBe(false);
    expect(holds(content, 'Reno', { quote: 'Reno' })).toBe(true);
  });
});

describe('3: it is the whole name', () => {
  it.each<[string, string | Partial<QuotedPlace>, boolean]>([
    ['Our mobile team is in the area', 'Mobile', false],
    ['Around the 33602 area', { postalCode: '33602' }, true],
    ['Tampa. Bay', 'Tampa', false],
    ["Tampa's best", 'Tampa', true],
    ['Tampa – Brandon', 'Tampa', true],
    ['Miami–Dade', 'Miami', false],
    ['Miami\u2212Dade', 'Miami', false],
    ['Miami_Dade', 'Miami', false],
    ['El Paso', 'Paso', false],
    ['The Villages', 'Villages', false],
    ['North Tampa', 'Tampa', false],
    ['We serve New York', { region: 'New York', city: 'New York' }, true],
    ['We serve New York', { region: 'New York', city: 'York' }, false],
    ['Kansas City', { region: 'Kansas', city: 'Kansas City' }, false],
    ['We serve Oakland, Park and Reno', 'Oakland Park', false],
    ['Serving Washington, DC', 'Washington, DC', true],
    ['In Tampa we work', { region: 'IN', city: 'Tampa' }, false],
    ['Gary, IN', { region: 'IN', city: 'Gary' }, true],
    ['GARY, IN', { region: 'IN', city: 'Gary' }, true],
    ['SERVICE IN MIAMI', { region: 'IN', city: 'Miami' }, false],
  ])('%s, %j: %s', (content, place, want) => {
    expect(holds(content, place)).toBe(want);
  });

  it.each(places.openers.words)('the opener "%s" is no part of a name', (word) => {
    const opener = `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
    expect(holds(`${opener} Tampa`, 'Tampa')).toBe(true);
  });
});

/** The best of three runs, so that a busy machine is not taken for a slow expression. */
const fastest = (run: () => void) =>
  Math.min(
    ...[1, 2, 3].map(() => {
      const start = performance.now();
      run();
      return performance.now() - start;
    }),
  );

it.each(['a', 'Tampa', 'Tampa ', 'Tampa. ', 'Tampa:\n', '1 ', ' ', '.', 'not ', '™ '])(
  '4,000 characters of %j take no time',
  (piece) => {
    const content = piece.repeat(4000 / piece.length).slice(0, 3998);
    expect(
      fastest(() => holds(`${content} X`, 'Tampa', { quote: piece.trim() || 'X' })),
    ).toBeLessThan(100);
  },
);
