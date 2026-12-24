// The currency a header names, as the AI mapping of the server sees it (TIMPAS08B, Q40.64). The
// server and `@erp/intake` each have a reader of headers; here one list of headers goes through both.
import {
  detectColumns,
  type IntakePlan,
  loadDictionary,
  type PlanField,
  type ProposeHints,
  proposePlan,
  type SourceTable,
  type TargetType,
} from '@erp/intake';
import { CURRENCY_CODES } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { type MapAnswer, mergeProposal } from '../../src/intake/ai-map-answer.ts';
import { askableColumns, headerCurrency } from '../../src/intake/ai-map-request.ts';

const dictionary = loadDictionary(['en', 'sv']);

/** A table with one column of amounts under this header, and the rules' proposal for it. */
function proposed(
  header: string,
  cells: string[],
  hints: ProposeHints,
  { isNew = false, codes }: { isNew?: boolean; codes?: (string | null)[] } = {},
) {
  const table: SourceTable = {
    name: 'things',
    columns: [header, ...(codes ? ['Currency'] : [])],
    rows: cells.map((cell, r) => [cell, ...(codes ? [codes[r] ?? null] : [])]),
  };
  const price = { key: 'worth', labels: [header], type: 'money' as const };
  const target: TargetType = {
    key: 'thing',
    labels: ['Things'],
    fields: isNew ? [] : [{ ...price, required: false, writable: true, indexed: false }],
  };
  const tables = [{ table, profiles: detectColumns(table) }];
  const types = { things: 'thing' };
  const rules = proposePlan({ tables, targets: [target], dictionary, hints, types });
  return { tables, target, ...rules };
}

function currencyIn(plan: IntakePlan) {
  const transform = plan.objects[0]?.fields[0]?.transform;
  return transform?.kind === 'money' ? transform.currency : undefined;
}

describe('header currency: whose choice it was', () => {
  const hints: ProposeHints = { defaultCurrency: 'SEK', allowNewFields: true };

  /** Whether the rules' new field, its currency replaced by this one, still counts as theirs. */
  function isTheirs(header: string, cells: string[], fixed?: string, given = hints): boolean {
    const { tables, plan } = proposed(header, cells, hints, { isNew: true });
    const field = plan.objects[0]?.fields[0] as PlanField;
    if (field.transform.kind !== 'money') throw new Error('no money field');
    if (fixed !== undefined) field.transform.currency = { fixed };
    // Nothing is open: only a field that is the rules' own may be asked about.
    const askable = askableColumns({ tables, plan, open: [], hints: given });
    return askable.get('things')?.includes(header) === true;
  }

  it('header currency: a new field of the rules with the currency of its header is theirs', () => {
    expect(
      currencyIn(proposed('Price (USD)', ['$100', '$250'], hints, { isNew: true }).plan),
    ).toEqual({
      fixed: 'USD',
    });
    expect(isTheirs('Price (USD)', ['$100', '$250'])).toBe(true);
    expect(isTheirs('Price (USD)', ['$100', '$250'], undefined, {})).toBe(true); // hint not known
    expect(isTheirs('pris_dkk', ['100 kr', '250 kr'])).toBe(true);
    expect(isTheirs('Price EUR', ['€100', '€250'])).toBe(true);
    expect(isTheirs('Pris (kr)', ['100 kr', '250 kr'])).toBe(true);
    expect(isTheirs('Price', ['100 kr', '250 kr'])).toBe(true);
  });

  it('header currency: a currency that a person gave the field is a change of theirs', () => {
    expect(isTheirs('Price (USD)', ['$100', '$250'], 'CAD')).toBe(false);
    // The workspace's own too: under this header the rules never write it.
    expect(isTheirs('Price (USD)', ['$100', '$250'], 'SEK')).toBe(false);
    expect(isTheirs('Price (USD)', ['$100', '$250'], 'CAD', {})).toBe(false);
    expect(isTheirs('Price', ['100 kr', '250 kr'], 'NOK')).toBe(false);
  });
});

describe('header currency: both readers', () => {
  const HEADERS = [
    ...['Price', 'Price EUR', 'price_eur', 'priceEUR', 'priceEur', 'EURPrice', 'EURprice'],
    ...['price eur', 'Price Eur', 'Amount (USD)', 'amount [usd]', 'USD', 'usd', 'Belopp i kr'],
    ...['Price NET', 'Price EUR/USD', 'Price SEK (EUR)', 'EUR price (eur)', 'EUR2 price', 'xEURO'],
    ...['Price all', 'Price ALL', 'PRICE ALL', 'price_all', 'PRICE_ALL', 'Price (all)', 'ALL'],
    ...['Top price', 'top_price', 'Price (all countries)', 'priceAll', 'Pris nio', '価格 ALL'],
    ...['Price all EUR', 'Price TRY (EUR)', 'Price $', 'Price ($)', 'Price US$', 'Price (A$)'],
    ...['PRICE$', 'Price ¥', 'Price £', 'Pris€', 'Price €/$', 'Price €/£', 'Price $ (USD)'],
    ...['Price € (USD)', 'Price US$ (CAD)', 'Price ₹', 'Price ₨', 'Price ＄', 'Price （ＵＳＤ）'],
    ...['Pris kr', 'pris_kr', 'prisKr', 'PRIS KR', 'Pris Tkr', 'Pris kr.', 'Pris kr (NOK)', 'kSEK'],
    ...['Price US $', 'Price (CA $)', 'Price $US', 'Price US ($)', 'Price $ (AU)', 'PRICE IN $'],
    ...['Price US (£)', 'Total AR ($)', 'Price USD $', 'Price BUS $', 'Pris omr 2', 'Bob price'],
    ...['total_all_sites', 'PRICE_(ALL)', 'price_(all)', 'price_ALL', 'Price (all', 'all) price'],
    ...['  Price EUR  ', 'Prisé EUR', 'Price E\u0308UR', 'Price-EUR', 'Price\nEUR'],
  ];
  const USUAL = ['SEK', 'NOK', 'USD', 'CAD', 'EUR', 'GBP', 'JPY', 'ALL', undefined];

  /** What the package reads, off a plan: only a header stands between the amounts and `usual`. */
  function packageReads(header: string, usual: string | undefined): string | null {
    const hints = usual === undefined ? {} : { defaultCurrency: usual };
    const { plan, open } = proposed(header, ['100', '100', '250.50'], hints);
    const currency = currencyIn(plan);
    if (currency === undefined) {
      expect(open).toEqual([{ kind: 'column_unmatched', table: 'things', column: header }]);
      return null;
    }
    return 'fixed' in currency ? currency.fixed : null;
  }
  const serverReads = (header: string, usual: string | undefined): string | null => {
    const named = headerCurrency(header, usual);
    return named === undefined ? (usual ?? null) : named;
  };
  /** Every header whose readings differ, with both. */
  const differences = (headers: readonly string[], usuals: readonly (string | undefined)[]) =>
    headers.flatMap((header) =>
      usuals.flatMap((usual) => {
        const both = [packageReads(header, usual), serverReads(header, usual)];
        return both[0] === both[1] ? [] : [{ header, usual, both }];
      }),
    );

  it('header currency: the server and the package read one list of headers alike', () => {
    expect(differences(HEADERS, USUAL)).toEqual([]);
    expect(serverReads('Price EUR', 'SEK')).toBe('EUR');
    expect(serverReads('Price ($)', 'SEK')).toBeNull();
    expect(serverReads('PRICE ALL', 'SEK')).toBeNull();
    expect(serverReads('Price', 'SEK')).toBe('SEK');
  });

  it('header currency: neither takes a word beside `_` for a code', () => {
    const headers = ['top_price', 'total_all_sites', 'price_all', 'PRICE_ALL', 'price_try'];
    for (const header of headers) {
      expect(serverReads(header, 'SEK'), header).toBeNull();
      expect(packageReads(header, 'SEK'), header).toBeNull();
    }
    expect(serverReads('price_eur', 'SEK')).toBe('EUR');
    expect(serverReads('Price (all)', 'SEK')).toBe('ALL');
    expect(serverReads('Price ALL', 'SEK')).toBe('ALL');
  });

  it('header currency: both know the same codes and the same words among them', () => {
    const headers = CURRENCY_CODES.flatMap((code) => [
      `Price ${code.toLowerCase()}`,
      `PRICE ${code}`,
      `Price ${code}`,
      `price_${code.toLowerCase()}`,
    ]);
    expect(differences(headers, ['SEK'])).toEqual([]);
  });
});

type FieldItem = MapAnswer['tables'][number]['fields'][number];

describe('header currency: an answer of the model that names no currency', () => {
  /** What the merge makes of an answer that maps the column and says nothing of a currency. */
  function merged(
    header: string,
    cells: string[],
    over: Partial<FieldItem> = {},
    codes?: (string | null)[],
    hints: ProposeHints = { defaultCurrency: 'SEK' },
  ) {
    const { tables, target, plan, open } = proposed(header, cells, hints, codes ? { codes } : {});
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

  it('header currency: what the header leaves open is not filled by the workspace or a mark', () => {
    for (const header of ['PRICE ALL', 'Price all', 'Price EUR/USD', 'Price ($)']) {
      const { plan, dropped } = merged(header, ['100', '100', '250.50']);
      expect(currencyIn(plan), header).toBeUndefined();
      expect(
        dropped.map(({ code }) => code),
        header,
      ).toEqual(['missing_part']);
    }
    const other = merged('Price EUR', ['100 USD', '250 USD']);
    expect(currencyIn(other.plan)).toBeUndefined();
    expect(other.dropped.map(({ code }) => code)).toEqual(['bad_currency']);
  });

  it('header currency: a currency the model names settles a word, never another code', () => {
    const cells = ['100', '100', '250.50'];
    expect(currencyIn(merged('Price all', cells, { currency: 'SEK' }).plan)).toEqual({
      fixed: 'SEK',
    });
    const denied = merged('Price EUR/USD', cells, { currency: 'SEK' });
    expect(denied.dropped.map(({ code }) => code)).toEqual(['bad_currency']);
  });

  it('header currency: a currency column with a blank code is not used under another currency', () => {
    const cells = ['100', '100', '250.50'];
    const codes = ['EUR', null, 'EUR'];
    for (const over of [{}, { currencyColumn: 'Currency' }]) {
      const { plan, dropped } = merged('Price EUR', cells, over, codes);
      expect(currencyIn(plan)).toBeUndefined();
      expect(dropped.map(({ code }) => code)).toEqual(['bad_currency']);
      const unnamed = merged('Zorg', cells, over, codes);
      expect(currencyIn(unnamed.plan)).toEqual({ column: 'Currency' });
      // Without a workspace's currency the rules leave it open as well.
      const unknown = merged('Price EUR', cells, over, codes, {});
      expect(currencyIn(unknown.plan)).toBeUndefined();
      expect(unknown.dropped.map(({ code }) => code)).toEqual(['bad_currency']);
    }
  });
});
