// Isolation inputs of the tenant's payment account and of refunds (TWS9S03, TWS9S07;
// autobuild/SPEC.md Q45.902, Q45.907). No input names a tenant or an account: both come from the
// host, so there is no id to swap for the account's procedures. The world
// plants a `ready` account for each tenant, one the stand-in for Stripe does not know. The valid
// `connect` therefore disconnects A first (`prepare`) and makes a new account at the stand-in the
// suite starts; the valid `disconnect` closes the one A has by then. B's row stays as it is.
//
// `payments.refund` names a payment, and the world gives each tenant a paid one. Before the valid
// call A's is made at the stand-in too: an account, a page and its money, through the provider and
// the controls of the stand-in.
import { newId } from '@erp/db/id';
import { type PaymentProvider, paymentProvider } from '../../src/tenant-payments/provider/index.ts';
import { definePaymentPurpose } from '../../src/tenant-payments/purposes.ts';
import { asMigrator } from '../schedule/support.ts';
import type { ProcedureInputs } from './types.ts';

const nothing = async () => {};
const PURPOSE = 'test.isolation_refund';
definePaymentPurpose({
  key: PURPOSE,
  ...{ paid: nothing, waiting: nothing, expired: nothing },
  ...{ refunded: nothing, disputed: nothing, differs: nothing },
});
const AMOUNT = 1_000;

/**
 * Writes the paid payment of a tenant of the world and answers its id. It is older than what the
 * daily job compares, so the cases of the jobs do not meet it.
 */
export async function plantPaidPayment(
  tenantId: string,
  accountId: string,
  sentinel: string,
): Promise<string> {
  const id = newId();
  await asMigrator(
    tenantId,
    `insert into tenant.payments
       (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines,
        automatic_tax, success_url, cancel_url, account_id, pay_token_hash, pay_until, session_id,
        intent_id, received_minor, received_currency, paid_at, looked_at, created_at, state)
     values ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6::bigint, 'SEK',
             jsonb_build_array(jsonb_build_object(
               'name', $10::text, 'quantity', 1, 'unitMinor', $6::bigint)), false,
             'https://shop.example.test/', 'https://shop.example.test/', $7,
             encode(sha256($2::text::bytea), 'hex'), now() - interval '9 days 23 hours', $8, $9,
             $6::bigint, 'SEK', now() - interval '10 days', now() - interval '10 days', now() - interval '10 days',
             'paid')`,
    [
      ...[tenantId, id, PURPOSE, `order:${sentinel}`, newId(), AMOUNT, accountId],
      ...[`cs_k1_${id.replaceAll('-', '')}`, `pi_k1_${id.replaceAll('-', '')}`],
      `${sentinel} order`,
    ],
  );
  return id;
}

/** A control of the stand-in, by its address. */
async function control(name: string, input: object): Promise<void> {
  const res = await fetch(`${process.env.STRIPE_MOCK_URL}/mock/connect/${name}`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(`the stand-in answered ${name} with ${res.status}`);
}

/** Makes the payment at the stand-in, paid, on an account it knows, and points the row there. */
async function payAtStandin(tenantId: string, paymentId: string): Promise<void> {
  const provider = paymentProvider() as PaymentProvider;
  const { accountId } = await provider.createAccount({
    tenantId,
    email: 'owner@example.test',
    name: 'Isolation shop',
    country: 'SE',
    key: `k1_${newId()}`,
  });
  await control('set-account', { id: accountId, cardPayments: true, payouts: true });
  const { sessionId } = await provider.openCheckout({
    paymentId,
    accountId,
    currency: 'SEK',
    lines: [{ name: 'Chair', quantity: 1, unitMinor: AMOUNT }],
    email: null,
    automaticTax: false,
    successUrl: 'https://shop.example.test/',
    cancelUrl: 'https://shop.example.test/',
    expiresAt: new Date(Date.now() + 3 * 3_600_000),
  });
  await control('pay-session', { id: sessionId });
  const { intentId } = await provider.readPayment({ accountId, sessionId });
  await asMigrator(
    tenantId,
    `update tenant.payments set account_id = $3, session_id = $4, intent_id = $5
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tenantId, paymentId, accountId, sessionId, intentId],
  );
}

export const procedures: ProcedureInputs = {
  'payments.account.get': { input: () => undefined, swap: {} },
  'payments.account.connect': {
    input: () => ({ country: 'SE' }),
    swap: {},
    prepare: async (call) => {
      const res = await call('payments.account.disconnect');
      if (res.status !== 200) throw new Error(`payments.account.disconnect answered ${res.status}`);
    },
  },
  'payments.account.disconnect': { input: () => undefined, swap: {} },
  'payments.refund': {
    input: (t) => ({ paymentId: t.paymentId, amountMinor: 100, commandId: newId() }),
    swap: { paymentId: 'paymentId' },
    prepare: (_call, ids) => payAtStandin(ids.tenantId, ids.paymentId),
  },
};
