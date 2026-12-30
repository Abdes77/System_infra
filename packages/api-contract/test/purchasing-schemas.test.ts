// The wire schemas of part 17's purchase orders and goods receipts (design part-17 4.2).
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  purchasingOrdersCalculateInputSchema,
  purchasingOrdersCalculateOutputSchema,
  purchasingOrdersCancelInputSchema,
  purchasingOrdersCancelOutputSchema,
  purchasingOrdersCloseInputSchema,
  purchasingOrdersCloseOutputSchema,
  purchasingOrdersPlaceInputSchema,
  purchasingOrdersPlaceOutputSchema,
  purchasingQuantitySchema,
  purchasingReceiptsFromOrderInputSchema,
  purchasingReceiptsFromOrderOutputSchema,
  purchasingReceiptsPostInputSchema,
  purchasingReceiptsPostOutputSchema,
  purchasingReceiptsReverseInputSchema,
  purchasingReceiptsReverseOutputSchema,
  recordRowSchema,
} from '../src/schemas/index.ts';

const commandId = '7f1d2c3a-4b5e-4f60-8a9b-0c1d2e3f4a5b';

const inputs: [string, z.ZodType, Record<string, unknown>][] = [
  ['orders.calculate', purchasingOrdersCalculateInputSchema, { id: 'a' }],
  ['orders.place', purchasingOrdersPlaceInputSchema, { id: 'a', expectedVersion: 1, commandId }],
  ['orders.close', purchasingOrdersCloseInputSchema, { id: 'a', commandId }],
  ['orders.cancel', purchasingOrdersCancelInputSchema, { id: 'a', commandId }],
  ['receipts.fromOrder', purchasingReceiptsFromOrderInputSchema, { orderId: 'a', commandId }],
  ['receipts.post', purchasingReceiptsPostInputSchema, { id: 'a', expectedVersion: 1, commandId }],
  ['receipts.reverse', purchasingReceiptsReverseInputSchema, { id: 'a', commandId }],
];

describe.each(inputs)('purchasing %s input', (_name, schema, smallest) => {
  it('accepts the smallest value', () => {
    expect(schema.parse(smallest)).toEqual(smallest);
  });
  it('refuses an unknown member', () => {
    expect(schema.safeParse({ ...smallest, extra: 1 }).success).toBe(false);
  });
  it('refuses each missing member', () => {
    for (const member of Object.keys(smallest)) {
      const rest = { ...smallest };
      delete rest[member];
      expect(schema.safeParse(rest).success, member).toBe(false);
    }
  });
  it('refuses a commandId that is no UUID and a version that is no integer', () => {
    if ('commandId' in smallest) {
      expect(schema.safeParse({ ...smallest, commandId: 'x' }).success).toBe(false);
    }
    if ('expectedVersion' in smallest) {
      expect(schema.safeParse({ ...smallest, expectedVersion: 1.5 }).success).toBe(false);
    }
  });
});

describe('purchasing quantity', () => {
  it.each(['0', '1', '-1', '1.5', '0.000001', '999999999.999999', '-999999999.999999'])(
    'accepts %j',
    (value) => {
      expect(purchasingQuantitySchema.safeParse(value).success).toBe(true);
    },
  );
  it.each([
    '1000000000',
    '1.0000001',
    '1e3',
    '+1',
    '.5',
    '5.',
    '',
    ' ',
    ' 1',
    '1 ',
    '1\n',
    '1 000',
    '1,5',
  ])('refuses %j', (value) => {
    expect(purchasingQuantitySchema.safeParse(value).success).toBe(false);
  });
  it('refuses a number', () => {
    expect(purchasingQuantitySchema.safeParse(1).success).toBe(false);
  });
});

describe('purchasing lineIds and exchangeRate', () => {
  const close = (lineIds: string[]) =>
    purchasingOrdersCloseInputSchema.safeParse({ id: 'a', commandId, lineIds }).success;
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `line-${i}`);

  it('takes 1 to 1,000 ids, none twice', () => {
    expect(close([])).toBe(false);
    expect(close(ids(1))).toBe(true);
    expect(close(ids(1000))).toBe(true);
    expect(close(ids(1001))).toBe(false);
    expect(close(['a', 'b', 'a'])).toBe(false);
  });

  it('takes the total shown as an amount with its currency, and may do without it', () => {
    const place = (expectedTotal: unknown) =>
      purchasingOrdersPlaceInputSchema.safeParse({
        id: 'a',
        expectedVersion: 1,
        commandId,
        expectedTotal,
      }).success;
    expect(place(undefined)).toBe(true);
    expect(place({ amount: 60_000, currency: 'SEK' })).toBe(true);
    for (const wrong of [
      null,
      60_000,
      { amount: 60_000 },
      { currency: 'SEK' },
      { amount: '60000', currency: 'SEK' },
      { amount: 60_000, currency: 'SEK', more: 1 },
    ]) {
      expect(place(wrong), JSON.stringify(wrong)).toBe(false);
    }
  });

  it('takes the lines shown, 1 to 1,000, none twice, and may do without them', () => {
    const post = (expectedLines: unknown) =>
      purchasingReceiptsPostInputSchema.safeParse({
        id: 'a',
        expectedVersion: 1,
        commandId,
        expectedLines,
      }).success;
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `line-${i}`, orderLineId: 'o', quantity: '1.5' }));
    expect(post(undefined)).toBe(true);
    expect(post(lines(1))).toBe(true);
    expect(post(lines(1000))).toBe(true);
    for (const wrong of [
      null,
      [],
      lines(1001),
      [...lines(1), ...lines(1)],
      [{ id: 'a', orderLineId: 'o' }],
      [{ id: 'a', quantity: '1' }],
      [{ orderLineId: 'o', quantity: '1' }],
      [{ id: 'a', orderLineId: 'o', quantity: 1 }],
      [{ id: 'a', orderLineId: 'o', quantity: '1.0000001' }],
      [{ id: 'a', orderLineId: 'o', quantity: '1', more: 1 }],
      ['a'],
    ]) {
      expect(post(wrong), JSON.stringify(wrong)?.slice(0, 80)).toBe(false);
    }
  });

  it('takes the exchange rate as a string only', () => {
    const post = (exchangeRate: unknown) =>
      purchasingReceiptsPostInputSchema.safeParse({
        id: 'a',
        expectedVersion: 1,
        commandId,
        exchangeRate,
      }).success;
    expect(post('10.25')).toBe(true);
    expect(post(10.25)).toBe(false);
  });
});

describe('purchasing outputs', () => {
  it('calculate: amounts and issue codes, each amount or null', () => {
    const result = {
      lines: [
        { id: 'a', net: { amount: 100, currency: 'EUR' }, issue: null },
        { id: 'b', net: null, issue: 'missing_price' },
      ],
      netTotal: null,
      issues: [{ path: 'lines.b', code: 'missing_price' }],
    };
    expect(purchasingOrdersCalculateOutputSchema.parse(result)).toEqual(result);
    expect(purchasingOrdersCalculateOutputSchema.safeParse({ lines: [] }).success).toBe(false);
  });

  it('receipts.fromOrder: the new id', () => {
    expect(purchasingReceiptsFromOrderOutputSchema.parse({ id: 'a' })).toEqual({ id: 'a' });
    expect(purchasingReceiptsFromOrderOutputSchema.safeParse({}).success).toBe(false);
  });

  it('the other procedures answer a record row', () => {
    for (const schema of [
      purchasingOrdersPlaceOutputSchema,
      purchasingOrdersCloseOutputSchema,
      purchasingOrdersCancelOutputSchema,
      purchasingReceiptsPostOutputSchema,
      purchasingReceiptsReverseOutputSchema,
    ]) {
      expect(schema).toBe(recordRowSchema);
    }
  });
});
