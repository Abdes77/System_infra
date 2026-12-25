// The recorded answers of Stripe Tax for the shared cases (`../../tax-provider-cases.ts`), keyed by the
// request that gets them, and the writer of the file fake's `responses.json`. Written from the
// installed SDK's types, not recorded live (see `calculations.ts` and `transactions.ts`).
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FakeEgressResponse } from '../../../../src/adapters/egress.ts';
import type { TaxCalcRequest } from '../../../../src/adapters/tax-provider.ts';
import {
  CA_ONE_LINE,
  CA_ONE_LINE_AGAIN,
  EXEMPT_CUSTOMER,
  EXEMPT_TAX_CODE,
  NONTAXABLE_CODE,
  NOT_COLLECTING_ABROAD,
  NOT_COLLECTING_NY,
  NOT_COLLECTING_STATE,
  REVERSE_PARTIAL,
  ROUNDING,
  STATE_CA,
  STATE_NY,
  STATE_WA,
} from './calculations.ts';
import {
  ADDRESS_INVALID,
  ALREADY_REVERSED,
  CALCULATION_MISSING,
  IDEMPOTENCY_REUSED,
  REVERSAL_EXCEEDS_LINE,
  SERVICE_UNAVAILABLE,
  TAX_DATE_OUT_OF_RANGE,
} from './errors.ts';
import {
  RECORD_OTHER_ACCOUNT,
  RECORD_REPEAT,
  REVERSE_FULL,
  REVERSE_FULL_ORIGINAL,
  REVERSE_PARTIAL_FIRST,
  REVERSE_PARTIAL_LINES,
  REVERSE_PARTIAL_ORIGINAL,
  REVERSE_PARTIAL_REST,
} from './transactions.ts';

/** The key of `responses.json` that answers `POST /v1/tax/calculations`. */
export const CALCULATIONS_KEY = 'api.stripe.com/v1/tax/calculations';
/** The key that answers the line-item pages of calculation `id`. */
export const lineItemsKey = (id: string) => `${CALCULATIONS_KEY}/${id}/line_items`;

/** Writes the fake gate's answers, replacing the ones before. */
export async function serveStripe(
  dir: string,
  responses: Record<string, FakeEgressResponse>,
): Promise<void> {
  await writeFile(join(dir, 'responses.json'), JSON.stringify(responses), 'utf8');
}

const ok = (body: unknown): FakeEgressResponse => ({ status: 200, body });
const status = (code: number, body: unknown): FakeEgressResponse => ({ status: code, body });

/** The recorded 503 the shared harness's `down()` serves. */
export const DOWN: FakeEgressResponse = status(503, SERVICE_UNAVAILABLE);

const WEST = 'acct_fakeWestCoast01';
const EAST = 'acct_fakeEastCoast01';
const UNLISTED = 'acct_fakeUnlisted01';

/** What tells the shared calc cases' requests apart. */
export function recordedKey(account: string, req: TaxCalcRequest): string {
  const c = req.customer;
  return [account, c.country, c.postalCode, req.taxDate, ...req.lines.map((l) => l.reference)].join(
    '|',
  );
}

const key = (account: string, country: string, postal: string, date: string, refs: string[]) =>
  [account, country, postal, date, ...refs].join('|');
const DAY = '2026-12-20';

const RECORDED: ReadonlyMap<string, FakeEgressResponse> = new Map([
  [key(WEST, 'US', '94105', DAY, ['ca-line-1', 'ca-line-2']), ok(STATE_CA)],
  [key(EAST, 'US', '10001', DAY, ['ny-line-1']), ok(STATE_NY)],
  [key(WEST, 'US', '98101', DAY, ['wa-line-1']), ok(STATE_WA)],
  [key(WEST, 'US', '94105', DAY, ['ex-line-1', 'ex-line-2']), ok(EXEMPT_TAX_CODE)],
  [key(UNLISTED, 'US', '90012', DAY, ['nt-line-1', 'nt-line-2']), ok(NONTAXABLE_CODE)],
  [key(WEST, 'US', '98101', DAY, ['ec-line-1']), ok(EXEMPT_CUSTOMER)],
  [key(UNLISTED, 'US', '78701', DAY, ['rd-line-1', 'rd-line-2']), ok(ROUNDING)],
  [key(WEST, 'US', '00000', DAY, ['ia-line-1']), status(400, ADDRESS_INVALID)],
  [key(UNLISTED, 'US', '33101', DAY, ['nr-line-1']), ok(NOT_COLLECTING_STATE)],
  [key(UNLISTED, 'CA', 'K1A 0B1', DAY, ['nr-line-2']), ok(NOT_COLLECTING_ABROAD)],
  [key(WEST, 'US', '10001', DAY, ['ny-line-1']), ok(NOT_COLLECTING_NY)],
  [key(WEST, 'US', '94105', '2026-11-10', ['ca-line-1']), status(400, TAX_DATE_OUT_OF_RANGE)],
  [key(WEST, 'US', '94105', DAY, ['ca-line-1']), ok(CA_ONE_LINE)],
]);

/** Stripe's recorded answer to a shared case's request, or `undefined` when none was recorded. */
export function recordedStripeAnswer(
  account: string,
  req: TaxCalcRequest,
): FakeEgressResponse | undefined {
  return RECORDED.get(recordedKey(account, req));
}

// ---------- the transaction cases ----------

/** The key of `responses.json` that answers `POST /v1/tax/transactions/create_from_calculation`. */
export const RECORD_KEY = 'api.stripe.com/v1/tax/transactions/create_from_calculation';
/** The key that answers `POST /v1/tax/transactions/create_reversal`. */
export const REVERSAL_KEY = 'api.stripe.com/v1/tax/transactions/create_reversal';
/** The key that answers the line-item pages of transaction `id`. */
export const transactionLinesKey = (id: string) =>
  `api.stripe.com/v1/tax/transactions/${id}/line_items`;

/** The key that answers the read of transaction `id` itself (its currency, for a partial reversal). */
export const transactionKey = (id: string) => `api.stripe.com/v1/tax/transactions/${id}`;

/** The recorded answers of the calculations the transaction cases make again: one per repeat. */
const RECALCULATED: ReadonlyMap<string, readonly FakeEgressResponse[]> = new Map([
  [key(WEST, 'US', '94105', DAY, ['ca-line-1']), [ok(CA_ONE_LINE_AGAIN)]],
]);
const CALCULATED: ReadonlyMap<string, FakeEgressResponse> = new Map([
  [key(WEST, 'US', '94105', DAY, ['rp-line-1', 'rp-line-2']), ok(REVERSE_PARTIAL)],
]);

/**
 * Stripe's recorded answer to the `nth` (from 0) calculation of the same request in one case: the
 * first is `recordedStripeAnswer`'s, a later one a recording of its own (Stripe gives every
 * calculation a new id).
 */
export function recordedStripeCalculation(
  account: string,
  req: TaxCalcRequest,
  nth: number,
): FakeEgressResponse | undefined {
  const k = recordedKey(account, req);
  if (nth === 0) return RECORDED.get(k) ?? CALCULATED.get(k);
  return RECALCULATED.get(k)?.[nth - 1];
}

/** What the gate answers to one transaction call: `responses.json` entries, one per call made. */
export type RecordedCalls = Readonly<Record<string, FakeEgressResponse>>;

const recordKey = (account: string, calculationId: string, reference: string) =>
  ['record', account, calculationId, reference].join('|');
const reverseKey = (
  account: string,
  transactionId: string,
  reference: string,
  lines?: readonly { reference: string; amount: number }[],
) =>
  [
    'reverse',
    account,
    transactionId,
    reference,
    ...(lines ?? []).map((l) => `${l.reference}=${l.amount}`),
  ].join('|');

// A repeat with the same parameters gets the recording of the first answer (Stripe answers it from
// the Idempotency-Key), the same key with other parameters the recorded `idempotency_error`.
const RECORDS: ReadonlyMap<string, RecordedCalls> = new Map([
  [recordKey(WEST, CA_ONE_LINE.id, 'inv-rr-1001'), { [RECORD_KEY]: ok(RECORD_REPEAT) }],
  [
    recordKey(WEST, CA_ONE_LINE_AGAIN.id, 'inv-rr-1001'),
    { [RECORD_KEY]: status(400, IDEMPOTENCY_REUSED) },
  ],
  [
    recordKey(EAST, CA_ONE_LINE.id, 'inv-ro-1001'),
    { [RECORD_KEY]: status(404, CALCULATION_MISSING) },
  ],
  [recordKey(WEST, CA_ONE_LINE.id, 'inv-ro-1001'), { [RECORD_KEY]: ok(RECORD_OTHER_ACCOUNT) }],
  [recordKey(WEST, CA_ONE_LINE.id, 'inv-rf-1001'), { [RECORD_KEY]: ok(REVERSE_FULL_ORIGINAL) }],
  [
    recordKey(WEST, REVERSE_PARTIAL.id, 'inv-rp-1001'),
    { [RECORD_KEY]: ok(REVERSE_PARTIAL_ORIGINAL) },
  ],
]);

const PARTIAL_LINES = {
  [transactionKey(REVERSE_PARTIAL_ORIGINAL.id)]: ok(REVERSE_PARTIAL_ORIGINAL),
  [transactionLinesKey(REVERSE_PARTIAL_ORIGINAL.id)]: ok(REVERSE_PARTIAL_LINES),
};
const REVERSALS: ReadonlyMap<string, RecordedCalls> = new Map([
  [reverseKey(WEST, REVERSE_FULL_ORIGINAL.id, 'cn-rf-2001'), { [REVERSAL_KEY]: ok(REVERSE_FULL) }],
  [
    reverseKey(WEST, REVERSE_PARTIAL_ORIGINAL.id, 'cn-rp-2001', [
      { reference: 'rp-line-1', amount: 4000 },
    ]),
    { ...PARTIAL_LINES, [REVERSAL_KEY]: ok(REVERSE_PARTIAL_FIRST) },
  ],
  [
    reverseKey(WEST, REVERSE_PARTIAL_ORIGINAL.id, 'cn-rp-2002', [
      { reference: 'rp-line-1', amount: 6001 },
    ]),
    { ...PARTIAL_LINES, [REVERSAL_KEY]: status(400, REVERSAL_EXCEEDS_LINE) },
  ],
  [
    reverseKey(WEST, REVERSE_PARTIAL_ORIGINAL.id, 'cn-rp-2003'),
    { [REVERSAL_KEY]: status(400, ALREADY_REVERSED) },
  ],
  [
    reverseKey(WEST, REVERSE_PARTIAL_ORIGINAL.id, 'cn-rp-2004', [
      { reference: 'rp-line-1', amount: 6000 },
      { reference: 'rp-line-2', amount: 2550 },
    ]),
    { ...PARTIAL_LINES, [REVERSAL_KEY]: ok(REVERSE_PARTIAL_REST) },
  ],
]);

/** The recorded answers to a shared case's record, or `undefined` when none was recorded. */
export function recordedStripeRecord(
  account: string,
  r: { calculationId: string; reference: string },
): RecordedCalls | undefined {
  return RECORDS.get(recordKey(account, r.calculationId, r.reference));
}

/** The recorded answers to a shared case's reversal, or `undefined` when none was recorded. */
export function recordedStripeReversal(
  account: string,
  r: { transactionId: string; reference: string; lines?: { reference: string; amount: number }[] },
): RecordedCalls | undefined {
  return REVERSALS.get(reverseKey(account, r.transactionId, r.reference, r.lines));
}
