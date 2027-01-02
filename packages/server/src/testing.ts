// @erp/server/testing: helpers of the server tests (docs/contracts/tenancy.md §9). A stub throws
// until the step named in its message replaces it. Nothing outside tests imports this file.
import { AsyncLocalStorage } from 'node:async_hooks';
import { FEATURE_KEYS } from '@erp/config';
import { type DbTarget, getTenantDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, waitForLock, withConn } from '@erp/db/testing';
import { readFakeInboxSince } from './adapters/email.ts';
import { type ProviderEventStatus, signFakeEvent } from './adapters/email-provider.ts';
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
import { type PersonalSwitch, setPersonalSwitchForTests } from './personal/switch.ts';
import {
  createPortalApp,
  dropPortalSettings,
  PORTAL_LINK_HEADER,
  PORTAL_SIGNIN_START_PATH,
  PORTAL_SIGNIN_VERIFY_PATH,
  type PortalAppDeps,
  portalCookieName,
  readPortalSession,
  resolvePortalHost,
  sessionHostOf,
} from './portal/index.ts';
import { EMAIL_EVENTS_PATH } from './routes/email-events.ts';

/** Removes a module of settings a test registered with `registerModuleSettings`. */
export { unregisterModuleSettings } from './settings-module/registry.ts';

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
  /** `env` is what the listener of a Node server gives the app beside the request (`outgoing`). */
  fetch(request: Request, env?: object): Promise<Response>;
  /** A client on one hostname, with a session's cookie or (null) without one. */
  as(session: { cookie: string } | null, host: string): TestClient;
}
export interface PortalTestClient extends TestClient {
  /** `POST https://<host><path>` with a JSON body; redirects are not followed. */
  post(path: string, body: unknown): Promise<Response>;
}
export interface PortalTestApp {
  fetch(request: Request): Promise<Response>;
  /** A client on one portal hostname, with a portal session's cookie or (null) without one. */
  as(session: { cookie: string } | null, host: string): PortalTestClient;
  /**
   * A client whose requests carry the token of a public link (`x-portal-link`, any text), and the
   * cookie of `session` beside it when one is given.
   */
  asLink(token: string, host: string, session?: { cookie: string }): PortalTestClient;
}

/** The staff feature `admin.core` and the tenant entitlement `staff` belong to no test plan. */
// `email.domains` is left out like `domains.custom`: a test switches it on through an override.
// A test plan is small on purpose: the product's plan `standard` has the six extras (`editor.visual`, `records.csv`, `records.pdf`, `ai.chat`, `domains.custom`, `records.search`), a helper plan does not; nor does it have `org.units`, which no plan has.
// A feature added later starts off, so a test plan does not have it (`calendar.view`, `records.history`, `files.attachments`, `builder.role_preview`, `builder.role_apps`, `builder.theme`, `design.packs`, `connectors.*`, `workflows.*`, `print.*`, `device.copy`, the three `notifications.*` keys, `inbox.*`, `schedule.*`, `access.rules`, `access.tags` and `access.explain`, which a test grants by override; `offline.use` of part 21; `tenant_restore` of part 38, which staff switch on per tenant; `views.core` of part 9, which a test grants by override; `settings.module` of part 37; `reports.*` of part 10 (T10B), which a test grants by override; the `knowledge.*` keys of part 37; `api.keys` of part 9, which a test grants by override; `changes.feed` of part 6; `portal` and `portal.links` of part 20, which a test grants by override; `billing.self_service` of part 6 and `billing.offers` of part 42, granted by override; `ai.route_eu` and `ai.history` of part 13, which staff switch on per tenant; `signin.*` of part 5, which no plan holds; `money.entities`, `money.currencies`, `money.packs` and `money.numbering` of part 14; `finance.tax` of part 15; `audit.log` of part 12, which a test grants by override; `datasources.core` and `imports.scheduled` of part 9, which a test grants by override; `webhooks.core` of part 9, which a test grants by override; `intake.*` of part 40, granted by override; the `advertising.*` keys of part 41, which a test grants by override; `automations.*` of part 44, which a test grants by override; the four `personal.*` keys of part 47 and the `sites.*` keys of part 45, which a test grants by override).
// `ai.builder` (builder help) and `ai.actions` (proposed actions) of part 13 are off unless granted: a test grants them by override.
// `experiments.core` of part 43 too.
// `assistant.*` (the assistant of part 46, its files, its voice, the screens it makes and shares) likewise.
// `payments.tenant` of part 45 (tenant payments) too.
// `totals.rollups` of part 32 (stored totals) is off unless granted: a test grants it by override.
// `advertising.text` of part 41 (ad texts) is off unless granted: a test grants it by override.
// `lifecycle.auto_delete` of part 11 (the automatic deletion) is off unless granted: a test grants it by override.
// `finance.periods` of part 15 (period locks) likewise.
// `intake.documents` (tables out of documents, TIMPU2) is off unless granted: a test grants it by override.
// `invoicing.core` of part 15 is in no plan: a test grants it by override.
// `blocks.general` of part 60 (the general blocks) likewise.
export const TENANT_FEATURES = FEATURE_KEYS.filter(
  (key) =>
    key !== 'admin.core' &&
    key !== 'editor.visual' &&
    key !== 'records.csv' &&
    key !== 'records.pdf' &&
    key !== 'ai.chat' &&
    key !== 'domains.custom' &&
    key !== 'records.search' &&
    key !== 'email.domains' &&
    key !== 'builder.role_preview' &&
    key !== 'builder.role_apps' &&
    key !== 'builder.theme' &&
    key !== 'design.packs' &&
    key !== 'calendar.view' &&
    key !== 'records.history' &&
    key !== 'files.attachments' &&
    key !== 'device.copy' &&
    key !== 'offline.use' &&
    key !== 'staff' &&
    !key.startsWith('connectors.') &&
    !key.startsWith('workflows.') &&
    !key.startsWith('print.') &&
    key !== 'org.units' &&
    key !== 'access.rules' &&
    key !== 'access.tags' &&
    key !== 'access.explain' &&
    key !== 'notifications.inbox' &&
    key !== 'notifications.email' &&
    key !== 'notifications.push' &&
    key !== 'records.comments' &&
    key !== 'records.formulas' &&
    !key.startsWith('inbox.') &&
    key !== 'api.keys' &&
    key !== 'tenant_restore' &&
    key !== 'views.core' &&
    key !== 'settings.module' &&
    !key.startsWith('schedule.') &&
    !key.startsWith('reports.') &&
    !key.startsWith('knowledge.') &&
    !key.startsWith('sites.') &&
    !key.startsWith('billing.') &&
    !key.startsWith('signin.') &&
    key !== 'changes.feed' &&
    key !== 'portal' &&
    key !== 'portal.links' &&
    key !== 'portal.domains' &&
    key !== 'ai.route_eu' &&
    key !== 'money.entities' &&
    key !== 'money.currencies' &&
    key !== 'advertising.text' &&
    key !== 'money.numbering' &&
    key !== 'ai.builder' &&
    key !== 'audit.log' &&
    key !== 'ai.history' &&
    key !== 'ai.actions' &&
    key !== 'datasources.core' &&
    key !== 'imports.scheduled' &&
    key !== 'money.packs' &&
    key !== 'experiments.core' &&
    !key.startsWith('assistant.') &&
    key !== 'payments.tenant' &&
    key !== 'webhooks.core' &&
    key !== 'totals.rollups' &&
    key !== 'lifecycle.auto_delete' &&
    !key.startsWith('intake.') &&
    !key.startsWith('advertising.') &&
    key !== 'finance.tax' &&
    key !== 'finance.periods' &&
    key !== 'invoicing.core' &&
    !key.startsWith('automations.') &&
    !key.startsWith('personal.') &&
    key !== 'blocks.general',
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

/**
 * Signs in by email code on a hostname, through `authRouter()` and the fake inbox; given `via`, a
 * test app, through its `fetch` instead (the app's own sign-in instance, for example the staff
 * workspace's). The code is looked for only among the messages written since the send began: the
 * shared inbox holds the mail of every test file of a run, and reading all of it at each sign-in
 * made a workspace of five members take longer than a test's limit late in a full run.
 */
export async function signInAs(email: string, host: string, via?: TestApp): Promise<TestSession> {
  const router = via ?? authRouter();
  const since = Date.now();
  const send = await router.fetch(
    authRequest(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
  );
  if (send.status !== 200) throw new Error(`signInAs: sending a code answered ${send.status}`);
  const message = (await readFakeInboxSince(email, since)).at(-1);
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

/** A client of an app on one hostname: same-origin requests with the session's cookie, if any. */
function clientOn(
  fetch: (request: Request) => Promise<Response>,
  session: { cookie: string } | null,
  host: string,
  always: Record<string, string> = {},
): PortalTestClient {
  const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
    origin: `https://${host}`,
    ...(session ? { cookie: session.cookie } : {}),
    ...always,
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
    post: (path, body) =>
      fetch(
        new Request(`https://${host}${path}`, {
          method: 'POST',
          headers: headers({ 'content-type': 'application/json' }),
          body: JSON.stringify(body),
          redirect: 'manual',
        }),
      ),
  };
}

/**
 * Sets what `personalSwitch()` answers in this process, or with `null` lets it read the database
 * again. The stored row is one for every test file running in parallel, so no test commits a change
 * of it: a test that needs a stopped part uses this. Test files of one worker share their modules
 * (`isolate: false`, vitest.config.ts), so a value left behind reaches the next file: **every file
 * that calls this has, at its top level, `afterEach(() => usePersonalSwitch(null))`.**
 */
export function usePersonalSwitch(value: PersonalSwitch | null): void {
  setPersonalSwitchForTests(value);
}

/**
 * The key of the session advisory lock `withPlatformDesignPack` holds (`waitForLock`, int8):
 * every test that writes or asserts the platform's default design pack takes it, so two test
 * files running at once never see each other's row.
 */
export const PLATFORM_DESIGN_LOCK_KEY = '6006000060';

/**
 * Runs `fn` with the platform's default design pack (`platform.design_settings`) set to `pack`
 * (`null` deletes the row, which means `default`), then puts back the row it found, also when
 * `fn` throws. The row is shared by every test file running in parallel (docs/HOWTO.md "Write a
 * test that runs beside the whole suite"): the helper holds `PLATFORM_DESIGN_LOCK_KEY` on its own
 * migrator connection from before it reads the row until after it restored it. Every test that
 * writes or asserts the platform default runs inside it. A call inside `fn` is nested: it runs
 * on the connection that holds the lock and restores the row the outer call set.
 */
export async function withPlatformDesignPack<T>(
  pack: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  // A call inside `fn` of another call already holds the lock: it reuses that connection (a
  // second connection would wait for the lock its own caller holds).
  const held = designLockHeld.getStore();
  if (held) return swapPlatformDesignRow(held, pack, fn);
  return withConn('migrator', 'platform', async (c) => {
    await waitForLock(c, PLATFORM_DESIGN_LOCK_KEY);
    try {
      return await designLockHeld.run(c, () => swapPlatformDesignRow(c, pack, fn));
    } finally {
      await c.query('select pg_advisory_unlock($1::int8)', [PLATFORM_DESIGN_LOCK_KEY]);
    }
  });
}

/** The connection that holds `PLATFORM_DESIGN_LOCK_KEY`, inside `withPlatformDesignPack`. */
const designLockHeld = new AsyncLocalStorage<SqlRunner>();

interface PlatformDesignRow {
  pack: string;
  updated_at?: Date;
  updated_by: string | null;
}

/** Sets the row to `pack`, runs `fn` and puts back the row it found, also when `fn` throws. */
async function swapPlatformDesignRow<T>(
  c: SqlRunner,
  pack: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  const [found] = await c.query<{ pack: string; updated_at: Date; updated_by: string | null }>(
    'select pack, updated_at, updated_by from platform.design_settings where id',
  );
  try {
    await setPlatformDesignRow(c, pack === null ? null : { pack, updated_by: null });
    return await fn();
  } finally {
    await setPlatformDesignRow(c, found ?? null);
  }
}

/** Writes the one platform design row, or deletes it for `null`. */
async function setPlatformDesignRow(c: SqlRunner, row: PlatformDesignRow | null): Promise<void> {
  if (row === null) {
    await c.query('delete from platform.design_settings where id');
    return;
  }
  await c.query(
    `insert into platform.design_settings (id, pack, updated_at, updated_by)
     values (true, $1, coalesce($2::timestamptz, now()), $3::uuid)
     on conflict (id) do update
       set pack = excluded.pack, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    [row.pack, row.updated_at ?? null, row.updated_by],
  );
}

/** The client API made by `createApp`, without a network. */
export function testApp(deps?: AppDeps): TestApp {
  const app = createApp(deps);
  const fetch = async (request: Request, env?: object): Promise<Response> =>
    app.fetch(request, env);
  return {
    fetch,
    as(session, host) {
      const { call, get } = clientOn(fetch, session, host);
      return { call, get };
    },
  };
}

/**
 * The portal API made by `createPortalApp`, without a network (docs/design/part-20.md 4.2): the
 * one shape every portal test uses. No start floor unless `deps.startMinMs` gives one. It writes
 * no environment variable and keeps nothing between calls.
 */
export function portalApp(deps: PortalAppDeps = {}): PortalTestApp {
  const app = createPortalApp({ ...deps, startMinMs: deps.startMinMs ?? 0 });
  const fetch = async (request: Request): Promise<Response> => app.fetch(request);
  return {
    fetch,
    as: (session, host) => clientOn(fetch, session, host),
    asLink: (token, host, session) =>
      clientOn(fetch, session ?? null, host, { [PORTAL_LINK_HEADER]: token }),
  };
}

/**
 * Signs a portal user in on a portal host (docs/design/part-20.md 2.5, 2.7): the start and verify
 * routes of `portalApp()` (no floor), the code from the fake inbox among the messages written since
 * the start began, as `signInAs` reads them. Returns the `cookie` request header that carries the
 * session and the portal user's id. Writes no environment variable and keeps nothing between calls.
 */
export async function portalSignIn(
  email: string,
  portalHost: string,
): Promise<{ cookie: string; portalUserId: string }> {
  const client = portalApp().as(null, portalHost);
  const since = Date.now();
  const start = await client.post(PORTAL_SIGNIN_START_PATH, { email });
  if (start.status !== 200) throw new Error(`portalSignIn: the start answered ${start.status}`);
  const { challengeId } = (await start.json()) as { challengeId: string };
  const address = email.trim().toLowerCase();
  const message = (await readFakeInboxSince(address, since)).at(-1);
  const code = message?.subject.match(SIGN_IN_CODE)?.[1];
  if (!code) throw new Error(`portalSignIn: no sign-in code arrived for ${address}`);
  const verify = await client.post(PORTAL_SIGNIN_VERIFY_PATH, { challengeId, code });
  if (verify.status !== 200) throw new Error(`portalSignIn: the verify answered ${verify.status}`);
  const portalName = portalCookieName(`https://${portalHost}/`);
  const pair = verify.headers
    .getSetCookie()
    .map((c) => c.split(';')[0] as string)
    .find((c) => c.startsWith(`${portalName}=`));
  if (!pair) throw new Error('portalSignIn: the verify set no session cookie');
  const tenant = await resolvePortalHost(portalHost);
  if (!tenant) throw new Error(`portalSignIn: ${portalHost} is not a portal host`);
  const user = await readPortalSession(
    getTenantDb(tenant.tenantId),
    pair.slice(portalName.length + 1),
    sessionHostOf(`https://${portalHost}/`),
  );
  if (!user) throw new Error('portalSignIn: the session cookie finds no session');
  return { cookie: pair, portalUserId: user.id };
}

export interface SeedPortalUserInput {
  tenantId: string;
  /** Trimmed and lower-cased before it is stored. */
  email: string;
  /** Default 'Portal user'. */
  name?: string;
  /** The record the portal user stands for. */
  record?: { typeId: string; id: string };
  /** The portal user's role ids; stored sorted, each once. Default none. */
  roleIds?: string[];
  /** Default 'invited'. */
  status?: 'invited' | 'active' | 'disabled';
}

/** The tenant database a tenant lives in, from `platform.tenants`. */
async function targetOf(tenantId: string): Promise<DbTarget> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ database_id: string }>('select database_id from platform.tenants where id = $1', [
      tenantId,
    ]),
  );
  if (!row) throw new Error(`seedPortalUser: no tenant ${tenantId}`);
  return row.database_id === 'main' ? 'tenant' : `tenant:${row.database_id}`;
}

/**
 * A portal user of a tenant, written directly as the migrator (docs/design/part-20.md 3.1). The
 * tenant's portal is switched on first when it is off: the feature `portal` by
 * `platform.tenant_overrides.features` (its key inserted into `platform.features` first, as no
 * migration fills it) and an enabled `portal_settings` row; then `dropPortalSettings(tenantId)`,
 * so every app of this process reads the row again. An app's tenant-state cache (30 s) is not
 * dropped: make the app, or its first request of the tenant, after this call. Writes no
 * environment variable and keeps nothing between calls.
 */
export async function seedPortalUser(
  input: SeedPortalUserInput,
): Promise<{ portalUserId: string }> {
  const { tenantId } = input;
  await grantTenantFeature(tenantId, 'portal');
  const portalUserId = newId();
  await withConn('migrator', await targetOf(tenantId), async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(
        `insert into tenant.portal_settings (tenant_id, enabled) values ($1::uuid, true)
         on conflict (tenant_id) do update
           set enabled = true, version = portal_settings.version + 1, updated_at = now()
           where not portal_settings.enabled`,
        [tenantId],
      );
      await c.query(
        `insert into tenant.portal_users
           (tenant_id, id, email, name, status, record_type_id, record_id, role_ids, activated_at)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6::uuid, $7::uuid, $8::uuid[],
                 case when $5 = 'active' then now() end)`,
        [
          tenantId,
          portalUserId,
          input.email.trim().toLowerCase(),
          input.name ?? 'Portal user',
          input.status ?? 'invited',
          input.record?.typeId ?? null,
          input.record?.id ?? null,
          [...new Set(input.roleIds ?? [])].sort(),
        ],
      );
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
  dropPortalSettings(tenantId);
  return { portalUserId };
}

/** Resend's event type of each delivery status (`email-provider.ts`, `parseEvent`). */
const EVENT_TYPE: Readonly<Record<ProviderEventStatus, string>> = {
  sent: 'email.sent',
  delayed: 'email.delivery_delayed',
  delivered: 'email.delivered',
  bounced: 'email.bounced',
  complained: 'email.complained',
};

export interface FakeEmailEventOptions {
  /** The app posted to; default one `testApp()` with every route. */
  app?: TestApp;
  /** Signs with this `whsec_` secret instead of the fake's (EMAIL_WEBHOOK_SECRET, else the public one). */
  secret?: string;
  /** Signs with a timestamp this many seconds in the past. */
  ageSeconds?: number;
  /** Posts a body that differs from the signed one by a trailing space (still the same event). */
  changeBody?: boolean;
  /** Posts without the three signature headers. */
  unsigned?: boolean;
  /** The event type instead of the status's (an unknown type, say). */
  type?: string;
}

let eventApp: TestApp | undefined;

/**
 * Posts the provider's delivery event of `status` for the message `providerId` to
 * `POST /api/email/events` of a test app, signed like the fake provider signs (T09CS03's
 * `signFakeEvent`). The options make it a forgery: another secret, an old timestamp, a changed
 * body, no signature.
 */
export async function postFakeEmailEvent(
  status: ProviderEventStatus,
  providerId: string,
  options: FakeEmailEventOptions = {},
): Promise<Response> {
  const at = new Date();
  const body = JSON.stringify({
    type: options.type ?? EVENT_TYPE[status],
    created_at: at.toISOString(),
    data: { email_id: providerId, created_at: at.toISOString() },
  });
  const nowSeconds = Math.floor(at.getTime() / 1000) - (options.ageSeconds ?? 0);
  const signature = options.unsigned
    ? {}
    : options.secret === undefined
      ? signFakeEvent(body, undefined, nowSeconds)
      : signFakeEvent(body, options.secret, nowSeconds);
  const posted = options.changeBody ? `${body} ` : body;
  if (!options.app && !eventApp) eventApp = testApp();
  const app = options.app ?? (eventApp as TestApp);
  return app.fetch(
    new Request(`https://app.${process.env.APP_DOMAIN ?? 'erp.test'}${EMAIL_EVENTS_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...signature },
      body: posted,
    }),
  );
}
