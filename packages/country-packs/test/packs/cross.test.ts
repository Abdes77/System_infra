// Cross-checks of the two shipped packs, `eu` and `se` (track T14S, step T14SS07): the facts no
// single step owned, each its own test, so that later tracks (T14K, part 15's invoicing, T17I's
// purchases, T18L and T18V) can rely on the packs as one body of data. Every expected value is
// written from the briefs and design part 14 (P4 to P6), not read from the pack under test.
// Runs under happy-dom, the package default.
import {
  type DetermineInput,
  type DetermineResult,
  determineTax,
  EU_COUNTRIES,
  vatPrefixOf,
} from '@erp/tax';
import { describe, expect, it } from 'vitest';
import {
  type CountryPack,
  createRegistry,
  evaluateTaxReport,
  findTaxCode,
  type LayerPack,
  legalMentions,
  PACKS,
  type PackFacts,
  type PackTaxCode,
  packFor,
  rateOn,
  reportOf,
  resolvePack,
  TAX_REASONS,
  type TaxFigure,
  validatePack,
} from '../../src/index.ts';

/** The day the rates of this file are asked for: the comparison day of the whole track T14S. */
const DAY = '2026-12-08';

/** The nine sales codes of `se` (Q14.71) and the rate class each S code stands for. */
const SALES = ['S25', 'S12', 'S6', 'Z', 'E', 'AE', 'K', 'G', 'O'] as const;
const RATE_CLASS_OF: Record<string, string> = { S25: 'standard', S12: 'reduced', S6: 'reduced2' };

function raw(id: string): unknown {
  const found = PACKS.find((p) => (p as { id?: unknown }).id === id);
  if (found === undefined) throw new Error(`PACKS has no ${id} entry`);
  return found;
}

const answer = packFor('SE');
if (!answer.ok) throw new Error(`no SE pack: ${answer.reason}`);
const SE: CountryPack = answer.pack;
const RAW_SE = raw('se') as CountryPack;
const RAW_EU = raw('eu') as LayerPack;
const EU = resolvePack('eu') as LayerPack;
const CODES: PackTaxCode[] = SE.tax?.codes ?? [];
const FOREIGN = EU.tax?.foreign ?? [];

const codeOf = (code: string): PackTaxCode => {
  const found = CODES.find((c) => c.code === code);
  if (found === undefined) throw new Error(`se has no code ${code}`);
  return found;
};
const on = (rates: PackTaxCode['rates'], day = DAY): string | null =>
  rateOn({ rates } as PackTaxCode, day);
/** The rate of the layer for a state and a rate class on `DAY`, or `null`. */
const layerRate = (country: string, rateClass: string): string | null => {
  const f = FOREIGN.find((x) => x.country === country && x.rateClass === rateClass);
  return f === undefined ? null : on(f.rates);
};

function isDeepFrozen(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value !== 'object' || value === null || seen.has(value)) return true;
  seen.add(value);
  if (!Object.isFrozen(value)) return false;
  return Object.values(value).every((v) => isDeepFrozen(v, seen));
}

describe('codes and accounts', () => {
  const chart = SE.chart;
  if (chart === undefined) throw new Error('se has no chart');

  it('gives every code of se its taxAccounts entry, and no entry without a code', () => {
    const codes = CODES.map((c) => c.code).sort();
    expect(codes).toHaveLength(23);
    expect(Object.keys(chart.taxAccounts).sort()).toEqual(codes);
  });

  it('ties every account taxCode to a code whose appliesTo fits the account kind', () => {
    const tied = chart.accounts.filter((a) => a.taxCode !== undefined);
    expect(tied.length).toBeGreaterThan(0);
    const kinds = new Set<string>();
    for (const a of tied) {
      const code = codeOf(a.taxCode as string);
      kinds.add(a.kind);
      if (a.kind === 'income') {
        // An income account: a code for sales or both.
        expect([a.number, a.taxCode, code.appliesTo !== 'purchases']).toEqual([
          a.number,
          a.taxCode,
          true,
        ]);
      } else if (a.kind === 'expense') {
        // An expense account: a code for purchases or both.
        expect([a.number, a.taxCode, code.appliesTo !== 'sales']).toEqual([
          a.number,
          a.taxCode,
          true,
        ]);
      } else {
        // A balance-sheet account carrying a code is one of that code's own tax accounts.
        const own = Object.values(chart.taxAccounts[code.code] ?? {});
        expect([a.number, own.includes(a.number)]).toEqual([a.number, true]);
      }
    }
    expect([...kinds].sort()).toEqual(['expense', 'income', 'liability']);
  });

  it('lists the exemption code of every code in tax.exemptions for its category', () => {
    const exemptions = SE.tax?.exemptions ?? [];
    const withCode = CODES.filter((c) => c.exemptionCode !== undefined);
    // E, AE, K, G, O and the fourteen purchase codes (Q14.71).
    expect(withCode).toHaveLength(19);
    for (const c of withCode) {
      const listed = exemptions.some(
        (e) => e.exemptionCode === c.exemptionCode && e.categories.includes(c.category),
      );
      expect([c.code, c.exemptionCode, listed]).toEqual([c.code, c.exemptionCode, true]);
    }
  });
});

describe('codes and boxes', () => {
  const ret = reportOf(SE, 'se-vat-return');
  if (ret === null || ret.kind !== 'tax_return') throw new Error('se has no se-vat-return');
  const sumBoxes = new Set(ret.boxes.filter((b) => 'sum' in b).map((b) => b.box));

  /** The sum boxes a single figure lands in, with the amount each answers. */
  const boxesOf = (c: PackTaxCode, role: TaxFigure['role']): Record<string, number> => {
    const figure: TaxFigure = {
      taxCode: c.code,
      category: c.category,
      rateClass: c.rateClass,
      purchaseKind: c.purchaseKind ?? null,
      role,
      // A credit for the sales roles, a debit for the purchase roles; 100 kronor in öre.
      amount: role === 'sales_base' || role === 'sales_tax' ? -10000 : 10000,
    };
    const out: Record<string, number> = {};
    for (const line of evaluateTaxReport(ret, [figure], 'SEK')) {
      if (sumBoxes.has(line.box) && line.amount !== 0) out[line.box] = line.amount;
    }
    return out;
  };

  it('lands the base, the VAT and the self-assessed output VAT of every code in one box', () => {
    expect(CODES).toHaveLength(23);
    for (const c of CODES) {
      const figures: TaxFigure['role'][] = [];
      if (c.purchaseKind === undefined) {
        figures.push('sales_base');
        if (c.category === 'S') figures.push('sales_tax');
        if (c.appliesTo === 'both' && c.category === 'S') figures.push('purchase_tax');
      } else {
        // The base, the self-assessed output VAT (a sales_tax figure with the kind) and its deduction.
        figures.push('purchase_base', 'sales_tax', 'purchase_tax');
      }
      for (const role of figures) {
        const boxes = Object.entries(boxesOf(c, role));
        expect([c.code, role, boxes.length, boxes[0]?.[1]]).toEqual([c.code, role, 1, 10000]);
      }
    }
  });

  it('never lands one figure of any code in more than one sum box', () => {
    const roles: TaxFigure['role'][] = ['sales_base', 'sales_tax', 'purchase_base', 'purchase_tax'];
    let landed = 0;
    for (const c of CODES) {
      for (const role of roles) {
        const boxes = boxesOf(c, role);
        const n = Object.keys(boxes).length;
        expect([c.code, role, n <= 1]).toEqual([c.code, role, true]);
        for (const amount of Object.values(boxes))
          expect([c.code, role, amount]).toEqual([c.code, role, 10000]);
        landed += n;
      }
    }
    expect(landed).toBeGreaterThan(23);
  });
});

describe('rates', () => {
  const lists: { what: string; rates: { validFrom: string; rate: string }[] }[] = [
    ...(RAW_SE.tax?.codes ?? []).map((c) => ({ what: `se ${c.code}`, rates: c.rates ?? [] })),
    ...(RAW_EU.tax?.foreign ?? []).map((f) => ({
      what: `eu ${f.country} ${f.rateClass}`,
      rates: f.rates,
    })),
  ];

  it('never repeats the rate before it and keeps every list strictly increasing', () => {
    expect(lists.length).toBe(23 + 81);
    for (const { what, rates } of lists) {
      expect([what, rates.length > 0]).toEqual([what, true]);
      for (let i = 1; i < rates.length; i++) {
        const prev = rates[i - 1] as { validFrom: string; rate: string };
        const cur = rates[i] as { validFrom: string; rate: string };
        expect([what, cur.validFrom > prev.validFrom]).toEqual([what, true]);
        expect([what, Number(cur.rate) !== Number(prev.rate)]).toEqual([what, true]);
      }
    }
  });

  it('gives no state two classes at the same rate on 2026-12-08', () => {
    const states = [...new Set(FOREIGN.map((f) => f.country))].sort();
    expect(states).toEqual([...EU_COUNTRIES]);
    for (const cc of states) {
      const rates = FOREIGN.filter((f) => f.country === cc)
        .map((f) => on(f.rates))
        .filter((r): r is string => r !== null)
        .map(Number);
      expect([cc, new Set(rates).size]).toEqual([cc, rates.length]);
    }
    const own = CODES.filter((c) => c.category === 'S' && c.purchaseKind === undefined).map((c) =>
      Number(on(c.rates)),
    );
    expect(new Set(own).size).toBe(own.length);
  });

  it('keeps every se rate of 2026-12-08 as written here and equal to the layer', () => {
    // Per sales code: rate on 2026-12-08, category, rate class.
    const facts: Record<(typeof SALES)[number], [string, string, string]> = {
      S25: ['25', 'S', 'standard'],
      S12: ['12', 'S', 'reduced'],
      S6: ['6', 'S', 'reduced2'],
      Z: ['0', 'Z', 'zero'],
      E: ['0', 'E', 'none'],
      AE: ['0', 'AE', 'none'],
      K: ['0', 'K', 'none'],
      G: ['0', 'G', 'none'],
      O: ['0', 'O', 'none'],
    };
    const sales = CODES.filter((c) => c.purchaseKind === undefined).map((c) => c.code);
    expect(sales.sort()).toEqual([...SALES].sort());
    for (const code of SALES) {
      const c = codeOf(code);
      expect([code, on(c.rates), c.category, c.rateClass]).toEqual([code, ...facts[code]]);
    }
    // Every purchase code self-assesses at rate 0 (its VAT comes from the S code of its class).
    for (const c of CODES.filter((x) => x.purchaseKind !== undefined)) {
      expect([c.code, on(c.rates)]).toEqual([c.code, '0']);
    }
    // The layer's SE rates are the S codes' rates, class by class.
    for (const [code, rateClass] of Object.entries(RATE_CLASS_OF)) {
      expect([code, layerRate('SE', rateClass)]).toEqual([code, on(codeOf(code).rates)]);
    }
    expect(FOREIGN.filter((f) => f.country === 'SE')).toHaveLength(3);
  });
});

describe('determineTax over the pack', () => {
  const find = findTaxCode(SE, DAY);
  const OSS: DetermineInput['seller'] = {
    country: 'SE',
    registrations: [
      { country: 'SE', scheme: 'vat' },
      { country: 'SE', scheme: 'oss' },
    ],
  };
  const VAT_ONLY: DetermineInput['seller'] = {
    country: 'SE',
    registrations: [{ country: 'SE', scheme: 'vat' }],
  };
  const OTHERS = EU_COUNTRIES.filter((c) => c !== 'SE');
  const OUTSIDE = ['US', 'NO', 'GB'];
  const consumer = (country: string): DetermineInput['buyer'] => ({
    country,
    vatNumber: null,
    vatValid: null,
  });
  const business = (country: string): DetermineInput['buyer'] => ({
    country,
    vatNumber: `${vatPrefixOf(country) ?? country}123456789`,
    vatValid: OUTSIDE.includes(country) ? null : true,
  });
  const chosenOf = (code: string) => {
    const rateClass = RATE_CLASS_OF[code];
    const got =
      rateClass === undefined
        ? find('SE', { category: code as never })
        : find('SE', { rateClass: rateClass as never });
    if (got === null || got === undefined) throw new Error(`no chosen code ${code}`);
    expect([got.code, got.id]).toEqual([code, `se:${code}`]);
    return got;
  };

  interface Case {
    name: string;
    seller: DetermineInput['seller'];
    buyer: DetermineInput['buyer'];
    supply: 'goods' | 'services';
    chosen: string;
  }
  const CASES: Case[] = [];
  for (const [sellerName, seller] of [
    ['oss', OSS],
    ['vat', VAT_ONLY],
  ] as const) {
    for (const chosen of SALES) {
      for (const supply of ['goods', 'services'] as const) {
        const add = (buyerName: string, buyer: DetermineInput['buyer']) =>
          CASES.push({
            name: `${sellerName} ${chosen} ${supply} ${buyerName}`,
            seller,
            buyer,
            supply,
            chosen,
          });
        for (const cc of OTHERS) {
          add(`consumer ${cc}`, consumer(cc));
          add(`business ${cc}`, business(cc));
        }
        if (supply === 'goods') add('consumer XI', consumer('XI'));
        for (const cc of OUTSIDE) {
          add(`consumer ${cc}`, consumer(cc));
          add(`business ${cc}`, business(cc));
        }
      }
    }
  }
  const run = (c: Case): DetermineResult =>
    determineTax({
      seller: c.seller,
      buyer: c.buyer,
      supply: c.supply,
      chosen: chosenOf(c.chosen),
      find,
    });

  /**
   * True for the two known gaps: an OSS sale the layer has no rate for (design P4, part 15). A
   * service here is a general one, taxed in Sweden (part 15, D11 rule 4), so it is no OSS sale.
   */
  const knownGap = (c: Case): boolean =>
    c.seller === OSS &&
    c.supply === 'goods' &&
    c.buyer.vatNumber === null &&
    RATE_CLASS_OF[c.chosen] !== undefined &&
    (c.buyer.country === 'XI' ||
      (OTHERS.includes(c.buyer.country as string) &&
        layerRate(c.buyer.country as string, RATE_CLASS_OF[c.chosen] as string) === null));

  it('answers every case with a code of the pack or an OSS code at the rate of the layer', () => {
    // 2 sellers x 9 codes x (26 states x 2 buyers x 2 supplies + XI goods + 3 outside x 2 x 2).
    expect(CASES).toHaveLength(2 * 9 * (26 * 4 + 1 + 12));
    const reasons = new Set<string>();
    let gaps = 0;
    for (const c of CASES) {
      const res = run(c);
      if (!res.ok) {
        if (res.issue === 'no_code_for_country') {
          expect([c.name, knownGap(c)]).toEqual([c.name, true]);
          gaps++;
          continue;
        }
        // Rule 1: AE and K chosen by hand need a valid EU business number; a refusal, not a gap.
        const handPicked = c.chosen === 'AE' || c.chosen === 'K';
        const want =
          c.buyer.vatNumber === null
            ? 'buyer_vat_required'
            : OUTSIDE.includes(c.buyer.country as string)
              ? 'vat_number_invalid'
              : 'none';
        expect([c.name, handPicked, res.issue]).toEqual([c.name, true, want]);
        continue;
      }
      expect([c.name, knownGap(c)]).toEqual([c.name, false]);
      reasons.add(res.reason);
      const got = res.code;
      if (got.code.startsWith('OSS_')) {
        const rateClass = RATE_CLASS_OF[c.chosen] as string;
        expect([c.name, res.reason, got.country, got.rateClass, got.category]).toEqual([
          c.name,
          'oss',
          c.buyer.country,
          rateClass,
          'S',
        ]);
        expect([c.name, got.rate]).toEqual([
          c.name,
          layerRate(c.buyer.country as string, rateClass),
        ]);
      } else {
        const own = codeOf(got.code);
        expect([c.name, got.id, own.appliesTo !== 'purchases', got.rate]).toEqual([
          c.name,
          `se:${got.code}`,
          true,
          on(own.rates),
        ]);
      }
    }
    expect([...reasons].sort()).toEqual([...TAX_REASONS].sort());
    expect(gaps).toBeGreaterThan(0);
  });

  it('a consumer abroad: consulting has the Swedish VAT, an electronic service that of the buyer', () => {
    for (const [country, rate] of [
      ['DE', '19'],
      ['FI', '25.5'],
    ] as const) {
      const input = {
        seller: OSS,
        buyer: consumer(country),
        supply: 'services' as const,
        chosen: chosenOf('S25'),
        find,
      };
      expect(determineTax(input)).toEqual({ ok: true, code: chosenOf('S25'), reason: 'domestic' });
      expect(determineTax({ ...input, servicePlace: 'customer' })).toMatchObject({
        ok: true,
        code: { code: `OSS_${country}_STD`, rate },
        reason: 'oss',
        warnings: ['rate_class_from_other_country'],
      });
    }
  });

  it('food sent to Finland gets the 10 % of the same class, not the 13.5 % of food: marked', () => {
    // Sweden taxes food at 6 % since 1 April 2026, Finland at 13.5 % since 1 January 2026.
    const res = determineTax({
      seller: OSS,
      buyer: consumer('FI'),
      supply: 'goods',
      chosen: chosenOf('S6'),
      find,
    });
    expect(res).toMatchObject({
      code: { code: 'OSS_FI_RED2', rate: '10' },
      warnings: ['rate_class_from_other_country'],
    });
    expect(find('FI', { rateClass: 'reduced' })?.rate).toBe('13.5');
  });

  it('gap: an OSS sale in a rate class the buyer state lacks answers no_code_for_country', () => {
    // Written from the layer as T14SS01 settled it: Denmark has one rate; these states one reduced rate.
    const lacking: Record<string, string[]> = {
      DK: ['reduced', 'reduced2'],
      BG: ['reduced2'],
      CZ: ['reduced2'],
      DE: ['reduced2'],
      ES: ['reduced2'],
      LU: ['reduced2'],
      NL: ['reduced2'],
      RO: ['reduced2'],
    };
    const found: Record<string, string[]> = {};
    for (const c of CASES) {
      if (c.seller !== OSS || c.buyer.vatNumber !== null || c.supply !== 'goods') continue;
      if (c.buyer.country === 'XI' || !OTHERS.includes(c.buyer.country as string)) continue;
      const res = run(c);
      if (!res.ok && res.issue === 'no_code_for_country') {
        const rateClass = RATE_CLASS_OF[c.chosen] as string;
        found[c.buyer.country as string] = [...(found[c.buyer.country as string] ?? []), rateClass];
      }
    }
    expect(found).toEqual(lacking);
    // The same sale without the OSS registration is a domestic sale at the Swedish rate.
    const de = determineTax({
      seller: VAT_ONLY,
      buyer: consumer('DE'),
      supply: 'goods',
      chosen: chosenOf('S6'),
      find,
    });
    expect(de.ok ? [de.reason, de.code.code, de.code.rate] : [de.issue]).toEqual([
      'domestic',
      'S6',
      '6',
    ]);
  });

  it('gap: an OSS sale of goods to a consumer in XI answers no_code_for_country', () => {
    expect(FOREIGN.some((f) => f.country === 'XI')).toBe(false);
    for (const code of ['S25', 'S12', 'S6']) {
      const res = determineTax({
        seller: OSS,
        buyer: consumer('XI'),
        supply: 'goods',
        chosen: chosenOf(code),
        find,
      });
      expect([code, res.ok ? res.code.code : res.issue]).toEqual([code, 'no_code_for_country']);
      const vat = determineTax({
        seller: VAT_ONLY,
        buyer: consumer('XI'),
        supply: 'goods',
        chosen: chosenOf(code),
        find,
      });
      expect([code, vat.ok ? [vat.reason, vat.code.code] : vat.issue]).toEqual([
        code,
        ['domestic', code],
      ]);
    }
  });
});

describe('mentions', () => {
  /** The categories of the nine sales codes. */
  const CATEGORIES = ['S', 'Z', 'E', 'AE', 'K', 'G', 'O'];
  /**
   * The ids each fact set must answer, written from the briefs of T14SS01 (the layer's four, each
   * `eu-*` by its reason or its category, `eu-oss` by its reason only) and T14SS05 (`se-f-skatt` by
   * `sellerFTax`, `se-reverse-charge` by `reverse_charge` or `AE`), in resolved order.
   */
  const expected = (reason: string, category: string, fTax: boolean): string[] => {
    const ids: string[] = [];
    if (reason === 'reverse_charge' || category === 'AE') ids.push('eu-reverse-charge');
    if (reason === 'intra_eu_goods' || category === 'K') ids.push('eu-intra-goods');
    if (reason === 'export' || category === 'G') ids.push('eu-export');
    if (reason === 'oss') ids.push('eu-oss');
    if (fTax) ids.push('se-f-skatt');
    if (reason === 'reverse_charge' || category === 'AE') ids.push('se-reverse-charge');
    return ids;
  };
  const CASES = TAX_REASONS.flatMap((reason) =>
    CATEGORIES.flatMap((category) =>
      [true, false].flatMap((fTax) =>
        (['invoice', 'credit_note'] as const).map((kind) => ({ reason, category, fTax, kind })),
      ),
    ),
  );

  it('answers exactly the expected ids for every reason, category, F-tax and kind', () => {
    expect(CASES).toHaveLength(7 * 7 * 2 * 2);
    const seen = new Set<string>();
    for (const { reason, category, fTax, kind } of CASES) {
      const facts: PackFacts = {
        categories: [category],
        reasons: [reason],
        kind,
        sellerCountry: 'SE',
        buyerBusiness: false,
        buyerEu: false,
        foreignCurrency: false,
        sellerFTax: fTax,
      };
      const ids = legalMentions(SE, facts).map((m) => m.id);
      for (const id of ids) seen.add(id);
      expect([reason, category, fTax, kind, ids]).toEqual([
        reason,
        category,
        fTax,
        kind,
        expected(reason, category, fTax),
      ]);
    }
    expect([...seen].sort()).toEqual([
      'eu-export',
      'eu-intra-goods',
      'eu-oss',
      'eu-reverse-charge',
      'se-f-skatt',
      'se-reverse-charge',
    ]);
  });
});

describe('immutability and load', () => {
  it('deep-freezes PACKS, the resolved se and the resolved eu', () => {
    expect(isDeepFrozen(PACKS)).toBe(true);
    expect(isDeepFrozen(SE)).toBe(true);
    expect(isDeepFrozen(EU)).toBe(true);
  });

  it('throws on a write to any of them (strict mode)', () => {
    const se = SE as unknown as {
      id: string;
      tax: { codes: { rates: { rate: string }[] }[] };
      invoice: { legalMentions: unknown[] };
    };
    const eu = EU as unknown as { tax: { foreign: { rates: { rate: string }[] }[] } };
    const packs = PACKS as unknown as { id: string }[];
    expect(() => {
      packs[0] = { id: 'xx' };
    }).toThrow(TypeError);
    expect(() => {
      (packs[1] as { id: string }).id = 'xx';
    }).toThrow(TypeError);
    expect(() => {
      (PACKS as unknown as unknown[]).push({});
    }).toThrow(TypeError);
    expect(() => {
      se.id = 'xx';
    }).toThrow(TypeError);
    expect(() => {
      (se.tax.codes[0]?.rates[0] as { rate: string }).rate = '1';
    }).toThrow(TypeError);
    expect(() => {
      se.invoice.legalMentions.pop();
    }).toThrow(TypeError);
    expect(() => {
      (eu.tax.foreign[0]?.rates[0] as { rate: string }).rate = '1';
    }).toThrow(TypeError);
    expect(() => {
      delete (EU as unknown as { tax?: unknown }).tax;
    }).toThrow(TypeError);
    expect(packFor('SE').ok && SE.id).toBe('se');
    expect(on(codeOf('S25').rates)).toBe('25');
  });

  it('builds the registry 200 times and validates the resolved se 200 times, unchanged', () => {
    for (let i = 0; i < 200; i++) {
      const registry = createRegistry(PACKS);
      const got = registry.packFor('SE');
      if (!got.ok || got.pack.version !== SE.version || got.pack.tax?.codes.length !== 23) {
        throw new Error(`registry ${i} answered a different se`);
      }
    }
    for (let i = 0; i < 200; i++) {
      const issues = validatePack(SE);
      if (issues.length !== 0) throw new Error(`validatePack ${i}: ${JSON.stringify(issues[0])}`);
    }
    expect(isDeepFrozen(PACKS)).toBe(true);
    expect(validatePack(SE)).toEqual([]);
  });
});
