// @vitest-environment node
// The public surface of @erp/purchasing is exactly design 4.1 as re-cut (U5: no starter codes):
// 23 values and 10 types, each named in an `export { ... }` or `export type { ... }` clause of
// `src/index.ts`, no other export form, one `"."` entry and `"sideEffects": false`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as purchasing from '../src/index.ts';
import { PURCHASE_KINDS } from '../src/index.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const VALUES = [
  'PURCHASE_KINDS',
  'PurchaseMathError',
  'QTY_ONE',
  'allocate',
  'applyPercent',
  'applyStatedTax',
  'calculatePurchase',
  'checkPayment',
  'checkReceipt',
  'checkReceiptReversal',
  'closeLine',
  'determinePurchaseTax',
  'grniClearing',
  'invoiceStateOf',
  'matchLine',
  'matchStateOf',
  'openQuantity',
  'parsePercent',
  'paymentStateOf',
  'receiptStateOf',
  'roundDiv',
  'suggestQuantity',
  'toInvoice',
];

const TYPES = [
  'DeterminePurchaseInput',
  'DeterminePurchaseResult',
  'LineQty',
  'MatchInput',
  'MatchPolicy',
  'PurchaseCalcLine',
  'PurchaseCalculation',
  'PurchaseCode',
  'PurchaseKind',
  'PurchaseRow',
];

/** `source` without its comments. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/** The names of the export clauses of `source`: a `type` prefix (on the clause or name) is a type. */
export function exportedNames(source: string): { values: string[]; types: string[] } {
  const values: string[] = [];
  const types: string[] = [];
  for (const clause of withoutComments(source).matchAll(/export\s+(type\s+)?\{([^}]*)\}/g)) {
    for (const raw of (clause[2] as string).split(',')) {
      const entry = raw.trim();
      if (entry === '') continue;
      const isType = Boolean(clause[1]) || entry.startsWith('type ');
      const name = (
        entry
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)
          .pop() as string
      ).trim();
      (isType ? types : values).push(name);
    }
  }
  return { values: values.sort(), types: types.sort() };
}

/** True when `source` exports anything other than through a named export clause. */
export function hasOtherExportForm(source: string): boolean {
  const text = withoutComments(source);
  if (/export\s*\*/.test(text)) return true;
  if (/export\s+default\b/.test(text)) return true;
  // Every `export` must open a clause: `export {` or `export type {`.
  for (const m of text.matchAll(/\bexport\b/g)) {
    const rest = text.slice((m.index as number) + 'export'.length);
    if (!/^\s+(type\s+)?\{/.test(rest) && !/^\s*\{/.test(rest)) return true;
  }
  return false;
}

describe('the public surface of @erp/purchasing', () => {
  const source = readFileSync(join(pkgRoot, 'src/index.ts'), 'utf8');

  it('names exactly the 23 values and the 10 types in its export clauses', () => {
    const { values, types } = exportedNames(source);
    expect(values).toEqual([...VALUES].sort());
    expect(types).toEqual([...TYPES].sort());
    expect(values).toHaveLength(23);
    expect(types).toHaveLength(10);
  });

  it('has exactly the 23 values at runtime', () => {
    expect(Object.keys(purchasing).sort()).toEqual([...VALUES].sort());
  });

  it('uses no other export form', () => {
    expect(hasOtherExportForm(source)).toBe(false);
  });

  it('the parser tells the forms apart', () => {
    expect(exportedNames("export { a, type B, c as d } from './x.ts';")).toEqual({
      values: ['a', 'd'],
      types: ['B'],
    });
    expect(exportedNames("export type { E, F } from './x.ts';").types).toEqual(['E', 'F']);
    expect(exportedNames("// export { hidden } from './x.ts';").values).toEqual([]);
    expect(
      hasOtherExportForm("export { a } from './x.ts';\nexport type { B } from './x.ts';"),
    ).toBe(false);
    expect(hasOtherExportForm("export * from './x.ts';")).toBe(true);
    expect(hasOtherExportForm('export const a = 1;')).toBe(true);
    expect(hasOtherExportForm('export function a() {}')).toBe(true);
    expect(hasOtherExportForm('export type A = string;')).toBe(true);
    expect(hasOtherExportForm('export interface A {}')).toBe(true);
    expect(hasOtherExportForm('export default 1;')).toBe(true);
  });

  it('keeps PURCHASE_KINDS frozen', () => {
    expect(Object.isFrozen(PURCHASE_KINDS)).toBe(true);
    expect(PURCHASE_KINDS).toEqual([
      'eu_goods',
      'eu_services',
      'non_eu_services',
      'domestic_reverse_goods',
      'domestic_reverse_services',
      'import',
    ]);
  });

  it('has one "." entry, no dependency and "sideEffects": false', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as {
      name: string;
      sideEffects: unknown;
      exports: unknown;
      dependencies?: Record<string, string>;
    };
    expect(pkg.name).toBe('@erp/purchasing');
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
  });
});
