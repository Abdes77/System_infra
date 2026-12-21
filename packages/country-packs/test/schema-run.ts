// Registers the agreement of `schema/country-pack.schema.json` with `validatePack`: one test per
// agreement case, one for the closed lists, one over every case of T14CS03. `schema-agreement.test.ts`
// (happy-dom) and `schema-agreement.node.test.ts` (node) both call it, so the two environments run
// the same tests; each test first asserts its environment. `ajv` is a development dependency used
// here only; nothing in `src` reads the schema.
import { CURRENCY_CODES } from '@erp/money';
import { TAX_CATEGORIES } from '@erp/tax';
import { beforeAll, describe, expect, it } from 'vitest';
import schema from '../schema/country-pack.schema.json' with { type: 'json' };
import { validatePack } from '../src/index.ts';
import {
  ACCOUNT_KINDS,
  ACCOUNT_ROLE_KEYS,
  EINVOICE_FORMATS,
  ENGINES,
  EXPORT_FORMATS,
  FACT_KEYS,
  PROVIDERS,
  PURCHASE_KINDS,
  RATE_CLASSES,
  REGIMES,
  REPORT_LINE_KEYS,
  TAX_REASONS,
  VAT_ROLES,
} from '../src/vocabulary.ts';
import { agreementCases, EXCLUSIONS } from './schema-cases.ts';
import { VALIDATE_CASES } from './validate-cases.ts';

type Verdict = (data: unknown) => boolean;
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

type Defs = Record<string, { enum?: unknown[] }>;
const defs = schema.$defs as unknown as Defs;

/** Each enum the schema copies from a list, with that list. */
const COPIED_LISTS: [string, readonly unknown[]][] = [
  ['Currency', CURRENCY_CODES],
  ['TaxCategory', TAX_CATEGORIES],
  ['RateClass', RATE_CLASSES],
  ['AccountKind', ACCOUNT_KINDS],
  ['ReportLineKey', REPORT_LINE_KEYS],
  ['AccountRoleKey', ACCOUNT_ROLE_KEYS],
  ['VatRole', VAT_ROLES],
  ['PurchaseKind', PURCHASE_KINDS],
  ['Regime', REGIMES],
  ['Engine', ENGINES],
  ['Provider', PROVIDERS],
  ['EinvoiceFormat', EINVOICE_FORMATS],
  ['ExportFormat', EXPORT_FORMATS],
  ['FactKey', FACT_KEYS],
  ['TaxReason', TAX_REASONS],
];

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerSchemaTests(windowType: 'object' | 'undefined'): void {
  describe('country-pack schema', () => {
    let verdict: Verdict;
    beforeAll(async () => {
      verdict = await compileSchema();
    });

    it('is JSON Schema 2020-12, compiles strictly, and is not read by src', () => {
      expect(typeof window).toBe(windowType);
      expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(typeof schema.$id).toBe('string');
      expect(typeof verdict).toBe('function');
      expect(schema.oneOf).toHaveLength(2);
    });

    const cases = agreementCases();

    it('has at least 40 agreement cases, 10 valid and 30 invalid by validatePack', () => {
      expect(typeof window).toBe(windowType);
      const valid = cases.filter((c) => validatePack(c.data).length === 0).length;
      expect(cases.length).toBeGreaterThanOrEqual(40);
      expect(valid).toBeGreaterThanOrEqual(10);
      expect(cases.length - valid).toBeGreaterThanOrEqual(30);
      expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
    });

    it('names only exclusions that exist, each with a reason', () => {
      expect(typeof window).toBe(windowType);
      const names = new Set(VALIDATE_CASES.map((c) => c.name));
      const codes = new Set(VALIDATE_CASES.flatMap((c) => c.issues.map((i) => i.code)));
      for (const [name, reason] of Object.entries(EXCLUSIONS.names)) {
        expect(names.has(name), name).toBe(true);
        expect(reason.length).toBeGreaterThan(0);
      }
      for (const [code, reason] of Object.entries(EXCLUSIONS.codes)) {
        expect(reason.length).toBeGreaterThan(0);
        // a code no case raises is not wrong (layer_unknown and layer_cycle belong to the registry)
        if (!codes.has(code)) expect(['layer_unknown', 'layer_cycle']).toContain(code);
      }
    });

    it.each(cases)('agrees with validatePack: $name', (c) => {
      expect(typeof window).toBe(windowType);
      expect(verdict(c.data)).toBe(validatePack(c.data).length === 0);
    });

    it('copies every closed list of the vocabulary, today', () => {
      expect(typeof window).toBe(windowType);
      for (const [name, list] of COPIED_LISTS) {
        expect(defs[name]?.enum, name).toEqual([...list]);
      }
      const chart = (schema.$defs as unknown as Record<string, Record<string, unknown>>).Chart as {
        properties: { roles: { required: string[]; properties: Record<string, unknown> } };
      };
      expect(chart.properties.roles.required).toEqual([...ACCOUNT_ROLE_KEYS]);
      expect(Object.keys(chart.properties.roles.properties)).toEqual([...ACCOUNT_ROLE_KEYS]);
      const condition = (schema.$defs as unknown as Record<string, unknown>).Condition as {
        oneOf: { properties: { fact?: { const?: string } } }[];
      };
      const facts = condition.oneOf.flatMap((b) =>
        b.properties.fact?.const ? [b.properties.fact.const] : [],
      );
      expect(facts.sort()).toEqual([...FACT_KEYS].sort());
    });

    it('never refuses a pack that validatePack accepts, of every case of T14CS03', () => {
      expect(typeof window).toBe(windowType);
      let accepted = 0;
      for (const c of VALIDATE_CASES) {
        if (c.issues.some((i) => i.code === 'not_plain_data')) continue;
        if (validatePack(c.data).length > 0) continue;
        accepted++;
        expect(verdict(c.data), c.name).toBe(true);
      }
      expect(accepted).toBeGreaterThanOrEqual(10);
    });
  });
}
