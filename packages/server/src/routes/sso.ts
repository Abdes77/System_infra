// The routes of company sign-on (docs/design/part-12.md 2.18 and 4.3, steps T12ES07b and T12ES08), on a
// workspace's own host while the tenant holds `signin.sso`, or its saved sign-in policy relies on
// company sign-on (`reliesOnSso`: the rule stays in force without the key, so its way in does too);
// everywhere else 404:
//
// - `GET /api/sso/start?connection=<id>&next=<path>`: to the identity provider of an active
//   connection of this tenant (else 404), with the state cookie (../sso/state.ts).
// - `GET /api/sso/oidc/callback/<id>` and `POST /api/sso/saml/acs` (a form the provider's page posts,
//   at most 256 KB: ../app.ts): the provider's answer. The person is signed in and goes to `next`,
//   or, when their address belongs to an existing person or the directory names one by it, to
//   `/sso-confirm?id=<link id>` (with `&next=` unless it is `/`) after a code was mailed. The
//   OpenID Connect address names its connection: an answer that comes to another connection's
//   address than the one this browser began with is refused before any provider is asked, so the
//   code of one provider never reaches the token endpoint of another (../sso/oidc.ts).
// - `POST /api/sso/confirm { id, code, next? }` (JSON, called by that page): links the identity and
//   signs the person in: 200 `{ next }`; a refusal is `{ code }`, 400 for a wrong code, else 403.
// - `GET /api/sso/saml/metadata/<id>`: our metadata for a draft or active SAML connection of this
//   tenant (else 404), as the identity provider's admin loads it.
//
// The three ways that end in a session (both answers of a provider and the confirmation) first ask the
// tenant's network allow-list (tenancy.md §6.2): the session hook sees no address in the server call
// that makes the session. From outside the answer is `403 NETWORK_NOT_ALLOWED` before anything else is
// looked at: no code mailed, nobody made, nothing used up, so the same request works from inside. The
// start and the metadata make no session and are not asked, as a request for a mailed code is not.
//
// A refusal of the start or of an answer goes to `/login?error=<code>`: the code only. No refusal creates a
// session. A database that lost the connection, moves or is busy refuses nobody: the app answers that. Who the person is, their membership and the session are ../sso/identity.ts,
// ../sso/membership.ts and `createSsoSession`; no protocol has rules of its own.
import {
  DatabaseMismatchError,
  getTenantDb,
  isDbUnavailable,
  normaliseHost,
  WrongRegionError,
} from '@erp/db';
import type { APIError } from 'better-auth/api';
import type { Context } from 'hono';
import { scrubError, scrubSecrets } from '../adapters/scrub.ts';
import { answering, bindAnswer } from '../auth/after-answer.ts';
import {
  type ClientAuth,
  createSsoSession,
  isHookRefusal,
  reliesOnSso,
  savedPolicyRow,
  signinDeps,
  tenantFeaturesOf,
} from '../auth/index.ts';
import { secureCookies } from '../auth/instance.ts';
import { afterSpent } from '../auth/unavailable.ts';
import { resolveWorkspace } from '../domain.ts';
import { assertTenantWritable } from '../hosting/writable.ts';
import { busySeconds } from '../middleware/busy.ts';
import type { AppEnv, HostInfo, TenantInfo } from '../middleware/context.ts';
import { fail } from '../middleware/errors.ts';
import { hostingRefusal } from '../middleware/hosting.ts';
import { networkRefuses } from '../network-policy.ts';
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
import { PRIVATE, privately } from './oauth-callback.ts';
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
  const features = await tenantFeaturesOf(tenant.id, signinDeps(auth));
  if (features.includes(FEATURE_SSO)) return tenant;
  return reliesOnSso(await savedPolicyRow(tenant.id)) ? tenant : null;
}

/** Nothing of these answers is kept, and no address with a code or a state in it is passed on. */
function answerPrivately(c: Ctx): void {
  for (const [name, value] of Object.entries(PRIVATE)) c.header(name, value);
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
 * Whether the error says something of the tenant's database and nothing of the person: the cap on
 * database work, a lost connection, a tenant on the move, a wrong route, a database another region
 * serves. The app has the one answer to each (../app.ts): `429 TENANT_BUSY`, `503
 * SERVICE_UNAVAILABLE`, `503 TENANT_MOVING`, 500, `404` as for an unknown host.
 */
const ofTheDatabase = (error: unknown): boolean =>
  busySeconds(error) !== null ||
  error instanceof DatabaseMismatchError ||
  error instanceof WrongRegionError ||
  hostingRefusal(error) !== null ||
  isDbUnavailable(error);

/** Back to the sign-in page, with the code of the refusal. */
function refuse(c: Ctx, error: unknown): Response {
  if (ofTheDatabase(error)) throw error;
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

/**
 * The provider's answer (its query or its form) to a sign-in this browser began here. `addressed`:
 * the connection the address of the answer names (OpenID Connect), which must be the one of the
 * browser's cookie.
 */
async function answered(
  c: Ctx,
  tenant: TenantInfo,
  name: SsoProtocolName,
  input: URLSearchParams,
  auth: ClientAuth | undefined,
  addressed?: string,
): Promise<Response> {
  clearSsoState(c, name);
  try {
    const began = readSsoState(c.req.header('cookie'), tenant.host, name);
    if (!began) throw new SsoRefused(name === 'saml' ? 'saml_unsolicited' : 'sso_state_invalid');
    // Before the connection is read and anything is sent anywhere: a provider sent the browser to the
    // address of one connection, and the code beside it is that connection's alone.
    if (addressed !== undefined && addressed !== began.connectionId) {
      throw new SsoRefused('sso_state_invalid');
    }
    const connection = await getConnection(getTenantDb(tenant.id), began.connectionId);
    if (connection && connection.protocol !== name) throw new SsoRefused('sso_state_invalid');
    // The answer belongs to the connection as it was at the start: its provider, its keys.
    if (connection?.status !== 'active' || connection.version !== began.version) {
      throw new SsoRefused('sso_connection_changed');
    }
    // Everything below ends in a write of the tenant's database. Asked before the provider is: its code
    // works once, and while the workspace moves neither it, nor one of the codes an address gets an
    // hour, nor an account for somebody new is to be used up or made for nothing.
    const actor = { userId: null, staffId: null, requestId: c.get('requestId') };
    await assertTenantWritable(getTenantDb(tenant.id), actor);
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

    /**
     * A route that ends in a session: `run` gets the tenant, unless its network allow-list refuses the
     * request. Nothing of the request is read before, and its state cookie stays.
     */
    const signingIn =
      (run: (c: Ctx, tenant: TenantInfo) => Promise<Response>) =>
      async (c: Ctx): Promise<Response> => {
        const tenant = await ssoTenant(c, auth);
        if (!tenant) return fail(c, 'NOT_FOUND');
        if (await networkRefuses({ tenantId: tenant.id, request: c.req.raw })) {
          return privately(fail(c, 'NETWORK_NOT_ALLOWED'));
        }
        answerPrivately(c);
        // The mail with a link code waits until this answer has been sent (`afterAnswer`).
        bindAnswer(c.req.raw, c.env);
        return answering(c.req.raw, () => run(c, tenant));
      };

    app.get(SSO_START_PATH, async (c) => {
      const tenant = await ssoTenant(c, auth);
      if (!tenant) return fail(c, 'NOT_FOUND');
      const found = await getConnection(getTenantDb(tenant.id), c.req.query('connection') ?? '');
      const connection = found?.status === 'active' ? found : null;
      if (!connection) return fail(c, 'NOT_FOUND');
      answerPrivately(c);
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

    app.get(
      `${OIDC_CALLBACK_PATH}/:connectionId`,
      signingIn((c, tenant) => {
        const answer = new URL(c.req.url).searchParams;
        return answered(c, tenant, 'oidc', answer, auth, c.req.param('connectionId') ?? '');
      }),
    );

    app.post(
      SAML_ACS_PATH,
      signingIn(async (c, tenant) =>
        answered(c, tenant, 'saml', new URLSearchParams(await c.req.text()), auth),
      ),
    );

    app.get(`${SAML_METADATA_PATH}/:connectionId`, async (c) => {
      const tenant = await ssoTenant(c, auth);
      if (!tenant) return fail(c, 'NOT_FOUND');
      const found = await getConnection(getTenantDb(tenant.id), c.req.param('connectionId'));
      if (found?.protocol !== 'saml' || found.status === 'disabled') return fail(c, 'NOT_FOUND');
      answerPrivately(c);
      return c.body(samlMetadata(found.id, contextOf(c, tenant)), 200, {
        'content-type': 'application/samlmetadata+xml; charset=utf-8',
      });
    });

    app.post(
      SSO_CONFIRM_PATH,
      signingIn(async (c, tenant) => {
        const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
        const { id, code, next } = body ?? {};
        try {
          if (typeof id !== 'string' || typeof code !== 'string') {
            throw new SsoRefused('sso_code_invalid');
          }
          const db = getTenantDb(tenant.id);
          const { userId, connection } = await confirmLink(db, tenant.id, id, code.trim(), auth);
          // The code is used up: "try again" would be the wrong thing to say from here on. The identity
          // is linked, so signing in again through the provider needs no code.
          await afterSpent('sso confirm', () => signIn(c, tenant, userId, connection, auth));
          return c.json({ next: safeNext(typeof next === 'string' ? next : null) });
        } catch (error) {
          const refused = refusalCode(error);
          if (refused === null) throw error;
          return c.json({ code: refused }, refused === 'sso_code_invalid' ? 400 : 403);
        }
      }),
    );
  },
};
