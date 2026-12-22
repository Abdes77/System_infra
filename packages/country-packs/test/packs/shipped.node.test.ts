// @vitest-environment node
// The shipped packs `eu` and `se` as a whole (T14U's `us` ships beside them and has its own tests),
// the way a server loads them: in plain node, through `createRegistry`, `validatePack` and the
// package's JSON Schema, raw and resolved. The block `Sweden pack as a whole` of `se.test.ts` proves
// the same facts under happy-dom.
import { EU_COUNTRIES } from '@erp/tax';
import { beforeAll, describe, expect, it } from 'vitest';
import schema from '../../schema/country-pack.schema.json' with { type: 'json' };
import {
  type CountryPack,
  createRegistry,
  evaluateTaxReport,
  findTaxCode,
  listPacks,
  PACKS,
  packFor,
  reportOf,
  resolvePack,
  type TaxFigure,
  validatePack,
} from '../../src/index.ts';
import { SE_RETURN_CASES } from './se-return-cases.ts';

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

function isDeepFrozen(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value !== 'object' || value === null || seen.has(value)) return true;
  seen.add(value);
  if (!Object.isFrozen(value)) return false;
  return Object.values(value).every((v) => isDeepFrozen(v, seen));
}

function entry(id: string): CountryPack {
  const found = PACKS.find((p) => (p as { id?: unknown }).id === id);
  if (found === undefined) throw new Error(`PACKS has no ${id}`);
  return found as CountryPack;
}

const answer = packFor('SE');
if (!answer.ok) throw new Error(`no SE pack: ${answer.reason}`);
const SE: CountryPack = answer.pack;
const DAY = '2026-12-08';

/** Three of the hand-computed cases of the Swedish VAT return, by name. */
const THREE = [
  'mixed sales at 25, 12 and 6 %',
  'box 49 adds the rounded boxes',
  'import at 12 % (50, 61)',
];

describe('shipped packs in node', () => {
  let verdict: Verdict;
  beforeAll(async () => {
    verdict = await compileSchema();
  });

  it('runs in node', () => {
    expect(typeof window).toBe('undefined');
  });

  it('loads the JSON packs eu and se, deep-frozen', () => {
    expect(typeof window).toBe('undefined');
    expect(PACKS.map((p) => (p as { id: string }).id)).toEqual(['eu', 'se', 'us']);
    expect(isDeepFrozen(PACKS)).toBe(true);
    expect(() => createRegistry(PACKS)).not.toThrow();
  });

  it('is clean for validatePack, raw and resolved', () => {
    expect(typeof window).toBe('undefined');
    expect(validatePack(entry('eu'))).toEqual([]);
    expect(validatePack(entry('se'))).toEqual([]);
    expect(validatePack(resolvePack('eu'))).toEqual([]);
    expect(validatePack(SE)).toEqual([]);
  });

  it('is accepted by the JSON Schema: raw eu, raw se, resolved se', () => {
    expect(typeof window).toBe('undefined');
    for (const [what, data] of [
      ['eu', entry('eu')],
      ['se', entry('se')],
      ['resolved se', SE],
    ] as const) {
      const ok = verdict(structuredClone(data));
      expect([what, ok, ok ? null : verdict.errors]).toEqual([what, true, null]);
    }
  });

  it('lists se and us and answers no_pack or no_country for the other member states', () => {
    expect(typeof window).toBe('undefined');
    expect(listPacks().map((p) => p.id)).toEqual(['se', 'us']);
    expect(EU_COUNTRIES).not.toContain('US');
    expect(resolvePack('se')).toBe(SE);
    expect(SE.kind).toBe('country');
    expect(SE.extends).toBeUndefined();
    for (const cc of EU_COUNTRIES) {
      if (cc !== 'SE') expect([cc, packFor(cc)]).toEqual([cc, { ok: false, reason: 'no_pack' }]);
    }
    expect(packFor('se')).toEqual({ ok: false, reason: 'no_country' });
  });

  it('finds the tax codes of se', () => {
    expect(typeof window).toBe('undefined');
    const find = findTaxCode(SE, DAY);
    for (const [rateClass, code] of [
      ['standard', 'S25'],
      ['reduced', 'S12'],
      ['reduced2', 'S6'],
    ] as const) {
      const got = find('SE', { rateClass });
      expect([got?.code, got?.id]).toEqual([code, `se:${code}`]);
    }
    expect(find('SE', { category: 'AE' as never })?.code).toBe('AE');
    expect(find('SE', { category: 'L' as never })).toBeNull();
  });

  it('answers the SKV 4700 boxes of three hand-computed cases', () => {
    expect(typeof window).toBe('undefined');
    const def = reportOf(SE, 'se-vat-return');
    if (def === null || def.kind !== 'tax_return') throw new Error('no se-vat-return');
    for (const name of THREE) {
      const c = SE_RETURN_CASES.find((x) => x.name === name);
      if (c === undefined) throw new Error(`no case ${name}`);
      const lines = evaluateTaxReport(def, c.figures as TaxFigure[], 'SEK');
      const got = Object.fromEntries(lines.map((l) => [l.box, l.amount]));
      const want = Object.fromEntries(lines.map((l) => [l.box, c.expected[l.box] ?? 0]));
      expect([name, got]).toEqual([name, want]);
      expect(lines.length).toBeGreaterThan(20);
    }
  });
});
