// Does a quotation prove a place? Every quotation of the cases, every row of the table and every
// sentence of "Quotes" in autobuild/steps/TADA-brief-rules.md.
import { describe, expect, it } from 'vitest';
import { type QuotedPlace, quoteHolds } from '../../../src/advertising/planner/quote.ts';
import phrases from '../../../src/advertising/planner/words/phrases.json' with { type: 'json' };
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
    ['200 characters', true, () => holds(`We serve Tampa ${'a'.repeat(185)}`, 'Tampa')],
    ['201 characters', false, () => holds(`We serve Tampa ${'a'.repeat(186)}`, 'Tampa')],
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
      () => holds('No service in Tampa.\nWe serve Tampa', 'Tampa', { quote: 'Tampa' }),
    ],
    [
      'a bare list below a sentence that excludes',
      false,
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
    ["Tampa's best", 'Tampa', false],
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

describe('"Tightened", point 6: the text says that the place is served', () => {
  type Row = [
    content: string,
    place: string | Partial<QuotedPlace>,
    want: boolean,
    more?: { quote?: string; title?: string },
  ];
  const lines = (...all: string[]) => all.join('\n');
  const region = (name: string) => ({ region: name });
  const code = { postalCode: '33602' };
  const NOT_SERVED = lines('Not served:', 'Miami', 'Served:', 'Tampa', 'Reno');

  it.each<Row>([
    ['We stopped serving Miami.', 'Miami', false],
    ['Miami is too far for us.', 'Miami', false],
    ['We serve everyone but Miami.', 'Miami', false],
    ['We plan to serve Miami.', 'Miami', false],
    ['Dejamos de atender Miami.', 'Miami', false],
    ['Tampoco atendemos Miami.', 'Miami', false],
    ['Our office in Miami closed in 2020.', 'Miami', false],
    ['We are 30 miles from Miami.', 'Miami', false],
    ['Our supplier is in Miami.', 'Miami', false],
    ['Nuestro proveedor sirve Miami.', 'Miami', false],
    ['The owner was born in Miami.', 'Miami', false],
    ['El dueño vive en Miami.', 'Miami', false],
    ['We buy from farms in Miami.', 'Miami', false],
    ['Mobile teams come to your home.', 'Mobile', false],
    ['Miami is where we serve.', 'Miami', false],
    ['University of Miami', 'Miami', false],
    ['Miami/Dade', 'Miami', false],
    ['We serve Miami.', 'Miami', true],
    ['Atendemos Miami.', 'Miami', true],
  ])('point 6, %j, %j: %s', (content, place, want) => {
    expect(holds(content, place)).toBe(want);
  });

  it.each<Row>([
    [lines('Areas we do not serve', 'Miami, Orlando'), 'Miami', false, { quote: 'Miami, Orlando' }],
    [lines('No atendemos', 'Miami, Orlando'), 'Miami', false, { quote: 'Miami, Orlando' }],
    [lines('Areas we do not serve:', 'North:', 'Miami'), 'Miami', false, { quote: 'Miami' }],
    [lines('No atendemos:', 'Norte:', 'Miami'), 'Miami', false, { quote: 'Miami' }],
    ['Areas we do not serve. Miami, Orlando.', 'Miami', false, { quote: 'Miami, Orlando' }],
    [NOT_SERVED, 'Reno', true, { quote: 'Reno' }],
    [NOT_SERVED, 'Miami', false, { quote: 'Miami' }],
    [
      lines('No atendemos:', 'Miami', 'Atendemos:', 'Tampa', 'Reno'),
      'Reno',
      true,
      { quote: 'Reno' },
    ],
    [
      lines('We do not work on Sundays.', 'We serve Tampa.'),
      'Tampa',
      true,
      { quote: 'We serve Tampa' },
    ],
    [
      lines('No abrimos los domingos.', 'Atendemos Tampa.'),
      'Tampa',
      true,
      { quote: 'Atendemos Tampa' },
    ],
    [lines('Not served', 'We serve Tampa.'), 'Tampa', false, { quote: 'We serve Tampa' }],
    [lines('Our areas', 'Tampa, Brandon'), 'Tampa', true, { quote: 'Tampa, Brandon' }],
    [lines('Not s\u200berved', 'Tampa'), 'Tampa', false, { quote: 'Tampa' }],
    ...['Our suppliers', 'Coming soon', 'Where we started', 'Nuestros proveedores'].flatMap(
      (title): Row[] => [
        ['Miami', 'Miami', false, { title }],
        [lines(title, 'Miami'), 'Miami', false, { quote: 'Miami' }],
      ],
    ),
    ['Miami', 'Miami', true, { title: 'Our areas' }],
    ['Miami', 'Miami', true, { title: 'Nuestras zonas' }],
  ])('point 6, what stands above: %j, %j: %s', (content, place, want, more) => {
    expect(holds(content, place, more)).toBe(want);
  });

  const TWO = 'We serve Portland, Oregon and Vancouver, Washington.';
  const DOS = 'Atendemos Portland, Oregon y Vancouver, Washington.';
  it.each<Row>([
    ...[TWO, DOS].flatMap((text): Row[] => [
      [text, { city: 'Portland', region: 'Washington' }, false],
      [text, { city: 'Vancouver', region: 'Oregon' }, false],
      [text, { city: 'Portland', region: 'Oregon' }, true],
      [text, { city: 'Vancouver', region: 'Washington' }, true],
      [text, region('Oregon'), false],
    ]),
    ['Raleigh, Durham and Cary, NC', { city: 'Raleigh', region: 'NC' }, false],
    ['Raleigh, Durham and Cary, NC', 'Raleigh', true],
    ['Raleigh, Durham and Cary, NC', { city: 'Cary', region: 'NC' }, true],
    ['We serve Tampa (FL).', { city: 'Tampa', region: 'FL' }, true],
    ['We serve Boise, Idaho.', region('Idaho'), false],
    ['We serve Boise, Idaho.', 'Boise', true],
    ['We serve Boise (Idaho).', region('Idaho'), false],
    ['Tampa, FL', region('FL'), false],
    ['We serve Florida and Georgia.', region('Georgia'), true],
    ['Atendemos Florida y Georgia.', region('Georgia'), true],
    ['We serve all of Florida.', region('Florida'), true],
    ['Atendemos todo Florida.', region('Florida'), true],
  ])('point 6, a city and its region: %j, %j: %s', (content, place, want) => {
    expect(holds(content, place)).toBe(want);
  });

  it.each<Row>([
    ['Family from Miami, we serve Tampa.', 'Miami', false],
    ['Family from Miami, we serve Tampa.', 'Tampa', true],
    ['Familia de Miami, atendemos Tampa.', 'Miami', false],
    ['Familia de Miami, atendemos Tampa.', 'Tampa', true],
    ['From Miami, Serving Tampa and Brandon', 'Miami', false],
    ['From Miami, Serving Tampa and Brandon', 'Brandon', true],
    ['De Miami, Servicio en Tampa y Brandon', 'Miami', false],
    ['De Miami, Servicio en Tampa y Brandon', 'Brandon', true],
    ['Boise 83702, We Serve Tampa 33602', { postalCode: '83702' }, false],
    ['Boise 83702, We Serve Tampa 33602', code, true],
    ['Tampa, Brandon, Riverview', 'Tampa', true],
    ['Tampa, Brandon y Riverview', 'Riverview', true],
    // Lost, and safely so.
    ['Tampa: We Serve All', 'Tampa', false],
  ])(
    'a sentence that says "serve" is no bare list (TADAS00): %j, %j: %s',
    (content, place, want) => {
      expect(holds(content, place)).toBe(want);
    },
  );

  it.each<Row>([
    ['We have 33602 customers.', code, false],
    ['We serve 33602 customers.', code, false],
    ['Atendemos 33602 clientes.', code, false],
    ['We serve 33602+ customers.', code, false],
    ['We serve 33602 – happy – customers.', code, false],
    ['Atendemos 33602 (muy) felices clientes.', code, false],
    ['We serve Tampa (33602), call us.', code, true],
    ['Atendemos Tampa 33602; llame hoy.', code, true],
    ['$33602 in Tampa', code, false],
    ['We serve you for $33602.', code, false],
    ['We serve 33602% more.', code, false],
    ['We serve 33602-1234.', code, false],
    ['We serve 33602.5 homes.', code, false],
    ['We serve 33602,5 homes.', code, false],
    ['We serve you under license 33602.', code, false],
    ['We serve you under permit No. 33602.', code, false],
    ['Tampa 33602', code, true],
    ['We serve the 33602 area.', code, true],
    ['Atendemos la zona 33602 y más.', code, true],
    ['We serve 33601, 33602 and 33603.', code, true],
    ['Tampa, FL 33602', { city: 'Tampa', region: 'FL', postalCode: '33602' }, true],
    ['Tampa 33601 and 33602, FL', { city: 'Tampa', postalCode: '33602' }, true],
    ['Tampa 33602, FL', { city: 'Tampa', region: 'FL', postalCode: '33602' }, true],
    ['Tampa 33602, FL', { city: 'Tampa', region: 'FL' }, true],
    ['Tampa 33602 and Boise, FL', { city: 'Tampa', region: 'FL' }, false],
    ['Tampa and Brandon 33602', { city: 'Tampa', postalCode: '33602' }, false],
    ['33602 Tampa', { city: 'Tampa', postalCode: '33602' }, false],
    ['We serve Florida 33602.', { region: 'Florida', postalCode: '33602' }, true],
    ['We serve Ohio 43001 and Florida 33602.', { region: 'Ohio', postalCode: '33602' }, false],
  ])('point 6, a postal code: %j, %j: %s', (content, place, want) => {
    expect(holds(content, place)).toBe(want);
  });

  it.each<Row>([
    ['San Juan del Río', 'San Juan', false],
    ['San Juan del Río', 'San Juan del Río', true],
    ['Ciudad de México', region('México'), false],
    ['Ciudad de México', 'Ciudad de México', true],
    ['We serve Newcastle upon Tyne.', 'Newcastle', false],
    ['We serve Newcastle upon Tyne.', 'Newcastle upon Tyne', true],
    ['Servimos Tampa de los Vane.', 'Tampa', false],
    ['Servimos Bahía de las Palmas.', 'Palmas', false],
    ['We serve Marion on the Lake.', 'Marion', false],
    ['We serve Marion on the weekend.', 'Marion', true],
    ['All of Miami', 'Miami', true],
    ['Todo Miami', 'Miami', true],
    ['Visit our store in Tampa.', 'Tampa', true],
    ['Our plumbers work in Tampa.', 'Tampa', true],
    ['Serving the greater Tampa area.', 'Tampa', true],
    ['Tampa and surrounding areas', 'Tampa', true],
    ['Servicio a domicilio en Tampa y Brandon.', 'Tampa', true],
    ['Trabajamos en todo Tampa.', 'Tampa', true],
    ['Tampa y alrededores', 'Tampa', true],
  ])('point 6, the whole name: %j, %j: %s', (content, place, want) => {
    expect(holds(content, place)).toBe(want);
  });

  it.each(phrases.others.words)('point 6, "%s" in the sentence or the title is not us', (word) => {
    expect(holds(`We serve Tampa with ${word}`, 'Tampa')).toBe(false);
    expect(holds('We serve Tampa', 'Tampa', { title: `Our ${word}` })).toBe(false);
  });

  it.each(places.serves.words)('point 6, "%s" before the name says that it is served', (word) => {
    expect(holds(`they ${word} hier Tampa`, 'Tampa')).toBe(true);
    expect(holds(`they hier Tampa ${word}`, 'Tampa')).toBe(false);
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

it.each([
  ...['a', 'Tampa', 'Tampa ', 'Tampa. ', 'Tampa:\n', '1 ', ' ', '.', 'not ', '™ '],
  ...['Tampa\n', '33602 ', 'Aa de la ', 'Aa Bb, ', '6" a ', 'candidate for ', 'vote for Aa '],
  ...['recommended by Aa ', 'owner Aa ', 'Tampa, FL 33602 ', 'FL 33602 ', 'Tampa but not Aa '],
  ...['We serve Tampa of ', 'IN ', '$33602 '],
])('4,000 characters of %j take no time', (piece) => {
  const content = piece.repeat(4000 / piece.length).slice(0, 3998);
  const wanted: Partial<QuotedPlace>[] = [
    { city: 'Tampa' },
    { postalCode: '33602' },
    { region: 'FL', postalCode: '33602' },
    { region: 'FL', city: 'Tampa', postalCode: '33602' },
    { region: 'IN' },
  ];
  for (const place of wanted) {
    const run = () => holds(`${content} X`, place, { quote: piece.trim() || 'X' });
    expect(fastest(run), JSON.stringify(place)).toBeLessThan(100);
  }
});
