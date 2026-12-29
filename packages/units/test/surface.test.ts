// @vitest-environment node
// The public surface of @erp/units is final since TIP9S01: nine parts write code against it. Every name
// stands in an `export { ... }` or `export type { ... }` clause of `src/index.ts`, in no other form.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as units from '../src/index.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const VALUES = [
  // types.ts, refusal.ts, side-fields.ts
  'UNIT_STATES',
  'HOLDING_KINDS',
  'UNIT_COST_KINDS',
  'UNIT_REFUSAL_CODES',
  'UnitRefusal',
  'SIDE_FIELDS',
  'sidesFor',
  'withoutHidden',
  // states.ts
  'UNIT_MOVES',
  'canMove',
  'backState',
  'forSaleOf',
  'saleOnMove',
  // identifiers.ts, check-digit.ts, readings.ts
  'IDENTIFIER_LIMIT',
  'normaliseIdentifier',
  'CHECK_DIGITS',
  'checkDigit',
  'UNIT_MEASURES',
  'MEASURE_UNITS',
  'measureUnitFits',
  'normaliseReading',
  'compareReadings',
  'judgeReading',
  // days.ts, holdings.ts
  'isDay',
  'daysBetween',
  'applyHolding',
  'holderAt',
  'holdingsOn',
  'lastOwnHolding',
  'holdingFor',
  'holderOf',
  'inStock',
  'inStockSince',
  'onItsWay',
  'daysHeld',
  'arrivalOf',
  'orderRefusal',
  'stateAfterArrival',
  'comingIn',
  'stateAfterHolder',
  'callOffOrder',
  'undoSale',
  // costs.ts, margin.ts
  'totalsOf',
  'expectedCosts',
  'stands',
  'reverseOf',
  'SALE_NET_ORDER',
  'netOf',
  'marginOf',
];

const TYPES = [
  // types.ts
  'Money',
  'Subject',
  'LocalizedText',
  'FieldValue',
  'UnitIssue',
  'UnitState',
  'HoldingKind',
  'HoldingValue',
  'UnitCostKind',
  'UnitMeasure',
  'UnitHolder',
  'UnitHolderAsked',
  'UnitProfile',
  'UnitClass',
  'UnitHolding',
  'UnitCostEntry',
  'UnitSalePeriod',
  'UnitMargin',
  'UnitHow',
  'BringIn',
  // api.ts, refusal.ts, side-fields.ts
  'UnitsHandles',
  'UnitsApi',
  'UnitMoved',
  'UnitRefusalCode',
  'SideField',
  'SideTable',
  'VisibleFields',
  // states.ts
  'MoveTargets',
  'PackMoves',
  'MoveAsked',
  'MoveRefusal',
  'MoveAnswer',
  'SaleNow',
  // check-digit.ts, readings.ts
  'CheckDigitName',
  'CheckDigitResult',
  'Reading',
  'ReadingJudged',
  // holdings.ts
  'Holder',
  'HoldingChange',
  'HoldingOutcome',
  'UnitPlace',
  'Arrival',
  // costs.ts, margin.ts
  'UnitCostTotals',
  'SaleScheme',
  'SaleNet',
  'SaleNetReader',
  'NetAnswer',
];

/** `source` without its comments. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/** The names of the export clauses of `source`: a `type` prefix (on the clause or name) is a type. */
function exportedNames(source: string): { values: string[]; types: string[] } {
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
function hasOtherExportForm(source: string): boolean {
  return /\bexport\b(?!\s*(type\s*)?\{)/.test(withoutComments(source));
}

describe('the public surface of @erp/units', () => {
  const source = readFileSync(join(pkgRoot, 'src/index.ts'), 'utf8');

  it('names exactly these values and types in its export clauses', () => {
    const { values, types } = exportedNames(source);
    expect(values).toEqual([...VALUES].sort());
    expect(types).toEqual([...TYPES].sort());
  });

  it('has exactly these values at runtime', () => {
    expect(Object.keys(units).sort()).toEqual([...VALUES].sort());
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
    for (const other of [
      "export * from './x.ts';",
      'export const a = 1;',
      'export function a() {}',
      'export type A = string;',
      'export interface A {}',
      'export default 1;',
    ]) {
      expect(hasOtherExportForm(other), other).toBe(true);
    }
  });

  it('names the stand-in and the shared suite in the entry "./testing"', async () => {
    const testing = readFileSync(join(pkgRoot, 'src/testing/index.ts'), 'utf8');
    expect(exportedNames(testing)).toEqual({
      values: ['createPretendedUnits', 'pretendedHarness', 'unitsSuite'],
      types: [
        'PretendedOptions',
        'PretendedUnits',
        'UnitEvent',
        'UnitsBench',
        'UnitsCase',
        'UnitsHarness',
        'UnitsRegistrations',
      ],
    });
    expect(hasOtherExportForm(testing)).toBe(false);
    expect(Object.keys(await import('../src/testing/index.ts')).sort()).toEqual([
      'createPretendedUnits',
      'pretendedHarness',
      'unitsSuite',
    ]);
  });

  it('has the entries "." and "./testing", no dependency and "sideEffects": false', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(pkg.name).toBe('@erp/units');
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({
      '.': './src/index.ts',
      './testing': './src/testing/index.ts',
    });
    for (const kind of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      expect(Object.keys(pkg[kind] ?? {}), kind).toEqual([]);
    }
  });
});

describe('the constants of @erp/units', () => {
  it.each<[string, readonly string[], string]>([
    [
      'UNIT_STATES',
      units.UNIT_STATES,
      'expected received in_preparation ready for_sale reserved sold delivered archived',
    ],
    ['HOLDING_KINDS', units.HOLDING_KINDS, 'own consigned customer stored'],
    [
      'UNIT_COST_KINDS',
      units.UNIT_COST_KINDS,
      'purchase work part outside goods transport fee cover storage commission other',
    ],
    ['UNIT_MEASURES', units.UNIT_MEASURES, 'distance hours count'],
    ['CHECK_DIGITS', units.CHECK_DIGITS, 'iso3779 iso10087'],
    ['SALE_NET_ORDER', units.SALE_NET_ORDER, 'margin consignment ordinary'],
    [
      'UNIT_REFUSAL_CODES',
      units.UNIT_REFUSAL_CODES,
      'identifier_taken identifier_needed identifier_too_long already_ours other_holder is_here ' +
        'holding_overlap day_before_last holding_unknown not_on_its_way legal_entity_locked ' +
        'sale_not_last internal_sale sale_has_owner not_sold price_changed amount_invalid ' +
        'amount_too_large other_currency purchase_has_its_own_way purchase_has_owner ' +
        'purchase_exists already_reversed is_reversal mixed_holdings holding_needed period_locked ' +
        'no_measure reading_invalid day_invalid in_use not_found too_many not_available',
    ],
  ])('%s has its words, in this order, and is frozen', (_name, list, words) => {
    expect([...list]).toEqual(words.split(' '));
    expect(Object.isFrozen(list)).toBe(true);
  });

  it('an identifier has at most 64 characters', () => {
    expect(units.IDENTIFIER_LIMIT).toBe(64);
  });

  it('MEASURE_UNITS has the words of each measure, frozen to the last list', () => {
    expect(units.MEASURE_UNITS).toEqual({ distance: ['km', 'mi'], hours: ['h'], count: [] });
    for (const part of [units.MEASURE_UNITS, ...Object.values(units.MEASURE_UNITS)]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
  });

  it('UNIT_MOVES is frozen', () => {
    expect(Object.isFrozen(units.UNIT_MOVES)).toBe(true);
  });
});

describe('UnitRefusal', () => {
  it('is an error with its code, and the unit when it is given', () => {
    const plain = new units.UnitRefusal('not_sold');
    expect(plain).toBeInstanceOf(Error);
    expect([plain.name, plain.code, plain.message]).toEqual([
      'UnitRefusal',
      'not_sold',
      'not_sold',
    ]);
    expect(plain.unitId).toBeUndefined();
    expect(new units.UnitRefusal('identifier_taken', 'u1').unitId).toBe('u1');
  });
});
