// The "Note from T14C" of autobuild/SPEC.md, settled: a country pack may name a tax code that only
// its layer defines (`tax.defaults.sales`, a `chart.taxAccounts` key, an account `taxCode`), since
// `createRegistry` validates such references on the resolved pack (stage 3, T14CS08); a code that
// neither the pack nor its layers define is still refused there. Runs under happy-dom.
import { describe, expect, it } from 'vitest';
import {
  createRegistry,
  PACKS,
  PackRegistryError,
  type PackTaxCode,
  validatePack,
} from '../../src/index.ts';
import { FIXTURE_PACKS } from '../../src/testing.ts';

// biome-ignore lint/suspicious/noExplicitAny: test packs are changed by path, as JSON
type Doc = Record<string, any>;

/** The shipped `eu` entry of `PACKS`, copied, with one code of its own: `EUX`. */
function layerWithCode(): Doc {
  const eu = PACKS.find((p) => (p as { id?: unknown }).id === 'eu');
  if (eu === undefined) throw new Error('PACKS has no eu entry');
  const layer = structuredClone(eu) as Doc;
  const code: PackTaxCode = {
    code: 'EUX',
    name: { en: 'Layer code', sv: 'Lagerkod' },
    category: 'K',
    rateClass: 'zero',
    appliesTo: 'sales',
    exemptionCode: 'VATEX-EU-IC',
    rates: [{ validFrom: '2000-01-01', rate: '0' }],
  };
  layer.tax.codes = [code];
  return layer;
}

/** The fixture `xa` extending `eu`, naming `code` in its sales default, a tax account and an account. */
function countryNaming(code: string): { pack: Doc; accountPath: string } {
  const pack = structuredClone(FIXTURE_PACKS.xa) as unknown as Doc;
  pack.extends = ['eu'];
  pack.tax.defaults.sales = code;
  pack.chart.taxAccounts[code] = { output: '3500' };
  const at = (pack.chart.accounts as Doc[]).findIndex((a) => a.number === '4200');
  if (at < 0) throw new Error('xa has no account 4200');
  pack.chart.accounts[at].taxCode = code;
  return { pack, accountPath: `chart.accounts[${at}].taxCode` };
}

const paths = (code: string, accountPath: string) =>
  [`chart.taxAccounts.${code}`, accountPath, 'tax.defaults.sales'].sort();

describe('a country pack naming a code of its layer', () => {
  it('is accepted: the resolved pack holds the code and validates, the pack alone does not', () => {
    expect(typeof window).toBe('object');
    const { pack, accountPath } = countryNaming('EUX');
    const registry = createRegistry([layerWithCode(), pack]);
    const answer = registry.packFor('XA');
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    const resolved = answer.pack;
    expect(resolved.tax?.codes.map((c) => c.code)).toContain('EUX');
    expect(resolved.tax?.defaults.sales).toBe('EUX');
    expect(validatePack(resolved)).toEqual([]);

    const alone = validatePack(pack);
    expect(alone.every((i) => i.code === 'unknown_tax_code')).toBe(true);
    expect(alone.map((i) => i.path).sort()).toEqual(paths('EUX', accountPath));
  });

  it('a code neither the pack nor its layer defines is refused at stage 3, at the same paths', () => {
    const { pack, accountPath } = countryNaming('EUY');
    let thrown: unknown = null;
    try {
      createRegistry([layerWithCode(), pack]);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PackRegistryError);
    const issues = (thrown as PackRegistryError).issues;
    expect(issues.every((i) => i.code === 'unknown_tax_code' && i.packId === 'xa')).toBe(true);
    expect(issues.map((i) => i.path).sort()).toEqual(paths('EUY', accountPath));
  });

  it('the shipped eu layer defines no code: naming EUX against it is refused the same way', () => {
    const { pack, accountPath } = countryNaming('EUX');
    const eu = PACKS.find((p) => (p as { id?: unknown }).id === 'eu');
    let thrown: unknown = null;
    try {
      createRegistry([eu, pack]);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PackRegistryError);
    const issues = (thrown as PackRegistryError).issues;
    expect(issues.every((i) => i.code === 'unknown_tax_code' && i.packId === 'xa')).toBe(true);
    expect(issues.map((i) => i.path).sort()).toEqual(paths('EUX', accountPath));
  });
});
