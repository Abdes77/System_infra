// The routes of company sign-on (docs/design/part-12.md 2.18 and 4.3, steps T12ES07b and T12ES08), on a
// workspace's own host while the tenant holds `signin.sso`; everywhere else 404:
//
// - `GET /api/sso/start?connection=<id>&next=<path>`: to the identity provider of an active
//   connection of this tenant (else 404), with the state cookie (../sso/state.ts).
// - `GET /api/sso/oidc/callback` and `POST /api/sso/saml/acs` (a form the provider's page posts, at
//   most 256 KB: ../app.ts): the provider's answer. The person is signed in and goes to `next`,
//   or, when their address belongs to an existing person or the directory names one by it, to
//   `/sso-confirm?id=<link id>` (with `&next=` unless it is `/`) after a code was mailed.
// - `POST /api/sso/confirm { id, code, next? }` (JSON, called by that page): links the identity and
//   signs the person in: 200 `{ next }`; a refusal is `{ code }`, 400 for a wrong code, else 403.
// - `GET /api/sso/saml/metadata/<id>`: our metadata for a draft or active SAML connection of this
//   tenant (else 404), as the identity provider's admin loads it.
//
// A refusal of the start or of an answer goes to `/login?error=<code>`: the code only. No refusal creates a
// session. Who the person is, their membership and the session are ../sso/identity.ts,
// ../sso/membership.ts and `createSsoSession`; no protocol has rules of its own.
import { getTenantDb, normaliseHost, TenantBusyError } from '@erp/db';
import type { APIError } from 'better-auth/api';
import type { Context } from 'hono';
import { scrubError, scrubSecrets } from '../adapters/scrub.ts';
import {
  type ClientAuth,
  createSsoSession,
  isHookRefusal,
  policyFeatures,
  signinDeps,
} from '../auth/index.ts';
import { secureCookies } from '../auth/instance.ts';
import { resolveWorkspace } from '../domain.ts';
import type { AppEnv, HostInfo, TenantInfo } from '../middleware/context.ts';
import { fail } from '../middleware/errors.ts';
import { getConnection, type SsoConnection, type SsoProtocolName } from '../sso/connections.ts';
import { FEATURE_SSO } from '../sso/features.ts';
import { confirmLink, resolveIdentity } from '../sso/identity.ts';
import { ensureMembership } from '../sso/membership.ts';
import { OIDC_CALLBACK_PATH } from '../sso/oidc.ts';
import { protocolOf, type SsoClaims, type SsoContext } from '../sso/protocol.ts';
import { SsoRefused } from '../sso/refusal.ts';
import { SAML_ACS_PATH, SAML_METADATA_PATH, samlMetadata } from '../sso/saml.ts';
import { clearSsoState, readSsoState, SSO_PATH, writeSsoState } from '../sso/state.ts';
import { safeNext } from './handoff.ts';
import type { RouteModule } from './types.ts';

export const SSO_START_PATH = `${SSO_PATH}/start`;
export const SSO_CONFIRM_PATH = `${SSO_PATH}/confirm`;

/**
 * The tenant whose own address the request came on, or null. The hostname alone must name it: the
 * platform address, a host that answers for a tenant only as a preview (outside production) and the
 * staff workspace's address are no address an identity provider sends a person back to. Read now: the
 * host stage may still keep (`HOST_CACHE_MS`) a workspace that was closed a moment ago.
 */
export async function ownTenant(host: HostInfo): Promise<TenantInfo | null> {
  if (!host.tenant) return null;
  const own = await resolveWorkspace(host.hostname);
  return own?.tenantId === host.tenant.id && own.status === 'active' ? host.tenant : null;
}

type Ctx = Context<AppEnv>;

/** The tenant of a single sign-on route, or null: the route answers 404. */
async function ssoTenant(c: Ctx, auth: ClientAuth | undefined): Promise<TenantInfo | null> {
  const tenant = await ownTenant(c.get('host'));
  if (!tenant) return null;
  const features = await policyFeatures(tenant.id, signinDeps(auth));
  return features.includes(FEATURE_SSO) ? tenant : null;
}

/** Nothing of these answers is kept, and no address with a code or a state in it is passed on. */
function privately(c: Ctx): void {
  c.header('cache-control', 'no-store');
  c.header('referrer-policy', 'no-referrer');
}

/**
 * The origin of the tenant's address of this request. Hosted, always https and no port, as
 * `connectionView` shows it; a plain-http local stack keeps the origin of the request.
 */
export const tenantOrigin = (c: Ctx, tenant: TenantInfo): string =>
  secureCookies() ? `https://${normaliseHost(tenant.host)}` : new URL(c.req.url).origin;

const contextOf = (c: Ctx, tenant: TenantInfo): SsoContext => ({
  tenantId: tenant.id,
  origin: tenantOrigin(c, tenant),
});

/** The longest detail of a refusal in the log. */
const LOG_MAX = 500;

/** The code of an error that refuses the sign-in, or null for any other error. */
function refusalCode(error: unknown): string | null {
  if (error instanceof SsoRefused) {
    // For whoever looks into it: which check the provider's settings or answer failed.
    if (error.cause !== undefined) {
      const { message, cause } = error.cause as Partial<Error>;
      const detail = [message, (cause as Partial<Error> | undefined)?.message].filter(Boolean);
      // One line of bounded length: a provider's error text comes with no signature.
      const line = scrubSecrets(detail.join(': ')).replace(/\p{Cc}+/gu, ' ');
      console.warn(`sso: ${error.code}: ${line.slice(0, LOG_MAX)}`);
    }
    return error.code;
  }
  // `isHookRefusal` has checked that the body holds a code.
  return isHookRefusal(error) ? String((error as APIError).body?.code) : null;
}

/**
 * Back to the sign-in page. A refusal of the cap on database work (tenancy.md §4.1) is no refusal of
 * the sign-in: the app answers it, `429 TENANT_BUSY` (../app.ts).
 */
function refuse(c: Ctx, error: unknown): Response {
  if (error instanceof TenantBusyError) throw error;
  const code = refusalCode(error);
  if (code === null) console.error(`sso: ${scrubError(error)}`);
  return c.redirect(`/login?error=${encodeURIComponent(code ?? 'sso_error')}`);
}

/** The membership and the session of a person whose identity is settled; sets the cookie. */
async function signIn(
  c: Ctx,
  tenant: TenantInfo,
  userId: string,
  connection: SsoConnection,
  auth: ClientAuth | undefined,
): Promise<void> {
  await ensureMembership(tenant.id, userId, connection, auth);
  const { setCookie } = await createSsoSession(userId, tenant.id, tenant.host, connection, auth);
  c.header('set-cookie', setCookie, { append: true });
}

/** What every protocol does with verified claims: signed in, or a code to confirm the link. */
async function complete(
  c: Ctx,
  tenant: TenantInfo,
  connection: SsoConnection,
  claims: SsoClaims,
  next: string,
  auth: ClientAuth | undefined,
): Promise<Response> {
  const who = await resolveIdentity(getTenantDb(tenant.id), tenant.id, connection, claims, auth);
  if (who.kind === 'confirm') {
    const query = new URLSearchParams({ id: who.linkId });
    if (next !== '/') query.set('next', next);
    return c.redirect(`/sso-confirm?${query}`);
  }
  await signIn(c, tenant, who.userId, connection, auth);
  return c.redirect(next);
}

/** The provider's answer (its query or its form) to a sign-in this browser began here. */
async function answered(
  c: Ctx,
  tenant: TenantInfo,
  name: SsoProtocolName,
  input: URLSearchParams,
  auth: ClientAuth | undefined,
): Promise<Response> {
  privately(c);
  clearSsoState(c, name);
  try {
    const began = readSsoState(c.req.header('cookie'), tenant.host, name);
    if (!began) throw new SsoRefused(name === 'saml' ? 'saml_unsolicited' : 'sso_state_invalid');
    const connection = await getConnection(getTenantDb(tenant.id), began.connectionId);
    if (connection && connection.protocol !== name) throw new SsoRefused('sso_state_invalid');
    // The answer belongs to the connection as it was at the start: its provider, its keys.
    if (connection?.status !== 'active' || connection.version !== began.version) {
      throw new SsoRefused('sso_connection_changed');
    }
    const ctx = contextOf(c, tenant);
    const claims = await protocolOf(connection).finish(connection, input, began, ctx);
    return await complete(c, tenant, connection, claims, began.next, auth);
  } catch (error) {
    return refuse(c, error);
  }
}

export const ssoRoute: RouteModule = {
  name: 'sso',
  stage: 'host',
  mount(app, deps) {
    const auth = deps?.auth;

    app.get(SSO_START_PATH, async (c) => {
      const tenant = await ssoTenant(c, auth);
      if (!tenant) return fail(c, 'NOT_FOUND');
      const found = await getConnection(getTenantDb(tenant.id), c.req.query('connection') ?? '');
      const connection = found?.status === 'active' ? found : null;
      if (!connection) return fail(c, 'NOT_FOUND');
      privately(c);
      try {
        const ctx = contextOf(c, tenant);
        const { url, state } = await protocolOf(connection).start(connection, ctx);
        writeSsoState(c, connection.protocol, {
          ...state,
          connectionId: connection.id,
          version: connection.version,
          host: tenant.host,
          next: safeNext(c.req.query('next')),
        });
        return c.redirect(url);
      } catch (error) {
        return refuse(c, error);
      }
    });

    app.get(OIDC_CALLBACK_PATH, async (c) => {
      const tenant = await ssoTenant(c, auth);
      if (!tenant) return fail(c, 'NOT_FOUND');
      return answered(c, tenant, 'oidc', new URL(c.req.url).searchParams, auth);
    });

    app.post(SAML_ACS_PATH, async (c) => {
      const tenant = await ssoTenant(c, auth);
      if (!tenant) return fail(c, 'NOT_FOUND');
      const form = new URLSearchParams(await c.req.text());
      return answered(c, tenant, 'saml', form, auth);
    });

    app.get(`${SAML_METADATA_PATH}/:connectionId`, async (c) => {
      const tenant = await ssoTenant(c, auth);
      if (!tenant) return fail(c, 'NOT_FOUND');
      const found = await getConnection(getTenantDb(tenant.id), c.req.param('connectionId'));
      if (found?.protocol !== 'saml' || found.status === 'disabled') return fail(c, 'NOT_FOUND');
      privately(c);
      return c.body(samlMetadata(found.id, contextOf(c, tenant)), 200, {
        'content-type': 'application/samlmetadata+xml; charset=utf-8',
      });
    });

    app.post(SSO_CONFIRM_PATH, async (c) => {
      const tenant = await ssoTenant(c, auth);
      if (!tenant) return fail(c, 'NOT_FOUND');
      privately(c);
      const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
      const { id, code, next } = body ?? {};
      try {
        if (typeof id !== 'string' || typeof code !== 'string') {
          throw new SsoRefused('sso_code_invalid');
        }
        const db = getTenantDb(tenant.id);
        const { userId, connection } = await confirmLink(db, tenant.id, id, code.trim(), auth);
        await signIn(c, tenant, userId, connection, auth);
        return c.json({ next: safeNext(typeof next === 'string' ? next : null) });
      } catch (error) {
        const refused = refusalCode(error);
        if (refused === null) throw error;
        return c.json({ code: refused }, refused === 'sso_code_invalid' ? 400 : 403);
      }
    });
  },
};
