// `POST /api/portal/signin/start` (docs/design/part-20.md 2.5, 4.2): a host route, after the state
// gate. A body that is not a JSON object with a string `email` of at most 254 characters answers
// `400` at once: a malformed request says nothing about any address. Every other request answers
// `200 { challengeId }` through `startSignIn`, not before the app's floor since the handler began.
import { getTenantDb } from '@erp/db';
import { errorResponse } from '../../middleware/errors.ts';
import { PORTAL_EMAIL_MAX, startSignIn } from '../signin.ts';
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
        began,
        minMs: deps.startMinMs,
        sleep: deps.sleep,
      });
      return c.json(answer, 200);
    });
  },
};
