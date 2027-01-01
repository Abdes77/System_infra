// The website chat's open routes (docs/design/part-36.md 4.3 and 5; autobuild/SPEC.md QINB.31,
// KINB6; step TINB2S18): a tenant's website talks to its inbox by polling, with no session cookie
// and on any host. Each route is a thin layer over the widget's service
// (`inbox/widget/service.ts`), which decides everything (key, token, origin, channel, tenant,
// features, limits, uploads):
//   - `POST /api/inbox/widget/session`: JSON `{ key, token?, name?, email?, phone? }` and the
//     `Origin` header → `{ token, greeting, expiresAt, resumed }`.
//   - `POST /api/inbox/widget/messages`: `authorization: Bearer <token>`, JSON `{ text }`,
//     `{ uploadStart: { name, size, type, sha256 } }` → `{ fileId, upload, expiresAt }` (a signed
//     link of the object store; no file byte passes through the API), or `{ text?, fileId }` →
//     `{ messageId }`.
//   - `GET /api/inbox/widget/messages?after=<cursor>`: bearer token → `{ items, cursor }`.
// Every body is under the app's 2 MB cap (`MAX_BODY_BYTES` of `app.ts`, `413` past it).
//
// Origins: the two POST paths, exactly, are exempt from the app's own-host origin guard (F-08,
// `ORIGIN_CHECKED_ROUTES` of `app.ts`), because the service checks the `Origin` against the
// channel's allowed origins instead (and against the origin the session started on). No cookie
// is read or set here, so a foreign site gains nothing a script could not do anyway.
//
// CORS, as the owner's `apps/web/src/server/widget/http.ts` (see THIRD_PARTY.md): a preflight
// (`OPTIONS`) is answered for any origin, with the methods and headers above and no credentials
// (it carries no key or token, so there is nothing to check yet; Hono's `cors` middleware answers
// it). A real request gets `access-control-allow-origin` only on an answer the service gave after
// it found the origin allowed for the channel (a success, a `429` past a limit, or the `403` of a
// chat the billing state closes for now, whose body says only that it is closed); every refusal
// (unknown key, wrong origin, a forged, expired, revoked or other-tenant token, a paused channel,
// a tenant without `inbox.widget`, a body the shapes refuse) is the one refusal of
// `inbox/refusal.ts`, without CORS headers, sent no earlier than its floor. Never
// `access-control-allow-credentials`. No answer echoes the request.
import type { Context } from 'hono';
import { cors } from 'hono/cors';
import { refusalStart, refuseAfterFloor } from '../inbox/refusal.ts';
import { inboxText } from '../inbox/text.ts';
import { WIDGET_CLOSED, WIDGET_REFUSED, type WidgetOutcome } from '../inbox/widget/contract.ts';
import { createWidgetService, type WidgetService } from '../inbox/widget/service.ts';
import { clientIp } from '../middleware/client-ip.ts';
import type { AppEnv } from '../middleware/context.ts';
import type { RouteModule } from './types.ts';

/** Starts or resumes a visitor's session. */
export const INBOX_WIDGET_SESSION_PATH = '/api/inbox/widget/session';
/** Posts a message or starts an upload (`POST`); lists the conversation (`GET`). */
export const INBOX_WIDGET_MESSAGES_PATH = '/api/inbox/widget/messages';

/** What the preflight allows. */
export const INBOX_WIDGET_CORS = {
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['authorization', 'content-type'],
  maxAge: 600,
} as const;

const BEARER = /^Bearer\s+([A-Za-z0-9._-]{1,2000})$/;

type WidgetContext = Context<AppEnv>;

export interface InboxWidgetRouteOptions {
  /** The service the routes call; default `createWidgetService()`. A test injects its clock. */
  service?: WidgetService;
}

/** The token of `authorization: Bearer <token>`, or undefined. */
function bearerOf(c: WidgetContext): string | undefined {
  const header = c.req.header('authorization');
  if (header === undefined) return undefined;
  return BEARER.exec(header.trim())?.[1];
}

/** The body as JSON, or undefined when it is not JSON (the service then refuses it). */
async function jsonOf(c: WidgetContext): Promise<unknown> {
  const text = await c.req.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The answer of a service outcome: `200` with the value, `403` of a closed chat, or `429` with
 * `retry-after`, each with the request's origin allowed (the service found it allowed for the
 * channel before any of them); any refusal is the one refusal, without CORS headers, after the floor.
 */
async function answerOf<T>(
  c: WidgetContext,
  startedAt: number,
  outcome: WidgetOutcome<T>,
): Promise<Response> {
  const requestId = c.get('requestId');
  if (!outcome.ok && outcome.code === WIDGET_REFUSED) {
    return refuseAfterFloor(startedAt, requestId);
  }
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' });
  const origin = c.req.header('origin');
  if (origin !== undefined) {
    headers.set('access-control-allow-origin', origin);
    headers.set('vary', 'Origin');
  }
  if (!outcome.ok && outcome.code === WIDGET_CLOSED) {
    const message = inboxText(`error.${WIDGET_CLOSED}`);
    const body = { json: { defined: false, code: 'FORBIDDEN', status: 403, message }, meta: [] };
    return new Response(JSON.stringify(body), { status: 403, headers });
  }
  if (!outcome.ok) {
    headers.set('retry-after', String(outcome.retryAfter));
    headers.set('access-control-expose-headers', 'retry-after');
    // The body of every `429` of the API (`routes/hooks.ts`).
    const body = {
      json: {
        defined: false,
        code: 'TOO_MANY_REQUESTS',
        status: 429,
        message: 'Too many requests',
      },
      meta: [],
    };
    return new Response(JSON.stringify(body), { status: 429, headers });
  }
  return new Response(JSON.stringify(outcome.value), { status: 200, headers });
}

/** The website chat's routes, open on any host. */
export function inboxWidgetRoute(options: InboxWidgetRouteOptions = {}): RouteModule {
  const service = options.service ?? createWidgetService();
  const preflight = cors({
    // Any origin may ask; the real request is judged by the channel's list.
    origin: (origin) => (origin === '' || origin === 'null' ? null : origin),
    allowMethods: [...INBOX_WIDGET_CORS.allowMethods],
    allowHeaders: [...INBOX_WIDGET_CORS.allowHeaders],
    maxAge: INBOX_WIDGET_CORS.maxAge,
    credentials: false,
  });
  return {
    name: 'inbox-widget',
    stage: 'open',
    mount(app) {
      app.options(INBOX_WIDGET_SESSION_PATH, preflight);
      app.options(INBOX_WIDGET_MESSAGES_PATH, preflight);

      app.post(INBOX_WIDGET_SESSION_PATH, async (c) => {
        const startedAt = refusalStart();
        const body = await jsonOf(c);
        const fields = (
          typeof body === 'object' && body !== null && !Array.isArray(body) ? body : {}
        ) as Record<string, unknown>;
        const { key, token, name, email, phone, ...rest } = fields;
        const outcome = await service.startSession({
          // A body that is no object, or has other members, has no key: refused like an unknown one.
          key: body === fields && Object.keys(rest).length === 0 ? key : undefined,
          token,
          name,
          email,
          phone,
          origin: c.req.header('origin') ?? null,
          address: clientIp(c.req.raw),
        });
        return answerOf(c, startedAt, outcome);
      });

      app.post(INBOX_WIDGET_MESSAGES_PATH, async (c) => {
        const startedAt = refusalStart();
        const body = await jsonOf(c);
        const outcome = await service.post({
          token: bearerOf(c),
          origin: c.req.header('origin') ?? null,
          body,
        });
        return answerOf(c, startedAt, outcome);
      });

      app.get(INBOX_WIDGET_MESSAGES_PATH, async (c) => {
        const startedAt = refusalStart();
        const query = c.req.queries();
        const names = Object.keys(query);
        const after = query.after;
        const outcome = await service.listMessages({
          token: bearerOf(c),
          origin: c.req.header('origin') ?? null,
          // Only one `after`, and nothing else: anything more is refused by the shape.
          after:
            names.every((n) => n === 'after') && (after === undefined || after.length === 1)
              ? after?.[0]
              : { invalid: true },
        });
        return answerOf(c, startedAt, outcome);
      });
    },
  };
}
