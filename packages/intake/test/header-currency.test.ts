// The currency a header names (TIMPAS08B, Q40.64; it adds to O3 of propose.test.ts): an amount under
// `Price EUR` is never read as the workspace's SEK without a word. Where the column is mapped the
// plan is applied too, for only the value says which currency an amount got; where it is not, no
// field of the plan reads the column.
import { describe, expect, it } from 'vitest';
import {
  applyPlan,
  detectColumns,
  loadDictionary,
  type OpenItem,
  type PlanField,
  type ProposeHints,
  planIssues,
  planSchema,
  proposePlan,
  type SourceTable,
  type TargetType,
} from '../src/index.ts';

const dictionary = loadDictionary(['en', 'sv']);
type Cells = (string | null)[];

interface Given {
  /** The workspace's currency; null for none. */
  usual?: string | null;
  cells?: Cells;
  /** Other columns of the table, by header. */
  beside?: Record<string, Cells>;
  allowNewFields?: boolean;
  /** Leaves the money field out of the target, so that the column can only become a new one. */
  isNew?: boolean;
}

const PLAIN: Cells = ['100', '100', '250.50'];

/** What the rules make of a column of amounts with this header, and what the plan reads of it. */
function amounts(header: string, given: Given = {}) {
  const { usual = 'SEK', cells = PLAIN, beside = {}, allowNewFields = false, isNew } = given;
  const columns = { [header]: cells, ...beside };
  const table: SourceTable = {
    name: 'things',
    columns: Object.keys(columns),
    rows: cells.map((_, r) => Object.values(columns).map((column) => column[r] ?? null)),
  };
  const field = { type: 'money' as const, required: false, writable: true, indexed: false };
  const target: TargetType = {
    key: 'thing',
    labels: ['Things'],
    fields: isNew ? [] : [{ ...field, key: 'worth', labels: [header] }],
  };
  const hints: ProposeHints = { allowNewFields, ...(usual !== null && { defaultCurrency: usual }) };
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

  const [object] = plan.objects;
  if (object === undefined) throw new Error('no object');
  const reads = ({ from }: PlanField) => 'column' in from && from.column === header;
  const found = object.fields.find(reads);
  const options = usual === null ? {} : { defaultCurrency: usual };
  const rows = table.rows.map((row) => applyPlan(object, table.columns, row, options));
  const to = found && ('newField' in found.to ? found.to.newField.key : 'worth');
  return {
    currency: found?.transform.kind === 'money' ? found.transform.currency : undefined,
    field: found,
    open,
    values: rows.map(({ values }) => (to === undefined ? undefined : values[to])),
    issues: rows.flatMap(({ issues }) => issues.map(({ code }) => code)),
  };
}

const money = (currency: string, ...minor: number[]) =>
  minor.map((amount) => ({ amount, currency }));
const PLAIN_MINOR = [10_000, 10_000, 25_050];

/** The column is mapped, and its three plain amounts are in this currency. */
function expectFixed(header: string, code: string, given: Given = {}) {
  const result = amounts(header, given);
  expect(result.currency, header).toEqual({ fixed: code });
  expect(result.values, header).toEqual(money(code, ...PLAIN_MINOR));
  expect(result.issues, header).toEqual([]);
  expect(result.open, header).toEqual([]);
}

/** The column is a question, and nothing of it is imported. */
function expectOpen(header: string, given: Given = {}) {
  const { field, open, values } = amounts(header, given);
  const question: OpenItem = { kind: 'column_unmatched', table: 'things', column: header };
  expect(field, header).toBeUndefined();
  expect(open, header).toContainEqual(question);
  expect(
    values.every((value) => value === undefined),
    header,
  ).toBe(true);
}

describe('header currency: a code', () => {
  it('header currency: Price EUR is in euros, not in the kronor of the workspace', () => {
    expectFixed('Price EUR', 'EUR');
    expectFixed('EUR price', 'EUR');
  });

  it('header currency: price_eur and eur_price', () => {
    expectFixed('price_eur', 'EUR');
    expectFixed('eur_price', 'EUR');
    expectFixed('PRICE_EUR', 'EUR');
  });

  it('header currency: Amount (USD), in brackets and in other signs', () => {
    for (const header of ['Amount (USD)', 'Amount [usd]', 'Amount, USD', 'Amount/USD', 'USD']) {
      expectFixed(header, 'USD');
    }
  });

  it('header currency: a code in small letters or with one capital after a space', () => {
    expectFixed('price eur', 'EUR');
    expectFixed('Pris i eur', 'EUR');
    expectFixed('Price Eur', 'EUR');
  });

  it('header currency: a code joined to a word by its capitals', () => {
    for (const header of ['priceEUR', 'priceEur', 'EURPrice', 'priceEURTotal']) {
      expectFixed(header, 'EUR');
    }
  });

  it('header currency: the amounts have the decimals of the currency named', () => {
    const { values, issues } = amounts('Price JPY', { cells: ['100', '100', '250'] });
    expect(values).toEqual(money('JPY', 100, 100, 250));
    expect(issues).toEqual([]);
  });

  it('header currency: two codes are a question, one named twice is not', () => {
    expectOpen('Price EUR/USD');
    expectOpen('Price SEK (EUR)');
    expectOpen('price_eur_sek');
    expectFixed('EUR price (eur)', 'EUR');
  });

  it('header currency: no workspace currency is needed', () => {
    expectFixed('Price EUR', 'EUR', { usual: null });
    expectFixed('Price €', 'EUR', { usual: null });
    for (const header of ['Price', 'Price ($)', 'Pris (kr)', 'Price EUR/USD']) {
      expectOpen(header, { usual: null });
    }
  });
});

describe('header currency: a header that names none', () => {
  it('header currency: a word of three letters that is no code, and a code inside a word', () => {
    for (const header of ['Price NET', 'price_net', 'Neuropris', 'Seknader', 'EUR2 price']) {
      expectFixed(header, 'SEK');
    }
  });

  it('header currency: without one the marks, the column and the workspace decide as before', () => {
    expectFixed('Price', 'SEK');
    const euros = amounts('Price', { cells: ['€100', '€250', '€300'] });
    expect(euros.values).toEqual(money('EUR', 10_000, 25_000, 30_000));
    expectOpen('Price', { cells: ['$100', '$250'] });
    expectOpen('Price', { cells: ['€100', '£250'] });
    const coded = amounts('Price', { beside: { Currency: ['SEK', 'EUR', null] } });
    expect(coded.currency).toEqual({ column: 'Currency' });
    expect(coded.values).toEqual(
      [...money('SEK', 10_000), ...money('EUR', 10_000)].concat(money('SEK', 25_050)),
    );
  });
});

describe('header currency: a code that is a word too', () => {
  it('header currency: in small letters, or with one capital, it is a question', () => {
    for (const header of [
      'Price all',
      'price try',
      'Top price',
      'Total cup sales',
      'priceAll',
      'Pris omr 2',
    ]) {
      expectOpen(header);
    }
    // Brackets round a whole sentence set no word of it apart.
    expectOpen('Price (all countries)');
    expectOpen('Price (net, all)');
  });

  it('header currency: in a header written in capitals it is a question', () => {
    for (const header of ['PRICE ALL', 'TOP PRICE', 'ALL']) expectOpen(header);
    expectFixed('PRICE EUR', 'EUR'); // no word
  });

  it('header currency: set apart, or the only capitals, it is a code', () => {
    for (const header of ['Price (try)', 'PRICE (TRY)', 'Price TRY']) {
      expectFixed(header, 'TRY');
    }
    expect(amounts('Price ALL').currency).toEqual({ fixed: 'ALL' });
  });

  it('header currency: `_` is only a space, so the word beside it is a question', () => {
    for (const header of ['price_try', 'PRICE_TRY', 'top_price', 'total_all_sites', 'price_all']) {
      expectOpen(header);
    }
    for (const header of ['PRICE_ALL', 'TOTAL_ALL_SITES', 'all_prices', 'price_(net_all)']) {
      expectOpen(header);
    }
    expectOpen('top_price', { usual: 'TOP' });
  });

  it('header currency: beside `_` too, brackets and capitals still set a word apart', () => {
    for (const header of ['price_(try)', 'PRICE_(TRY)', 'price_TRY']) expectFixed(header, 'TRY');
    expectFixed('price_eur', 'EUR'); // no word
    expectFixed('PRICE_EUR', 'EUR');
    // A bracket on one side is none round the code.
    expectOpen('Price (all');
    expectOpen('all) price');
  });

  it('header currency: a word beside marks or a currency column is a question too', () => {
    expectOpen('Price all', { cells: ['€100', '€250'] });
    expectOpen('Price all', { beside: { Currency: ['EUR', 'EUR', 'EUR'] } });
  });
});

describe('header currency: a sign', () => {
  it('header currency: a sign of one currency names it', () => {
    expectFixed('Price (€)', 'EUR');
    expectFixed('Price £', 'GBP');
    expectFixed('Pris€', 'EUR');
  });

  it('header currency: $, ¥ and kr mean the currency of the workspace when they can', () => {
    expectFixed('Price ($)', 'CAD', { usual: 'CAD' });
    expectFixed('Price ($)', 'USD', { usual: 'USD' });
    expectFixed('Pris (kr)', 'SEK');
    expectFixed('pris_kr', 'NOK', { usual: 'NOK' });
    const yuan = amounts('Price ¥', { usual: 'CNY' });
    expect(yuan.currency).toEqual({ fixed: 'CNY' });
  });

  it('header currency: $, ¥ and kr are a question when they cannot', () => {
    expectOpen('Price ($)');
    expectOpen('Price ¥');
    expectOpen('Pris (kr)', { usual: 'EUR' });
    expectOpen('Belopp i kr', { usual: 'USD' });
  });

  it('header currency: a code settles its sign, and two that differ are a question', () => {
    expectFixed('Price $ (USD)', 'USD');
    expectOpen('Price € (USD)');
    expectOpen('Price €/£');
    expectOpen('Price €/$', { usual: 'USD' });
  });

  it('header currency: letters joined to a sign must begin the code', () => {
    expectFixed('Price (US$)', 'USD', { usual: 'USD' });
    expectOpen('Price (US$)', { usual: 'CAD' });
    expectFixed('Price A$', 'AUD', { usual: 'AUD' });
  });

  it('header currency: US, CA and the like beside a dollar sign say whose dollar it is', () => {
    for (const header of ['Price (US $)', 'Price US ($)', 'Pris i $US', 'Price $ (US)']) {
      expectFixed(header, 'USD', { usual: 'USD' });
      expectOpen(header, { usual: 'CAD' });
    }
    // Other letters beside it are words, and a sign of one currency needs none.
    expectFixed('PRICE IN $', 'CAD', { usual: 'CAD' });
    expectFixed('Total AR ($)', 'USD', { usual: 'USD' });
    expectFixed('Price US (£)', 'GBP');
  });

  it('header currency: a sign the package cannot read is not the workspace currency', () => {
    expectOpen('Price (₹)');
    expectOpen('Price (₹)', { usual: 'INR' });
  });
});

describe('header currency: the marks of the cells', () => {
  it('header currency: marks that agree are mapped, by code and by sign', () => {
    for (const cells of [
      ['100 EUR', '250 EUR'],
      ['€100', '€250'],
    ]) {
      const { currency, values, issues } = amounts('Price EUR', { cells });
      expect(currency).toEqual({ fixed: 'EUR' });
      expect(values).toEqual(money('EUR', 10_000, 25_000));
      expect(issues).toEqual([]);
    }
  });

  it('header currency: a header settles a mark of several currencies', () => {
    const { currency, values, issues } = amounts('Price (USD)', { cells: ['$100', '$250'] });
    expect(currency).toEqual({ fixed: 'USD' });
    expect(values).toEqual(money('USD', 10_000, 25_000));
    expect(issues).toEqual([]);
    expect(amounts('Price DKK', { cells: ['100 kr', '250 kr'] }).values).toEqual(
      money('DKK', 10_000, 25_000),
    );
  });

  it('header currency: marks that disagree are a question', () => {
    expectOpen('Price EUR', { cells: ['100 USD', '250 USD'] });
    expectOpen('Price EUR', { cells: ['100 kr', '250 kr'] });
    expectOpen('Price SEK', { cells: ['€100', '€250'] });
    expectOpen('Price EUR', { cells: ['€100', '£250'] });
    expectOpen('Price ($)', { usual: 'USD', cells: ['100 CAD', '250 CAD'] });
  });

  it('header currency: one mark among plain amounts, past the sample too, is a question', () => {
    expectOpen('Price EUR', { cells: ['100', '110', '120', '$130'] });
    const late = [...Array.from({ length: 3000 }, (_, n) => `${n}.50`), '100 USD'];
    expectOpen('Price EUR', { cells: late });
  });
});

describe('header currency: a currency column', () => {
  it('header currency: a column that says the same is used, and no row has an issue', () => {
    const { currency, values, issues, open } = amounts('Price EUR', {
      beside: { Currency: ['EUR', 'eur', 'EUR'] },
    });
    expect(currency).toEqual({ column: 'Currency' });
    expect(values).toEqual(money('EUR', ...PLAIN_MINOR));
    expect(issues).toEqual([]);
    expect(open).toEqual([]);
  });

  it('header currency: a column that says another code in any row is a question', () => {
    expectOpen('Price EUR', { beside: { Currency: ['SEK', 'SEK', 'SEK'] } });
    expectOpen('Price EUR', { beside: { Currency: ['EUR', 'EUR', 'USD'] } });
    expectOpen('Price SEK', { beside: { Valuta: ['EUR', 'EUR', 'EUR'] } });
  });

  it('header currency: an amount without a code would become the workspace currency', () => {
    expectOpen('Price EUR', { beside: { Currency: ['EUR', null, 'EUR'] } });
    expectOpen('Price EUR', { beside: { Currency: ['EUR', ' ', 'EUR'] } });
    expectOpen('Price EUR', { usual: null, beside: { Currency: ['EUR', null, 'EUR'] } });
    // The workspace's own is what the header says as well.
    const own = amounts('Price SEK', { beside: { Currency: ['SEK', null, 'SEK'] } });
    expect(own.currency).toEqual({ column: 'Currency' });
    expect(own.values).toEqual(money('SEK', ...PLAIN_MINOR));
  });

  it('header currency: a row without an amount needs no code', () => {
    const { currency, values } = amounts('Price EUR', {
      cells: ['100', null, '250.50'],
      beside: { Currency: ['EUR', null, 'EUR'] },
    });
    expect(currency).toEqual({ column: 'Currency' });
    expect(values).toEqual([...money('EUR', 10_000), undefined, ...money('EUR', 25_050)]);
  });

  it('header currency: the header does not overrule a column nobody can use', () => {
    expectOpen('Price EUR', { beside: { Valuta: ['Euro', 'kronor', 'Euro'] } });
    const twice: Cells = ['EUR', 'EUR', 'EUR'];
    expectOpen('Price EUR', { beside: { Valuta: twice, 'Currency code': twice } });
    // The marks do, as before, unless a code of such a column disagrees with the header.
    const cells = ['€100', '€250'];
    const words = amounts('Price EUR', { cells, beside: { Valuta: ['Euro', 'kronor'] } });
    expect(words.currency).toEqual({ fixed: 'EUR' });
    expectOpen('Price EUR', { cells, beside: { Valuta: ['Euro', 'SEK'] } });
  });
});

describe('header currency: a new field', () => {
  const given: Given = { allowNewFields: true, isNew: true };

  it('header currency: a new money field has the currency of its header', () => {
    const { field, values, issues } = amounts('Price (USD)', { ...given, cells: ['$100', '$250'] });
    expect(field?.to).toEqual({
      newField: { key: 'price_usd', type: 'money', label: 'Price (USD)' },
    });
    expect(field?.transform).toMatchObject({ kind: 'money', currency: { fixed: 'USD' } });
    expect(values).toEqual(money('USD', 10_000, 25_000));
    expect(issues).toEqual([]);
  });

  it('header currency: a new money field whose header and cells disagree is not made', () => {
    expectOpen('Price (USD)', { ...given, cells: ['€100', '€250'] });
    expectOpen('PRICE ALL', { ...given, cells: ['100 kr', '250 kr'] });
  });
});
