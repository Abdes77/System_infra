// @erp/server/testing: helpers of the server tests (docs/contracts/tenancy.md §9). A stub throws
// until the step named in its message replaces it. Nothing outside tests imports this file.
import { FEATURE_KEYS } from '@erp/config';
import { createTestTenant, withConn } from '@erp/db/testing';
import { readFakeInbox } from './adapters/email.ts';
import { type AppDeps, createApp } from './app.ts';
import {
  AUTH_BASE_PATH,
  addOrganizationMember,
  authRouter,
  createAuth,
  findOrCreateUser,
  provisionOrganization,
} from './auth/index.ts';
import { instanceOf } from './auth/instance.ts';

export interface SeedTenantInput {
  /** Unique per call. */
  subdomain: string;
  /** A plan key, for example 'standard'. */
  plan: string;
  /** Email addresses; the first is the owner. An address used before is the same user. */
  users: string[];
}
export interface SeededTenant {
  tenantId: string;
  subdomain: string;
  /** `<subdomain>.<TENANT_DOMAIN>` (else `APP_DOMAIN`). */
  host: string;
  /** User id by email address. */
  users: Record<string, string>;
}
export interface TestSession {
  /** The `cookie` request header that carries the session. */
  cookie: string;
  userId: string;
  host: string;
}
export interface TestCallResult {
  /** The HTTP status. */
  status: number;
  /** The procedure's output, or the error body when the status is not 2xx. */
  data: unknown;
}
export interface TestClient {
  /** Calls a procedure of the tenant API by its dotted name, for example 'me.get'. */
  call(procedure: string, input?: unknown): Promise<TestCallResult>;
  /** `GET https://<host><path>`; redirects are not followed. */
  get(path: string): Promise<Response>;
}
export interface TestApp {
  fetch(request: Request): Promise<Response>;
  /** A client on one hostname, with a session's cookie or (null) without one. */
  as(session: { cookie: string } | null, host: string): TestClient;
}

/** The staff feature `admin.core` and the tenant entitlement `staff` belong to no test plan. */
// A test plan is small on purpose: the product's plan `standard` has the six extras (`editor.visual`, `records.csv`, `records.pdf`, `ai.chat`, `domains.custom`, `records.search`), a helper plan does not; nor does it have `org.units`, which no plan has.
// A feature added later starts off, so a test plan does not have it (`calendar.view`, `builder.role_preview`, `builder.role_apps`, `builder.theme`, `connectors.*`, `device.copy`).
const TENANT_FEATURES = FEATURE_KEYS.filter(
  (key) =>
    key !== 'admin.core' &&
    key !== 'editor.visual' &&
    key !== 'records.csv' &&
    key !== 'records.pdf' &&
    key !== 'ai.chat' &&
    key !== 'domains.custom' &&
    key !== 'records.search' &&
    key !== 'builder.role_preview' &&
    key !== 'builder.role_apps' &&
    key !== 'builder.theme' &&
    key !== 'calendar.view' &&
    key !== 'device.copy' &&
    key !== 'staff' &&
    !key.startsWith('connectors.') &&
    key !== 'org.units',
);

/**
 * The plan, created with every current tenant feature key when it is missing. A plan row with no
 * feature at all counts as missing too: on a fresh database another test file may have inserted
 * the bare row first (`insert into platform.plans ... on conflict do nothing`), and a tenant on it
 * would have no feature (every procedure 404). A plan with features of its own keeps them.
 */
async function ensurePlan(plan: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    const [found] = await c.query(
      'select 1 from platform.plan_features where plan_key = $1 limit 1',
      [plan],
    );
    if (found) return;
    await c.query('begin');
    try {
      await c.query(
        'insert into platform.plans (key, name) values ($1, $1) on conflict do nothing',
        [plan],
      );
      for (const key of TENANT_FEATURES) {
        await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
          key,
        ]);
        await c.query(
          'insert into platform.plan_features (plan_key, feature_key) values ($1, $2) on conflict do nothing',
          [plan, key],
        );
      }
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/**
 * Seeded users have proven their address, as people who signed in before have, so their first
 * sign-in in a test is an ordinary one (the first sign-in of an unproven address is tested in
 * test/auth/unverified.test.ts).
 */
async function markEmailVerified(userId: string): Promise<void> {
  const context = await instanceOf(createAuth()).$context;
  await context.internalAdapter.updateUser(userId, { emailVerified: true });
}

/** A tenant with its organization and members, ready to sign in to. */
export async function seedTenant(input: SeedTenantInput): Promise<SeededTenant> {
  const [owner, ...others] = input.users;
  if (!owner) throw new Error('seedTenant: at least one user (the owner) is needed');
  await ensurePlan(input.plan);
  const tenant = await createTestTenant({ subdomain: input.subdomain, planKey: input.plan });
  const users: Record<string, string> = {};
  for (const email of input.users) {
    users[email] = await findOrCreateUser(email);
    await markEmailVerified(users[email] as string);
  }
  await provisionOrganization(
    tenant.tenantId,
    `Tenant ${input.subdomain}`,
    users[owner] as string,
    undefined,
    tenant.host,
  );
  for (const email of others) {
    await addOrganizationMember(tenant.tenantId, users[email] as string);
  }
  return { tenantId: tenant.tenantId, subdomain: tenant.subdomain, host: tenant.host, users };
}

const SIGN_IN_CODE = /\b(\d{6})\b/;

function authRequest(host: string, path: string, body: unknown): Request {
  return new Request(`https://${host}${AUTH_BASE_PATH}${path}`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Signs in by email code on a hostname, through `authRouter()` and the fake inbox. */
export async function signInAs(email: string, host: string): Promise<TestSession> {
  const router = authRouter();
  const before = (await readFakeInbox(email)).length;
  const send = await router.fetch(
    authRequest(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
  );
  if (send.status !== 200) throw new Error(`signInAs: sending a code answered ${send.status}`);
  const message = (await readFakeInbox(email)).slice(before).at(-1);
  const otp = message?.subject.match(SIGN_IN_CODE)?.[1];
  if (!otp) throw new Error(`signInAs: no sign-in code arrived for ${email}`);
  const res = await router.fetch(authRequest(host, '/sign-in/email-otp', { email, otp }));
  if (res.status !== 200) throw new Error(`signInAs: signing in answered ${res.status}`);
  const { user } = (await res.json()) as { user: { id: string } };
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  return { cookie, userId: user.id, host };
}

/** The client API made by `createApp`, without a network. */
export function testApp(deps?: AppDeps): TestApp {
  const app = createApp(deps);
  const fetch = async (request: Request): Promise<Response> => app.fetch(request);
  return {
    fetch,
    as(session, host) {
      const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
        origin: `https://${host}`,
        ...(session ? { cookie: session.cookie } : {}),
        ...extra,
      });
      return {
        async call(procedure, input) {
          const path = procedure.split('.').join('/');
          const res = await fetch(
            new Request(`https://${host}/api/rpc/${path}`, {
              method: 'POST',
              headers: headers({ 'content-type': 'application/json' }),
              body: JSON.stringify({ json: input }),
            }),
          );
          const text = await res.text();
          const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
          return { status: res.status, data: body.json };
        },
        get: (path) =>
          fetch(new Request(`https://${host}${path}`, { headers: headers(), redirect: 'manual' })),
      };
    },
  };
}
