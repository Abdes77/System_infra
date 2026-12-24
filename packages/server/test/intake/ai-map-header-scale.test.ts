// Amounts in thousands or millions, as the AI mapping of the server sees them (TIMPAS08D, Q40.64). No
// answer of the model can say a scale, so the merge refuses a money field under such a header. The
// server and `@erp/intake` each have a reader of it; here one list of headers goes through both.
import {
  detectColumns,
  loadDictionary,
  type PlanField,
  type ProposeHints,
  proposePlan,
  type SourceTable,
  type TargetField,
  type TargetType,
} from '@erp/intake';
import { CURRENCY_CODES } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { type MapAnswer, mergeProposal } from '../../src/intake/ai-map-answer.ts';
import { askableColumns, headerCurrency, readHeader } from '../../src/intake/ai-map-request.ts';

const dictionary = loadDictionary(['en', 'sv']);
const SCALED = ['kEUR', 'MEUR', 'Tkr', 'Price (k€)', 'EUR k', 'SEKm', 'Belopp i miljoner', "£'000"];
const PLAIN = ['100', '100', '250.50'];

interface Given {
  cells?: string[];
  type?: TargetField['type'] | null;
  codes?: string[];
  hints?: ProposeHints;
}

/** A table with one column under this header, and the rules' proposal for it. */
function proposed(header: string, given: Given = {}) {
  const { cells = PLAIN, type = 'money', codes, hints = { defaultCurrency: 'SEK' } } = given;
  const table: SourceTable = {
    name: 'things',
    columns: [header, ...(codes ? ['Currency'] : [])],
    rows: cells.map((cell, r) => [cell, ...(codes ? [codes[r] ?? null] : [])]),
  };
  const rest = { required: false, writable: true, indexed: false };
  const target: TargetType = {
    key: 'thing',
    labels: ['Things'],
    fields: type === null ? [] : [{ ...rest, type, key: 'worth', labels: ['Zorg'] }],
  };
  const tables = [{ table, profiles: detectColumns(table) }];
  const types = { things: 'thing' };
  const rules = proposePlan({ tables, targets: [target], dictionary, hints, types });
  return { tables, target, hints, ...rules };
}

type FieldItem = MapAnswer['tables'][number]['fields'][number];

/** What the merge makes of an answer that maps the column. */
function merged(header: string, over: Partial<FieldItem> = {}, given: Given = {}) {
  const { tables, target, hints, plan, open } = proposed(header, given);
  const none = { join: null, newFieldType: null, format: null, part: null, separator: null };
  const signs = { decimal: '.' as const, thousands: null, reference: null, values: [] };
  const item: FieldItem = {
    ...{ ...none, ...signs, currency: null, currencyColumn: null },
    ...{ columns: [header], to: 'field', fieldKey: 'worth', transform: 'money', ...over },
  };
  const asked = [{ source: 'things', typeOpen: false, columns: [header], values: new Map() }];
  const answer = { tables: [{ source: 'things', typeKey: null, newType: null, fields: [item] }] };
  const options = { asked, dictionary, hints };
  return mergeProposal(plan, open, { ...answer, unsure: [] }, [target], tables, options);
}

/** The merge refused the item, and the column is still a question. */
function expectRefused(header: string, over: Partial<FieldItem> = {}, given: Given = {}) {
  const { plan, open, dropped } = merged(header, over, given);
  expect(
    dropped.map(({ code }) => code),
    header,
  ).toEqual(['bad_currency']);
  expect(plan.objects[0]?.fields, header).toEqual([]);
  expect(open, header).toContainEqual({
    kind: 'column_unmatched',
    table: 'things',
    column: header,
  });
}

describe('header scale: an answer of the model', () => {
  it('header scale: a money field is refused when the answer names no currency', () => {
    for (const header of SCALED) {
      expectRefused(header);
      expectRefused(header, {}, { hints: {} });
    }
  });

  it('header scale: a money field is refused when the answer names one', () => {
    for (const header of SCALED) {
      for (const currency of ['EUR', 'SEK', 'GBP']) expectRefused(header, { currency });
    }
  });

  it('header scale: a money field is refused under a dollar with letters and a mark', () => {
    for (const [header, currency] of [
      ['kA$', 'AUD'],
      ['k US $', 'USD'],
      ['Revenue ($´000)', 'USD'],
      ['Belopp (milj. kr)', 'SEK'],
    ] as const) {
      expectRefused(header, { currency }, { hints: { defaultCurrency: currency } });
    }
  });

  it('header scale: a money field is refused beside a currency column', () => {
    const codes = ['EUR', 'EUR', 'EUR'];
    for (const header of SCALED) {
      expectRefused(header, {}, { codes });
      expectRefused(header, { currencyColumn: 'Currency' }, { codes });
    }
  });

  it('header scale: a money field is refused whatever the cells hold', () => {
    expectRefused('kEUR', { currency: 'EUR' }, { cells: ['€100', '€250'] });
    expectRefused('kEUR', { currency: 'EUR' }, { cells: ['12 kEUR', '13 kEUR'] });
    expectRefused('Tkr', { currency: 'SEK', decimal: null }, { cells: ['1.234', '2.345'] });
  });

  it('header scale: a new money field is refused too', () => {
    const over = { to: 'newField', fieldKey: null, newFieldType: 'money' } as const;
    const hints = { defaultCurrency: 'SEK', allowNewFields: true };
    const given = { type: null, cells: ['€100', '€250'], hints };
    expectRefused('Price kEUR', over, given);
    expectRefused('Price kEUR', { ...over, currency: 'EUR' }, given);
  });

  it('header scale: a number field is taken', () => {
    for (const header of SCALED) {
      const { plan, dropped } = merged(header, { transform: 'number' }, { type: 'number' });
      expect(dropped, header).toEqual([]);
      expect(plan.objects[0]?.fields[0], header).toMatchObject({
        to: { fieldKey: 'worth' },
        transform: { kind: 'number', decimal: '.' },
      });
    }
  });

  it('header scale: a money field under an ordinary header is taken as before', () => {
    for (const [header, currency] of [
      ['Price per m EUR', 'EUR'],
      ['Pris SEK/t', 'SEK'],
      ['Price KES', 'KES'],
    ] as const) {
      const { plan, dropped } = merged(header, { currency });
      expect(dropped, header).toEqual([]);
      expect(plan.objects[0]?.fields[0]?.transform, header).toMatchObject({
        kind: 'money',
        currency: { fixed: currency },
      });
    }
  });
});

describe('header scale: whose choice it was', () => {
  it('header scale: a new money field under such a header is never the rules own', () => {
    const cells = ['€100', '€250'];
    const hints = { defaultCurrency: 'SEK', allowNewFields: true };
    const codes = ['EUR', 'EUR'];
    /** Whether the field counts as the rules' when it stands under the header. */
    const isTheirs = (header: string, currency: { fixed: string } | { column: string }) => {
      const { tables, plan } = proposed(header, { type: null, cells, codes, hints });
      const field: PlanField = {
        to: { newField: { key: 'price', type: 'money', label: header } },
        from: { column: header },
        transform: { kind: 'money', decimal: '.', currency },
        onError: 'skip_value',
      };
      const objects = plan.objects.map((object) => ({ ...object, fields: [field] }));
      return [hints, {}].map((known) => {
        const input = { tables, plan: { ...plan, objects }, open: [], hints: known };
        return askableColumns(input).get('things')?.includes(header) === true;
      });
    };
    for (const currency of [{ fixed: 'EUR' }, { column: 'Currency' }]) {
      expect(isTheirs('Price kEUR', currency)).toEqual([false, false]);
      expect(isTheirs('Price EUR', currency)).toEqual([true, true]);
    }
  });
});

describe('header scale: both readers', () => {
  const HEADERS = [
    ...SCALED,
    ...['KEUR', 'TEUR', 'teur', 'KSEK', 'MSEK', 'MMUSD', 'mmUSD', 'priceMEUR', 'priceMEur', 'k€'],
    ...['M$', 'T€', 'MUS$', 'tkr', 'TKR', 'tKr', 'mkr', 'kkr', 'mnkr', 'belopp_tkr', 'Amount/kEUR'],
    ...['SEK m', 'k EUR', 'EUR (k)', 'price_eur_k', '£m', 'USD MM', 'priceEURm', 'USDmm', '£000'],
    ...['Price in thousands', 'SEK million', 'Tusen kronor', 'i tusental', 'miljon', 'Belopp mn'],
    ...['SEK MN', 'mln', 'mio', '000s', "000's", "SEK '000", 'Price MARS', 'ＫＥＵＲ'],
    ...['Price', 'Price EUR', 'Price per m', 'Price per m EUR', 'Total t', 'Pris/m SEK', 'kr/t'],
    ...['Price EUR/t', 'Cost per thousand', 'Price 1 000 SEK', "1'000 EUR", 'm.m. SEK', 'Mars'],
    ...['Summa kr t.o.m. april', 'Summa kr t o m', 'MARS', 'Tall price', 'Sales MN', 'EURprice'],
    ...['Price SEKm2', 'EUR2 price', 'Price US$', 'Price ($)', 'Price all', 'Pris kr', 'K'],
    ...['kA$', 'k US $', 'MCA$', 'Price A$', '$´000', 'Budget £′000', 'Belopp milj. kr'],
    ...['Milj avgift', 'Milj.avgift SEK', 'Revenue/k EUR', 'EUR/k', 'Cost/thousand'],
  ];

  /** Whether the package leaves a money field under this header open. */
  function isOpen(header: string, usual: string): boolean {
    const rest = { required: false, writable: true, indexed: false, type: 'money' as const };
    const table = { name: 'things', columns: [header], rows: PLAIN.map((cell) => [cell]) };
    const field = { ...rest, key: 'worth', labels: [header] };
    const { plan } = proposePlan({
      tables: [{ table, profiles: detectColumns(table) }],
      targets: [{ key: 'thing', labels: ['Things'], fields: [field] }],
      dictionary,
      hints: { defaultCurrency: usual },
      types: { things: 'thing' },
    });
    return plan.objects[0]?.fields.length === 0;
  }
  const differences = (headers: readonly string[]) =>
    headers.flatMap((header) =>
      ['SEK', 'EUR', 'USD']
        .filter((usual) => isOpen(header, usual) !== (headerCurrency(header, usual) === null))
        .map((usual) => ({ header, usual })),
    );

  it('header scale: the server and the package read one list of headers alike', () => {
    expect(differences(HEADERS)).toEqual([]);
    for (const header of SCALED) expect(readHeader(header).hasScale, header).toBe(true);
    for (const header of ['', 'Price EUR', 'Price per m', 'Mars', 'Price ($)', 'Price all']) {
      expect(readHeader(header).hasScale, header).toBe(false);
    }
  });

  it('header scale: no code of the list says a scale, and each does with a mark', () => {
    const plain = CURRENCY_CODES.flatMap((code) => {
      const small = code.toLowerCase();
      return [code, small, `Price ${code}`, `PRICE ${code}`, `price_${small}`, `Price (${small})`];
    });
    expect(plain.filter((header) => readHeader(header).hasScale)).toEqual([]);
    const marked = CURRENCY_CODES.flatMap((code) =>
      ['k', 't', 'm', 'mm'].flatMap((mark) => [
        `Price ${mark}${code}`,
        `Price ${mark.toUpperCase()}${code}`,
        `price ${mark}${code.toLowerCase()}`,
      ]),
    );
    // What is left is a word of English or Swedish.
    expect(marked.filter((header) => !readHeader(header).hasScale)).toEqual(
      expect.arrayContaining(['price mars', 'price tall', 'price kron']),
    );
    expect(marked.filter((header) => !readHeader(header).hasScale)).toHaveLength(11);
    expect(differences(marked.filter((header) => header.startsWith('price')))).toEqual([]);
  });
});
