// @vitest-environment node
// `printFormula` writes text that parses back to the same tree, with minimal parentheses, and
// writes resolved nodes through `PrintNames`.
import { describe, expect, it } from 'vitest';
import { parseFormula, stripPositions } from '../src/parse/index.ts';
import { type PrintNames, printFormula } from '../src/print.ts';
import type { Node } from '../src/types.ts';
import { loadCorpus } from './corpus-format.ts';

function tree(src: string): Node {
  const r = parseFormula(src);
  if (!r.ok) throw new Error(`${src}: ${JSON.stringify(r.issues)}`);
  return r.ast;
}

/** Parse, print, parse again: the trees without positions are equal. */
function roundTrip(src: string): string {
  const first = tree(src);
  const printed = printFormula(first);
  expect(stripPositions(tree(printed)), `${src} -> ${printed}`).toEqual(stripPositions(first));
  return printed;
}

describe('printFormula on the corpus', () => {
  it('prints every corpus formula that parses back to the same tree', () => {
    let count = 0;
    for (const ex of loadCorpus()) {
      const r = parseFormula(ex.formula);
      if (!r.ok) continue;
      const printed = printFormula(r.ast);
      const again = parseFormula(printed);
      expect(again.ok, `${ex.name}: ${printed}`).toBe(true);
      if (again.ok) expect(stripPositions(again.ast), ex.name).toEqual(stripPositions(r.ast));
      count++;
    }
    expect(count).toBeGreaterThan(300);
  });
});

describe('printFormula on unresolved trees', () => {
  it('writes literals and names', () => {
    expect(roundTrip('12.50')).toBe('12.50');
    expect(roundTrip('"say ""hi"""')).toBe('"say ""hi"""');
    expect(roundTrip('""')).toBe('""');
    expect(roundTrip('"a\nb\\c"')).toBe('"a\nb\\c"');
    expect(roundTrip('TRUE')).toBe('TRUE');
    expect(roundTrip('FALSE')).toBe('FALSE');
    expect(roundTrip('BLANK')).toBe('BLANK');
    expect(roundTrip('customer.region.name')).toBe('customer.region.name');
  });

  it('writes the fewest parentheses', () => {
    expect(roundTrip('((a + b)) * c')).toBe('(a + b) * c');
    expect(roundTrip('(a * b) + c')).toBe('a * b + c');
    expect(roundTrip('a - (b - c)')).toBe('a - (b - c)');
    expect(roundTrip('(a - b) - c')).toBe('a - b - c');
    expect(roundTrip('a / (b * c)')).toBe('a / (b * c)');
    expect(roundTrip('(a OR b) AND c')).toBe('(a OR b) AND c');
    expect(roundTrip('a OR (b AND c)')).toBe('a OR b AND c');
    expect(roundTrip('a OR (b OR c)')).toBe('a OR (b OR c)');
    expect(roundTrip('(NOT a) = b')).toBe('(NOT a) = b');
    expect(roundTrip('NOT (a = b)')).toBe('NOT a = b');
    expect(roundTrip('NOT (a OR b)')).toBe('NOT (a OR b)');
    expect(roundTrip('TRUE = (NOT FALSE)')).toBe('TRUE = (NOT FALSE)');
    expect(roundTrip('(NOT a) AND b')).toBe('NOT a AND b');
    expect(roundTrip('a AND (NOT b)')).toBe('a AND NOT b');
    expect(roundTrip('NOT NOT a')).toBe('NOT NOT a');
    expect(roundTrip('(1 < 2) = TRUE')).toBe('1 < 2 = TRUE');
    expect(roundTrip('1 < (2 = TRUE)')).toBe('1 < (2 = TRUE)');
    expect(roundTrip('(1 + 2) & 3')).toBe('1 + 2 & 3');
    expect(roundTrip('1 + (2 & 3)')).toBe('1 + (2 & 3)');
    expect(roundTrip('a & (b & c)')).toBe('a & (b & c)');
    expect(roundTrip('-(2) * 3')).toBe('-2 * 3');
    expect(roundTrip('-(2 * 3)')).toBe('-(2 * 3)');
    expect(roundTrip('2 * -3')).toBe('2 * -3');
    expect(roundTrip('1 - -a')).toBe('1 - -a');
    expect(roundTrip('--a')).toBe('--a');
    expect(roundTrip('-(NOT a)')).toBe('-(NOT a)');
    expect(roundTrip('NOT -a')).toBe('NOT -a');
  });

  it('keeps the operator NOT apart from the function NOT', () => {
    expect(roundTrip('NOT (a)')).toBe('NOT a');
    expect(roundTrip('NOT(a)')).toBe('NOT(a)');
    expect(roundTrip('NOT NOT(a)')).toBe('NOT NOT(a)');
    expect(roundTrip('NOT(a) = b')).toBe('NOT(a) = b');
  });

  it('writes calls and WHERE', () => {
    expect(roundTrip('FOO( )')).toBe('FOO()');
    expect(roundTrip('IF(a OR b,1,-2)')).toBe('IF(a OR b, 1, -2)');
    expect(roundTrip('COUNT(task WHERE status = "Open" AND (hours > 2 OR x))')).toBe(
      'COUNT(task WHERE status = "Open" AND (hours > 2 OR x))',
    );
    expect(roundTrip('F(a WHERE b, c)')).toBe('F(a WHERE b, c)');
    expect(roundTrip('F(G(a WHERE b) WHERE c)')).toBe('F(G(a WHERE b) WHERE c)');
  });

  it('refuses a WHERE without a first argument', () => {
    expect(() =>
      printFormula({ k: 'call', fn: 'F', args: [], where: { k: 'bool', v: true } }),
    ).toThrow(Error);
  });
});

describe('printFormula on resolved trees', () => {
  const names: PrintNames = {
    field: (id, via) => [...(via ?? []).map((v) => `ref_${v}`), `f_${id}`].join('.'),
    variable: (name, fieldId) => (fieldId === undefined ? name : `${name}.f_${fieldId}`),
    option: (_fieldId, id) => `Label "${id}"`,
    reverse: (typeId, fieldId) => `${typeId}_by_${fieldId}`,
  };

  it('writes fields, variables, options and rollups through the names', () => {
    expect(printFormula({ k: 'field', id: 'a' }, names)).toBe('f_a');
    expect(printFormula({ k: 'field', id: 'a', via: ['x', 'y'] }, names)).toBe('ref_x.ref_y.f_a');
    expect(printFormula({ k: 'var', name: 'threshold' }, names)).toBe('threshold');
    expect(printFormula({ k: 'var', name: 'old', fieldId: 's' }, names)).toBe('old.f_s');
    expect(printFormula({ k: 'option', fieldId: 's', id: 'won' }, names)).toBe('"Label ""won"""');
    expect(
      printFormula(
        { k: 'rollup', fn: 'SUM', typeId: 'line', fieldId: 'deal', measure: 'amt' },
        names,
      ),
    ).toBe('SUM(line_by_deal.f_amt)');
    const where: Node = {
      k: 'bin',
      op: '=',
      l: { k: 'field', id: 'status' },
      r: { k: 'option', fieldId: 'status', id: 'open' },
    };
    const count: Node = { k: 'rollup', fn: 'COUNT', typeId: 'task', fieldId: 'deal', where };
    expect(printFormula(count, names)).toBe(
      'COUNT(task_by_deal WHERE f_status = "Label ""open""")',
    );
    const sum: Node = {
      k: 'bin',
      op: '*',
      l: { k: 'bin', op: '+', l: { k: 'field', id: 'a' }, r: { k: 'var', name: 'v' } },
      r: { k: 'un', op: '-', a: count },
    };
    expect(printFormula(sum, names)).toBe(
      '(f_a + v) * -COUNT(task_by_deal WHERE f_status = "Label ""open""")',
    );
  });

  it('prints text that parses to the unresolved form of the names', () => {
    const resolved: Node = {
      k: 'bin',
      op: 'and',
      l: { k: 'field', id: 'stage', via: ['customer'] },
      r: { k: 'un', op: 'not', a: { k: 'var', name: 'flag' } },
    };
    const printed = printFormula(resolved, names);
    expect(stripPositions(tree(printed))).toEqual({
      k: 'bin',
      op: 'and',
      l: { k: 'name', path: ['ref_customer', 'f_stage'] },
      r: { k: 'un', op: 'not', a: { k: 'name', path: ['flag'] } },
    });
  });

  it('throws a plain Error for a resolved node without names', () => {
    const resolved: Node[] = [
      { k: 'field', id: 'a' },
      { k: 'var', name: 'old' },
      { k: 'option', fieldId: 's', id: 'o' },
      { k: 'rollup', fn: 'COUNT', typeId: 't', fieldId: 'f' },
      { k: 'bin', op: '+', l: { k: 'num', v: '1' }, r: { k: 'field', id: 'a' } },
    ];
    for (const node of resolved) {
      expect(() => printFormula(node)).toThrow(Error);
    }
  });
});
