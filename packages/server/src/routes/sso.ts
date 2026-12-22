// The routes of company sign-on (docs/design/part-12.md 2.18 and 4.3, step T12ES07b), on a
// workspace's own host while the tenant holds `signin.sso`; everywhere else 404:
//
// - `GET /api/sso/start?connection=<id>&next=<path>`: to the identity provider of an active
//   connection of this tenant (else 404), with the state cookie (../sso/state.ts).
// - `GET /api/sso/oidc/callback`: the provider's answer. The person is signed in and goes to `next`,
//   or, when their address belongs to an existing person, to `/sso-confirm?id=<link id>` (with
//   `&next=` unless it is `/`) after a code was mailed.
// - `POST /api/sso/confirm { id, code, next? }` (JSON, called by that page): links the identity and
//   signs the person in: 200 `{ next }`; a refusal is `{ code }`, 400 for a wrong code, else 403.
//
// A refusal of the two GET routes goes to `/login?error=<code>`: the code only. No refusal creates a
// session. Who the person is, their membership and the session are ../sso/identity.ts,
// ../sso/membership.ts and `createSsoSession`; no protocol has rules of its own.
import { getTenantDb, normaliseHost } from '@erp/db';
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
import { getConnection, type SsoConnection } from '../sso/connections.ts';
import { FEATURE_SSO } from '../sso/features.ts';
import { confirmLink, resolveIdentity } from '../sso/identity.ts';
import { ensureMembership } from '../sso/membership.ts';
import { OIDC_CALLBACK_PATH } from '../sso/oidc.ts';
import { protocolOf, type SsoClaims, type SsoContext } from '../sso/protocol.ts';
import { SsoRefused } from '../sso/refusal.ts';
import { clearSsoState, readSsoState, SSO_PATH, writeSsoState } from '../sso/state.ts';
import { safeNext } from './handoff.ts';
import type { RouteModule } from './types.ts';

export const SSO_START_PATH = `${SSO_PATH}/start`;
export const SSO_CONFIRM_PATH = `${SSO_PATH}/confirm`;

/**
 * The tenant whose own address the request came on, or null. The hostname alone must name it: the
 * platform address, a host that answers for a tenant only as a preview (outside production) and the
 * staff workspace's address are no address an identity provider sends a person back to.
 */
export async function ownTenant(host: HostInfo): Promise<TenantInfo | null> {
  if (!host.tenant) return null;
  const own = await resolveWorkspace(host.hostname);
  return own?.tenantId === host.tenant.id ? host.tenant : null;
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

function contextOf(c: Ctx, tenant: TenantInfo): SsoContext {
  // Hosted, always https and no port, as `connectionView` shows it; a plain-http local stack keeps
  // the origin of the request.
  const origin = secureCookies()
    ? `https://${normaliseHost(tenant.host)}`
    : new URL(c.req.url).origin;
  return { tenantId: tenant.id, origin };
}

/** The code of an error that refuses the sign-in, or null for any other error. */
function refusalCode(error: unknown): string | null {
  if (error instanceof SsoRefused) {
    // For whoever looks into it: which check the provider's settings or answer failed.
    if (error.cause !== undefined) {
      const { message, cause } = error.cause as Partial<Error>;
      const detail = [message, (cause as Partial<Error> | undefined)?.message].filter(Boolean);
      console.warn(`sso: ${error.code}: ${scrubSecrets(detail.join(': '))}`);
    }
    return error.code;
  }
  // `isHookRefusal` has checked that the body holds a code.
  return isHookRefusal(error) ? String((error as APIError).body?.code) : null;
}

/** Back to the sign-in page. */
function refuse(c: Ctx, error: unknown): Response {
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
      const protocol = connection && protocolOf(connection);
      if (!connection || !protocol) return fail(c, 'NOT_FOUND');
      privately(c);
      try {
        const { url, state } = await protocol.start(connection, contextOf(c, tenant));
        writeSsoState(c, {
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
      privately(c);
      clearSsoState(c);
      try {
        const began = readSsoState(c.req.header('cookie'), tenant.host);
        if (!began) throw new SsoRefused('sso_state_invalid');
        const connection = await getConnection(getTenantDb(tenant.id), began.connectionId);
        if (connection && connection.protocol !== 'oidc') throw new SsoRefused('sso_state_invalid');
        const protocol = connection && protocolOf(connection);
        // The answer belongs to the connection as it was at the start: its issuer, its client.
        if (!protocol || connection.status !== 'active' || connection.version !== began.version) {
          throw new SsoRefused('sso_connection_changed');
        }
        const input = new URL(c.req.url).searchParams;
        const claims = await protocol.finish(connection, input, began, contextOf(c, tenant));
        return await complete(c, tenant, connection, claims, began.next, auth);
      } catch (error) {
        return refuse(c, error);
      }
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
