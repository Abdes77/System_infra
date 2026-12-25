// The Swedish country pack `se` (autobuild/SPEC.md Q14.71, Q14.75, Q14.76): its tax codes, rates,
// purchase kinds and exemptions, its chart se-bas, its VAT return se-vat-return; later steps of track T14S add their own `describe` blocks.
// Runs under happy-dom, the package default.
import { type DetermineInput, determineTax, EU_COUNTRIES, EXEMPTION_CODES } from '@erp/tax';
import { describe, expect, it } from 'vitest';
import schema from '../../schema/country-pack.schema.json' with { type: 'json' };
import {
  ACCOUNT_ROLE_KEYS,
  type AccountKind,
  type BoxDef,
  type CountryPack,
  createRegistry,
  defaultsOf,
  evaluateCondition,
  evaluateTaxReport,
  findTaxCode,
  legalMentions,
  listPacks,
  PACKS,
  packFor,
  REPORT_LINE_KINDS,
  type ReportDef,
  type ReportLineKey,
  rateOn,
  reportOf,
  resolvePack,
  type TaxFigure,
  taxCodesOn,
  validatePack,
} from '../../src/index.ts';
import { BASE_FACTS, SE_BUYER_FIELD_CASES, SE_MENTION_CASES } from './se-mention-cases.ts';
import { SE_RETURN_CASES } from './se-return-cases.ts';

/** The day the rates of this file are asked for: each expected rate below is the one in force on it. */
const DAY = '2026-12-08';

const ABBR: Record<string, string> = {
  standard: 'STD',
  reduced: 'RED',
  reduced2: 'RED2',
  super_reduced: 'SRED',
  parking: 'PARK',
};

const SALES = ['S25', 'S12', 'S6', 'Z', 'E', 'AE', 'K', 'G', 'O'];
const APPLIES: Record<string, string> = {
  S25: 'both',
  S12: 'both',
  S6: 'both',
  Z: 'both',
  E: 'both',
  AE: 'sales',
  K: 'sales',
  G: 'sales',
  O: 'sales',
};
const RATE_CLASS: Record<number, string> = { 25: 'standard', 12: 'reduced', 6: 'reduced2' };
const PURCHASE: Record<string, { kind: string; rateClass: string }> = {};
for (const [prefix, kind, rates] of [
  ['PEG', 'eu_goods', [25, 12, 6]],
  ['PES', 'eu_services', [25, 12, 6]],
  ['PNS', 'non_eu_services', [25, 12, 6]],
  ['PRG', 'domestic_reverse_goods', [25]],
  ['PRS', 'domestic_reverse_services', [25]],
  ['PIM', 'import', [25, 12, 6]],
] as const) {
  for (const r of rates) PURCHASE[`${prefix}${r}`] = { kind, rateClass: RATE_CLASS[r] as string };
}

/** The nine sales codes as they must stand on `DAY`, written out here and not read from the pack. */
const SALES_FACTS: {
  code: string;
  category: string;
  rateClass: string;
  rate: string;
  exemptionCode?: string;
  exemptionText?: { sv: string; en: string };
}[] = [
  { code: 'S25', category: 'S', rateClass: 'standard', rate: '25' },
  { code: 'S12', category: 'S', rateClass: 'reduced', rate: '12' },
  { code: 'S6', category: 'S', rateClass: 'reduced2', rate: '6' },
  { code: 'Z', category: 'Z', rateClass: 'zero', rate: '0' },
  {
    code: 'E',
    category: 'E',
    rateClass: 'none',
    rate: '0',
    exemptionCode: 'VATEX-EU-132',
    exemptionText: {
      sv: 'Undantagen från skatteplikt enligt mervärdesskattelagen (2023:200)',
      en: 'Exempt from VAT under the Swedish VAT Act (2023:200)',
    },
  },
  {
    code: 'AE',
    category: 'AE',
    rateClass: 'none',
    rate: '0',
    exemptionCode: 'VATEX-EU-AE',
    exemptionText: { sv: 'Omvänd betalningsskyldighet', en: 'Reverse charge' },
  },
  {
    code: 'K',
    category: 'K',
    rateClass: 'none',
    rate: '0',
    exemptionCode: 'VATEX-EU-IC',
    exemptionText: {
      sv: 'Gemenskapsintern varuleverans, artikel 138 i mervärdesskattedirektivet',
      en: 'Intra-Community supply of goods, Article 138 of the VAT Directive',
    },
  },
  {
    code: 'G',
    category: 'G',
    rateClass: 'none',
    rate: '0',
    exemptionCode: 'VATEX-EU-G',
    exemptionText: {
      sv: 'Export av varor utanför EU, undantagen från skatteplikt',
      en: 'Export of goods outside the EU, exempt from VAT',
    },
  },
  {
    code: 'O',
    category: 'O',
    rateClass: 'none',
    rate: '0',
    exemptionCode: 'VATEX-EU-O',
    exemptionText: {
      sv: 'Omsättning utanför Sverige, ingen svensk moms',
      en: 'Supply outside Sweden, not subject to Swedish VAT',
    },
  },
];

function shippedSe(): CountryPack {
  const found = PACKS.find((p) => (p as { id?: unknown }).id === 'se');
  if (found === undefined) throw new Error('PACKS has no se entry');
  return found as CountryPack;
}

const RAW = shippedSe();
const answer = packFor('SE');
if (!answer.ok) throw new Error(`no SE pack: ${answer.reason}`);
const SE: CountryPack = answer.pack;
const CODES = RAW.tax?.codes ?? [];
const codeOf = (code: string) => {
  const found = CODES.find((c) => c.code === code);
  if (found === undefined) throw new Error(`se has no code ${code}`);
  return found;
};

function dayBefore(day: string): string {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

/** Every rate row of every code: the day before it (the earlier rate or null) and the day itself. */
const RATE_CASES = CODES.flatMap((c) =>
  (c.rates ?? []).flatMap((r, i) => [
    {
      code: c.code,
      day: dayBefore(r.validFrom),
      want: i === 0 ? null : (c.rates?.[i - 1]?.rate ?? null),
    },
    { code: c.code, day: r.validFrom, want: r.rate },
  ]),
);

const FOREIGN = SE.tax?.foreign ?? [];

describe('Swedish tax codes', () => {
  it.each(RATE_CASES)('rate $code $day', ({ code, day, want }) => {
    expect(rateOn(codeOf(code), day)).toBe(want);
  });

  it.each(FOREIGN.map((f) => ({ cc: f.country, rateClass: f.rateClass })))(
    'OSS $cc $rateClass',
    ({ cc, rateClass }) => {
      const entry = FOREIGN.find((f) => f.country === cc && f.rateClass === rateClass);
      expect(entry).toBeDefined();
      const found = findTaxCode(SE, '2026-12-08')(cc, { rateClass: rateClass as never });
      const abbr = ABBR[rateClass] as string;
      expect(found?.code).toBe(`OSS_${cc}_${abbr}`);
      expect(found?.id).toBe(`se:OSS_${cc}_${abbr}`);
      expect(found?.rate).toBe(rateOn({ rates: entry?.rates } as never, '2026-12-08'));
      expect(found?.category).toBe('S');
      expect(found?.country).toBe(cc);
    },
  );

  it('the foreign rates come from the eu layer: 26 states, none of Sweden, no own foreign list', () => {
    expect(RAW.tax?.foreign).toBeUndefined();
    expect(new Set(FOREIGN.map((f) => f.country)).size).toBe(26);
    expect(FOREIGN.some((f) => f.country === 'SE')).toBe(false);
    expect(FOREIGN.every((f) => f.rateClass in ABBR)).toBe(true);
  });

  it('is a sound country pack of Sweden extending eu, registered after it', () => {
    expect(PACKS.map((p) => (p as { id: unknown }).id)).toEqual(['eu', 'se', 'us']);
    expect(validatePack(RAW)).toEqual([]);
    expect(validatePack(SE)).toEqual([]);
    expect([RAW.format, RAW.id, RAW.kind, RAW.countries, RAW.extends]).toEqual([
      1,
      'se',
      'country',
      ['SE'],
      ['eu'],
    ]);
    expect(RAW.name).toEqual({ en: 'Sweden', sv: 'Sverige' });
    expect(resolvePack('se')).toBe(SE);
    expect(resolvePack('eu')?.kind).toBe('layer');
    expect(SE.extends).toBeUndefined();
  });

  it('names its sources and its check day', () => {
    const topics = RAW.sources.map((s) => s.topic);
    expect(topics).toContain('Swedish VAT rates');
    expect(topics).toContain('Swedish purchase codes');
    const latest = RAW.sources.map((s) => s.readOn).sort()[RAW.sources.length - 1];
    expect(RAW.checkedOn).toBe(latest);
    for (const s of RAW.sources) {
      const read = s.url?.startsWith('https://') === true || (s.note ?? '').includes('from memory');
      expect(read, s.topic).toBe(true);
    }
  });

  it('has the regime, engine, schemes and defaults, and no provider, classes, regions or nexus', () => {
    const tax = RAW.tax;
    expect(tax?.regime).toBe('eu_vat');
    expect(tax?.engine).toBe('pack');
    expect(tax?.registrationSchemes).toEqual(['vat', 'oss']);
    expect(tax?.defaults).toEqual({ sales: 'S25', purchases: 'S25' });
    for (const key of ['provider', 'taxClasses', 'regions', 'nexus', 'foreign']) {
      expect(Object.hasOwn(tax ?? {}, key)).toBe(false);
    }
  });

  it('holds the nine sales codes and the fourteen purchase codes, and no other', () => {
    expect(CODES.map((c) => c.code).sort()).toEqual([...SALES, ...Object.keys(PURCHASE)].sort());
    expect(Object.keys(PURCHASE)).toHaveLength(14);
    for (const c of CODES) {
      expect(typeof c.name.sv).toBe('string');
      expect(typeof c.name.en).toBe('string');
    }
  });

  it.each(SALES_FACTS)(
    'sales code $code: its category, rate class, exemption code, text and rate on 2026-12-08',
    (want) => {
      const own = codeOf(want.code);
      expect(own.category).toBe(want.category);
      expect(own.rateClass).toBe(want.rateClass);
      expect(own.exemptionCode).toBe(want.exemptionCode);
      expect(own.exemptionText).toEqual(want.exemptionText);
      expect(rateOn(own, DAY)).toBe(want.rate);
    },
  );

  it('states the facts of every sales code of the pack and of no other', () => {
    expect(SALES_FACTS.map((f) => f.code)).toEqual(SALES);
    const sales = CODES.filter((c) => c.purchaseKind === undefined).map((c) => c.code);
    expect(sales.sort()).toEqual([...SALES].sort());
  });

  it.each(SALES)('sales code %s applies to %s as the design says', (code) => {
    expect(codeOf(code).appliesTo).toBe(APPLIES[code]);
    expect(codeOf(code).purchaseKind).toBeUndefined();
  });

  it('S12 and S6 have no row from the food VAT cut (a re-coding of products, not a rate)', () => {
    for (const code of ['S12', 'S6']) {
      const rows = codeOf(code).rates ?? [];
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(
          r.validFrom < '2026-04-01' || r.validFrom > '2028-01-01',
          `${code} ${r.validFrom}`,
        ).toBe(true);
      }
      expect(rateOn(codeOf(code), '2026-04-01')).toBe(code === 'S12' ? '12' : '6');
      expect(rateOn(codeOf(code), '2028-01-01')).toBe(code === 'S12' ? '12' : '6');
    }
  });

  it.each(Object.entries(PURCHASE))(
    'purchase code %s is a self-assessed AE code of its kind and rate class',
    (code, want) => {
      const c = codeOf(code);
      expect(c.category).toBe('AE');
      expect(c.rateClass).toBe(want.rateClass);
      expect(c.appliesTo).toBe('purchases');
      expect(c.exemptionCode).toBe('VATEX-EU-AE');
      expect(c.purchaseKind).toBe(want.kind);
      expect(rateOn(c, DAY)).toBe('0');
      expect(c.rates).toEqual([{ validFrom: '2000-01-01', rate: '0' }]);
      expect(c.name.sv).toContain('%');
      expect(c.name.en).toContain('%');
    },
  );

  it('names a purchase code in Swedish and English', () => {
    expect(codeOf('PEG25').name).toEqual({
      sv: 'Inköp av varor från annat EU-land, 25 %',
      en: 'Purchase of goods from another EU country, 25 %',
    });
  });

  it('taxCodesOn answers the codes of each side on 2026-12-08, with their kinds', () => {
    const sales = taxCodesOn(SE, DAY, 'sales');
    expect(sales.map((c) => c.code)).toEqual(SALES);
    expect(sales.map((c) => c.rate)).toEqual(['25', '12', '6', '0', '0', '0', '0', '0', '0']);
    const purchases = taxCodesOn(SE, DAY, 'purchases');
    expect(purchases.map((c) => c.code).sort()).toEqual(
      ['S25', 'S12', 'S6', 'Z', 'E', ...Object.keys(PURCHASE)].sort(),
    );
    expect(purchases.find((c) => c.code === 'PRS25')?.purchaseKind).toBe(
      'domestic_reverse_services',
    );
    expect(purchases.find((c) => c.code === 'S25')?.purchaseKind).toBeUndefined();
    expect(taxCodesOn(SE, DAY).length).toBe(CODES.length);
    expect(taxCodesOn(SE, '1999-12-31')).toEqual([]);
    expect(sales.every((c) => c.country === 'SE' && c.packId === 'se')).toBe(true);
  });

  it('exemptions list the five reasons, each in the VATEX list, in Swedish and English', () => {
    const list = RAW.tax?.exemptions ?? [];
    const want: Record<string, string[]> = {
      'VATEX-EU-132': ['E'],
      'VATEX-EU-AE': ['AE'],
      'VATEX-EU-IC': ['K'],
      'VATEX-EU-G': ['G'],
      'VATEX-EU-O': ['O'],
    };
    for (const [exemptionCode, categories] of Object.entries(want)) {
      const e = list.find((x) => x.exemptionCode === exemptionCode);
      expect(e, exemptionCode).toBeDefined();
      expect(e?.categories).toEqual(categories);
    }
    expect(new Set(list.map((e) => e.id)).size).toBe(list.length);
    for (const e of list) {
      expect(EXEMPTION_CODES).toContain(e.exemptionCode);
      expect(typeof e.text.sv).toBe('string');
      expect(typeof e.text.en).toBe('string');
    }
  });

  it('findTaxCode answers the own codes by rate class and by category', () => {
    const find = findTaxCode(SE, DAY);
    const byRate: [string, string][] = [
      ['standard', 'S25'],
      ['reduced', 'S12'],
      ['reduced2', 'S6'],
    ];
    for (const [rateClass, code] of byRate) {
      const got = find('SE', { rateClass: rateClass as never });
      expect([got?.code, got?.id]).toEqual([code, `se:${code}`]);
    }
    for (const category of ['Z', 'E', 'AE', 'K', 'G', 'O']) {
      const got = find('SE', { category: category as never });
      expect([got?.code, got?.category]).toEqual([category, category]);
    }
    // A purchase code never answers a sales lookup.
    expect(find('SE', { category: 'AE' as never })?.code).toBe('AE');
    expect(find('SE', { rateClass: 'standard' as never })?.purchaseKind).toBeUndefined();
    expect(find('SE', { category: 'L' as never })).toBeNull();
  });

  describe('determineTax with the codes of se', () => {
    const find = findTaxCode(SE, DAY);
    const seller: DetermineInput['seller'] = {
      country: 'SE',
      registrations: [
        { country: 'SE', scheme: 'vat' },
        { country: 'SE', scheme: 'oss' },
      ],
    };
    const decide = (
      buyer: DetermineInput['buyer'],
      supply: 'goods' | 'services',
      by: { rateClass: string } | { category: string },
      sellerOf: DetermineInput['seller'] = seller,
    ) => {
      const chosen = find('SE', by as never);
      if (chosen === null || chosen === undefined) throw new Error('no chosen code');
      const res = determineTax({ seller: sellerOf, buyer, supply, chosen, find });
      return res.ok ? [res.reason, res.code.code, res.code.rate] : [res.issue];
    };
    const consumer = (country: string): DetermineInput['buyer'] => ({
      country,
      vatNumber: null,
      vatValid: null,
    });

    it('a domestic sale is S25', () => {
      expect(decide(consumer('SE'), 'goods', { rateClass: 'standard' })).toEqual([
        'domestic',
        'S25',
        '25',
      ]);
    });

    it('a consumer in DE is OSS_DE_STD at 19, in FR with S12 OSS_FR_RED', () => {
      expect(decide(consumer('DE'), 'goods', { rateClass: 'standard' })).toEqual([
        'oss',
        'OSS_DE_STD',
        '19',
      ]);
      const fr = FOREIGN.find((f) => f.country === 'FR' && f.rateClass === 'reduced');
      expect(decide(consumer('FR'), 'goods', { rateClass: 'reduced' })).toEqual([
        'oss',
        'OSS_FR_RED',
        rateOn({ rates: fr?.rates } as never, DAY),
      ]);
    });

    it('a business in DE buying goods is K and services AE', () => {
      const business: DetermineInput['buyer'] = {
        country: 'DE',
        vatNumber: 'DE123456789',
        vatValid: true,
      };
      expect(decide(business, 'goods', { rateClass: 'standard' })).toEqual([
        'intra_eu_goods',
        'K',
        '0',
      ]);
      expect(decide(business, 'services', { rateClass: 'standard' })).toEqual([
        'reverse_charge',
        'AE',
        '0',
      ]);
    });

    it('goods to US are G, services to a business outside the EU are O', () => {
      expect(decide(consumer('US'), 'goods', { rateClass: 'standard' })).toEqual([
        'export',
        'G',
        '0',
      ]);
      const business: DetermineInput['buyer'] = {
        country: 'US',
        vatNumber: 'US-12-3456789',
        vatValid: null,
      };
      expect(decide(business, 'services', { rateClass: 'standard' })).toEqual([
        'outside_scope',
        'O',
        '0',
      ]);
    });

    it('without the oss registration a consumer in DE is served at S25', () => {
      const vatOnly: DetermineInput['seller'] = {
        country: 'SE',
        registrations: [{ country: 'SE', scheme: 'vat' }],
      };
      expect(decide(consumer('DE'), 'goods', { rateClass: 'standard' }, vatOnly)).toEqual([
        'domestic',
        'S25',
        '25',
      ]);
    });
  });
});

describe('Swedish chart se-bas', () => {
  const chart = RAW.chart;
  if (chart === undefined) throw new Error('se has no chart');
  const accounts = chart.accounts;
  const byNumber = new Map(accounts.map((a) => [a.number, a]));
  const account = (n: string | undefined) => {
    const found = n === undefined ? undefined : byNumber.get(n);
    if (found === undefined) throw new Error(`se-bas has no account ${n}`);
    return found;
  };
  const crl = chart.classReportLines ?? [];
  const longest = (n: string) =>
    crl.filter((x) => n.startsWith(x.prefix)).sort((a, b) => b.prefix.length - a.prefix.length)[0];

  /** The kinds T18L's `role_kind` accepts for each role (autobuild/steps/T14SS03.md). */
  const ROLE_KINDS: Record<string, AccountKind[]> = {
    receivables: ['asset'],
    bank: ['asset'],
    card: ['asset'],
    cash: ['asset'],
    other_payment: ['asset'],
    sales_goods: ['income'],
    sales_services: ['income'],
    sales_goods_eu: ['income'],
    sales_services_eu: ['income'],
    sales_export: ['income'],
    sales_exempt: ['income'],
    output_vat: ['liability'],
    input_vat: ['asset', 'liability'],
    vat_settlement: ['liability', 'asset'],
    fx_gain: ['income'],
    fx_loss: ['expense'],
    rounding: ['expense', 'income'],
    retained_earnings: ['equity'],
    year_result: ['equity'],
    opening_balance: ['equity'],
    inventory: ['asset'],
    cogs: ['expense'],
    stock_adjustment: ['expense'],
    payables: ['liability'],
    purchases_goods: ['expense'],
    purchases_services: ['expense'],
    grni: ['liability'],
    purchase_variance: ['expense'],
  };
  const ROLE_LINES: Record<string, ReportLineKey> = {
    receivables: 'bs.assets.receivables',
    bank: 'bs.assets.cash',
    cash: 'bs.assets.cash',
    sales_goods: 'pl.revenue',
    sales_services: 'pl.revenue',
    sales_goods_eu: 'pl.revenue',
    sales_services_eu: 'pl.revenue',
    sales_export: 'pl.revenue',
    sales_exempt: 'pl.revenue',
    output_vat: 'bs.vat.output',
    input_vat: 'bs.vat.input',
    vat_settlement: 'bs.vat.settlement',
    payables: 'bs.liabilities.payables',
    retained_earnings: 'bs.equity.retained',
    year_result: 'bs.equity.result',
    inventory: 'bs.assets.inventory',
    cogs: 'pl.goods',
    purchases_goods: 'pl.goods',
  };
  /** The BAS accounts of the self-assessed purchase codes (the brief's orientation, from memory). */
  const REVERSE: Record<string, { reverseOutput: string; reverseInput: string }> = {};
  for (const [prefix, outs] of [
    ['PEG', ['2614', '2624', '2634']],
    ['PES', ['2614', '2624', '2634']],
    ['PNS', ['2614', '2624', '2634']],
    ['PIM', ['2615', '2625', '2635']],
  ] as const) {
    [25, 12, 6].forEach((r, i) => {
      REVERSE[`${prefix}${r}`] = { reverseOutput: outs[i] as string, reverseInput: '2645' };
    });
  }
  REVERSE.PRG25 = { reverseOutput: '2617', reverseInput: '2647' };
  REVERSE.PRS25 = { reverseOutput: '2617', reverseInput: '2647' };

  it('is clean: validatePack of the PACKS entry and of the resolved pack', () => {
    expect(validatePack(RAW)).toEqual([]);
    expect(validatePack(SE)).toEqual([]);
    expect(SE.chart).toEqual(chart);
    expect([chart.id, chart.statementLayout, chart.reportLabels]).toEqual([
      'se-bas',
      'by_nature',
      undefined,
    ]);
    expect(chart.name.sv).not.toBe(chart.name.en);
  });

  it('has about 90 accounts of classes 1 to 8 with unique four-digit numbers, no 8999', () => {
    expect(accounts.length).toBeGreaterThanOrEqual(80);
    expect(accounts.length).toBeLessThanOrEqual(110);
    expect(byNumber.size).toBe(accounts.length);
    expect(byNumber.has('8999')).toBe(false);
    for (const a of accounts) expect(a.number).toMatch(/^[1-8][0-9]{3}$/);
    const classes = new Set(accounts.map((a) => a.number[0]));
    expect([...classes].sort()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
  });

  it.each(accounts.map((a) => a.number))(
    'account %s: names, kind on its line, SRU code, tax code',
    (n) => {
      const a = account(n);
      expect(a.name.sv.trim()).not.toBe('');
      expect(a.name.en.trim()).not.toBe('');
      expect(a.name.sv).not.toBe(a.name.en);
      expect(REPORT_LINE_KINDS[a.reportLine as ReportLineKey]).toContain(a.kind);
      expect(a.sruCode).toMatch(/^7[2-5][0-9]{2}$/);
      // Balance-sheet accounts sum into the INK2R balance lines (72xx, 73xx), the rest into 74xx, 75xx.
      if (a.reportLine.startsWith('bs.')) expect(Number(a.sruCode)).toBeLessThan(7400);
      else expect(Number(a.sruCode)).toBeGreaterThanOrEqual(7400);
      if (a.taxCode !== undefined) expect(CODES.map((c) => c.code)).toContain(a.taxCode);
    },
  );

  it('ties BAS accounts to their one code', () => {
    const tied = Object.fromEntries(
      accounts.filter((a) => a.taxCode !== undefined).map((a) => [a.number, a.taxCode]),
    );
    expect(tied).toMatchObject({
      '2611': 'S25',
      '2621': 'S12',
      '2631': 'S6',
      '3001': 'S25',
      '3002': 'S12',
      '3003': 'S6',
      '3004': 'E',
      '3105': 'G',
      '3108': 'K',
      '3305': 'O',
      '3308': 'AE',
      '4515': 'PEG25',
      '4535': 'PES25',
      '4531': 'PNS25',
      '4415': 'PRG25',
      '4425': 'PRS25',
      '4545': 'PIM25',
    });
    // An account booked by several codes (2614, 2641, 2645) names none.
    for (const n of ['2614', '2617', '2641', '2645', '2647', '2650']) {
      expect(account(n).taxCode).toBeUndefined();
    }
  });

  it.each([...ACCOUNT_ROLE_KEYS])(
    'role %s maps to an account of a kind the ledger accepts',
    (role) => {
      const a = account(chart.roles[role]);
      expect(ROLE_KINDS[role]).toContain(a.kind);
      const line = ROLE_LINES[role];
      if (line !== undefined) expect(a.reportLine).toBe(line);
    },
  );

  it('maps every role key and no other', () => {
    expect(Object.keys(chart.roles).sort()).toEqual([...ACCOUNT_ROLE_KEYS].sort());
    expect(Object.keys(ROLE_KINDS).sort()).toEqual([...ACCOUNT_ROLE_KEYS].sort());
    expect(chart.roles).toMatchObject({
      receivables: '1510',
      card: '1580',
      cash: '1910',
      bank: '1930',
      inventory: '1460',
      payables: '2440',
      vat_settlement: '2650',
      retained_earnings: '2091',
      year_result: '2099',
      sales_goods: '3001',
      sales_services: '3041',
      sales_exempt: '3004',
      sales_export: '3105',
      sales_services_eu: '3308',
      rounding: '3740',
      fx_gain: '3960',
      fx_loss: '7960',
    });
    expect(chart.roles.output_vat).toBe(chart.taxAccounts.S25?.output);
    expect(chart.roles.input_vat).toBe(chart.taxAccounts.S25?.input);
  });

  it('has a tax-account key for each of the 23 codes and no other', () => {
    expect(Object.keys(chart.taxAccounts).sort()).toEqual(CODES.map((c) => c.code).sort());
    expect(Object.keys(chart.taxAccounts)).toHaveLength(23);
  });

  it('books S25, S12 and S6 to three output accounts and the input account', () => {
    const want: Record<string, string> = { S25: '2611', S12: '2621', S6: '2631' };
    for (const [code, output] of Object.entries(want)) {
      expect(chart.taxAccounts[code]).toEqual({ output, input: '2641' });
      expect(account(output).reportLine).toBe('bs.vat.output');
      expect(account(output).kind).toBe('liability');
    }
    expect(account('2641').reportLine).toBe('bs.vat.input');
  });

  it.each(Object.keys(REVERSE))(
    'self-assessed %s books reverse output and reverse input only',
    (code) => {
      const entry = chart.taxAccounts[code];
      expect(entry).toEqual(REVERSE[code]);
      expect(account(entry?.reverseOutput).reportLine).toBe('bs.vat.output');
      expect(account(entry?.reverseInput).reportLine).toBe('bs.vat.input');
    },
  );

  it('uses three reverse-output accounts within each of PEG, PES, PNS and PIM', () => {
    for (const prefix of ['PEG', 'PES', 'PNS', 'PIM']) {
      const outs = [25, 12, 6].map((r) => chart.taxAccounts[`${prefix}${r}`]?.reverseOutput);
      expect(new Set(outs).size, prefix).toBe(3);
    }
  });

  it.each(['Z', 'E', 'AE', 'K', 'G', 'O'])('%s books no VAT', (code) => {
    expect(chart.taxAccounts[code]).toEqual({});
  });

  it('has one OSS output VAT account and one OSS sales account, and no OSS code key', () => {
    const named = accounts.filter((a) => /\bOSS\b/.test(a.name.en));
    const vat = named.filter((a) => a.reportLine === 'bs.vat.output' && a.kind === 'liability');
    const sales = named.filter((a) => a.reportLine === 'pl.revenue' && a.kind === 'income');
    expect(vat.map((a) => a.number)).toEqual(['2619']);
    expect(sales.map((a) => a.number)).toEqual(['3106']);
    expect(named).toHaveLength(2);
    const swedishOutputs = ['S25', 'S12', 'S6'].map((c) => chart.taxAccounts[c]?.output);
    expect(swedishOutputs).not.toContain('2619');
    expect(account('2619').taxCode).toBeUndefined();
    expect(account('3106').taxCode).toBeUndefined();
    expect(Object.keys(chart.taxAccounts).some((k) => k.startsWith('OSS_'))).toBe(false);
  });

  it('classReportLines: unique prefixes of one to four digits, classes 1 to 8, kinds on their lines', () => {
    expect(new Set(crl.map((x) => x.prefix)).size).toBe(crl.length);
    for (const x of crl) {
      expect(x.prefix).toMatch(/^[1-8][0-9]{0,3}$/);
      expect(REPORT_LINE_KINDS[x.reportLine as ReportLineKey]).toContain(x.kind);
    }
  });

  it.each(accounts.map((a) => a.number))(
    'classReportLines: the longest prefix of %s gives its kind and line',
    (n) => {
      const a = account(n);
      const x = longest(n);
      expect([x?.kind, x?.reportLine]).toEqual([a.kind, a.reportLine]);
    },
  );

  it('classReportLines covers every BAS group 10 to 84, 88 and 89 with a one- or two-digit prefix', () => {
    const groups: string[] = [];
    for (let g = 10; g <= 84; g++) groups.push(String(g));
    groups.push('88', '89');
    for (const g of groups) {
      expect(
        crl.some((x) => x.prefix.length <= 2 && g.startsWith(x.prefix)),
        `group ${g}`,
      ).toBe(true);
    }
  });

  it('gives an imported account its line by prefix', () => {
    const cases: [string, string, string][] = [
      ['1250', 'asset', 'bs.assets.tangible'],
      ['1659', 'asset', 'bs.vat.settlement'],
      ['2085', 'equity', 'bs.equity.capital'],
      ['2097', 'equity', 'bs.equity.retained'],
      ['2099', 'equity', 'bs.equity.result'],
      ['2448', 'liability', 'bs.liabilities.payables'],
      ['2616', 'liability', 'bs.vat.output'],
      ['2660', 'liability', 'bs.liabilities.tax'],
      ['3540', 'income', 'pl.revenue'],
      ['3911', 'income', 'pl.other_income'],
      ['6420', 'expense', 'pl.external'],
      ['7720', 'expense', 'pl.depreciation'],
      ['7970', 'expense', 'pl.other_operating'],
      ['8819', 'income', 'pl.appropriations'],
      ['8820', 'expense', 'pl.appropriations'],
    ];
    for (const [n, kind, line] of cases) {
      const x = longest(n);
      expect([n, x?.kind, x?.reportLine]).toEqual([n, kind, line]);
    }
  });

  it('names its source, read from memory', () => {
    const src = RAW.sources.find((s) => s.topic === 'BAS chart of accounts');
    expect(src?.note).toContain('from memory');
    expect(RAW.checkedOn).toBe(src?.readOn);
  });
});

describe('Swedish VAT return', () => {
  /** The boxes of form SKV 4700 in the order of the form: sections A, B, C, D, H, I, E, F, G. */
  const BOXES = [
    '05',
    '10',
    '11',
    '12',
    '20',
    '21',
    '22',
    '23',
    '24',
    '30',
    '31',
    '32',
    '50',
    '60',
    '61',
    '62',
    '35',
    '36',
    '39',
    '40',
    '42',
    '48',
    '49',
  ];
  const SALES_BOXES = ['05', '10', '11', '12', '30', '31', '32', '60', '61', '62'];
  const PURCHASE_BOXES = ['20', '21', '22', '23', '24', '50', '48'];
  const EXEMPT_BOXES = ['35', '36', '39', '40', '42'];
  const def = reportOf(SE, 'se-vat-return');
  if (def === null || def.kind !== 'tax_return')
    throw new Error('se has no tax return se-vat-return');
  const RETURN: Extract<ReportDef, { kind: 'tax_return' }> = def;

  /** Every box of the return, a box missing from `expected` being 0. */
  const full = (expected: Partial<Record<string, number>>): Record<string, number> =>
    Object.fromEntries(BOXES.map((b) => [b, expected[b] ?? 0]));

  /** `evaluateTaxReport` of `reportOf(packFor('SE').pack, 'se-vat-return')` in SEK, box -> öre. */
  function boxes(figures: TaxFigure[]): Record<string, number> {
    const lines = evaluateTaxReport(RETURN, figures, 'SEK');
    return Object.fromEntries(lines.map((l) => [l.box, l.amount]));
  }

  /** The boxes other than 49 that a figure moves. */
  function placed(figure: TaxFigure): Record<string, number> {
    const all = boxes([figure]);
    return Object.fromEntries(Object.entries(all).filter(([b, n]) => b !== '49' && n !== 0));
  }

  const of = (code: string, role: TaxFigure['role'], amount: number): TaxFigure => {
    const c = codeOf(code);
    return {
      taxCode: c.code,
      category: c.category,
      rateClass: c.rateClass,
      purchaseKind: c.purchaseKind ?? null,
      role,
      amount,
    };
  };

  it.each(SE_RETURN_CASES)('$name', ({ figures, expected }) => {
    expect(boxes(figures)).toEqual(full(expected));
  });

  it('has at least 40 cases with unique names of at most 40 characters, every box used', () => {
    expect(SE_RETURN_CASES.length).toBeGreaterThanOrEqual(40);
    const names = SE_RETURN_CASES.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n.length, n).toBeLessThanOrEqual(40);
    for (const b of BOXES) {
      expect(
        SE_RETURN_CASES.some((c) => (c.expected[b] ?? 0) !== 0),
        `box ${b}`,
      ).toBe(true);
    }
    for (const c of SE_RETURN_CASES) {
      for (const [b, n] of Object.entries(c.expected)) {
        expect(BOXES, `${c.name} box ${b}`).toContain(b);
        expect(Number.isInteger((n as number) / 100), `${c.name} box ${b}`).toBe(true);
      }
    }
  });

  it('is the one own report of se; the resolved pack adds ec-sales-list of eu', () => {
    expect((RAW.reports ?? []).map((r) => [r.id, r.kind])).toEqual([
      ['se-vat-return', 'tax_return'],
    ]);
    expect((SE.reports ?? []).map((r) => r.id).sort()).toEqual(['ec-sales-list', 'se-vat-return']);
    expect(reportOf(SE, 'tax_return')).toEqual(RETURN);
  });

  it('has the name, periods and rounding of the return', () => {
    expect(RETURN.name.sv).toBe('Momsdeklaration (SKV 4700)');
    expect(RETURN.name.en).toBe('VAT return (SKV 4700)');
    expect(RETURN.periods).toEqual(['month', 'quarter', 'year']);
    expect(RETURN.rounding).toBe('whole_units_toward_zero');
  });

  it('lists the boxes of SKV 4700 in the order of the form, each labelled in Swedish and English', () => {
    expect(RETURN.boxes.map((b) => b.box)).toEqual(BOXES);
    for (const b of RETURN.boxes) {
      expect(b.label.sv?.trim(), b.box).toBeTruthy();
      expect(b.label.en?.trim(), b.box).toBeTruthy();
    }
    const not = ['06', '07', '08', '37', '38', '41'];
    for (const b of not)
      expect(
        RETURN.boxes.some((x) => x.box === b),
        b,
      ).toBe(false);
  });

  it('sums sales boxes as credits and purchase boxes as debits', () => {
    const sign = (b: BoxDef): string => ('sign' in b ? b.sign : 'formula');
    for (const b of RETURN.boxes) {
      if (SALES_BOXES.includes(b.box) || EXEMPT_BOXES.includes(b.box))
        expect(sign(b), b.box).toBe('credit');
      else if (PURCHASE_BOXES.includes(b.box)) expect(sign(b), b.box).toBe('debit');
      else expect([b.box, sign(b)]).toEqual(['49', 'formula']);
    }
  });

  it('box 49 adds 10 to 12, 30 to 32 and 60 to 62 and subtracts 48', () => {
    const b49 = RETURN.boxes.find((b) => b.box === '49');
    expect(b49 && 'formula' in b49 ? b49.formula : null).toEqual({
      add: ['10', '11', '12', '30', '31', '32', '60', '61', '62'],
      subtract: ['48'],
    });
  });

  it('places the sales base and VAT of every sales code', () => {
    const base: Record<string, string> = {
      S25: '05',
      S12: '05',
      S6: '05',
      Z: '42',
      E: '42',
      AE: '39',
      K: '35',
      G: '36',
      O: '40',
    };
    const vat: Record<string, string> = { S25: '10', S12: '11', S6: '12' };
    for (const code of SALES) {
      expect([code, placed(of(code, 'sales_base', -10000))]).toEqual([
        code,
        { [base[code] as string]: 10000 },
      ]);
      const box = vat[code];
      if (box !== undefined) {
        expect([code, placed(of(code, 'sales_tax', -2500))]).toEqual([code, { [box]: 2500 }]);
      }
      expect([code, placed(of(code, 'purchase_tax', 2500))]).toEqual([code, { '48': 2500 }]);
      // A domestic purchase's base is in no box.
      expect([code, placed(of(code, 'purchase_base', 10000))]).toEqual([code, {}]);
    }
  });

  it('places the base, the self-assessed output VAT and the input VAT of every purchase code', () => {
    const base: Record<string, string> = {
      eu_goods: '20',
      eu_services: '21',
      non_eu_services: '22',
      domestic_reverse_goods: '23',
      domestic_reverse_services: '24',
      import: '50',
    };
    const out: Record<string, string> = { standard: '30', reduced: '31', reduced2: '32' };
    const imp: Record<string, string> = { standard: '60', reduced: '61', reduced2: '62' };
    expect(Object.keys(PURCHASE)).toHaveLength(14);
    for (const [code, { kind, rateClass }] of Object.entries(PURCHASE)) {
      expect([code, placed(of(code, 'purchase_base', 10000))]).toEqual([
        code,
        { [base[kind] as string]: 10000 },
      ]);
      const own = (kind === 'import' ? imp : out)[rateClass] as string;
      expect([code, placed(of(code, 'sales_tax', -2500))]).toEqual([code, { [own]: 2500 }]);
      expect([code, placed(of(code, 'purchase_tax', 2500))]).toEqual([code, { '48': 2500 }]);
    }
  });

  it('lands every code of tax.json in a box', () => {
    expect(CODES).toHaveLength(SALES.length + Object.keys(PURCHASE).length);
    for (const c of CODES) {
      const role = c.purchaseKind === undefined ? 'sales_base' : 'purchase_base';
      const amount = role === 'sales_base' ? -10000 : 10000;
      expect(Object.keys(placed(of(c.code, role, amount))), c.code).toHaveLength(1);
    }
  });

  it('names its source, read from memory', () => {
    const src = RAW.sources.find((s) => s.topic === 'SKV 4700 VAT return');
    expect(src?.note).toContain('from memory');
    expect(RAW.checkedOn).toBe(src?.readOn);
    expect(RAW.version.slice(0, 10) >= RAW.checkedOn).toBe(true);
  });
});

describe('Swedish invoice rules and defaults', () => {
  const LOCALE = {
    language: 'sv',
    numberLocale: 'sv-SE',
    dateFormat: 'YYYY-MM-DD',
    currency: 'SEK',
    timeZone: 'Europe/Stockholm',
    weekStart: 1,
  };

  it('has the locale, fiscal year, e-invoice format and export', () => {
    expect(RAW.locale).toEqual(LOCALE);
    expect(RAW.fiscalYear).toEqual({
      defaultStartMonth: 1,
      allowedStartMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    });
    expect(RAW.einvoice).toEqual({
      formats: ['peppol-bis-billing-3'],
      default: 'peppol-bis-billing-3',
    });
    expect(RAW.exports).toEqual(['sie4']);
  });

  it('answers the workspace defaults', () => {
    expect(defaultsOf(SE)).toEqual({
      currency: 'SEK',
      timeZone: 'Europe/Stockholm',
      fiscalYearStartMonth: 1,
      locale: LOCALE,
    });
  });

  it('numbers gap-free per entity and fiscal year in one series with credit notes', () => {
    expect(RAW.invoice?.numbering).toEqual({
      gapFree: true,
      perEntity: true,
      perFiscalYear: true,
      suggestedPattern: 'INV-{ENTITY}-{FY}-{seq:6}',
      creditNotes: 'same_series',
    });
  });

  it('requires the four seller fields', () => {
    expect(RAW.invoice?.requiredSellerFields).toEqual([
      'vatNumber',
      'registrationNumber',
      'legalName',
      'address',
    ]);
  });

  it('has the two Swedish mentions, in Swedish and English', () => {
    const own = RAW.invoice?.legalMentions ?? [];
    expect(own.map((m) => m.id)).toEqual(['se-f-skatt', 'se-reverse-charge']);
    expect(own[0]?.when).toEqual({ fact: 'sellerFTax', eq: true });
    expect(own[0]?.text).toEqual({ en: 'Approved for F-tax', sv: 'Godkänd för F-skatt' });
    expect(own[1]?.when).toEqual({
      any: [
        { fact: 'reasons', has: 'reverse_charge' },
        { fact: 'categories', has: 'AE' },
      ],
    });
    expect(own[1]?.text).toEqual({ en: 'Reverse charge', sv: 'Omvänd betalningsskyldighet' });
  });

  it('merges the EU layer mentions in front of its own', () => {
    expect(SE.invoice?.legalMentions.map((m) => m.id)).toEqual([
      'eu-reverse-charge',
      'eu-intra-goods',
      'eu-export',
      'eu-oss',
      'se-f-skatt',
      'se-reverse-charge',
    ]);
  });

  for (const c of SE_MENTION_CASES) {
    it(`answers the mentions of ${c.name}`, () => {
      const ids = legalMentions(SE, { ...BASE_FACTS, ...c.facts }).map((m) => m.id);
      expect([...ids].sort()).toEqual([...c.ids].sort());
    });
  }

  it('writes the Swedish mention beside the EU text on reverse charge', () => {
    const mentions = legalMentions(SE, {
      ...BASE_FACTS,
      categories: ['AE'],
      reasons: ['reverse_charge'],
      buyerEu: true,
    });
    expect(mentions.map((m) => m.text.sv)).toEqual([
      'Omvänd betalningsskyldighet: köparen redovisar momsen (artikel 196 i direktiv 2006/112/EG).',
      'Omvänd betalningsskyldighet',
    ]);
  });

  for (const c of SE_BUYER_FIELD_CASES) {
    it(`requires the buyer fields of ${c.name}`, () => {
      const facts = { ...BASE_FACTS, ...c.facts };
      const fields = (SE.invoice?.requiredBuyerFields ?? [])
        .filter((r) => evaluateCondition(r.when, facts))
        .flatMap((r) => r.fields);
      expect([...new Set(fields)].sort()).toEqual(c.fields);
    });
  }

  it('names its source, read from memory, and stays sound', () => {
    const src = RAW.sources.find((s) => s.topic === 'Swedish invoice rules');
    expect(src?.note).toContain('from memory');
    expect(src?.readOn).toBe(RAW.checkedOn);
    expect(validatePack(RAW)).toEqual([]);
    expect(validatePack(SE)).toEqual([]);
  });
});

describe('Sweden pack as a whole', () => {
  type Verdict = ((data: unknown) => boolean) & { errors?: unknown };
  type AjvClass = new (options: {
    strict: boolean;
    allErrors: boolean;
  }) => {
    compile: (schema: object) => Verdict;
  };

  /** The 2020-12 class of ajv, which a CommonJS default export wraps once more. */
  async function compileSchema(): Promise<Verdict> {
    const loaded = (await import('ajv/dist/2020.js')) as unknown as {
      default: { default?: AjvClass } | AjvClass;
    };
    const wrapped = loaded.default as { default?: AjvClass };
    const Ajv = wrapped.default ?? (loaded.default as AjvClass);
    return new Ajv({ strict: true, allErrors: true }).compile(schema);
  }

  const rawOf = (id: string): CountryPack => {
    const found = PACKS.find((p) => (p as { id?: unknown }).id === id);
    if (found === undefined) throw new Error(`PACKS has no ${id}`);
    return found as CountryPack;
  };
  const EU = rawOf('eu');
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

  it('is clean for validatePack, raw and resolved, eu included', () => {
    expect(typeof window).toBe('object');
    expect(PACKS.map((p) => (p as { id: string }).id)).toEqual(['eu', 'se', 'us']);
    expect(() => createRegistry(PACKS)).not.toThrow();
    expect(validatePack(EU)).toEqual([]);
    expect(validatePack(RAW)).toEqual([]);
    expect(validatePack(resolvePack('eu'))).toEqual([]);
    expect(validatePack(SE)).toEqual([]);
  });

  it('is accepted by the JSON Schema: raw eu, raw se, resolved se', async () => {
    expect(typeof window).toBe('object');
    const verdict = await compileSchema();
    for (const [what, data] of [
      ['eu', EU],
      ['se', RAW],
      ['resolved se', SE],
    ] as const) {
      const ok = verdict(structuredClone(data));
      expect([what, ok, ok ? null : verdict.errors]).toEqual([what, true, null]);
    }
  });

  it('is listed beside us and is the only member state with a pack', () => {
    expect(typeof window).toBe('object');
    expect(listPacks().map((p) => p.id)).toEqual(['se', 'us']);
    expect(EU_COUNTRIES).not.toContain('US');
    expect(resolvePack('se')).toBe(SE);
    for (const cc of EU_COUNTRIES) {
      if (cc !== 'SE') expect([cc, packFor(cc)]).toEqual([cc, { ok: false, reason: 'no_pack' }]);
    }
    expect(packFor('se')).toEqual({ ok: false, reason: 'no_country' });
  });

  it('resolves to a country pack with 26 foreign states, two reports and six mentions', () => {
    expect(SE.kind).toBe('country');
    expect(SE.extends).toBeUndefined();
    expect(new Set((SE.tax?.foreign ?? []).map((f) => f.country)).size).toBe(26);
    expect((SE.reports ?? []).map((r) => r.id).sort()).toEqual(['ec-sales-list', 'se-vat-return']);
    expect(SE.invoice?.legalMentions).toHaveLength(6);
  });

  describe('sources', () => {
    const TOPICS: Record<string, string[]> = {
      eu: ['EU VAT rates', 'EU legal mentions'],
      se: [
        'Swedish VAT rates',
        'Swedish purchase codes',
        'BAS chart of accounts',
        'SKV 4700 VAT return',
        'Swedish invoice rules',
      ],
    };

    for (const [id, pack] of [
      ['eu', EU],
      ['se', RAW],
    ] as const) {
      it(`${id} names its sources honestly`, () => {
        const sources = pack.sources;
        const topics = sources.map((s) => s.topic);
        for (const t of TOPICS[id] ?? []) expect(topics, t).toContain(t);
        expect(new Set(topics).size).toBe(topics.length);
        for (const s of sources) {
          expect(s.topic.length, s.topic).toBeGreaterThan(0);
          expect(s.source.length, s.topic).toBeGreaterThan(0);
          expect(s.readOn, s.topic).toMatch(DAY_RE);
          const memory = typeof s.note === 'string' && s.note.includes('from memory');
          const https = typeof s.url === 'string' && s.url.startsWith('https://');
          expect(memory || https, `${s.topic}: an https url or a note "from memory"`).toBe(true);
        }
        const latest = sources.map((s) => s.readOn).sort()[sources.length - 1];
        expect(pack.checkedOn).toBe(latest);
        expect(pack.version.slice(0, 10) >= pack.checkedOn).toBe(true);
        expect(pack.version).toMatch(/^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$/);
      });
    }
  });
});
