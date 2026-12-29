// Stored values and formula values, and the context of one row (docs/design/part-07.md 2.15,
// 4.4; docs/FORMULAS.md "Values and text forms", "Money").
import type { Decimal, FValue } from '@erp/formula';
import { dec, evaluatePlan } from '@erp/formula/eval';
import { describe, expect, it } from 'vitest';
import { withOtherDigits } from '../../../money/test/other-digits.ts';
import type { FieldDef, RecordRow, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import {
  currencyDigits,
  type FormulaBase,
  fromFValue,
  rowContext,
  toFValue,
} from '../../src/formula/index.ts';
import { planFormula } from '../../src/formula/server.ts';

const f = (type: string, more: Partial<FieldDef> = {}): FieldDef =>
  ({ id: `f-${type}`, key: type.toLowerCase(), type, ...more }) as FieldDef;

const text = (v: FValue | null) => (v === null ? null : (v as Decimal).toString());
const money = (amount: string, currency: string) => ({ amount: dec(amount), currency });

describe('currencyDigits', () => {
  it('takes the minor-unit digits from the platform, whatever Intl says', () => {
    expect(withOtherDigits(() => ['RSD', 'KWD', 'JPY'].map(currencyDigits))).toEqual([2, 3, 0]);
    expect(currencyDigits('EUR')).toBe(2);
    expect(currencyDigits('USD')).toBe(2);
    expect(currencyDigits('JPY')).toBe(0);
    expect(currencyDigits('KWD')).toBe(3);
  });

  it('gives 2 for a code Intl refuses', () => {
    expect(currencyDigits('E1')).toBe(2);
    expect(currencyDigits('')).toBe(2);
  });
});

describe('toFValue', () => {
  it.each([
    ['text', 'Hello'],
    ['longText', 'Line\nline'],
    ['email', 'a@b.example'],
    ['phone', '+4930555'],
    ['url', 'https://example.com'],
    ['date', '2026-03-15'],
    ['dateTime', '2026-03-15T09:00:00.000Z'],
    ['choice', 'open'],
    ['reference', '0190a5e0-0000-7000-8000-000000000101'],
    ['user', '0190a5e0-0000-7000-8000-000000000102'],
  ])('a %s is its string', (type, stored) => {
    expect(toFValue(f(type), stored)).toBe(stored);
  });

  it('a boolean is itself', () => {
    expect(toFValue(f('boolean'), true)).toBe(true);
    expect(toFValue(f('boolean'), false)).toBe(false);
  });

  it('a number is the decimal of its shortest text', () => {
    expect(text(toFValue(f('number'), 0.1))).toBe('0.1');
    expect(text(toFValue(f('number'), -0))).toBe('0');
    expect(text(toFValue(f('number'), 1e21))).toBe('1e+21');
  });

  it('money is the amount in major units and the code', () => {
    const eur = toFValue(f('money'), { amount: 1050, currency: 'EUR' }) as {
      amount: Decimal;
      currency: string;
    };
    expect(eur.amount.toString()).toBe('10.5');
    expect(eur.currency).toBe('EUR');
    const jpy = toFValue(f('money'), { amount: 1500, currency: 'JPY' }) as { amount: Decimal };
    expect(jpy.amount.toString()).toBe('1500');
    const kwd = toFValue(f('money'), { amount: 1250, currency: 'KWD' }) as { amount: Decimal };
    expect(kwd.amount.toString()).toBe('1.25');
  });

  it('a multiChoice and a multiReference are lists of ids', () => {
    expect(toFValue(f('multiChoice'), ['red', 'blue'])).toEqual(['red', 'blue']);
    expect(toFValue(f('multiReference'), ['a', 'b'])).toEqual(['a', 'b']);
    expect(toFValue(f('multiChoice'), [])).toBeNull();
  });

  it('no value, a value of the wrong shape and an unusable field are empty', () => {
    expect(toFValue(f('text'), undefined)).toBeNull();
    expect(toFValue(f('text'), '')).toBeNull();
    expect(toFValue(f('text'), 12)).toBeNull();
    expect(toFValue(f('number'), '12')).toBeNull();
    expect(toFValue(f('money'), 1050)).toBeNull();
    expect(toFValue(f('money'), { amount: 10.5, currency: 'EUR' })).toBeNull();
    expect(toFValue(f('boolean'), 'true')).toBeNull();
    expect(toFValue(f('multiChoice'), 'red')).toBeNull();
    expect(toFValue(f('attachment'), 'file')).toBeNull();
    expect(toFValue(f('geoPoint'), 'x')).toBeNull();
  });
});

describe('fromFValue', () => {
  it('stores 0.1 + 0.2 as 0.3', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    const sum = dec('0.1').plus(dec('0.2'));
    expect(fromFValue(f('number'), sum)).toBe(0.3);
  });

  it('stores a number of 20 significant digits with 15', () => {
    expect(fromFValue(f('number'), dec('12345678901234567890'))).toBe(12345678901234600000);
    expect(fromFValue(f('number'), dec('0.12345678901234567890'))).toBe(0.123456789012346);
    expect(fromFValue(f('number'), dec('-1.00000000000000049'))).toBe(-1);
    expect(fromFValue(f('number'), dec('2.5'))).toBe(2.5);
    expect(Object.is(fromFValue(f('number'), dec('-0')), 0)).toBe(true);
  });

  it('stores money in whole minor units', () => {
    expect(fromFValue(f('money'), money('10.5', 'EUR'))).toEqual({ amount: 1050, currency: 'EUR' });
    expect(fromFValue(f('money'), money('-0.01', 'EUR'))).toEqual({ amount: -1, currency: 'EUR' });
    expect(fromFValue(f('money'), money('1500', 'JPY'))).toEqual({ amount: 1500, currency: 'JPY' });
    expect(fromFValue(f('money'), money('1.25', 'KWD'))).toEqual({ amount: 1250, currency: 'KWD' });
  });

  it('refuses money with a third EUR digit, or any JPY digit', () => {
    expect(fromFValue(f('money'), money('10.505', 'EUR'))).toBeUndefined();
    expect(fromFValue(f('money'), money('1500.5', 'JPY'))).toBeUndefined();
    expect(fromFValue(f('money'), money('1.2505', 'KWD'))).toBeUndefined();
  });

  it('takes the currency digits it is given', () => {
    expect(fromFValue(f('money'), money('10.505', 'EUR'), () => 3)).toEqual({
      amount: 10505,
      currency: 'EUR',
    });
  });

  it('keeps strings, booleans and lists', () => {
    for (const type of ['text', 'email', 'date', 'dateTime', 'choice', 'reference', 'user']) {
      expect(fromFValue(f(type), 'x')).toBe('x');
    }
    expect(fromFValue(f('boolean'), false)).toBe(false);
    expect(fromFValue(f('multiChoice'), ['red'])).toEqual(['red']);
    expect(fromFValue(f('multiReference'), ['a', 'b'])).toEqual(['a', 'b']);
  });

  it('gives undefined for empty, the wrong shape and an unusable field', () => {
    expect(fromFValue(f('text'), null)).toBeUndefined();
    expect(fromFValue(f('text'), '')).toBeUndefined();
    expect(fromFValue(f('text'), dec('1'))).toBeUndefined();
    expect(fromFValue(f('number'), '1')).toBeUndefined();
    expect(fromFValue(f('number'), money('1', 'EUR'))).toBeUndefined();
    expect(fromFValue(f('money'), dec('1'))).toBeUndefined();
    expect(fromFValue(f('boolean'), 'TRUE')).toBeUndefined();
    expect(fromFValue(f('multiChoice'), [])).toBeUndefined();
    expect(fromFValue(f('date'), { ms: dec('1') })).toBeUndefined();
    expect(fromFValue(f('attachment'), 'x')).toBeUndefined();
  });

  it('round-trips every stored value', () => {
    const cases: [string, unknown][] = [
      ['text', 'a'],
      ['number', 12.75],
      ['number', 123456789012345],
      ['money', { amount: 1050, currency: 'EUR' }],
      ['money', { amount: 1500, currency: 'JPY' }],
      ['boolean', true],
      ['date', '2026-03-15'],
      ['multiChoice', ['a', 'b']],
    ];
    for (const [type, stored] of cases) {
      const field = f(type);
      expect(fromFValue(field, toFValue(field, stored as never))).toEqual(stored);
    }
  });
});

describe('rowContext', () => {
  const type: RecordTypeDef = {
    id: 'type-line',
    key: 'line',
    storage: 'json',
    fields: [
      { id: 'f-qty', key: 'quantity', type: 'number' },
      { id: 'f-price', key: 'unit_price', type: 'money' },
      { id: 'f-name', key: 'name', type: 'text' },
    ],
  };
  const row: RecordRow = {
    id: '0190a5e0-0000-7000-8000-000000000001',
    typeId: 'type-line',
    ownerId: '0190a5e0-0000-7000-8000-000000000002',
    createdAt: '2026-03-15T09:00:00.000Z',
    createdBy: null,
    updatedAt: '2026-03-16T10:00:00.000Z',
    updatedBy: '0190a5e0-0000-7000-8000-000000000003',
    version: 4,
    values: { 'f-qty': 3, 'f-price': { amount: 1050, currency: 'EUR' } },
  };
  const base: FormulaBase = {
    now: new Date('2026-03-16T12:00:00.000Z'),
    today: '2026-03-16',
    timeZone: 'Europe/Paris',
    userId: 'u-1',
    currencyDigits,
  };

  it('answers system fields from the row', () => {
    const ctx = rowContext(type, row, base);
    expect(ctx.field('id')).toBe(row.id);
    expect(ctx.field('ownerId')).toBe(row.ownerId);
    expect(ctx.field('createdAt')).toBe(row.createdAt);
    expect(ctx.field('createdBy')).toBeNull();
    expect(ctx.field('updatedAt')).toBe(row.updatedAt);
    expect(ctx.field('updatedBy')).toBe(row.updatedBy);
    expect(text(ctx.field('version'))).toBe('4');
  });

  it('answers own fields by id and is empty for anything else', () => {
    const ctx = rowContext(type, row, base);
    expect(text(ctx.field('f-qty'))).toBe('3');
    expect(ctx.field('f-price')).toMatchObject({ currency: 'EUR' });
    expect(ctx.field('f-name')).toBeNull();
    expect(ctx.field('quantity')).toBeNull();
    expect(ctx.field('f-other')).toBeNull();
    expect(ctx.field('__proto__')).toBeNull();
    expect(ctx.field('constructor')).toBeNull();
  });

  it('keeps the base and has no loader members', () => {
    const ctx = rowContext(type, row, base);
    expect(ctx.now).toBe(base.now);
    expect(ctx.today).toBe('2026-03-16');
    expect(ctx.timeZone).toBe('Europe/Paris');
    expect(ctx.userId).toBe('u-1');
    expect(ctx.currencyDigits('JPY')).toBe(0);
    expect(ctx.via).toBeUndefined();
    expect(ctx.rollup).toBeUndefined();
  });

  it('evaluates a plan on a row and stores the result', () => {
    const schema: SchemaView = { types: [type] };
    const ctx = rowContext(type, { ...row, values: { 'f-qty': 0.1 } }, base);
    const sum = planFormula(schema, 'type-line', 'quantity + 0.2', 'value');
    if (!sum.ok) throw new Error(JSON.stringify(sum.issues));
    expect(fromFValue(type.fields[0] as FieldDef, evaluatePlan(sum.plan, ctx).value)).toBe(0.3);

    const total = planFormula(schema, 'type-line', 'ROUND(quantity * unit_price)', 'computed');
    if (!total.ok) throw new Error(JSON.stringify(total.issues));
    const value = evaluatePlan(
      total.plan,
      rowContext(
        type,
        { ...row, values: { 'f-qty': 1.5, 'f-price': { amount: 1001, currency: 'EUR' } } },
        base,
      ),
    ).value;
    // 1.5 * 10.01 = 15.015, rounded to the currency's digits.
    expect(fromFValue(type.fields[1] as FieldDef, value)).toEqual({
      amount: 1502,
      currency: 'EUR',
    });
  });
});
