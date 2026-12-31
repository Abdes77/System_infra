// Test support of the Calendly link (step TSCHS07a; used by TSCHS07b and TSCHS08): a fake of
// Calendly's API behind the real gate (`startHarness` of the connector tests, the gate set with
// `setEgressForTests`), a tenant with a `calendly` connection, a connect against the fake, and a
// delivery signed with the link's key. Calendly's signature header is the workflow hooks' form
// (docs/DECISIONS.md, TSCH (plan)), so `signWebhookBody` signs it.
import type { JsonObject } from '@erp/config';
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createTestEgress, type RecordedRequest, type TestReply } from '@erp/egress/testing';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import { boxOwner, CALENDLY_HOST, sealSecrets } from '../../src/connectors/index.ts';
import {
  type CalendlyRow,
  calendlyCallbackUrl,
  connectCalendly,
  openCalendlySigningKey,
  readCalendly,
} from '../../src/schedule/calendly.ts';
import { signWebhookBody } from '../../src/workflows/hook-signature.ts';
import type { Harness } from '../connectors/support.ts';
import { startHarness } from '../connectors/support.ts';
import { grantFeatures, type ScheduleTenant, scheduleTenant, unique } from './support.ts';

export const CALENDLY_API = `https://${CALENDLY_HOST}`;
/** The personal access token of every test connection. */
export const CALENDLY_TOKEN = 'cal-token-planted-71c2e0';
export const CALENDLY_USER = `${CALENDLY_API}/users/USER-cal_1`;
export const CALENDLY_ORG = `${CALENDLY_API}/organizations/ORG-cal_2`;
/** The features a connect is called with. */
export const CALENDLY_FEATURES = ['schedule.core', 'schedule.calendly'];
/** The header Calendly signs its deliveries in. */
export const CALENDLY_SIGNATURE_HEADER = 'calendly-webhook-signature';

/** The operation a request to the fake is, by method and path. */
export type CalendlyFakeOp =
  | 'current_user'
  | 'webhook_subscribe'
  | 'webhook_get'
  | 'webhook_delete'
  | 'other';

/** A subscription the fake holds: the body it was made with. */
export interface FakeSubscription {
  uri: string;
  url: string;
  signingKey: string;
  events: unknown;
  organization: unknown;
  user: unknown;
  scope: unknown;
}

export interface CalendlyFake {
  harness: Harness;
  /** Every request received, in order, with its operation. */
  requests: { op: CalendlyFakeOp; req: RecordedRequest }[];
  /** The subscriptions alive at the fake, by URI. */
  subscriptions: Map<string, FakeSubscription>;
  /** A status answered instead of the normal answer, per operation. */
  fail: Partial<Record<CalendlyFakeOp, number>>;
  /** Called with each request before it is answered; awaited (a test may hold the answer). */
  onRequest: ((op: CalendlyFakeOp, req: RecordedRequest) => unknown) | null;
  /** The URIs of the subscriptions made so far, live or deleted. */
  made: string[];
  /** Forgets requests, subscriptions, failures and the hook. */
  reset(): void;
  /** Closes the server and takes the gate back. */
  close(): Promise<void>;
}

const json = (value: unknown, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(value),
});

function opOf(req: RecordedRequest): CalendlyFakeOp {
  if (req.method === 'GET' && req.path === '/users/me') return 'current_user';
  if (req.method === 'POST' && req.path === '/webhook_subscriptions') return 'webhook_subscribe';
  if (req.path.startsWith('/webhook_subscriptions/')) {
    if (req.method === 'GET') return 'webhook_get';
    if (req.method === 'DELETE') return 'webhook_delete';
  }
  return 'other';
}

/**
 * A fake of Calendly's API at api.calendly.com through the real gate: `/users/me`, and webhook
 * subscriptions made, read and deleted (`404` for one it does not hold). Sets the gate with
 * `setEgressForTests`; `close` takes it back.
 */
export async function startCalendlyFake(): Promise<CalendlyFake> {
  const fake: CalendlyFake = {
    harness: undefined as unknown as Harness,
    requests: [],
    subscriptions: new Map(),
    fail: {},
    onRequest: null,
    made: [],
    reset() {
      fake.requests.length = 0;
      fake.subscriptions.clear();
      fake.made.length = 0;
      fake.fail = {};
      fake.onRequest = null;
    },
    async close() {
      // The gate there was before, not none: the isolation suite's world has a fake Graph API behind
      // its own, and the cases after a schedule's still use it.
      setEgressForTests(before);
      await fake.harness.server.close();
    },
  };
  const before = egress();
  fake.harness = await startHarness([CALENDLY_HOST], async (req) => {
    const op = opOf(req);
    fake.requests.push({ op, req });
    await fake.onRequest?.(op, req);
    const failed = fake.fail[op];
    if (failed !== undefined) return json({ title: 'Failed', message: 'failed' }, failed);
    if (req.headers.authorization !== `Bearer ${CALENDLY_TOKEN}`) {
      return json({ title: 'Unauthenticated' }, 401);
    }
    if (op === 'current_user') {
      return json({
        resource: {
          uri: CALENDLY_USER,
          current_organization: CALENDLY_ORG,
          scheduling_url: 'https://calendly.com/test-user',
          timezone: 'America/New_York',
        },
      });
    }
    if (op === 'webhook_subscribe') {
      const body = JSON.parse(req.body) as JsonObject;
      const uri = `${CALENDLY_API}/webhook_subscriptions/${crypto.randomUUID()}`;
      fake.made.push(uri);
      fake.subscriptions.set(uri, {
        uri,
        url: String(body.url),
        signingKey: String(body.signing_key),
        events: body.events,
        organization: body.organization,
        user: body.user,
        scope: body.scope,
      });
      return json(
        { resource: { uri, callback_url: body.url, state: 'active', scope: body.scope } },
        201,
      );
    }
    const uri = `${CALENDLY_API}${req.path}`;
    const held = fake.subscriptions.get(uri);
    if (op === 'webhook_get') {
      return held
        ? json({ resource: { uri, callback_url: held.url, state: 'active' } })
        : json({ title: 'Resource Not Found' }, 404);
    }
    if (op === 'webhook_delete') {
      if (!held) return json({ title: 'Resource Not Found' }, 404);
      fake.subscriptions.delete(uri);
      return { status: 204 };
    }
    return json({ title: 'Not Found' }, 404);
  });
  setEgressForTests(
    createTestEgress({
      resolve: { [CALENDLY_HOST]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [CALENDLY_HOST]: { address: '127.0.0.1', port: fake.harness.server.port } },
    }),
  );
  return fake;
}

/** Adds an active `calendly` connection with the test token sealed in its box; answers its id. */
export async function addCalendlyConnection(
  db: TenantDb,
  actor: Actor,
  token = CALENDLY_TOKEN,
): Promise<string> {
  const id = newId();
  const owner = boxOwner({ id, connector: 'calendly', host: CALENDLY_HOST, settings: {} });
  const box = sealSecrets(db.tenantId, owner, { token });
  await commitChange(db, {
    actor,
    action: 'connection.create',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.integration_connections
           (tenant_id, id, key, name, connector, host, settings, secret_box, secret_names, status)
         values ($1::uuid, $2::uuid, $3, $4, 'calendly', $5, '{}'::jsonb, $6::jsonb,
           array['token']::text[], 'active')`,
        [tx.tenantId, id, unique('cal_'), 'Calendly', CALENDLY_HOST, JSON.stringify(box)],
      );
    },
    audit: () => ({}),
    events: () => [{ topic: 'connection.create', payload: { connectionId: id } }],
  });
  return id;
}

/** A schedule tenant (`scheduleTenant`, bound) with `schedule.calendly` granted too. */
export async function calendlyTenant(prefix = 'cal'): Promise<ScheduleTenant> {
  const t = await scheduleTenant(prefix);
  await grantFeatures(t.tenantId, ['schedule.calendly']);
  return t;
}

/** A tenant's connected link as a test sees it: the row and its opened secrets. */
export interface ConnectedCalendly {
  connectionId: string;
  row: CalendlyRow;
  routeKey: string;
  signingKey: string;
  subscriptionUri: string;
  callbackUrl: string;
}

/** Adds a connection and connects the tenant against the fake; answers the link. */
export async function connectTenant(t: ScheduleTenant, actor: Actor): Promise<ConnectedCalendly> {
  const connectionId = await addCalendlyConnection(t.db, actor);
  await connectCalendly(t.db, actor, { connectionId, features: CALENDLY_FEATURES });
  const row = await readCalendly(t.db);
  if (row === null || row.subscriptionUri === null) throw new Error('the connect wrote no link');
  return {
    connectionId,
    row,
    routeKey: row.routeKey,
    signingKey: openCalendlySigningKey(row),
    subscriptionUri: row.subscriptionUri,
    callbackUrl: await calendlyCallbackUrl(t.tenantId, row.routeKey),
  };
}

/** The `Calendly-Webhook-Signature` value of `body` sent at `now`, signed with `signingKey`. */
export function signCalendlyDelivery(signingKey: string, body: string, now = new Date()): string {
  return signWebhookBody(signingKey, body, now);
}

/** The routes of `platform.schedule_hook_routes` a tenant holds, as the migrator reads them. */
export function routesOf(
  tenantId: string,
): Promise<{ kind: string; external_id: string; connection_id: string }[]> {
  return withConn('migrator', 'platform', (c) =>
    c.query(
      `select kind, external_id, connection_id from platform.schedule_hook_routes
        where tenant_id = $1::uuid order by created_at, external_id`,
      [tenantId],
    ),
  ) as Promise<{ kind: string; external_id: string; connection_id: string }[]>;
}
