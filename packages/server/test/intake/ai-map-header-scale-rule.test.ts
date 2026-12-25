// One rule for a scale in a header, as the AI mapping of the server sees it (TIMPAS08E, Q40.64): no
// answer of the model can say a scale, so the merge refuses a money field under such a header. The
// server and `@erp/intake` each have a reader of it; one list and generated headers go through both.
import {
  detectColumns,
  loadDictionary,
  type ProposeHints,
  proposePlan,
  type SourceTable,
  type TargetType,
} from '@erp/intake';
import { CURRENCY_CODES } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { type MapAnswer, mergeProposal } from '../../src/intake/ai-map-answer.ts';
import { headerCurrency, readHeader } from '../../src/intake/ai-map-request.ts';

const dictionary = loadDictionary(['en', 'sv']);
/** Every form the rule names, by its three parts. */
const SCALED = [
  ...['billion', 'Sales bn', 'Belopp mrd', 'mdr', 'md', 'mia', 'milliards', 'Belopp i miljarder'],
  ...['mdkr', 'mdkr.', 'tusentals kr', 'miljontals', 'in thousands', 'i tusental'],
  ...['TEUR', 'KUSD', 'BUSD', 'USDM', 'EURK', 'EURm', 'SEKbn', '$m', '€bn', 'TEUR2024'],
  ...['USDM_2024', 'pricekEUR', 'BeloppkSEK', 'USD (in M)', 'EUR in k', 'SEK (i M)', 'belopptkr'],
  ...['1000s', '1000 SEK', 'i 1000 kr', '1000-tal kr', 'x1000', '×1000', "'000", '(000)', '€000'],
  ...['€bn24', 'USD bil', '$Ks', 'beloppmiljoner', 'opexmEUR', '10E3 USD', '$1M'],
  ...['000s', 'SEK 000', '1 000 SEK', '1,000 SEK', '1.000 SEK', "1'000 SEK", 'USD 1,000,000,000'],
];
const PLAIN = [
  ...['Budget EUR 2024', 'Pris SEK', 'EUR 2000', 'Q1 SEK', 'Konto 3000 SEK', '10 000 SEK'],
  ...['Pris per 1000 st SEK', 'SEK/m', 'SEK/1000 st', 'Pris/1 000 st', 'SEKm2', 'Price KMF'],
  ...['amountEUR', 'totaltSEK', 'bankSEK', 'EURMoms', 'Allt SEK', 'Sekt', 'Vest price', 'Bern'],
  ...['Pris bil SEK', 'bilkr', 'Miljonvinst SEK', 'Item 1M USD', 'capexEUR'],
  ...['Price 1000', 'A1000 SEK', 'Sales MN', 'Bonus $', 'f.o.b. SEK', '', 'Price'],
];

function proposed(header: string, type: 'money' | 'number', hints: ProposeHints) {
  const rows = ['100', '100', '250.50'].map((cell) => [cell]);
  const table: SourceTable = { name: 'things', columns: [header], rows };
  const field = { required: false, writable: true, indexed: false, type, key: 'worth' };
  return { tables: [{ table, profiles: detectColumns(table) }], field, hints };
}

/** What the merge makes of an answer that maps the column to a field of this type. */
function merged(header: string, type: 'money' | 'number', currency: string | null, usual?: string) {
  const hints = usual === undefined ? {} : { defaultCurrency: usual };
  const { tables, field } = proposed(header, type, hints);
  const target: TargetType = {
    key: 'thing',
    labels: ['Things'],
    fields: [{ ...field, labels: ['Zorg'] }],
  };
  const types = { things: 'thing' };
  const { plan, open } = proposePlan({ tables, targets: [target], dictionary, hints, types });
  const none = { join: null, newFieldType: null, format: null, part: null, separator: null };
  const signs = { decimal: '.' as const, thousands: null, reference: null, values: [] };
  const item: MapAnswer['tables'][number]['fields'][number] = {
    ...{ ...none, ...signs, currency, currencyColumn: null },
    ...{ columns: [header], to: 'field', fieldKey: 'worth', transform: type },
  };
  const asked = [{ source: 'things', typeOpen: false, columns: [header], values: new Map() }];
  const answer = { tables: [{ source: 'things', typeKey: null, newType: null, fields: [item] }] };
  const options = { asked, dictionary, hints };
  return mergeProposal(plan, open, { ...answer, unsure: [] }, [target], tables, options);
}

describe('header scale rule: an answer of the model', () => {
  it.each([
    ['names no currency', [null]],
    ['names one', ['EUR', 'SEK', 'USD']],
  ])('header scale rule: a money field is refused when the answer %s', (_, currencies) => {
    for (const header of SCALED) {
      for (const currency of currencies) {
        for (const usual of ['SEK', undefined]) {
          const { plan, open, dropped } = merged(header, 'money', currency, usual);
          expect(
            dropped.map(({ code }) => code),
            header,
          ).toEqual(['bad_currency']);
          expect(plan.objects[0]?.fields, header).toEqual([]);
          const question = { kind: 'column_unmatched', table: 'things', column: header };
          expect(open, header).toContainEqual(question);
        }
      }
    }
  });

  it('header scale rule: a number field is taken', () => {
    for (const header of SCALED) {
      const { plan, dropped } = merged(header, 'number', null, 'SEK');
      expect(dropped, header).toEqual([]);
      expect(plan.objects[0]?.fields[0], header).toMatchObject({
        to: { fieldKey: 'worth' },
        transform: { kind: 'number', decimal: '.' },
      });
    }
  });

  it('header scale rule: a money field under an ordinary header is taken as before', () => {
    for (const [header, currency] of [
      ['Budget EUR 2024', 'EUR'],
      ['Pris per 1000 st SEK', 'SEK'],
      ['Price KMF', 'KMF'],
      ['Konto 3000 SEK', 'SEK'],
    ] as const) {
      const { plan, dropped } = merged(header, 'money', currency, 'SEK');
      expect(dropped, header).toEqual([]);
      const transform = { kind: 'money', currency: { fixed: currency } };
      expect(plan.objects[0]?.fields[0]?.transform, header).toMatchObject(transform);
    }
  });
});

describe('header scale rule: both readers', () => {
  /** What the package reads, off a plan: null for a question. */
  function packageReads(header: string, usual: string): string | null {
    const { tables, field, hints } = proposed(header, 'money', { defaultCurrency: usual });
    const targets = [
      { key: 'thing', labels: ['Things'], fields: [{ ...field, labels: [header] }] },
    ];
    const types = { things: 'thing' };
    const { plan } = proposePlan({ tables, targets, dictionary, hints, types });
    const transform = plan.objects[0]?.fields[0]?.transform;
    if (transform?.kind !== 'money' || !('fixed' in transform.currency)) return null;
    return transform.currency.fixed;
  }
  const differences = (headers: readonly string[], usuals = ['SEK', 'EUR', 'USD']) =>
    headers.flatMap((header) =>
      usuals.flatMap((usual) => {
        const named = headerCurrency(header, usual);
        const both = [packageReads(header, usual), named === undefined ? usual : named];
        return both[0] === both[1] ? [] : [{ header, usual, both }];
      }),
    );

  it('header scale rule: they read one list of headers alike', () => {
    expect(SCALED.filter((header) => !readHeader(header).hasScale)).toEqual([]);
    expect(PLAIN.filter((header) => readHeader(header).hasScale)).toEqual([]);
    // A blank header is no name for the package, which reads no field by it.
    expect(differences([...SCALED, ...PLAIN].filter(Boolean))).toEqual([]);
  });

  it('header scale rule: they read every code with a letter on either side alike', () => {
    const headers = CURRENCY_CODES.flatMap((code) =>
      ['k', 't', 'T', 'm', 'mn', 'B', 'bn'].flatMap((mark) => {
        const small = code.toLowerCase();
        return [`Price ${mark}${code}`, `Price ${code}${mark}`, `price ${small}${mark}`];
      }),
    );
    expect(differences(headers, ['SEK'])).toEqual([]);
    const plain = headers.filter((header) => !readHeader(header).hasScale);
    // What is left is a word or a short form of English or Swedish.
    expect(plain.every((header) => header === header.toLowerCase())).toBe(true);
    expect(plain).toEqual(expect.arrayContaining(['price allt', 'price sekt']));
    expect(plain.length).toBeLessThan(20);
  });

  it('header scale rule: they read generated headers alike', () => {
    const PARTS = [
      ...[
        'Price',
        'belopp',
        'EUR',
        'sek',
        'kr',
        '$',
        'US$',
        'k',
        'T',
        'm',
        'bn',
        'Mdkr',
        'miljarder',
      ],
      ...['000', "'000", '1 000', '1000', '1,000,000', '2000', '2024', '10 000', 'in', 'i', 'per'],
      ...['/', '(', ')', 's', '-tal', 'x', 'm2', 'st', 'MN', 'allt', 'SEKT', '×', '_', '.'],
    ];
    let state = 40_64;
    const next = (below: number) => {
      state = (state * 48_271) % 2_147_483_647;
      return state % below;
    };
    const headers = Array.from({ length: 4_000 }, () =>
      Array.from({ length: 2 + next(4) }, () => PARTS[next(PARTS.length)])
        .join(['', ' ', ' ', '_'][next(4)])
        .trim(),
    ).filter((header) => /[\p{L}\p{N}]/u.test(header)); // signs alone are no name for the package
    expect(differences(headers, ['SEK'])).toEqual([]);
    const scaled = headers.filter((header) => readHeader(header).hasScale).length;
    // Both answers are common among them, so that agreeing means something.
    expect(scaled).toBeGreaterThan(1_000);
    expect(headers.length - scaled).toBeGreaterThan(400);
  });
});
