// The toy with its repair about money, and four that lack a part of it, for the tests of
// `money-checks.ts`. The toy's own wire takes the caller's digits and is the one with no check.
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import type { WireContext } from '../../../../../src/advertising/transport/wire-types.ts';
import type { AnyOperation } from '../kit.ts';
import { CURRENCY_MARK, type CurrencyProbe } from '../money-checks.ts';
import { toyOperations } from './wire.ts';

type Table = ReadonlyMap<string, number>;

const right: Table = new Map(CURRENCY_CODES.map((code) => [code, currencyDigits(code)]));

const fits = (table: Table, { currency, currencyDigits: digits }: WireContext): boolean =>
  table.get(currency) === digits;

function guarded(table: Table, operation: AnyOperation, alsoReads: boolean): AnyOperation {
  return {
    effect: operation.effect,
    build(ctx, input) {
      // A read holds no amount on its way out; it is refused where its answer is.
      if (operation.effect === 'change' && !fits(table, ctx)) {
        throw new TypeError('The currency does not have these digits');
      }
      return operation.build(ctx, input);
    },
    parse(ctx, input, response) {
      if (!alsoReads || fits(table, ctx)) return operation.parse(ctx, input, response);
      return {
        ok: false,
        error: {
          class: 'invalid',
          code: 'bad_currency',
          message: 'The currency does not have these digits',
          retryAfterMs: null,
          field: 'currencyDigits',
          outcome: 'unknown',
        },
      };
    },
  };
}

const toy = (table: Table, alsoReads = true): ReadonlyMap<string, AnyOperation> =>
  new Map(
    [...toyOperations].map(([name, operation]) => [name, guarded(table, operation, alsoReads)]),
  );

export const toyMoney = {
  good: toy(right),
  noCheck: toyOperations,
  hufTwoDigits: toy(new Map([...right, ['HUF', 2]])),
  checksSendingAlone: toy(right, false),
  refusesAll: toy(new Map()),
};

const ctx: WireContext = {
  accountId: '1001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: '3001',
  now: '2026-12-22T12:00:00.000Z',
};

export const toyMoneyProbe: CurrencyProbe = {
  sends: [
    {
      operation: 'createAdGroup',
      ctx,
      input: {
        campaignId: '4001',
        name: 'Spring',
        goal: 'visits',
        dailyMinor: 10_000_000,
        startDay: '2027-01-04',
        places: [],
        requestId: 'r1',
      },
    },
  ],
  reads: [
    {
      operation: 'getObject',
      ctx,
      input: { kind: 'campaign', id: '4001', parentId: null },
      response: {
        status: 200,
        headers: {},
        body: new TextEncoder().encode(
          JSON.stringify({
            id: '4001',
            parent_id: null,
            name: 'Spring',
            status: 'ACTIVE',
            daily_budget: '10000',
            currency: CURRENCY_MARK,
          }),
        ),
      },
      amountOf: (value) => (value as { dailyMinor: number | null }).dailyMinor,
    },
  ],
};
