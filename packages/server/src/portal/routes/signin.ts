// The sign-in routes of the portal API (docs/design/part-20.md 2.5, 2.7, 4.2), host routes after the
// state gate.
// `POST /api/portal/signin/start`: a body that is not a JSON object with a string `email` of at
// most 254 characters answers `400` at once: a malformed request says nothing about any address.
// Every other request answers `200 { challengeId }` through `startSignIn`, not before the app's
// floor since the handler began. When the tenant's database refuses a write (a move's `read_only`
// window and the other states of design part 30, 2.4) every well-formed start and verify answers the
// same `503 TENANT_MOVING` after the same floor, whatever the address or challenge (`../signin.ts`).
// `POST /api/portal/signin/verify { challengeId, code, remember? }`: `200 { ok: true }` with the
// session cookie, or `400 { code: 'CODE_INVALID', message }` for every failure. `CODE_INVALID` is
// not an error code of the contract (these are routes, not procedures): the route writes it.
// Every verify of a JSON object answers not before the same floor as the start (T20AS15): the
// start answers an unknown address with a fresh id that has no code row, and a verify of it ends
// after the lookup while a real challenge goes on to write, so without the floor the time of a verify
// would tell whether the address of a start is a portal user.
// `POST /api/portal/signout`: deletes the cookie's session (one `commitChange`) when it is valid,
// clears the cookie and answers `200 { ok: true }`. With such a session nothing but the origin and
// the sign-out's own limit per address refuses it (`portalLeaveStage`); without one it passes the
// stages of every other request, so it tells nothing they do not tell.
import { commitChange, getTenantDb, type TenantDb } from '@erp/db';
import type { Context, MiddlewareHandler } from 'hono';
import { setRateHeaders } from '../../limits/rate.ts';
import type { AppEnv } from '../../middleware/context.ts';
import { errorResponse } from '../../middleware/errors.ts';
import type { RuntimeReader } from '../../middleware/tenant-state.ts';
import { countedNetwork } from '../client-network.ts';
import type { PortalEnv } from '../context.ts';
import { portalRateRefusal } from '../rate.ts';
import {
  expirePortalCookie,
  portalCookieOf,
  readPortalSession,
  sessionHostOf,
  sessionUserAgentOf,
  setPortalCookie,
} from '../session.ts';
import { PORTAL_EMAIL_MAX, startSignIn, verifySignIn } from '../signin.ts';
import type { PortalRouteModule } from './index.ts';

/** Where the sign-in start is posted. */
export const PORTAL_SIGNIN_START_PATH = '/api/portal/signin/start';

/** The answer of a malformed start: nothing about any address. */
const badRequest = (requestId: string): Response =>
  new Response(JSON.stringify({ code: 'BAD_REQUEST' }), {
    status: 400,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
  });

/** The address of a well-formed start body, else null. */
export function startEmailOf(text: string): string | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const email = (body as { email?: unknown }).email;
  if (typeof email !== 'string' || email.length > PORTAL_EMAIL_MAX) return null;
  return email;
}

export const portalSignInStartRoute: PortalRouteModule = {
  name: 'signin-start',
  stage: 'host',
  mount(app, deps) {
    app.post(PORTAL_SIGNIN_START_PATH, async (c) => {
      const began = performance.now();
      const requestId = c.get('requestId');
      const tenant = c.get('host').tenant;
      if (!tenant) return errorResponse('NOT_FOUND', undefined, requestId);
      const email = startEmailOf(await c.req.text());
      if (email === null) return badRequest(requestId);
      const answer = await startSignIn({
        tenant,
        db: getTenantDb(tenant.id),
        requestId,
        email,
        network: countedNetwork(c.req.raw, tenant.id),
        began,
        minMs: deps.startMinMs,
        sleep: deps.sleep,
      });
      return c.json(answer, 200);
    });
  },
};

/** Where the sign-in verify is posted. */
export const PORTAL_SIGNIN_VERIFY_PATH = '/api/portal/signin/verify';
/** Where the sign-out is posted. */
export const PORTAL_SIGNOUT_PATH = '/api/portal/signout';

/** The code of every failed verify. */
export const CODE_INVALID = 'CODE_INVALID';
/** Its message: the same for a wrong, used, expired or exhausted code. */
export const CODE_INVALID_MESSAGE = 'The code is wrong or no longer valid. Ask for a new code.';

/** The sign-outs one address may send a portal in a minute, with a session or without. */
export const PORTAL_SIGNOUTS_PER_MINUTE = 60;

/** The audit action and event topic of a sign-out. */
export const PORTAL_SIGNOUT_ACTION = 'portal.signout';
export const PORTAL_SIGNOUT_EVENT = 'portal.session.ended';

/** The answer of every failed verify. */
const codeInvalid = (requestId: string): Response =>
  new Response(JSON.stringify({ code: CODE_INVALID, message: CODE_INVALID_MESSAGE }), {
    status: 400,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId },
  });

/** The fields of a verify body that is a JSON object, else null (each is checked by the verify). */
export function verifyBodyOf(
  text: string,
): { challengeId: unknown; code: unknown; remember: unknown } | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const { challengeId, code, remember } = body as Record<string, unknown>;
  return { challengeId, code, remember };
}

export const portalSignInVerifyRoute: PortalRouteModule = {
  name: 'signin-verify',
  stage: 'host',
  mount(app, deps) {
    app.post(PORTAL_SIGNIN_VERIFY_PATH, async (c) => {
      const began = performance.now();
      const requestId = c.get('requestId');
      const tenant = c.get('host').tenant;
      if (!tenant) return errorResponse('NOT_FOUND', undefined, requestId);
      const body = verifyBodyOf(await c.req.text());
      // A body that is not a JSON object says nothing about any challenge: at once.
      if (body === null) return codeInvalid(requestId);
      const verified = verifySignIn({
        db: getTenantDb(tenant.id),
        requestId,
        challengeId: body.challengeId,
        code: body.code,
        remember: body.remember,
        host: sessionHostOf(c.req.url),
        userAgent: sessionUserAgentOf(c.req.header('user-agent')),
      });
      // What is left of the floor is waited for after the work, whatever its outcome.
      const result = await verified.finally(async () => {
        const left = deps.startMinMs - (performance.now() - began);
        if (left > 0) await deps.sleep(left);
      });
      if (!result.ok) return codeInvalid(requestId);
      setPortalCookie(c, result.token, result.maxAgeS);
      return c.json({ ok: true }, 200);
    });
  },
};

/** No row deleted (another sign-out came first): the transaction rolls back. */
class SignOutGone extends Error {
  constructor() {
    super('portal session already ended');
    this.name = 'SignOutGone';
  }
}

/** Deletes one session row in one `commitChange`; nothing is written when it is gone already. */
async function endSession(
  db: TenantDb,
  session: { id: string; portalUserId: string },
  requestId: string,
): Promise<void> {
  try {
    await commitChange(db, {
      actor: { userId: null, staffId: null, requestId },
      action: PORTAL_SIGNOUT_ACTION,
      object: { kind: 'portal_user', id: session.portalUserId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const gone = await tx.query(
          `delete from tenant.portal_sessions
            where tenant_id = $1::uuid and id = $2::uuid and portal_user_id = $3::uuid
            returning id`,
          [tx.tenantId, session.id, session.portalUserId],
        );
        if (gone.length === 0) throw new SignOutGone();
      },
      audit: () => ({ portalUserId: session.portalUserId }),
      events: () => [
        { topic: PORTAL_SIGNOUT_EVENT, payload: { portalUserId: session.portalUserId } },
      ],
    });
  } catch (error) {
    if (!(error instanceof SignOutGone)) throw error;
  }
}

/** Ends the request's session, if it carries one of this portal; whether it did. */
async function leave(c: Context<PortalEnv>, tenantId: string): Promise<boolean> {
  const db = getTenantDb(tenantId);
  const user = await readPortalSession(db, portalCookieOf(c), sessionHostOf(c.req.url));
  if (user === null) return false;
  await endSession(db, { id: user.sessionId, portalUserId: user.id }, c.get('requestId'));
  return true;
}

const left = (c: Context<PortalEnv>): Response => {
  expirePortalCookie(c);
  return c.json({ ok: true }, 200);
};

/**
 * The sign-out of a request that carries a session, after the host stage and before every stage
 * that may refuse it: the state gate, the tenant's bucket and `shut`. On a shared device a refused
 * sign-out would leave the person signed in for the next one. It is counted in the usage and drawn
 * from the tenant's bucket like any other request, which here refuses nothing.
 */
export function portalLeaveStage(deps: {
  runtime: RuntimeReader;
  usage: MiddlewareHandler<AppEnv>;
}): MiddlewareHandler<PortalEnv> {
  return async (c, next) => {
    const tenant = c.get('host')?.tenant;
    if (!tenant || !(await leave(c, tenant.id))) return next();
    return deps.usage(c as unknown as Context<AppEnv>, async () => {
      c.res = left(c);
      // The session is gone: a state that cannot be read changes no answer.
      const state = await deps.runtime.get(tenant.id).catch(() => null);
      if (state === null) return;
      await portalRateRefusal(c, { tenantId: tenant.id, limits: state.limits });
      setRateHeaders(c.req.raw, c.res.headers);
    });
  };
}

export const portalSignOutRoute: PortalRouteModule = {
  name: 'signout',
  stage: 'host',
  mount(app) {
    app.post(PORTAL_SIGNOUT_PATH, async (c) => {
      const tenant = c.get('host').tenant;
      if (!tenant) return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
      // `portalLeaveStage` found no session: asked again, for one that began since.
      await leave(c, tenant.id);
      return left(c);
    });
  },
};
