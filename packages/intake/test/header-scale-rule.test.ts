// One rule for a scale in a header (TIMPAS08E, Q40.64): a word for a thousand, a million or a billion,
// letters fused to the currency, or a power of ten makes a column of money a question, for no plan can
// say a scale. `header-scale.test.ts` holds the first list of such headers, which stands.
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
  proposePlan,
  type SourceTable,
  type TargetField,
} from '../src/index.ts';

const dictionary = loadDictionary(['en', 'sv']);
type Cells = (string | null)[];

interface Given {
  /** The workspace's currency; null for none. */
  usual?: string | null;
  cells?: Cells;
  /** Other columns of the table, by header. */
  beside?: Record<string, Cells>;
  type?: TargetField['type'];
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
  const field = { required: false, writable: true, indexed: false, type, key: 'worth' };
  const hints: ProposeHints = usual === null ? {} : { defaultCurrency: usual };
  const { plan, open } = proposePlan({
    tables: [{ table, profiles: detectColumns(table) }],
    targets: [{ key: 'thing', labels: ['Things'], fields: [{ ...field, labels: [header] }] }],
    dictionary,
    hints,
    types: { things: 'thing' },
  });
  const object = plan.objects[0] as PlanObject;
  const reads = ({ from }: PlanField) => 'column' in from && from.column === header;
  const values = table.rows.map((row) => applyPlan(object, table.columns, row, hints).values.worth);
  return { field: object.fields.find(reads), open, values };
}

/** Each column is a question whatever the workspace's currency, and nothing of it is imported. */
function expectQuestions(headers: readonly string[], given: Given = {}) {
  for (const header of headers) {
    for (const usual of 'usual' in given ? [given.usual] : ['SEK', 'EUR', 'USD', null]) {
      const { field, open, values } = proposed(header, { ...given, usual });
      const question: OpenItem = { kind: 'column_unmatched', table: 'things', column: header };
      expect(field, `${header} in ${usual}`).toBeUndefined();
      expect(open, `${header} in ${usual}`).toContainEqual(question);
      expect(values.filter((value) => value !== undefined)).toEqual([]);
    }
  }
}

/** Each column is mapped, and its amounts are read as they stand, in this currency. */
function expectPlain(headers: readonly string[], currency = 'SEK', usual = currency) {
  const minor = 10 ** currencyDigits(currency);
  const amounts = [100, 100, 250.5].map((value) => ({ amount: value * minor, currency }));
  for (const header of headers) {
    const { open, values } = proposed(header, { usual });
    expect(open, header).toEqual([]);
    expect(values, header).toEqual(amounts);
  }
}

describe('header scale rule: a scale word', () => {
  it('header scale rule: the words for a billion, English and Swedish', () => {
    expectQuestions(['billion', 'Revenue in billions', 'USD billion', 'Sales bn', 'Sales BN']);
    expectQuestions(['milliard', 'EUR milliards', 'miljard', 'Belopp i miljarder', 'MILJARDER']);
    expectQuestions(['Belopp mrd', 'Belopp mdr', 'Belopp md', 'EUR MD', 'mia EUR', 'Revenue mia.']);
  });

  it('header scale rule: the short and the longer forms that stand in files', () => {
    expectQuestions(['mdkr', 'mdkr.', 'Omsättning Mdkr', 'BELOPP MDKR', 'mdrkr', 'belopp_mdkr']);
    expectQuestions(['tusentals', 'tusentals kr', 'miljontals', 'Belopp i miljontals kronor']);
    expectQuestions(['in thousands', 'Price in thousands', 'i tusental', 'Belopp, i tusental']);
    expectQuestions(['Belopp (mill. kr)', 'Belopp tus. kr', 'USD mil', 'EUR th', 'biljoner']);
  });

  it('header scale rule: a word joined to a number, a year or a currency', () => {
    expectQuestions(['1mkr', '10mln EUR', 'mdkr2024', 'tkr2024', 'tusenkr', 'SEKthousands']);
    expectQuestions(['BELOPP MN', 'BELOPP MD']); // in capitals nothing tells Minnesota apart
    expectPlain(['Sales MN', 'Tusenlappar', 'Miljöavgift SEK', 'Milersättning kr']);
  });

  it('header scale rule: a word joined to the word for the amount', () => {
    expectQuestions(['salesthousands', 'beloppmiljoner', 'belopptusen', 'Omsättningmdr']);
    expectPlain(['Miljonvinst SEK', 'Tusenlappar SEK']);
  });

  it('header scale rule: plurals and short forms that count only at a currency', () => {
    expectQuestions(['Revenue ($Ks)', 'Revenue ($Ms)', 'USD mlns', '$ Mills', 'USD (thsd)']);
    expectPlain(['Ms name', 'Karl MS', 'Thd']);
  });

  it('header scale rule: bil is a billion at a currency, and a car in Swedish', () => {
    expectQuestions(['$bil', 'Sales ($ Bil)', 'Revenue USD bil', 'USD bil.', 'USDbil']);
    expectPlain([
      'Bil',
      'Pris bil SEK',
      'Bil, kr',
      'bilSEK',
      'SEKbil',
      'Pris (bil) SEK',
      'SEK/bil',
    ]);
  });
});

describe('header scale rule: a letter fused to the currency', () => {
  it('header scale rule: before a code', () => {
    expectQuestions(['TEUR', 'KUSD', 'BUSD', 'bUSD', 'bnUSD', 'MMUSD', 'MNSEK', 'price_tsek']);
  });

  it('header scale rule: after a code', () => {
    expectQuestions(['USDM', 'EURK', 'EURm', 'SEKbn', 'SEKBN', 'USDB', 'EURT', 'USDMM', 'SEKmn']);
    expectQuestions(['usdm', 'price_eurk', 'priceEURM', 'Price (USDbn)', 'EURMPrice', 'krm']);
  });

  it('header scale rule: at a sign, on either side', () => {
    expectQuestions(['$m', '€bn', '€b', '£k', '$MM', '$mn', 'bn€', 'B$', 'Price ($bn)', 'US$bn']);
    expectQuestions(['SEK b', 'EUR (B)', 'kr mn', '€ bn']);
  });

  it('header scale rule: with digits after it, but for an area', () => {
    expectQuestions(['TEUR2024', 'USDM_2024', 'USDM2024', 'EURk2024', 'MSEK24', '$m2024', '$K24']);
    expectQuestions(['€bn24', '$bn24', '€mdr24', '£mn24', '$mln24']);
    expectQuestions(['2024TEUR', 'Q1 KSEK', 'H1MSEK']);
    expectPlain(['Hyra SEKm2', 'SEKm3', 'Hyra kr m2', 'SEK/m2', 'EUR2 price']);
  });

  it('header scale rule: joined to the word for the amount', () => {
    expectQuestions(['pricekEUR', 'BeloppkSEK', 'salesmEUR', 'valuebnUSD', 'costtEUR']);
    expectQuestions(['EBITDAkEUR', 'rabattkSEK', 'priceEURm', 'pricekEURTotal']);
    expectQuestions(['belopptkr', 'BELOPPTKR', 'omsättningmkr', 'pricekeur', 'priceusdm']);
    expectQuestions(['kEURprice', 'EURkprice', 'USDmrevenue']);
    expectQuestions(['opexmEUR', 'capextEUR', 'revmUSD', 'arrkUSD']);
    expectPlain(['capexEUR', 'opexEUR', 'ebitEUR', 'revEUR', 'amtEUR', 'cashEUR'], 'EUR', 'SEK');
  });

  it('header scale rule: an ordinary word joined to a code keeps its last letter', () => {
    const words = ['amount', 'cost', 'net', 'discount', 'budget', 'item', 'sum', 'bank', 'stock'];
    expectPlain(
      [...words, 'web', 'club', 'column'].map((word) => `${word}EUR`),
      'EUR',
      'SEK',
    );
    expectPlain(['totaltSEK', 'värdetSEK', 'kontantSEK', 'bokSEK', 'jobbSEK', 'namnSEK']);
    expectPlain(['SEKBelopp', 'SEKMoms', 'SEKTotal', 'SEKKostnad', 'SEKBudget']);
  });

  it('header scale rule: after in or i in a header that names a currency', () => {
    expectQuestions(['USD (in M)', 'EUR in k', 'SEK (i M)', 'EUR in bn', 'in k EUR', '$ in M']);
    expectQuestions(['USD revenue (k)', 'Price in k']);
    expectPlain(['Belopp i SEK', 'Price in M', 'Moms i kr']);
  });

  it('header scale rule: a pair that is a word of English or Swedish says none', () => {
    expectPlain(['Allt', 'allt SEK', 'Sekt', 'Vest price', 'VEST PRICE', 'Chem cost', 'Bern']);
    expectPlain(['Bron SEK', 'Baud', 'Bars SEK', 'Ball price', 'Allm. kostnader SEK', 'Bils kr']);
    expectQuestions(['Price VEST', 'Price SEKT', 'BELOPP SEKT']); // capitals, as `Price MARS`
  });
});

describe('header scale rule: a power of ten', () => {
  it('header scale rule: a thousand, a million and a billion, plain', () => {
    expectQuestions(['1000 SEK', 'i 1000 kr', 'SEK 1000', '1000000 SEK', 'USD 1000000000']);
    expectQuestions(['1000kr', 'EUR1000', '€1000', '1000 €', 'price_1000_sek', '1000 kronor']);
  });

  it('header scale rule: the same grouped', () => {
    expectQuestions(['Price 1,000 SEK', "Price 1'000 SEK"]); // plain in TIMPAS08D
    expectQuestions(['1 000 SEK', '1.000 SEK', 'SEK 1’000', '1\u00a0000 kr', 'SEK 1 000 000']);
    expectQuestions(['EUR 1.000.000', '1,000,000,000 USD', '€1,000']);
  });

  it('header scale rule: the forms that need no currency', () => {
    expectQuestions(['1000s', "1000's", '1,000s', 'x1000', '×1000', 'x 1 000', 'Belopp i 1000']);
    expectQuestions(['1000-tal kr', 'Belopp i 1000-tal', '1000-tals kr', 'Sales (1000)']);
    expectQuestions(['Sales x10³', 'SEK 10^3', '1k SEK', '10E3 USD', 'USD 1E+06', 'in $1M']);
    expectPlain(['Item 1M USD', 'Skärm 4K USD'], 'USD');
  });

  it('header scale rule: cut to its noughts', () => {
    expectQuestions(["'000", '(000)', '€000', '000s', 'SEK 000', 'SEK000', '000 kr', '$,000']);
    expectQuestions(['Budget 2024 000 SEK', 'Q1 000 SEK', 'SEK 000 000', "2024 '000"]);
  });
});

describe('header scale rule: what reads as before', () => {
  it('header scale rule: a year, another number and a plain word beside a currency', () => {
    expectPlain(['Budget EUR 2024', 'EUR 2000', 'Price EUR 2024-12'], 'EUR', 'SEK');
    expectPlain(['Pris SEK', 'Q1 SEK', 'Konto 3000 SEK', '10 000 SEK', 'SEK 100 000', '2 000 kr']);
    expectPlain(['EUR2024', 'priceEUR2024']); // a code joined to digits names none (TIMPAS08B)
    expectPlain([
      'Konto 10000 SEK',
      '21 000 SEK',
      'A1000 SEK',
      'Skärm 4K SEK',
      'Price K12 SEK',
      'T-shirt SEK',
    ]);
    expectPlain(['Price 1000', 'Box 1000', 'Konto 1910', 'Bonus $'], 'USD');
  });

  it('header scale rule: what follows per or a slash is a unit', () => {
    expectPlain(['Pris per 1000 st SEK', 'SEK/m', 'SEK/1000 st', 'Pris/1 000 st SEK', 'kr/mil']);
    expectPlain(['price_per_1000_sek', 'SEK per 1,000 units', "SEK per '000", 'SEK/b', 'SEK/(m)']);
    expectPlain(['Avgift per miljard SEK', 'f.o.b. SEK', 'Avgifter m.m. SEK']);
  });

  const LOOKALIKES = ['KES', 'MUR', 'MKD', 'TND', 'MMK', 'KMF', 'MGA', 'TMT', 'BND', 'BMD'];
  it.each(LOOKALIKES)('header scale rule: %s is a code and holds no scale', (code) => {
    const small = code.toLowerCase();
    const read = (header: string) => proposed(header, { usual: 'EUR' }).field?.transform;
    const named = { kind: 'money', currency: { fixed: code } };
    const headers = [`Price ${code}`, `Price (${small})`, `Price ${code} 2024`, `Price in ${code}`];
    for (const header of headers) expect(read(header), header).toMatchObject(named);
    if (code === 'MUR') return; // `mur` is Swedish for a wall
    for (const header of [code, small, `price_${small}`]) {
      expect(read(header), header).toMatchObject(named);
    }
  });

  it('header scale rule: every code of the list keeps its reading, in each spelling', () => {
    // Codes that are words too (TIMPAS08B and C1): a question unless they stand apart.
    const words = new Set(
      'ALL BAM BOB COP CUP DOP GEL JOD MAD MOP MUR NIO OMR PEN RUB SOS SVC TOP TRY VED'.split(' '),
    );
    for (const code of CURRENCY_CODES) {
      const small = code.toLowerCase();
      const read = (header: string) => proposed(header).field?.transform;
      const named = expect.objectContaining({ kind: 'money', currency: { fixed: code } });
      const apart = [`Price ${code}`, `Price (${small})`, `PRICE (${code})`, `price${code}`];
      for (const header of [...apart, `Price ${code} 2024`]) {
        expect(read(header), header).toEqual(named);
      }
      const asWord = words.has(code) ? undefined : named;
      for (const header of [`Price ${small}`, `PRICE ${code}`, `price_${small}`, code, small]) {
        expect(read(header), header).toEqual(asWord);
      }
    }
  });

  it('header scale rule: every code with a letter on either side says one', () => {
    for (const code of CURRENCY_CODES) {
      const marked = ['k', 't', 'm', 'mm', 'mn', 'b', 'bn'].flatMap((mark) => {
        const big = mark.toUpperCase();
        return [mark + code, big + code, code + mark, code + big, `price${mark}${code}`];
      });
      for (const header of marked) {
        expect(proposed(`Price ${header}`).field, header).toBeUndefined();
      }
    }
  });
});

describe('header scale rule: beside the rest of the table', () => {
  const HEADERS = ['Belopp mdkr', 'USDM', 'pricekEUR', '€bn', 'EUR in k', '1000 SEK', 'SEK 000'];

  it('header scale rule: a currency column does not settle it', () => {
    for (const code of ['EUR', 'SEK', 'USD']) {
      expectQuestions(HEADERS, { beside: { Currency: [code, code, code] } });
    }
  });

  it('header scale rule: marked cells do not settle it', () => {
    expectQuestions(HEADERS, { cells: ['€100', '€250'] });
    expectQuestions(HEADERS, { cells: ['100 SEK', '250 SEK'] });
  });

  it('header scale rule: without a workspace currency it is the same question', () => {
    expectQuestions(HEADERS, { usual: null });
    expectQuestions(HEADERS, { usual: null, cells: ['100 EUR', '250 EUR'] });
  });

  it('header scale rule: a number field reads the column as before', () => {
    for (const header of HEADERS) {
      const { field, open, values } = proposed(header, { type: 'number' });
      expect(field?.transform, header).toEqual({ kind: 'number', decimal: '.' });
      expect(values).toEqual([100, 100, 250.5]);
      expect(open).toEqual([]);
    }
  });
});
