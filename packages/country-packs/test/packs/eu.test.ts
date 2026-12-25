// The EU layer `eu` (autobuild/SPEC.md Q14.70, design part 14 P6): the shipped entry of `PACKS` is
// a sound layer of the 27 member states, its standard rates are the ones written out here,
// and a country pack extending it gets its mentions, its report and one-stop-shop codes. Runs under happy-dom, the package default.
import { EU_COUNTRIES } from '@erp/tax';
import { describe, expect, it } from 'vitest';
import {
  type CountryPack,
  createRegistry,
  findTaxCode,
  type LayerPack,
  legalMentions,
  PACKS,
  type PackFacts,
  type PackTaxCode,
  rateOn,
  reportOf,
  resolvePack,
  validatePack,
} from '../../src/index.ts';
import { FIXTURE_PACKS } from '../../src/testing.ts';

/** The day the standard rates below are in force: the pack is asked for its rates on it. */
const DAY = '2026-12-08';

/** The standard rate of each member state on `DAY`, written here and not read from the pack. */
const STANDARD: Record<string, string> = {
  AT: '20',
  BE: '21',
  BG: '20',
  CY: '19',
  CZ: '21',
  DE: '19',
  DK: '25',
  EE: '24',
  GR: '24',
  ES: '21',
  FI: '25.5',
  FR: '20',
  HR: '25',
  HU: '27',
  IE: '23',
  IT: '22',
  LT: '21',
  LU: '17',
  LV: '21',
  MT: '18',
  NL: '21',
  PL: '23',
  PT: '23',
  RO: '21',
  SE: '25',
  SI: '22',
  SK: '23',
};

const ABBR: Record<string, string> = {
  standard: 'STD',
  reduced: 'RED',
  reduced2: 'RED2',
  super_reduced: 'SRED',
  parking: 'PARK',
};

/** The rate of a dated rate list on `DAY` (`rateOn` reads only `rates`). */
const on = (rates: PackTaxCode['rates']): string | null => rateOn({ rates } as PackTaxCode, DAY);

function shippedEu(): LayerPack {
  const found = PACKS.find((p) => (p as { id?: unknown }).id === 'eu');
  if (found === undefined) throw new Error('PACKS has no eu entry');
  return found as LayerPack;
}

const EU = shippedEu();
const FOREIGN = EU.tax?.foreign ?? [];

function isDeepFrozen(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  if (!Object.isFrozen(value)) return false;
  return Object.values(value).every(isDeepFrozen);
}

/** A test country pack (the fixture `xa`, which has an `invoice` section) extending `eu`. */
function testCountry(): CountryPack {
  const pack = structuredClone(FIXTURE_PACKS.xa) as unknown as Record<string, unknown>;
  pack.extends = ['eu'];
  const registry = createRegistry([EU, pack]);
  const answer = registry.packFor('XA');
  if (!answer.ok) throw new Error(`no XA pack: ${answer.reason}`);
  return answer.pack;
}

function facts(over: Partial<PackFacts>): PackFacts {
  return {
    categories: [],
    reasons: [],
    kind: 'invoice',
    sellerCountry: 'XA',
    buyerBusiness: true,
    buyerEu: true,
    foreignCurrency: false,
    sellerFTax: false,
    ...over,
  };
}

/** The ids of the EU layer's mentions that hold for `f` on the test country pack. */
const euMentions = (pack: CountryPack, f: PackFacts): string[] =>
  legalMentions(pack, f)
    .map((m) => m.id)
    .filter((id) => id.startsWith('eu-'));

describe('the eu layer of PACKS', () => {
  it('validates, is a layer of regime eu_vat and holds no codes of its own', () => {
    expect(typeof window).toBe('object');
    expect(validatePack(EU)).toEqual([]);
    expect([EU.format, EU.id, EU.kind]).toEqual([1, 'eu', 'layer']);
    expect(EU.extends).toBeUndefined();
    expect(EU.tax?.regime).toBe('eu_vat');
    expect(Object.keys(EU.tax ?? {}).sort()).toEqual(['foreign', 'regime']);
    expect(Object.keys(EU.invoice ?? {})).toEqual(['legalMentions']);
    for (const member of ['locale', 'fiscalYear', 'chart', 'einvoice', 'exports']) {
      expect(Object.hasOwn(EU, member)).toBe(false);
    }
  });

  it('serves the 27 member states of EU_COUNTRIES, Greece as GR', () => {
    expect(EU.countries).toEqual([...EU_COUNTRIES]);
    expect(EU.countries).toContain('GR');
    expect(EU.countries).not.toContain('EL');
  });

  it('has a standard rate written in this test for each of the 27 states', () => {
    expect(Object.keys(STANDARD).sort()).toEqual([...EU_COUNTRIES]);
  });

  it.each([...EU_COUNTRIES])('%s: the standard rate on 2026-12-08', (cc) => {
    const standard = FOREIGN.filter((f) => f.country === cc && f.rateClass === 'standard');
    expect(standard).toHaveLength(1);
    expect(on(standard[0]?.rates ?? [])).toBe(STANDARD[cc]);
  });

  it('every foreign entry has a rate on 2026-12-08, of a rate class with a code abbreviation', () => {
    expect(FOREIGN.length).toBeGreaterThan(EU_COUNTRIES.length);
    for (const f of FOREIGN) {
      expect(EU.countries).toContain(f.country);
      expect(Object.keys(ABBR)).toContain(f.rateClass);
      expect(on(f.rates), `${f.country} ${f.rateClass}`).not.toBeNull();
    }
  });

  it('per state: reduced classes below the standard rate, no two classes sharing a rate', () => {
    for (const cc of EU_COUNTRIES) {
      const own = FOREIGN.filter((f) => f.country === cc);
      const today = own.map((f) => Number(on(f.rates)));
      expect(new Set(today).size, cc).toBe(today.length);
      expect(new Set(own.map((f) => f.rateClass)).size, cc).toBe(own.length);
      const standard = Number(on(own.find((f) => f.rateClass === 'standard')?.rates ?? []));
      for (const f of own) {
        const rate = Number(on(f.rates));
        if (f.rateClass !== 'standard') expect(rate, `${cc} ${f.rateClass}`).toBeLessThan(standard);
        if (f.rateClass === 'super_reduced') expect(rate, cc).toBeLessThan(5);
        if (f.rateClass === 'reduced' || f.rateClass === 'reduced2') {
          expect(rate, `${cc} ${f.rateClass}`).toBeGreaterThanOrEqual(5);
        }
      }
      const classes = own.map((f) => f.rateClass);
      if (cc === 'DK') expect(classes).toEqual(['standard']);
      else expect(classes, cc).toContain('reduced');
    }
  });

  it('each rate list is a dated list: days strictly increasing, decimal texts', () => {
    for (const f of FOREIGN) {
      const days = f.rates.map((r) => r.validFrom);
      expect([...days].sort(), `${f.country} ${f.rateClass}`).toEqual(days);
      expect(new Set(days).size).toBe(days.length);
      for (const r of f.rates) expect(r.rate).toMatch(/^(0|[1-9][0-9]*)(\.[0-9]{1,4})?$/);
    }
  });
});

describe('a country pack extending eu', () => {
  const pack = testCountry();

  it.each([
    ['eu-reverse-charge', 'reverse_charge', 'AE'],
    ['eu-intra-goods', 'intra_eu_goods', 'K'],
    ['eu-export', 'export', 'G'],
  ])('%s holds for its reason %s and for its category %s', (id, reason, category) => {
    expect(euMentions(pack, facts({ reasons: [reason] }))).toEqual([id]);
    expect(euMentions(pack, facts({ reasons: ['chosen'], categories: [category] }))).toEqual([id]);
  });

  it('eu-oss holds for the reason oss only', () => {
    expect(euMentions(pack, facts({ reasons: ['oss'], categories: ['S'] }))).toEqual(['eu-oss']);
    expect(euMentions(pack, facts({ reasons: ['domestic'], categories: ['S'] }))).toEqual([]);
  });

  it('no EU mention holds for a domestic sale; each text is in English and Swedish', () => {
    expect(euMentions(pack, facts({ reasons: ['domestic'], categories: ['S'] }))).toEqual([]);
    const all = legalMentions(
      pack,
      facts({
        reasons: ['reverse_charge', 'intra_eu_goods', 'export', 'oss'],
        categories: ['AE', 'K', 'G'],
      }),
    ).filter((m) => m.id.startsWith('eu-'));
    expect(all.map((m) => m.id)).toEqual([
      'eu-reverse-charge',
      'eu-intra-goods',
      'eu-export',
      'eu-oss',
    ]);
    for (const m of all) {
      expect(m.text.en?.length ?? 0, m.id).toBeGreaterThan(0);
      expect(m.text.sv?.length ?? 0, m.id).toBeGreaterThan(0);
    }
  });

  it('gets the report ec-sales-list of kind ec_sales_list', () => {
    expect(reportOf(pack, 'ec_sales_list')).toEqual({
      id: 'ec-sales-list',
      kind: 'ec_sales_list',
      name: { en: 'EC sales list', sv: 'Periodisk sammanställning' },
    });
    expect(reportOf(pack, 'ec-sales-list')?.kind).toBe('ec_sales_list');
  });

  it('findTaxCode synthesizes OSS_<CC>_<ABBR> from each foreign entry', () => {
    const find = findTaxCode(pack, DAY);
    for (const f of FOREIGN) {
      const code = find(f.country, { rateClass: f.rateClass });
      expect(code, `${f.country} ${f.rateClass}`).toMatchObject({
        code: `OSS_${f.country}_${ABBR[f.rateClass]}`,
        category: 'S',
        rateClass: f.rateClass,
        country: f.country,
        rate: on(f.rates),
      });
    }
    expect(find('DK', { rateClass: 'reduced' })).toBeNull();
  });
});

describe('resolvePack of the shipped registry', () => {
  it("resolvePack('eu') is the deep-frozen layer", () => {
    const layer = resolvePack('eu');
    expect(layer?.kind).toBe('layer');
    expect(isDeepFrozen(layer)).toBe(true);
    expect(layer).toEqual(EU);
    expect(resolvePack('eu')).toBe(layer);
  });
});
