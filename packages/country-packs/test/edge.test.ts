// Hostile and edge input of every public function of @erp/country-packs (T14CS08): input a
// JavaScript caller can really send gets a defined answer, never a crash or a wrong figure; and
// the public surface is exactly the names of the two entries. One `describe` per function. Runs
// in the `browser` project (happy-dom). The large pack is built once for the file; no test
// asserts a time (the timing bounds are a plan check of T14CS08).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as surface from '../src/index.ts';
import {
  type Condition,
  type CountryPack,
  createRegistry,
  defaultsOf,
  evaluateCondition,
  evaluateTaxReport,
  findTaxCode,
  form1099Threshold,
  legalMentions,
  nexusRule,
  type PackFacts,
  PackRegistryError,
  type RegistryIssue,
  type ReportDef,
  rateOn,
  reportOf,
  type TaxFigure,
  taxCodesOn,
  validatePack,
} from '../src/index.ts';
import * as testing from '../src/testing.ts';
import { FIXTURE_PACKS } from '../src/testing.ts';
import { VALIDATE_CASES } from './validate-cases.ts';

// biome-ignore lint/suspicious/noExplicitAny: test packs are changed by path, as JSON
type Doc = Record<string, any>;

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

const copy = (value: unknown): Doc => JSON.parse(JSON.stringify(value)) as Doc;
const xa = (): Doc => copy(FIXTURE_PACKS.xa);
const xu = (): Doc => copy(FIXTURE_PACKS.xu);

function base(name: string): Doc {
  const found = VALIDATE_CASES.find((c) => c.name === name);
  if (found === undefined || found.issues.length > 0) throw new Error(`no valid case ${name}`);
  return copy(found.data);
}
/** The country pack `se` (extends `eu`) and the layer `eu` (code `IC0`) of T14CS03's cases. */
const se = (): Doc => base('valid: country pack, pack engine, eu_vat');
const eu = (): Doc => base('valid: layer with its own codes');

function refusal(packs: unknown[]): RegistryIssue[] {
  try {
    createRegistry(packs);
  } catch (e) {
    if (e instanceof PackRegistryError) return [...e.issues];
    throw e;
  }
  throw new Error('createRegistry did not refuse');
}

function isDeepFrozen(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value !== 'object' || value === null || seen.has(value)) return true;
  seen.add(value);
  if (!Object.isFrozen(value)) return false;
  return Object.values(value).every((v) => isDeepFrozen(v, seen));
}

/** A condition `levels` deep: `not` around `not` ... around a fact. */
function nested(levels: number): Doc {
  let cond: Doc = { fact: 'buyerEu', eq: true };
  for (let i = 1; i < levels; i++) cond = { not: cond };
  return cond;
}

const WHEN = 'invoice.legalMentions[0].when';

// The large pack of the plan's timing check, built once: xa with 2,000 more codes and 5,000 more
// accounts.
const BIG = ((): Doc => {
  const big = xa();
  const c0 = big.tax.codes[0];
  for (let i = 0; i < 2000; i++) big.tax.codes.push({ ...copy(c0), code: `T${i}` });
  const a0 = big.chart.accounts[0];
  for (let i = 0; i < 5000; i++) {
    big.chart.accounts.push({ ...copy(a0), number: `9${String(i).padStart(5, '0')}` });
  }
  return big;
})();

const FACTS: PackFacts = {
  categories: ['S', 'K'],
  reasons: ['domestic', 'intra_eu_goods'],
  kind: 'invoice',
  sellerCountry: 'XA',
  buyerBusiness: true,
  buyerEu: true,
  foreignCurrency: false,
  sellerFTax: true,
};

/** Days a caller can really send that are not `YYYY-MM-DD` real days. */
const BAD_DAYS: unknown[] = [
  '2026-02-30 ',
  ' 2026-01-01',
  '2026-01-01\n',
  '20260101',
  '2026-02-30',
  '2026-01-01T00:00:00Z',
  '２０２６-01-01',
  new Date(Date.UTC(2026, 0, 1)),
  20260101,
  null,
  undefined,
];

describe('public surface', () => {
  it('src/index.ts exports exactly the listed values, by name', () => {
    expect(typeof window).toBe('object');
    expect(Object.keys(surface).sort()).toEqual([
      'ACCOUNT_KINDS',
      'ACCOUNT_ROLE_KEYS',
      'EINVOICE_FORMATS',
      'ENGINES',
      'EXPORT_FORMATS',
      'FACT_KEYS',
      'NUMBER_TOKENS',
      'PACKS',
      'PACK_FORMAT',
      'PACK_ISSUE_CODES',
      'PROVIDERS',
      'PURCHASE_KINDS',
      'PackRegistryError',
      'RATE_CLASSES',
      'REGIMES',
      'REPORT_LINE_KEYS',
      'REPORT_LINE_KINDS',
      'TAX_REASONS',
      'US_REGIONS',
      'VAT_ROLES',
      'createRegistry',
      'defaultsOf',
      'evaluateCondition',
      'evaluateTaxReport',
      'findTaxCode',
      'form1099Threshold',
      'legalMentions',
      'listPacks',
      'nexusRule',
      'packFor',
      'rateOn',
      'reportOf',
      'resolvePack',
      'taxCodesOn',
      'validatePack',
    ]);
    expect(Object.keys(testing).sort()).toEqual(['FIXTURE_PACKS', 'fixtureRegistry']);
  });

  it('every exported array, record and fixture is deeply frozen', () => {
    for (const [name, value] of [...Object.entries(surface), ...Object.entries(testing)]) {
      if (typeof value === 'function') continue;
      expect([name, isDeepFrozen(value)]).toEqual([name, true]);
    }
    expect(isDeepFrozen(testing.fixtureRegistry().listPacks())).toBe(true);
  });

  it('src has no star export, no clock or randomness and no node: module', () => {
    const files = readdirSync(srcDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const file of files) {
      const text = readFileSync(join(srcDir, file), 'utf8');
      expect([file, /export \*/.test(text)]).toEqual([file, false]);
      expect([file, /Date\.now|Math\.random|new Date\(\)/.test(text)]).toEqual([file, false]);
      expect([file, /['"`]node:/.test(text)]).toEqual([file, false]);
    }
  });
});

describe('validatePack', () => {
  it('walks a pack of 2,000 more codes and 5,000 more accounts to its last entry', () => {
    expect(validatePack(BIG)).toEqual([]);
    const broken = copy(BIG);
    broken.tax.codes[2002].rates[0].rate = '101';
    broken.chart.accounts[5019].kind = 'gold';
    expect(validatePack(broken)).toEqual([
      { path: 'tax.codes[2002].rates[0].rate', code: 'rate' },
      { path: 'chart.accounts[5019].kind', code: 'unknown_kind' },
    ]);
  });

  it('answers format for a condition nested 11 deep, not_plain_data beyond 64 levels', () => {
    const at10 = xa();
    at10.invoice.legalMentions[0].when = nested(10);
    expect(validatePack(at10)).toEqual([]);
    const at11 = xa();
    at11.invoice.legalMentions[0].when = nested(11);
    expect(validatePack(at11)).toEqual([{ path: `${WHEN}${'.not'.repeat(10)}`, code: 'format' }]);
    // `when` is level 5 of the pack; level 65 is the first beyond the bound, whatever the stack.
    const deep = xa();
    deep.invoice.legalMentions[0].when = nested(20000);
    expect(validatePack(deep)).toEqual([
      { path: `${WHEN}${'.not'.repeat(60)}`, code: 'not_plain_data' },
    ]);
    const arrays = xa();
    let inner: unknown[] = [];
    arrays.sources = inner;
    for (let i = 0; i < 20000; i++) {
      const next: unknown[] = [];
      inner.push(next);
      inner = next;
    }
    expect(validatePack(arrays)).toEqual([
      { path: `sources${'[0]'.repeat(63)}`, code: 'not_plain_data' },
    ]);
  });

  it('answers not_plain_data for a cycle through an array', () => {
    const loop: unknown[] = [];
    loop.push(loop);
    const p = xa();
    p.sources = loop;
    expect(validatePack(p)).toEqual([{ path: 'sources[0]', code: 'not_plain_data' }]);
    const q = xa();
    q.tax.codes.push(q.tax.codes);
    expect(validatePack(q)).toEqual([{ path: 'tax.codes[3]', code: 'not_plain_data' }]);
  });

  it('answers not_plain_data for a getter that throws, and never throws itself', () => {
    const p = xa();
    Object.defineProperty(p, 'name', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    expect(validatePack(p)).toEqual([{ path: 'name', code: 'not_plain_data' }]);
    const trap = new Proxy(xa(), {
      ownKeys() {
        throw new Error('trap');
      },
    });
    expect(validatePack(trap)).toEqual([{ path: '', code: 'not_plain_data' }]);
  });

  it('answers format for a __proto__ key from JSON.parse, and changes no prototype', () => {
    const text = JSON.stringify(FIXTURE_PACKS.xa);
    const root = JSON.parse(text.replace('{', '{"__proto__":{"polluted":1},'));
    expect(validatePack(root)).toEqual([{ path: '__proto__', code: 'format' }]);
    const inTax = JSON.parse(text.replace('"tax":{', '"tax":{"__proto__":{"polluted":1},'));
    expect(validatePack(inTax)).toEqual([{ path: 'tax.__proto__', code: 'format' }]);
    expect(({} as Doc).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(root)).toBe(Object.prototype);
  });

  it('answers format for a lone surrogate in a name, and accepts a paired one', () => {
    const p = xa();
    p.name = { en: 'Fixture \uD800 country' };
    p.tax.codes[1].name = { en: 'Reduced', sv: 'x\uDC00' };
    p.sources[0].note = 'note \uDBFF';
    expect(validatePack(p)).toEqual([
      { path: 'name', code: 'format' },
      { path: 'sources[0].note', code: 'format' },
      { path: 'tax.codes[1].name', code: 'format' },
    ]);
    const ok = xa();
    ok.name = { en: 'Fixture \uD83D\uDE00 country' };
    expect(validatePack(ok)).toEqual([]);
    // In a code, a lone surrogate fails the shape like any other character.
    const code = xa();
    code.tax.codes[1].code = 'R\uD800';
    expect(validatePack(code)).toContainEqual({ path: 'tax.codes[1].code', code: 'id_shape' });
  });

  it('accepts -0 as a threshold, refuses 1e21 and MAX_SAFE_INTEGER + 1', () => {
    const minus = JSON.parse(
      JSON.stringify(FIXTURE_PACKS.xu)
        .replace('"amount":60000', '"amount":-0')
        .replace('"salesThreshold":50000000', '"salesThreshold":-0'),
    );
    expect(validatePack(minus)).toEqual([]);
    for (const amount of [1e21, Number.MAX_SAFE_INTEGER + 1, -1, 0.5]) {
      const p = xu();
      const r = p.reports.findIndex((x: Doc) => x.kind === 'vendor_1099');
      p.reports[r].thresholds[0].amount = amount;
      p.tax.nexus[0].salesThreshold = amount;
      expect(validatePack(p)).toEqual([
        { path: 'tax.nexus[0].salesThreshold', code: 'format' },
        { path: `reports[${r}].thresholds[0].amount`, code: 'format' },
      ]);
    }
    const safe = xu();
    safe.tax.nexus[0].salesThreshold = Number.MAX_SAFE_INTEGER;
    expect(validatePack(safe)).toEqual([]);
  });

  it('answers a frozen input the same, without throwing', () => {
    expect(Object.isFrozen(FIXTURE_PACKS.xa.tax)).toBe(true);
    expect(validatePack(FIXTURE_PACKS.xa)).toEqual([]);
    const bad = Object.freeze({ ...xa(), format: 2 });
    expect(validatePack(bad)).toEqual([{ path: 'format', code: 'format' }]);
  });
});

describe('createRegistry', () => {
  it('refuses the same object passed twice as a duplicate of its id and country', () => {
    const p = xa();
    expect(refusal([p, p])).toEqual([
      { packId: 'xa', path: 'id', code: 'duplicate' },
      { packId: 'xa', path: 'countries[0]', code: 'duplicate' },
    ]);
  });

  it('answers the old value after the caller changes a pack', () => {
    const p = xa();
    const registry = createRegistry([p]);
    p.tax.codes[0].rates[0].rate = '99';
    p.name.en = 'changed';
    p.tax.codes.push({ ...copy(p.tax.codes[1]), code: 'NEW' });
    const pack = registry.packFor('XA');
    if (!pack.ok) throw new Error('no XA');
    expect(pack.pack.name.en).toBe('Fixture country XA (EU VAT)');
    expect(pack.pack.tax?.codes.map((c) => c.code)).toEqual(['S20', 'R10', 'K']);
    expect(rateOn(pack.pack.tax?.codes[0] as never, '2026-06-01')).toBe('20');
  });

  it('resolves 30 layers in a chain', () => {
    const layers: Doc[] = [];
    for (let i = 0; i < 30; i++) {
      const layer = eu();
      layer.id = `${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`;
      if (i > 0) layer.extends = [layers[i - 1]?.id];
      layer.sources[0].topic = `layer ${i}`;
      layer.tax.codes[0].name = { en: `IC0 of layer ${i}` };
      layers.push(layer);
    }
    const country = se();
    country.extends = [layers[29]?.id];
    const registry = createRegistry([country, ...layers.slice().reverse()]);
    const answer = registry.packFor('SE');
    if (!answer.ok) throw new Error('no SE');
    const ic0 = answer.pack.tax?.codes.find((c) => c.code === 'IC0');
    expect(ic0?.name).toEqual({ en: 'IC0 of layer 29' });
    expect(answer.pack.sources.slice(0, 30).map((s) => s.topic)).toEqual(
      layers.map((_, i) => `layer ${i}`),
    );
    expect(answer.pack.tax?.foreign?.map((f) => `${f.country} ${f.rateClass}`)).toEqual([
      'DE standard',
      'DE reduced',
      'FR standard',
      'AT standard',
    ]);
    expect(registry.resolvePack('bd')?.kind).toBe('layer');
  });

  it('names every pack involved in a refusal', () => {
    // a cycle of three layers: each pack on it
    const [a, b, c] = [eu(), eu(), eu()];
    Object.assign(a, { id: 'la', extends: ['lb'] });
    Object.assign(b, { id: 'lb', extends: ['lc'] });
    Object.assign(c, { id: 'lc', extends: ['la'] });
    expect(refusal([a, b, c])).toEqual([
      { packId: 'la', path: 'extends[0]', code: 'layer_cycle' },
      { packId: 'lb', path: 'extends[0]', code: 'layer_cycle' },
      { packId: 'lc', path: 'extends[0]', code: 'layer_cycle' },
    ]);
    // a layer of another regime: the pack by id, the layer by its extends entry
    const us = eu();
    us.id = 'ul';
    us.tax.regime = 'us_sales_tax';
    delete us.tax.codes;
    delete us.tax.exemptions;
    const country = se();
    country.extends = ['eu', 'ul'];
    const issues = refusal([country, eu(), us]);
    expect(issues).toEqual([{ packId: 'se', path: 'extends[1]', code: 'format' }]);
    expect(country.extends[1]).toBe('ul');
    // stage 1 names each refused input, null for one without a string id
    expect(refusal([{ ...xa(), format: 2 }, { ...xu(), format: 2 }, 7])).toEqual([
      { packId: 'xa', path: 'format', code: 'format' },
      { packId: 'xu', path: 'format', code: 'format' },
      { packId: null, path: '', code: 'format' },
    ]);
  });

  it("accepts a country pack naming its layers' codes, and refuses a code no pack defines", () => {
    const country = se();
    country.chart.taxAccounts.IC0 = { output: '2611' };
    country.tax.defaults.sales = 'IC0';
    // alone, the pack does not know IC0
    expect(validatePack(country)).toContainEqual({
      path: 'tax.defaults.sales',
      code: 'unknown_tax_code',
    });
    const registry = createRegistry([country, eu()]);
    const answer = registry.packFor('SE');
    if (!answer.ok) throw new Error('no SE');
    expect(answer.pack.tax?.defaults.sales).toBe('IC0');
    expect(answer.pack.chart?.taxAccounts.IC0).toEqual({ output: '2611' });
    // a code neither the pack nor its layers define: refused once resolved
    const wrong = se();
    wrong.chart.taxAccounts.NOPE = { output: '2611' };
    expect(refusal([wrong, eu()])).toEqual([
      { packId: 'se', path: 'chart.taxAccounts.NOPE', code: 'unknown_tax_code' },
    ]);
    // without layers the pack is refused alone, as before
    const alone = se();
    delete alone.extends;
    alone.tax.defaults.sales = 'IC0';
    expect(refusal([alone])).toEqual([
      { packId: 'se', path: 'tax.defaults.sales', code: 'unknown_tax_code' },
    ]);
  });

  it('throws TypeError for packs that are not an array', () => {
    for (const packs of [
      undefined,
      null,
      'xa',
      new Set([FIXTURE_PACKS.xa]),
      { 0: FIXTURE_PACKS.xa, length: 1 },
    ]) {
      expect(() => createRegistry(packs as unknown as unknown[])).toThrow(TypeError);
    }
    expect(refusal([undefined])).toEqual([{ packId: null, path: '', code: 'not_plain_data' }]);
  });
});

describe('rateOn', () => {
  it('throws RangeError for every malformed day, a Date included', () => {
    const code = FIXTURE_PACKS.xa.tax?.codes[0];
    if (code === undefined) throw new Error('no code');
    for (const day of BAD_DAYS) {
      expect(() => rateOn(code, day as string)).toThrow(RangeError);
    }
    expect(rateOn(code, '2026-12-31')).toBe('20');
  });
});

describe('taxCodesOn', () => {
  it('throws RangeError for every malformed day', () => {
    for (const day of BAD_DAYS) {
      expect(() => taxCodesOn(FIXTURE_PACKS.xa, day as string)).toThrow(RangeError);
    }
  });

  it('answers [] for a pack without tax, chart, reports and invoice', () => {
    const bare = xa();
    for (const member of ['tax', 'chart', 'reports', 'invoice']) delete bare[member];
    expect(taxCodesOn(bare as CountryPack, '2026-06-01')).toEqual([]);
  });

  it('throws TypeError for an appliesTo outside sales and purchases', () => {
    for (const appliesTo of ['both', 'SALES', '', 1, null]) {
      expect(() => taxCodesOn(FIXTURE_PACKS.xa, '2026-06-01', appliesTo as 'sales')).toThrow(
        TypeError,
      );
    }
    expect(taxCodesOn(FIXTURE_PACKS.xa, '2026-06-01', undefined).length).toBe(3);
  });
});

describe('findTaxCode', () => {
  it('throws RangeError at once for every malformed day', () => {
    for (const day of BAD_DAYS) {
      expect(() => findTaxCode(FIXTURE_PACKS.xa, day as string)).toThrow(RangeError);
    }
  });

  it('answers null for a lower-case country, and for a pack without tax', () => {
    const find = findTaxCode(FIXTURE_PACKS.xa, '2026-06-01');
    expect(find('XA', { category: 'S' })?.code).toBe('S20');
    expect(find('xa', { category: 'S' })).toBeNull();
    expect(find('xa', { rateClass: 'standard' })).toBeNull();
    const bare = xa();
    delete bare.tax;
    const none = findTaxCode(bare as CountryPack, '2026-06-01');
    expect(none('XA', { category: 'S' })).toBeNull();
    expect(none('DE', { rateClass: 'standard' })).toBeNull();
  });

  it('synthesizes only codes matching ^[A-Z0-9_]{1,12}$', () => {
    const classes = ['standard', 'reduced', 'reduced2', 'super_reduced', 'parking', 'zero', 'none'];
    const p = xa();
    p.tax.foreign = classes.map((rateClass) => ({
      country: 'DE',
      rateClass,
      rates: [{ validFrom: '2000-01-01', rate: '7' }],
    }));
    // a hostile, unvalidated entry: not a country code
    p.tax.foreign.push({
      country: 'GERMANY',
      rateClass: 'standard',
      rates: [{ validFrom: '2000-01-01', rate: '19' }],
    });
    const find = findTaxCode(p as CountryPack, '2026-06-01');
    const codes = classes.map((rateClass) => find('DE', { rateClass } as never)?.code);
    expect(codes).toEqual([
      'OSS_DE_STD',
      'OSS_DE_RED',
      'OSS_DE_RED2',
      'OSS_DE_SRED',
      'OSS_DE_PARK',
      'OSS_DE_ZERO',
      'OSS_DE_NONE',
    ]);
    for (const code of codes) expect(code).toMatch(/^[A-Z0-9_]{1,12}$/);
    expect(find('GERMANY', { rateClass: 'standard' })).toBeNull();
    expect(find('DE', { rateClass: 'toString' } as never)).toBeNull();
    expect(find('DE', null as never)).toBeNull();
  });
});

describe('nexusRule', () => {
  it('throws RangeError for every malformed day', () => {
    for (const day of BAD_DAYS) {
      expect(() => nexusRule(FIXTURE_PACKS.xu, 'CA', day as string)).toThrow(RangeError);
    }
  });

  it('answers null without tax, and a -0 threshold as 0', () => {
    const bare = xu();
    delete bare.tax;
    expect(nexusRule(bare as CountryPack, 'CA', '2026-06-01')).toBeNull();
    const minus = xu();
    minus.tax.nexus[0].salesThreshold = -0;
    const rule = nexusRule(minus as CountryPack, 'CA', '2026-06-01');
    expect(Object.is(rule?.salesThreshold, 0)).toBe(true);
    expect(nexusRule(FIXTURE_PACKS.xu, 1 as never, '2026-06-01')).toBeNull();
  });
});

describe('legalMentions', () => {
  it('ignores facts beyond FACT_KEYS', () => {
    const plain = legalMentions(FIXTURE_PACKS.xa, FACTS);
    const extra = { ...FACTS, kind: 'invoice', colour: 'red', toString: () => 'x' } as PackFacts;
    expect(legalMentions(FIXTURE_PACKS.xa, extra)).toEqual(plain);
    expect(plain.map((m) => m.id)).toContain('intra-eu-goods');
  });

  it('answers [] for a pack without invoice', () => {
    const bare = xa();
    delete bare.invoice;
    expect(legalMentions(bare as CountryPack, FACTS)).toEqual([]);
  });
});

describe('evaluateCondition', () => {
  it('throws TypeError for nesting beyond 10, a cycle and a shape with extra members', () => {
    expect(evaluateCondition(nested(10) as Condition, FACTS)).toBe(false);
    expect(() => evaluateCondition(nested(11) as Condition, FACTS)).toThrow(TypeError);
    const loop: Doc = { all: [] };
    loop.all.push(loop);
    expect(() => evaluateCondition(loop as Condition, FACTS)).toThrow(TypeError);
    for (const bad of [
      { all: [], any: [] },
      { not: { all: [] }, all: [] },
      { fact: 'buyerEu', eq: true, has: 'x' },
      { all: 'abc' },
      { any: { length: 1 } },
      { fact: 'toString', eq: true },
    ]) {
      expect(() => evaluateCondition(bad as unknown as Condition, FACTS)).toThrow(TypeError);
    }
  });

  it('throws TypeError for a hole in a sparse all or any list (review of T14CS08)', () => {
    const fact = { fact: 'buyerEu', eq: true };
    const holes = new Array(2) as Condition[];
    holes[1] = fact;
    expect(() => evaluateCondition({ all: holes }, FACTS)).toThrow(TypeError);
    expect(() => evaluateCondition({ any: holes }, FACTS)).toThrow(TypeError);
    expect(() => evaluateCondition({ all: new Array(1) } as Condition, FACTS)).toThrow(TypeError);
    // short-circuit as before: the first deciding operand ends the walk
    expect(evaluateCondition({ any: [fact, 7] } as unknown as Condition, FACTS)).toBe(true);
    expect(evaluateCondition({ all: [{ not: fact }, 7] } as unknown as Condition, FACTS)).toBe(
      false,
    );
  });

  it('reads only the named fact', () => {
    const extra = { ...FACTS, colour: 'red' } as PackFacts;
    expect(evaluateCondition({ fact: 'buyerEu', eq: true }, extra)).toBe(true);
    expect(evaluateCondition({ fact: 'categories', has: 'K' }, extra)).toBe(true);
  });
});

describe('reportOf', () => {
  it('answers null for a pack without reports and for an unknown id', () => {
    const bare = xa();
    delete bare.reports;
    expect(reportOf(bare as CountryPack, 'tax_return')).toBeNull();
    expect(reportOf(FIXTURE_PACKS.xa, 'toString')).toBeNull();
    expect(reportOf(FIXTURE_PACKS.xa, 'tax_return')?.id).toBe('xa-vat-return');
  });
});

describe('form1099Threshold', () => {
  it('answers null without reports, and a -0 amount as 0', () => {
    const bare = xu();
    delete bare.reports;
    expect(form1099Threshold(bare as CountryPack, 2026)).toBeNull();
    const minus = xu();
    const r = minus.reports.find((x: Doc) => x.kind === 'vendor_1099');
    for (const t of r.thresholds) t.amount = -0;
    expect(Object.is(form1099Threshold(minus as CountryPack, 2026), 0)).toBe(true);
    for (const year of [2026.5, '2026', Number.NaN, 1e21]) {
      expect(form1099Threshold(FIXTURE_PACKS.xu, year as number)).toBeNull();
    }
  });
});

describe('defaultsOf', () => {
  it('answers the defaults of a pack without tax, chart, reports and invoice', () => {
    const bare = xa();
    for (const member of ['tax', 'chart', 'reports', 'invoice']) delete bare[member];
    expect(defaultsOf(bare as CountryPack)).toEqual(defaultsOf(FIXTURE_PACKS.xa));
    expect(defaultsOf(bare as CountryPack).currency).toBe('EUR');
  });
});

describe('evaluateTaxReport', () => {
  const L = { en: 'x' };
  const DEF = {
    id: 'edge',
    kind: 'tax_return',
    name: L,
    periods: ['month'],
    rounding: 'minor_units',
    boxes: [
      { box: 'A', label: L, sign: 'credit', sum: [{ role: 'sales_tax' }] },
      { box: 'B', label: L, sign: 'debit', sum: [{ role: 'purchase_tax' }] },
      { box: 'C', label: L, formula: { add: ['A'], subtract: ['B'] } },
    ],
  } as ReportDef;
  const fig = (
    role: TaxFigure['role'],
    amount: number,
    change: Partial<TaxFigure> = {},
  ): TaxFigure => ({
    taxCode: 'S20',
    category: 'S',
    rateClass: 'standard',
    purchaseKind: null,
    role,
    amount,
    ...change,
  });
  const amounts = (def: ReportDef, figures: TaxFigure[], currency = 'EUR'): number[] =>
    evaluateTaxReport(def, figures, currency).map((b) => b.amount);
  const MAX = Number.MAX_SAFE_INTEGER;

  it('answers MAX_SAFE_INTEGER exactly, and RangeError for a sum beyond it', () => {
    expect(amounts(DEF, [fig('sales_tax', -MAX)])).toEqual([MAX, 0, MAX]);
    expect(amounts(DEF, [fig('sales_tax', MAX), fig('sales_tax', -MAX)])).toEqual([0, 0, 0]);
    expect(() => amounts(DEF, [fig('sales_tax', -MAX), fig('sales_tax', -1)])).toThrow(RangeError);
    expect(() => amounts(DEF, [fig('sales_tax', MAX), fig('sales_tax', MAX)])).toThrow(RangeError);
    // each box in range, the formula beyond it
    expect(() => amounts(DEF, [fig('sales_tax', -MAX), fig('purchase_tax', -1)])).toThrow(
      RangeError,
    );
    const whole = { ...DEF, rounding: 'whole_units_toward_zero' } as ReportDef;
    expect(amounts(whole, [fig('sales_tax', -MAX)])).toEqual([MAX - 91, 0, MAX - 91]);
  });

  it('never answers -0, for -0 amounts either', () => {
    const lines = evaluateTaxReport(DEF, [fig('sales_tax', -0), fig('purchase_tax', -0)], 'EUR');
    for (const line of lines) expect(Object.is(line.amount, 0)).toBe(true);
    const whole = { ...DEF, rounding: 'whole_units_toward_zero' } as ReportDef;
    for (const line of evaluateTaxReport(whole, [fig('sales_tax', 50)], 'EUR')) {
      expect(Object.is(line.amount, 0)).toBe(true);
    }
  });

  it('matches no figure with a selector of empty lists', () => {
    const empty = {
      ...DEF,
      boxes: [
        { box: 'A', label: L, sign: 'debit', sum: [{ role: 'sales_tax', categories: [] }] },
        { box: 'B', label: L, sign: 'debit', sum: [{ role: 'sales_tax', rateClasses: [] }] },
        { box: 'C', label: L, sign: 'debit', sum: [{ role: 'sales_tax', purchaseKinds: [] }] },
        { box: 'D', label: L, sign: 'debit', sum: [{ role: 'sales_tax' }] },
      ],
    } as ReportDef;
    expect(amounts(empty, [fig('sales_tax', 700)])).toEqual([0, 0, 0, 700]);
  });

  it('throws RangeError for a currency in lower case', () => {
    for (const currency of ['eur', 'Eur', ' EUR', 'EUR ']) {
      expect(() => amounts(DEF, [], currency)).toThrow(RangeError);
    }
    expect(amounts(DEF, [], 'EUR')).toEqual([0, 0, 0]);
  });

  it('throws TypeError for a misspelt sign and a selector list written as a text', () => {
    const credit = {
      ...DEF,
      boxes: [{ box: 'A', label: L, sign: 'Credit', sum: [{ role: 'sales_tax' }] }],
    };
    expect(() => amounts(credit as ReportDef, [fig('sales_tax', -100)])).toThrow(TypeError);
    const text = {
      ...DEF,
      boxes: [
        { box: 'A', label: L, sign: 'debit', sum: [{ role: 'sales_tax', categories: 'SZ' }] },
      ],
    };
    expect(() => amounts(text as unknown as ReportDef, [fig('sales_tax', 100)])).toThrow(TypeError);
    for (const box of [
      null,
      { box: 1, label: L, sign: 'debit', sum: [] },
      { box: 'A', label: L, sign: 'debit', sum: 'x' },
      { box: 'A', label: L, sign: 'debit', sum: [{}] },
      { box: 'A', label: L, formula: { add: 'B', subtract: [] } },
      { box: 'A', label: L, formula: null },
    ]) {
      const def = { ...DEF, boxes: [box] } as unknown as ReportDef;
      expect(() => amounts(def, [])).toThrow(TypeError);
    }
  });

  it('throws TypeError for a hole in boxes, a formula list or a selector list (review of T14CS08)', () => {
    const sum = (DEF as Extract<ReportDef, { kind: 'tax_return' }>).boxes[0];
    const holed = new Array(2);
    holed[1] = sum;
    for (const boxes of [
      holed,
      [{ box: 'C', label: L, formula: { add: new Array(1), subtract: [] } }],
      [
        {
          box: 'A',
          label: L,
          sign: 'debit',
          sum: [{ role: 'sales_tax', categories: new Array(1) }],
        },
      ],
    ]) {
      const def = { ...DEF, boxes } as unknown as ReportDef;
      expect(() => amounts(def, [fig('sales_tax', 100)])).toThrow(/^boxes\[\d\]: /);
    }
  });
});
