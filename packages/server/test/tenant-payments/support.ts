// Test support of tenant payments (track TWS9): the stand-in for Stripe's connected accounts,
// reached by either client of the provider. `standin`: the SDK's own client, as on a developer's
// machine. `gate`: a planted key, the real gate, and at the other end of its socket an HTTPS server
// that hands every request on to the stand-in and keeps what it was sent. A hang or a fault of the
// stand-in shows the same through both.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { createTestEgress } from '@erp/egress/testing';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type CheckoutInput,
  type PaymentProvider,
  paymentProvider,
} from '../../src/tenant-payments/provider/index.ts';
import {
  type CountStranger,
  type IsActiveSiteAddress,
  setPaymentSeamsForTests,
} from '../../src/tenant-payments/seams.ts';
import type {
  PreparedPayment,
  PreparePaymentInput,
  PreparePaymentRefusal,
} from '../../src/tenant-payments/types.ts';

export const STRIPE_HOST = 'api.stripe.com';
/** The key of a deployment, as the tests plant it. */
export const PLANTED_KEY = 'sk_test_planted7Qm4XzR9connect';

/** The key of the pay addresses, as the tests plant it. */
export const PLANTED_SITES_KEY = 'test-sites-signing-key-0123456789abcdef';

/** The hosts that are active addresses of every tenant's sites in these tests. */
export const SITE_HOSTS: ReadonlySet<string> = new Set([
  'shop.example.test',
  'localhost',
  'shop.localhost',
  '127.0.0.1',
  '[::1]',
]);
/** In place of the shipped seams: everybody is let through, and the hosts above are active. */
export const testSeams: { countStranger: CountStranger; isActiveSiteAddress: IsActiveSiteAddress } =
  {
    countStranger: async () => ({ allowed: true, retryAfter: null }),
    isActiveSiteAddress: async (_tenantId, hostname) => SITE_HOSTS.has(hostname),
  };

export type StripeMock = Awaited<ReturnType<typeof startStripeMock>>;

/** A request as Stripe's end got it. */
export interface SentRequest {
  method: string;
  /** Path and query. */
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** An event the stand-in delivered, as the request a route would get. */
export interface Delivered {
  payload: string;
  headers: Record<string, string>;
  type: string;
}

export interface PaymentsRig {
  mock: StripeMock;
  /** What arrived through the gate; empty for `standin`. */
  sent: SentRequest[];
  delivered: Delivered[];
  /** Points this process at the rig: its environment, its gate and `testSeams`. */
  use(): void;
  close(): Promise<void>;
}

const VARIABLES = [
  'STRIPE_CONNECT_SECRET_KEY',
  'STRIPE_CONNECT_WEBHOOK_SECRET',
  'STRIPE_MOCK_URL',
  'SITES_SIGNING_KEY',
] as const;

const certificate = (name: string) =>
  readFileSync(new URL(`../../../egress/src/testing/${name}.pem`, import.meta.url), 'utf8');

/** An HTTPS server that passes everything on to `target`, piece by piece, and records it. */
async function startBridge(target: string, sent: SentRequest[]) {
  const server = https.createServer(
    { key: certificate('key'), cert: certificate('cert') },
    (req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        const { method = '', url = '', headers } = req;
        sent.push({ method, url, headers, body: body.toString('utf8') });
        const onward = http.request(
          `${target}${url}`,
          { method, headers, agent: false },
          (from) => {
            res.writeHead(from.statusCode ?? 502, from.headers);
            res.flushHeaders();
            from.pipe(res);
          },
        );
        onward.on('error', () => res.destroy());
        res.on('close', () => onward.destroy());
        onward.end(body);
      });
    },
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** A gate that reaches `STRIPE_HOST` at a local HTTPS server. */
export const gateTo = (port: number) =>
  createTestEgress({
    resolve: { [STRIPE_HOST]: ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
    connect: { [STRIPE_HOST]: { address: '127.0.0.1', port } },
  });

/**
 * Starts a stand-in and what leads to it. `publicUrl`: the address of its pages.
 * `enforceRefundLimit`: false for one that gives back more than was paid when it is asked to.
 */
export async function startRig(
  client: 'gate' | 'standin',
  {
    publicUrl,
    enforceRefundLimit = true,
  }: { publicUrl?: string; enforceRefundLimit?: boolean } = {},
): Promise<PaymentsRig> {
  const sent: SentRequest[] = [];
  const delivered: Delivered[] = [];
  const deliver = async (payload: string, headers: Record<string, string>) => {
    delivered.push({ payload, headers, type: (JSON.parse(payload) as { type: string }).type });
    return { status: 200 };
  };
  const mock = await startStripeMock({
    port: 0,
    connect: { deliver, enforceRefundLimit },
    publicUrl: publicUrl ?? (client === 'gate' ? 'https://pages.stripe.example' : undefined),
  });
  const bridge = client === 'gate' ? await startBridge(mock.url, sent) : null;
  return {
    mock,
    sent,
    delivered,
    use() {
      clearPaymentsEnv();
      process.env.SITES_SIGNING_KEY = PLANTED_SITES_KEY;
      setPaymentSeamsForTests(testSeams);
      if (bridge === null) {
        process.env.STRIPE_MOCK_URL = mock.url;
      } else {
        process.env.STRIPE_CONNECT_SECRET_KEY = PLANTED_KEY;
        process.env.STRIPE_CONNECT_WEBHOOK_SECRET = mock.connect.secret;
        setEgressForTests(gateTo(bridge.port));
      }
    },
    async close() {
      clearPaymentsEnv();
      await bridge?.close();
      await mock.close();
    },
  };
}

/** Nothing configured, the process's own gate, and the seams as they are shipped. */
export function clearPaymentsEnv(): void {
  for (const name of VARIABLES) delete process.env[name];
  setEgressForTests(null);
  setPaymentSeamsForTests(null);
}

/** An account that takes cards and is paid out. */
export async function readyAccount(rig: PaymentsRig, provider: PaymentProvider): Promise<string> {
  const tenantId = newId();
  const { accountId } = await provider.createAccount({
    tenantId,
    email: 'owner@example.test',
    name: 'Example shop',
    country: 'SE',
    key: `acct_${tenantId}`,
  });
  await rig.mock.connect.setAccount(accountId, { cardPayments: true, payouts: true });
  return accountId;
}

/** A payment of 2 x 100.00 SEK and 1 x 49.50 SEK. */
export function checkoutInput(
  accountId: string,
  extra: Partial<CheckoutInput> = {},
): CheckoutInput {
  return {
    paymentId: newId(),
    accountId,
    currency: 'SEK',
    lines: [
      { name: 'Chair & table', quantity: 2, unitMinor: 10_000 },
      { name: 'Delivery', quantity: 1, unitMinor: 4_950 },
    ],
    email: 'payer@example.test',
    automaticTax: false,
    successUrl: 'https://shop.example.test/thanks',
    cancelUrl: 'https://shop.example.test/basket',
    expiresAt: new Date(Date.now() + 3 * 3_600_000),
    ...extra,
  };
}

/** Switches the feature `payments.tenant` of one tenant on or off. */
export async function setPayments(tenantId: string, on: boolean): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('payments.tenant') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, JSON.stringify({ 'payments.tenant': on })],
    );
  });
}

/** Puts a tenant where not paying the platform leads, by the age of its unpaid invoice. */
export async function setStage(
  tenantId: string,
  stage: 'ok' | 'restricted' | 'shut',
): Promise<void> {
  const days = { ok: null, restricted: 20, shut: 60 }[stage];
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, now() - make_interval(days => $2::int), now())
       on conflict (tenant_id) do update
         set past_due_since = excluded.past_due_since, updated_at = now()`,
      [tenantId, days],
    ),
  );
  const now = await platformApi().billing_stage(tenantId);
  if (now.stage !== stage) throw new Error(`the tenant is ${now.stage}, not ${stage}`);
}

export interface PayingTenant {
  tenantId: string;
  host: string;
  db: TenantDb;
  accountId: string;
}

/** Gives the tenant a new account that is ready, in the place of a closed one or of none. */
export async function giveAccount(rig: PaymentsRig, tenantId: string): Promise<string> {
  const accountId = await readyAccount(rig, paymentProvider() as PaymentProvider);
  const api = platformApi();
  await api.payment_account_put(tenantId, 'stripe', accountId);
  const row = await api.payment_account_get(tenantId);
  if (row?.accountId !== accountId) throw new Error('the tenant has another account');
  await api.payment_account_set(tenantId, accountId, 'ready', row.askedAt);
  return accountId;
}

/** A tenant that can take payments: the feature is on, and its account takes cards. */
export async function payingTenant(rig: PaymentsRig): Promise<PayingTenant> {
  const { tenantId, host } = await createTestTenant();
  await setPayments(tenantId, true);
  const accountId = await giveAccount(rig, tenantId);
  return { tenantId, host, db: getTenantDb(tenantId), accountId };
}

/** A payment of 2 x 100.00 SEK and 1 x 49.50 SEK, as a module asks for it. */
export function paymentInput(
  purpose: string,
  extra: Partial<PreparePaymentInput> = {},
): PreparePaymentInput {
  return {
    purpose,
    referenceId: `order-${newId()}`,
    commandId: newId(),
    currency: 'SEK',
    lines: [
      { name: 'Chair & table', quantity: 2, unitMinor: 10_000, kind: 'item' },
      { name: 'Delivery', quantity: 1, unitMinor: 4_950, kind: 'delivery' },
    ],
    email: 'payer@example.test',
    automaticTax: false,
    successUrl: 'https://shop.example.test/thanks?order=1',
    cancelUrl: 'https://shop.example.test/basket',
    ...extra,
  };
}

/** The payment that was prepared; a refusal is a failure. */
export function prepared(p: PreparedPayment): { paymentId: string; payUrl: string } {
  if (!p.ok) throw new Error(`preparePayment refused: ${p.code satisfies PreparePaymentRefusal}`);
  return p;
}

/**
 * A text without what is drawn at random or is a time, before a test looks for a number or a few
 * letters in it: an id or the end of a second holds any of them now and then. `names`: the names
 * of a tenant and the like.
 */
export const withoutIds = (text: string, ...names: string[]): string =>
  names
    .reduce((left, name) => left.replaceAll(name, ''), text)
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '')
    .replace(/\bevt_(mock|forged)[0-9a-f]+/g, '')
    .replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d+)?/g, '');

/** The token of a pay address. */
export const tokenOf = (payUrl: string): string => payUrl.split('/').at(-1) as string;
