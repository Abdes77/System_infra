// The Swedish country pack `se` (autobuild/SPEC.md Q14.71, Q14.75, Q14.76): its tax codes, rates,
// purchase kinds and exemptions; later steps of track T14S add their own `describe` blocks.
// Runs under happy-dom, the package default.
import { type DetermineInput, determineTax, EXEMPTION_CODES, starterCodes } from '@erp/tax';
import { describe, expect, it } from 'vitest';
import {
  type CountryPack,
  findTaxCode,
  PACKS,
  packFor,
  rateOn,
  resolvePack,
  taxCodesOn,
  validatePack,
} from '../../src/index.ts';

/** The day `starter.ts` of `@erp/tax` was read. */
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
    expect(PACKS.map((p) => (p as { id: unknown }).id)).toEqual(['eu', 'se']);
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

  it.each(starterCodes('SE').map((s) => s.code))(
    'starterCodes(SE) %s: same category, rate class, exemption code and rate on 2026-12-08',
    (code) => {
      const starter = starterCodes('SE').find((s) => s.code === code);
      const own = codeOf(code);
      expect(own.category).toBe(starter?.category);
      expect(own.rateClass).toBe(starter?.rateClass);
      expect(own.exemptionCode).toBe(starter?.exemptionCode);
      expect(rateOn(own, DAY)).toBe(rateOn({ rates: starter?.rates } as never, DAY));
      if (starter?.exemptionText !== undefined) {
        expect(own.exemptionText).toEqual(starter.exemptionText);
      }
    },
  );

  it('covers every code of starterCodes(SE) and nothing else of the sales set', () => {
    expect(starterCodes('SE').map((s) => s.code)).toEqual(SALES);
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
