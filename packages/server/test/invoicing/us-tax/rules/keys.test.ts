// The keys of stored tax rows (T15US04a). Pure.
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import type { TaxBreakdownEntry } from '../../../../src/adapters/tax-provider.ts';
import { applyAnswer, type UsTaxRow } from '../../../../src/invoicing/us-tax/answer.ts';
import {
  jurisdictionKeys,
  keyOnLine,
  type StoredTaxRow,
  twinsInKeyOrder,
} from '../../../../src/invoicing/us-tax/keys.ts';
import { line, okPlan } from './support.ts';

function entry(over: Partial<TaxBreakdownEntry> = {}): TaxBreakdownEntry {
  return {
    level: 'district',
    country: 'US',
    region: 'CA',
    name: 'Transit',
    code: null,
    rate: '1',
    taxable: 10_000,
    tax: 100,
    reason: 'standard_rated',
    ...over,
  };
}

const stored = (row: UsTaxRow): StoredTaxRow => ({
  id: newId(),
  lineId: row.lineId,
  level: row.level,
  region: row.region,
  code: row.code,
  name: row.name,
});

const row = (id: string, over: Partial<StoredTaxRow> = {}): StoredTaxRow => ({
  id,
  lineId: 'l1',
  level: 'district',
  region: 'CA',
  code: null,
  name: 'Transit',
  ...over,
});

describe('jurisdictionKeys', () => {
  it('gives back the keys of applyAnswer from shuffled rows, twins included', () => {
    const lines = [line(), line({ id: 'line-2' }), line({ id: 'line-3' })];
    const breakdown = [
      entry({ level: 'state', name: 'California', rate: '6', tax: 600 }),
      entry(),
      entry(),
      entry(),
      entry({ name: 'Other', code: 'X7' }),
    ];
    const plan = okPlan({ lines: lines.slice(0, 2) });
    const withNone = {
      ...plan,
      none: [{ lineId: 'line-3', reason: 'us_not_registered' as const }],
    };
    const applied = applyAnswer(withNone, lines, {
      totalTax: 2_000,
      lines: ['line-1', 'line-2'].map((reference) => ({ reference, tax: 1_000, breakdown })),
    });
    if (!applied.ok) throw new Error('mismatch');
    const rows = applied.rows.map(stored);
    const shuffled = [...rows].reverse();
    shuffled.push(...shuffled.splice(0, 4));
    const keys = jurisdictionKeys(shuffled);
    expect(rows.map((r) => keys.get(r.id))).toEqual(applied.rows.map((r) => r.key));
    expect(keys.get(rows[3]?.id ?? '')).toBe('line-1:district:CA:Transit:3');
    expect(keys.get(rows[4]?.id ?? '')).toBe('line-1:district:CA:X7');
    expect(keys.get(rows.at(-1)?.id ?? '')).toBe('line-3');
  });

  it('numbers two districts of one name in ascending order of id, as text', () => {
    const keys = jurisdictionKeys([row('b'), row('a'), row('B')]);
    expect([keys.get('B'), keys.get('a'), keys.get('b')]).toEqual([
      'l1:district:CA:Transit',
      'l1:district:CA:Transit:2',
      'l1:district:CA:Transit:3',
    ]);
  });

  it('counts null and empty text the same', () => {
    const keys = jurisdictionKeys([
      row('1', { region: null, code: null }),
      row('2', { region: '', code: '' }),
      row('3', { level: null, lineId: 'l2' }),
      row('4', { level: '', lineId: 'l2' }),
      row('5', { lineId: 'l3', name: null }),
    ]);
    expect([...keys.values()]).toEqual([
      'l1:district::Transit',
      'l1:district::Transit:2',
      'l2',
      'l2:2',
      'l3:district:CA:',
    ]);
  });

  it('takes the code before the name and changes no input', () => {
    const rows = Object.freeze([Object.freeze(row('2', { code: 'C1' })), Object.freeze(row('1'))]);
    expect(jurisdictionKeys(rows).get('2')).toBe('l1:district:CA:C1');
    expect(rows.map((r) => r.id)).toEqual(['2', '1']);
  });
});

describe('twinsInKeyOrder', () => {
  it('orders only the rows of one jurisdiction, ten of them too, and changes no input', () => {
    const ids = Array.from({ length: 11 }, (_, i) => String(i).padStart(2, '0'));
    const rows = [...ids.map((id) => row(id)), row('99', { level: 'state', name: 'California' })];
    const keys = jurisdictionKeys(rows);
    const keyed = rows.map((r) => Object.freeze({ ...r, key: keys.get(r.id) ?? '' }));
    const given = Object.freeze([...keyed].reverse());
    const ordered = twinsInKeyOrder(given);
    expect(ordered.map((r) => r.id)).toEqual(['99', ...ids]);
    expect(given[0]?.id).toBe('99');
    expect(given[1]?.id).toBe('10');
  });
});

describe('keyOnLine', () => {
  it('moves a key to another line', () => {
    expect(keyOnLine('l1:district:CA:Transit:2', 'l1', 'c9')).toBe('c9:district:CA:Transit:2');
    expect(keyOnLine('l1', 'l1', 'c9')).toBe('c9');
  });

  it('throws a RangeError without the key for a key of another line', () => {
    for (const key of ['l2:state:CA:x', 'l10', 'l10:state:CA:x']) {
      expect(() => keyOnLine(key, 'l1', 'c9')).toThrow(
        new RangeError('tax keys: the key is not one of the line'),
      );
    }
  });
});
