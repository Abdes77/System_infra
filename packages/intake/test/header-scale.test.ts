// Amounts in thousands or millions (TIMPAS08D, Q40.64): a plan cannot say a scale, so an amount under
// `kEUR` or `Tkr` would be 1,000 times too small. Such a column of money is a question; the header,
// which `open` carries, says why. Every other header is read as `header-currency.test.ts` has it.
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import { describe, expect, it } from 'vitest';
import {
  applyPlan,
  detectColumns,
  loadDictionary,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type ProposeHints,
  planIssues,
  planSchema,
  proposePlan,
  type SourceTable,
  type TargetField,
  type TargetType,
  type Transform,
} from '../src/index.ts';

const dictionary = loadDictionary(['en', 'sv']);
type Cells = (string | null)[];

interface Given {
  /** The workspace's currency; null for none. */
  usual?: string | null;
  cells?: Cells;
  /** Other columns of the table, by header. */
  beside?: Record<string, Cells>;
  /** The type of the field the header means; null for no such field, so that a new one is made. */
  type?: TargetField['type'] | null;
}

/** What the rules make of a column with this header, and what the plan reads of it. */
function proposed(header: string, given: Given = {}) {
  const { usual = 'SEK', cells = ['100', '100', '250.50'], beside = {}, type = 'money' } = given;
  const columns = { [header]: cells, ...beside };
  const table: SourceTable = {
    name: 'things',
    columns: Object.keys(columns),
    rows: cells.map((_, r) => Object.values(columns).map((column) => column[r] ?? null)),
  };
  const rest = { required: false, writable: true, indexed: false };
  const target: TargetType = {
    key: 'thing',
    labels: ['Things'],
    fields: type === null ? [] : [{ ...rest, type, key: 'worth', labels: [header] }],
  };
  const hints: ProposeHints = {
    allowNewFields: type === null,
    ...(usual !== null && { defaultCurrency: usual }),
  };
  const { plan, open } = proposePlan({
    tables: [{ table, profiles: detectColumns(table) }],
    targets: [target],
    dictionary,
    hints,
    types: { things: 'thing' },
  });
  expect(planSchema.safeParse(plan).success).toBe(true);
  const errors = planIssues(plan, { tables: [table], targets: [target] });
  expect(errors.filter(({ level }) => level === 'error')).toEqual([]);

  const object = plan.objects[0] as PlanObject;
  const reads = ({ from }: PlanField) => 'column' in from && from.column === header;
  const field = object.fields.find(reads);
  const options = usual === null ? {} : { defaultCurrency: usual };
  const to = field && ('newField' in field.to ? field.to.newField.key : 'worth');
  const values = table.rows.map((row) => {
    const { values: read } = applyPlan(object, table.columns, row, options);
    return to === undefined ? undefined : read[to];
  });
  return { field, open, values };
}

/** The column is a question whatever the workspace's currency, and nothing of it is imported. */
function expectQuestion(header: string, given: Given = {}) {
  const usuals = 'usual' in given ? [given.usual] : ['SEK', 'EUR', 'USD', null];
  for (const usual of usuals) {
    const { field, open } = proposed(header, { ...given, usual });
    const question: OpenItem = { kind: 'column_unmatched', table: 'things', column: header };
    expect(field, `${header} in ${usual}`).toBeUndefined();
    expect(open, `${header} in ${usual}`).toContainEqual(question);
  }
}

/** The column is mapped, and its amounts are read as they stand, in this currency. */
function expectPlain(header: string, currency: string, usual = 'SEK') {
  const { open, values } = proposed(header, { usual });
  expect(open, header).toEqual([]);
  const minor = 10 ** currencyDigits(currency);
  const amounts = [100, 100, 250.5].map((value) => ({ amount: value * minor, currency }));
  expect(values, header).toEqual(amounts);
}

describe('header scale: what says a scale', () => {
  it('header scale: a code with a mark before it', () => {
    const headers = ['kEUR', 'KEUR', 'TEUR', 'tEUR', 'MEUR', 'mEUR', 'KSEK', 'MSEK', 'MMUSD'];
    for (const header of [...headers, 'mmUSD', 'teur', 'ksek', 'MNSEK']) expectQuestion(header);
  });

  it('header scale: the same as a part of a header', () => {
    for (const header of [
      ...['Price kEUR', 'price_keur', 'Revenue (TEUR)', 'Amount/kEUR', 'Sales, MSEK', 'KSEK 2024'],
      ...[
        'priceMEUR',
        'priceKEUR',
        'priceMEur',
        'Pris i kSEK',
        'Price\nkEUR',
        '  kEUR  ',
        'ＫＥＵＲ',
      ],
    ]) {
      expectQuestion(header);
    }
  });

  it('header scale: a mark before a sign', () => {
    for (const header of ['k€', 'M$', 'T€', 'MM$', 'Price (k€)', 'Price k $', 'k£', 'MUS$']) {
      expectQuestion(header);
    }
  });

  it('header scale: tkr, mkr and kkr in any case', () => {
    for (const header of ['tkr', 'Tkr', 'TKR', 'tKr', 'mkr', 'Mkr', 'MKR', 'kkr', 'Kkr', 'KKR']) {
      expectQuestion(header);
      expectQuestion(`Belopp (${header})`);
    }
    for (const header of ['belopp_tkr', 'beloppTkr', 'Omsättning Mkr.', 'BELOPP TKR', 'mnkr']) {
      expectQuestion(header);
    }
  });

  it('header scale: k, t and m directly beside a code or a sign', () => {
    for (const header of [
      ...['EUR k', 'SEK m', 'SEK M', 'k EUR', 'Belopp t SEK', 'Belopp t kr', 'EUR (k)', '(m) SEK'],
      ...['price_eur_k', 'Amount (SEK, m)', '€ m', '£m', '$k', 'US$ m', 'USD MM', 'SEK mn'],
    ]) {
      expectQuestion(header);
    }
  });

  it('header scale: a mark in small letters joined to the end of a code', () => {
    for (const header of ['EURm', 'SEKm', 'SEKk', 'USDmm', 'priceEURm', 'Revenue (USDm)']) {
      expectQuestion(header);
    }
  });

  it('header scale: the words for thousands and millions, English and Swedish', () => {
    for (const header of [
      ...['Price in thousands', 'EUR thousand', 'Amount, USD million', 'Sales in millions'],
      ...[
        'Tusen kronor',
        'Belopp i tusental',
        'SEK miljon',
        'Belopp i miljoner',
        'price_thousands',
      ],
      ...['Belopp mn', 'Revenue mln', 'Revenue EUR mio', 'MIO EUR', 'BELOPP MILJONER'],
    ]) {
      expectQuestion(header);
    }
  });

  it('header scale: three zeros', () => {
    for (const header of [
      ...['Sales 000s', "Sales '000", "£'000", 'SEK ’000', "Sales '000s", "in 000's", '£000'],
      ...['EUR 000', 'Sales (000 EUR)'],
      ...['Sales ($´000)', 'SEK ´000', 'Budget £′000'], // the accent and the prime, as people type them
    ]) {
      expectQuestion(header);
    }
  });

  it('header scale: a mark before the letters of a dollar', () => {
    const headers = ['kA$', 'MA$', 'k A$', 'kCA$', 'M C$', 'kUS$', 'k US $', 'MNZ$', 'kMX$'];
    for (const usual of ['AUD', 'CAD', 'NZD', 'MXN', 'USD']) {
      for (const header of headers) expectQuestion(header, { usual });
    }
    expectPlain('Price A$', 'AUD', 'AUD');
    expectPlain('Price MX$', 'MXN', 'MXN');
    expectPlain('Price CA $', 'CAD', 'CAD');
  });

  it('header scale: milj, the Swedish short form, beside a code, a sign or kr', () => {
    for (const header of [
      'Belopp milj kr',
      'Belopp (milj. kr)',
      'Milj SEK',
      'SEK milj.',
      'milj €',
    ]) {
      expectQuestion(header);
    }
    for (const header of ['Milj avgift', 'Milj.avgift SEK', 'Miljö SEK'])
      expectPlain(header, 'SEK');
  });

  it('header scale: a k after a slash and before a code, for no unit is called so', () => {
    for (const header of ['Revenue/k EUR', 'Belopp / k SEK']) expectQuestion(header);
  });
});

describe('header scale: what says none', () => {
  it('header scale: KES, MUR, MKD and TND are codes and hold no mark', () => {
    for (const code of ['KES', 'MKD', 'TND']) {
      expectPlain(`Price ${code}`, code, 'EUR');
      expectPlain(`price_${code.toLowerCase()}`, code, 'EUR');
      expectPlain(code, code, 'EUR');
    }
    // `mur` is Swedish for a wall: only capitals or brackets make it the rupee.
    expectPlain('Price MUR', 'MUR');
    expectPlain('price (mur)', 'MUR');
  });

  it('header scale: every code of the list keeps its reading, in each spelling', () => {
    // Codes that are words too (TIMPAS08B and C1): a question unless they stand apart.
    const words = new Set(
      'ALL BAM BOB COP CUP DOP GEL JOD MAD MOP MUR NIO OMR PEN RUB SOS SVC TOP TRY VED'.split(' '),
    );
    const read = (header: string) => {
      const transform = proposed(header).field?.transform;
      return transform?.kind === 'money' ? transform.currency : undefined;
    };
    for (const code of CURRENCY_CODES) {
      const small = code.toLowerCase();
      const named = { fixed: code };
      const asWord = words.has(code) ? undefined : named;
      expect(read(`Price ${code}`), code).toEqual(named);
      expect(read(`Price (${small})`), code).toEqual(named);
      expect(read(`PRICE (${code})`), code).toEqual(named);
      for (const header of [`Price ${small}`, `PRICE ${code}`, `price_${small}`, code, small]) {
        expect(read(header), header).toEqual(asWord);
      }
    }
  });

  it('header scale: every code of the list with a mark before it says one', () => {
    for (const code of CURRENCY_CODES) {
      for (const mark of ['k', 't', 'm', 'mm', 'K', 'T', 'M', 'MM']) {
        const header = `Price ${mark}${code}`;
        expect(proposed(header).field, header).toBeUndefined();
      }
    }
  });

  it('header scale: k, t and m elsewhere say nothing', () => {
    for (const header of [
      ...[
        'Price per m',
        'Total t',
        'Size M',
        'K',
        'M',
        'T-shirt price',
        'Price K',
        'Item',
        'Market',
      ],
      ...['Milk cost', 'kWh price', 'Kontant', 'EURprice', 'EUR2 price', 'Price SEKm2'],
    ]) {
      expectPlain(header, 'SEK');
    }
  });

  it('header scale: a unit after per or a slash is no scale', () => {
    for (const header of [
      ...['Pris/m SEK', 'Pris per m SEK', 'Pris SEK/m', 'Pris kr/t', 'Pris kr/m2', 'SEK per t'],
      ...['Cost per thousand', 'Pris per tusen SEK', 'Cost per million', "Price per '000"],
    ]) {
      expectPlain(header, 'SEK');
    }
    expectPlain('Price per m EUR', 'EUR');
    expectPlain('Price EUR/t', 'EUR');
  });

  it('header scale: zeros of a number, short forms and words of the language', () => {
    for (const header of [
      ...['Price per 1 000', 'Price 1,000 SEK', "Price 1'000 SEK", 'Pris/1 000 st'],
      ...['Avgifter m.m. SEK', 'Avgifter m m kr', 'Summa kr t.o.m. april', 'Summa kr t o m 2024'],
      ...['Försäljning mars', 'Mars', 'MARS', 'Tall price', 'MALL PRICE', 'Sales MN', 'Kron'],
    ]) {
      expectPlain(header, 'SEK');
    }
    expectQuestion('Price MARS'); // the only capitals: as good as millions of pesos
    expectQuestion('mars kEUR');
  });
});

describe('header scale: beside the rest of the table', () => {
  it('header scale: marked cells do not settle it', () => {
    expectQuestion('kEUR', { cells: ['€100', '€250'] });
    expectQuestion('Price kEUR', { cells: ['100 EUR', '250 EUR'] });
    expectQuestion('Tkr', { cells: ['100 kr', '250 kr'] });
    expectQuestion('Price in thousands', { cells: ['$100', '$250'] });
  });

  it('header scale: a currency column does not settle it', () => {
    const codes = ['EUR', 'EUR', 'EUR'];
    for (const header of ['kEUR', 'MEUR', 'Price in thousands', 'Belopp (tkr)']) {
      expectQuestion(header, { beside: { Currency: codes } });
    }
    // An ordinary column of amounts beside it keeps its currency.
    const { open, field } = proposed('Price', { beside: { Currency: codes, 'Cost kEUR': ['1'] } });
    expect(field?.transform).toMatchObject({ kind: 'money', currency: { column: 'Currency' } });
    expect(open).toEqual([{ kind: 'column_unmatched', table: 'things', column: 'Cost kEUR' }]);
  });

  it('header scale: without a workspace currency it is the same question', () => {
    for (const header of ['kEUR', 'Tkr', 'M$', 'Price in millions']) {
      expectQuestion(header, { usual: null });
      expectQuestion(header, { usual: null, cells: ['100 EUR', '250 EUR'] });
    }
  });

  it('header scale: no new field of money is made either', () => {
    expectQuestion('Price kEUR', { type: null, cells: ['€100', '€250'] });
    expectQuestion('Belopp (tkr)', { type: null, cells: ['100 kr', '250 kr'] });
  });
});

describe('header scale: marks in the cells', () => {
  const MARKED = [
    ...['100 tkr', '1,5 mkr', '12 kEUR', '3 MSEK', '100 Tkr', '5 TEUR', '7 MEUR', '2 kkr'],
    ...['kEUR 12', 'MSEK 3', 'tkr 100', '€5k', '$3M', '5 k€', '3 M$', '12 k EUR', '2 mn kr'],
    ...['3 SEKm', '5 EUR k', '2 miljoner kr', '2 MMUSD'],
  ];

  it('header scale: a column of such cells is a question', () => {
    for (const cell of MARKED) {
      expectQuestion('Price', { cells: [cell, cell] });
      expectQuestion('Price EUR', { cells: [cell, cell] });
      expectQuestion('Pris SEK', { cells: [cell, cell], beside: { Valuta: ['SEK', 'SEK'] } });
    }
  });

  it('header scale: a plan that is applied to such a cell gives no amount', () => {
    const currencies = [{ fixed: 'SEK' }, { fixed: 'EUR' }, { fixed: 'USD' }, { column: 'Valuta' }];
    const signs = [{ decimal: '.' as const }, { decimal: ',' as const, thousands: ' ' }];
    for (const currency of currencies) {
      for (const sign of signs) {
        const transform: Transform = { kind: 'money', ...sign, currency };
        const object: PlanObject = {
          source: 'things',
          target: { typeKey: 'thing' },
          match: { by: 'link' },
          fields: [
            {
              to: { fieldKey: 'worth' },
              from: { column: 'Price' },
              transform,
              onError: 'skip_value',
            },
          ],
        };
        for (const cell of MARKED) {
          const { values, issues } = applyPlan(object, ['Price', 'Valuta'], [cell, null], {
            defaultCurrency: 'SEK',
          });
          expect(values.worth, cell).toBeUndefined();
          expect(
            issues.map(({ code }) => code),
            cell,
          ).toEqual(['invalid_money']);
        }
      }
    }
  });

  it('header scale: one such cell among plain amounts is left out, never read as plain', () => {
    const plain = Array.from({ length: 40 }, (_, n) => `${n + 1}.50`);
    const { values } = proposed('Pris', { cells: [...plain, '12 kSEK'] });
    expect(values.slice(0, 40).every((value) => value !== undefined)).toBe(true);
    expect(values[40]).toBeUndefined();
  });
});

describe('header scale: a field that is no money', () => {
  it('header scale: a number field reads the column as before', () => {
    for (const header of ['kEUR', 'Tkr', 'Price in thousands']) {
      const { field, open, values } = proposed(header, { type: 'number' });
      expect(field?.transform).toEqual({ kind: 'number', decimal: '.' });
      expect(values).toEqual([100, 100, 250.5]);
      expect(open).toEqual([]);
    }
  });

  it('header scale: a new field of plain amounts is a number whose label says the scale', () => {
    const { field, open, values } = proposed('Revenue kEUR', { type: null });
    expect(field?.to).toMatchObject({ newField: { type: 'number', label: 'Revenue kEUR' } });
    expect(values).toEqual([100, 100, 250.5]);
    expect(open).toEqual([]);
  });

  it('header scale: a text field reads the column as before', () => {
    const { field, open, values } = proposed('kEUR', { type: 'text' });
    expect(field?.transform).toEqual({ kind: 'text' });
    expect(values).toEqual(['100', '100', '250.50']);
    expect(open).toEqual([]);
  });
});
