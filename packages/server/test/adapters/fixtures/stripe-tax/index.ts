// The recorded answers of Stripe Tax for the shared calc cases (`../../tax-provider-cases.ts`), keyed
// by the request that gets them, and the writer of the file fake's `responses.json`. Written from the
// installed SDK's types, not recorded live (see `calculations.ts`).
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FakeEgressResponse } from '../../../../src/adapters/egress.ts';
import type { TaxCalcRequest } from '../../../../src/adapters/tax-provider.ts';
import {
  CA_ONE_LINE,
  EXEMPT_CUSTOMER,
  EXEMPT_TAX_CODE,
  NONTAXABLE_CODE,
  NOT_COLLECTING_ABROAD,
  NOT_COLLECTING_NY,
  NOT_COLLECTING_STATE,
  ROUNDING,
  STATE_CA,
  STATE_NY,
  STATE_WA,
} from './calculations.ts';
import { ADDRESS_INVALID, SERVICE_UNAVAILABLE, TAX_DATE_OUT_OF_RANGE } from './errors.ts';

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
