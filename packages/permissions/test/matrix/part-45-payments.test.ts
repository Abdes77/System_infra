// The permission matrix of tenant payments (track TWS9, step TWS9S09; KPI K2): the four procedures
// `payments.account.get`, `connect`, `disconnect` and `payments.refund` as each of three roles, in a
// member's and in a support session, with a fresh and an old sign-in, with the feature on and off,
// in each stage of a workspace that does not pay the platform. What each must answer is
// ./part-45-payments-oracle.ts. The calls go through the whole client app with real sessions, and
// Stripe is its stand-in behind the gate.
//
// One workspace: everybody signs in once, and a payment of it was paid. For each setting (stage,
// feature, age of the sign-ins) its 24 calls are made at once, those that change the account one
// after the other, and every case judges the answer to its own. Afterwards the setting itself is
// judged by what is stored: one refund for each that was allowed, and the account closed only where
// a disconnect was.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { paymentProvider } from '../../../server/src/tenant-payments/provider/index.ts';
import { testApp } from '../../../server/src/testing.ts';
import { supportSession } from '../../../server/test/device/support.ts';
import type { Workspace } from '../../../server/test/procedures/support.ts';
import { removeSupportStaff } from '../../../server/test/support/staff-member.ts';
import { type Office, officeOf, signedInAgo } from '../../../server/test/tenant-payments/office.ts';
import {
  type AppRig,
  type Paid,
  refundRowsOf,
  startPaymentsRig,
} from '../../../server/test/tenant-payments/payments-rig.ts';
import { setPayments, setStage } from '../../../server/test/tenant-payments/support.ts';
import { GRANT_KEYS } from '../../src/index.ts';
import {
  casesOf,
  expectedAnswer,
  GRANTS,
  type GrantOf,
  type PaymentsCase,
  type PaymentsProcedure,
  SETTINGS,
} from './part-45-payments-oracle.ts';

const PATH: Record<PaymentsProcedure, string> = {
  get: 'payments.account.get',
  connect: 'payments.account.connect',
  disconnect: 'payments.account.disconnect',
  refund: 'payments.refund',
};
const PART = 100;
/** The sign-ins are older or younger than the 15 minutes by one. */
const MINUTES = { fresh: 14, old: 16 };

let rig: AppRig;
let shop: Office<GrantOf>;
let paid: Paid;
const support = {} as Record<GrantOf, { cookie: string }>;

const keyOf = (c: PaymentsCase) => `${c.procedure} ${c.grant} ${c.session}`;

/** An account that is still open, so that connecting goes on with it. */
async function openAccount(): Promise<string> {
  const api = platformApi();
  const now = await api.payment_account_get(shop.tenantId);
  if (now !== null && now.state === 'open') return now.accountId;
  const made = await paymentProvider()?.createAccount({
    ...{ tenantId: shop.tenantId, email: 'owner@example.test', name: 'Matrix shop', country: 'SE' },
    key: `matrix_${newId()}`,
  });
  if (made === undefined) throw new Error('no provider');
  return (await api.payment_account_put(shop.tenantId, 'stripe', made.accountId)).accountId;
}

beforeAll(async () => {
  rig = await startPaymentsRig();
  rig.use();
  const others = GRANT_KEYS.filter((key) => key !== 'customize');
  shop = await officeOf(rig, `k2pay${newId().replaceAll('-', '').slice(-10)}`, {
    customize: { customize: true },
    builder: Object.fromEntries(others.map((key) => [key, true])),
    none: {},
  });
  paid = await rig.paid(shop);
  for (const grant of GRANTS) {
    const { userId } = shop.sessions[grant];
    support[grant] = await supportSession(rig.app, userId, shop as unknown as Workspace);
  }
  const first = await platformApi().payment_account_get(shop.tenantId);
  if (first === null) throw new Error('the workspace has no account');
  await platformApi().payment_account_set(shop.tenantId, first.accountId, 'closed', first.askedAt);
}, 30_000);
// One place removes the staff members `supportSession` made for this file.
afterAll(removeSupportStaff);
afterAll(() => rig.close());

it('has at least 96 cases', () => {
  const cases = SETTINGS.flatMap(casesOf);
  expect(cases.length).toBeGreaterThanOrEqual(96);
  // The model says yes and each kind of no.
  expect(new Set(cases.map(expectedAnswer)).size).toBe(6);
});

describe.each(SETTINGS)('stage $stage, feature $feature, $signIn sign-in', (setting) => {
  const cases = casesOf(setting);
  const answers = new Map<string, string>();
  let accountId = '';
  let refundsBefore = 0;

  beforeAll(async () => {
    await setStage(shop.tenantId, setting.stage === 'open' ? 'ok' : setting.stage);
    await setPayments(shop.tenantId, setting.feature === 'on');
    const everybody = GRANTS.flatMap((grant) => [shop.sessions[grant], support[grant]]);
    await signedInAgo(everybody, MINUTES[setting.signIn]);
    accountId = await openAccount();
    refundsBefore = (await refundRowsOf(paid)).length;
    // A new app: one keeps the state of a tenant for half a minute.
    const app = testApp();
    const ask = async (c: PaymentsCase): Promise<void> => {
      const input = {
        ...{ get: undefined, disconnect: undefined, connect: { country: 'SE' } },
        refund: { paymentId: paid.paymentId, amountMinor: PART, commandId: newId() },
      }[c.procedure];
      const session = c.session === 'member' ? shop.sessions[c.grant] : support[c.grant];
      const res = await app.as(session, shop.host).call(PATH[c.procedure], input);
      const { code } = (res.data ?? {}) as { code?: string };
      answers.set(keyOf(c), res.status === 200 ? 'ok' : (code ?? String(res.status)));
    };
    const of = (...procedures: PaymentsProcedure[]) =>
      cases.filter((c) => procedures.includes(c.procedure));
    await Promise.all(of('get', 'refund').map(ask));
    for (const c of of('connect', 'disconnect')) await ask(c);
  });

  it.each(cases)('$procedure as $grant in a $session session', (c) => {
    expect(answers.get(keyOf(c))).toBe(expectedAnswer(c));
  });

  it('stored what was allowed and nothing else', async () => {
    const allowed = (procedure: PaymentsProcedure) =>
      cases.filter((c) => c.procedure === procedure && expectedAnswer(c) === 'ok').length;
    expect((await refundRowsOf(paid)).length - refundsBefore).toBe(allowed('refund'));
    expect(await platformApi().payment_account_get(shop.tenantId)).toMatchObject({
      ...{ accountId, state: allowed('disconnect') > 0 ? 'closed' : 'open' },
    });
  });
});
