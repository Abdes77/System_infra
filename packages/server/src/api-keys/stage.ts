// The request path of the public API, `POST /api/v1/<group>/<name>` with `Authorization: Bearer
// <credential>` (docs/design/part-09.md 2.3 to 2.9 and 4.2; tenancy.md §6.8), after the host,
// front-door and usage stages. Each step ends the request when it refuses:
//   1 a tenant's own host, else 404          2 a bearer credential that names this tenant, else 401
//   3 the front door's refusal, 429          4 the kept tenant state: active with `api.keys`, else 404
//   5 the credential is verified, else 401   6 the tenant state read now, and used from here on:
//     as 4, else 404; the request is charged to the tenant, else 429; the network allow-list of
//     the workspace, else 403 NETWORK_NOT_ALLOWED; it is charged to the credential, else 429
//   7 a public procedure by POST, else 404; the non-payment stage, 402; its feature, else 404;
//     the calls of the month, 402; an admitted call counts in the credential's metric
//   8 the access of the credential's role, else 403; the procedure's quota, 402
//   9 the oRPC OpenAPI handler over the public procedures, with that access
// From the end of step 6 on, whatever the answer, a request with an API key counts in the hour of
// its key (`./usage.ts`) before the answer leaves, and so does one the allow-list refused; one
// refused earlier writes nothing.
// The allow-list (tenancy.md §6.8) is asked of `networkRefuses`, as for a member's session, once the
// credential is accepted and for every kind of it. From outside nothing else is told of the
// credential or the workspace but the tenant's own 429, as in `middleware/rpc.ts`: not even that
// the workspace was closed since its kept state was read.
// The order tells a caller without a valid credential no path and no payment state, and costs the
// platform database nothing for one. The session cookie is never read here. Nothing logs, reports
// or stores the credential, and no handler gets it: the context's headers leave it out.
import { inspect } from 'node:util';
import { contract, contractToJson, type ProcedureMeta, publicContract } from '@erp/api-contract';
import { getTenantDb, setTenantWorkLimit, tenantWorkSettingsOf } from '@erp/db';
import { OpenAPIHandler } from '@orpc/openapi/fetch';
import type { Router } from '@orpc/server';
import type { Context, MiddlewareHandler } from 'hono';
import { over } from '../limits/mode.ts';
import { quotaRefusal } from '../limits/quota.ts';
import { chargeRate, rateLimitedResponse, rateStoreOf, setRateHeaders } from '../limits/rate.ts';
import { commandRan, liveRecordsOf } from '../limits/record-count.ts';
import { overOfTenantWork } from '../limits/tenant-work.ts';
import { busySeconds } from '../middleware/busy.ts';
import { clientIp } from '../middleware/client-ip.ts';
import {
  type AppEnv,
  baseContext,
  type RequestContext,
  type TenantInfo,
  type TenantState,
} from '../middleware/context.ts';
import { fail, retryAfterOf, tenantBusyResponse } from '../middleware/errors.ts';
import { hostingRefusal, hostingRefusalResponse, withRetryAfter } from '../middleware/hosting.ts';
import { procedureErrors } from '../middleware/procedure-errors.ts';
import type { ErrorReporter } from '../middleware/report.ts';
import type { FreshRuntimeReader } from '../middleware/runtime.ts';
import { stageRefusal } from '../middleware/stage.ts';
import { networkRefuses } from '../network-policy.ts';
import { usageOf } from '../usage.ts';
import { withKeyAccess } from './access.ts';
import { type ApiCredentialKind, type ApiPrincipal, apiCredentialKinds } from './credentials.ts';
// Loaded for its effect: it defines the kind of an API key (`erpk1_`).
import './kind.ts';
import { API_CALLS_MONTH, noteKeyUse } from './usage.ts';

const PREFIX = '/api/v1';
/** The feature key of the public API: without it a tenant has none. */
const API_KEYS_FEATURE = 'api.keys';

/** The meta of every public procedure by its path (`records/list`). */
const METAS: ReadonlyMap<string, ProcedureMeta> = new Map(
  contractToJson(publicContract(contract)).procedures.map((p) => [
    p.path.replaceAll('.', '/'),
    p.meta as unknown as ProcedureMeta,
  ]),
);

export interface PublicApiDeps {
  /** The handlers of the oRPC router; only its public procedures are served. */
  router: Router<never, RequestContext>;
  runtime: FreshRuntimeReader;
  /** Receives every error of a handler that is answered as a 500; none when absent. */
  report?: ErrorReporter | undefined;
}

/** One value, one scheme, spaces between: any other text (two values, a tab) is no credential. */
const BEARER = /^bearer +(\S+)$/i;

/** The end of a credential that is looked for in an error: of an API key, a part of its secret. */
const TAIL = 16;

/**
 * Asks a kind about a credential. An error that holds the credential, whole or its end, anywhere in
 * it is replaced by one that names the kind, with the message only when it is clean without the
 * credential: the scrubber of the reports knows the platform's own prefixes, and a kind may have
 * another.
 */
async function askKind<T>(
  kind: ApiCredentialKind,
  text: string,
  ask: (kind: ApiCredentialKind) => T | Promise<T>,
): Promise<T> {
  try {
    return await ask(kind);
  } catch (error) {
    const shown = inspect(error, { depth: 4, maxStringLength: null });
    const tail = text.slice(-TAIL);
    if (!shown.includes(tail)) throw error;
    const said = String(error instanceof Error ? error.message : error).replaceAll(
      text,
      '[secret]',
    );
    const what = said.includes(tail) ? 'its error held the credential' : said;
    throw new Error(`credential kind "${kind.prefix}": ${what}`);
  }
}

/** The credential of a request and its kind, when it names the tenant; else null. Reads nothing. */
async function credentialOf(
  request: Request,
  tenantId: string,
): Promise<{ kind: ApiCredentialKind; text: string } | null> {
  const text = BEARER.exec(request.headers.get('authorization') ?? '')?.[1];
  if (text === undefined) return null;
  const kind = apiCredentialKinds().find((k) => text.startsWith(k.prefix));
  if (kind === undefined) return null;
  const named = await askKind(kind, text, (k) => k.tenantOf(text));
  return named === tenantId ? { kind, text } : null;
}

/** The one answer to every refused credential: it never says which check refused it. */
function unauthenticated(c: Context<AppEnv>): Response {
  const response = fail(c, 'UNAUTHENTICATED');
  response.headers.set('WWW-Authenticate', 'Bearer');
  return response;
}

const served = (state: TenantState | null): state is TenantState =>
  state?.status === 'active' && state.features.includes(API_KEYS_FEATURE);

/** The meta of the public procedure a request calls; the path counts exactly as it was sent. */
function procedureOf(request: Request): ProcedureMeta | undefined {
  const { pathname } = new URL(request.url);
  if (request.method !== 'POST' || !pathname.startsWith(`${PREFIX}/`)) return undefined;
  return METAS.get(pathname.slice(PREFIX.length + 1));
}

/** The `commandId` in the JSON body of a request, of which the handler still reads its own copy. */
async function sentCommandId(request: Request): Promise<unknown> {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  return (body as { commandId?: unknown } | null)?.commandId;
}

/** The request's headers for a handler, without the cookie and any that holds the credential. */
function handlerHeaders(request: Request, credential: string): Headers {
  const headers = new Headers(request.headers);
  headers.delete('authorization');
  headers.delete('cookie');
  for (const [name, value] of request.headers) {
    if (value.includes(credential)) headers.delete(name);
  }
  headers.set('host', new URL(request.url).host);
  return headers;
}

export function publicApiStage(deps: PublicApiDeps): MiddlewareHandler<AppEnv> {
  const handler = new OpenAPIHandler<RequestContext>(publicContract(deps.router), {
    interceptors: [procedureErrors(deps)],
  });

  const answer = async (c: Context<AppEnv>): Promise<Response> => {
    const request = c.req.raw;
    const { tenant, workspace } = c.get('host');
    if (!tenant || workspace) return fail(c, 'NOT_FOUND');

    const credential = await credentialOf(request, tenant.id);
    if (!credential) return unauthenticated(c);

    const door = c.get('frontDoor');
    if (door?.busy) return tenantBusyResponse(door.busy.retryAfterSeconds, c.get('requestId'));

    // At most 30 s old, and in memory already: the front door read it.
    const known = await deps.runtime.get(tenant.id);
    if (!served(known)) return fail(c, 'NOT_FOUND');
    setTenantWorkLimit(tenant.id, tenantWorkSettingsOf(known.limits));

    // A read that fails throws, so a good key is never called bad: `TENANT_MOVING` while the
    // workspace moves, `SERVICE_UNAVAILABLE` for a lost connection, 429 for the database cap, else 500.
    const { kind, text } = credential;
    const principal = await askKind(kind, text, (k) => k.verify(text, tenant.id));
    if (!principal) return unauthenticated(c);

    // Read now, so a lock, a feature switched off or a closed tenant acts on the next request.
    const runtime = await deps.runtime.fresh(tenant.id);
    if (!runtime) return fail(c, 'NOT_FOUND');
    const { limits } = runtime;
    // Nothing a kind says of its principal is passed: no kind is exempt. A failed read throws.
    const outside = await networkRefuses({ tenantId: tenant.id, request });
    if (!outside && !served(runtime)) return fail(c, 'NOT_FOUND');
    setTenantWorkLimit(tenant.id, tenantWorkSettingsOf(limits));
    const usage = usageOf(request);
    if (door?.over) {
      if (usage) void over({ usage, tenantId: tenant.id }, 'db.concurrent');
      else void over({ tenantId: tenant.id }, 'db.concurrent');
    }
    const spent = await chargeRate(c, { tenantId: tenant.id, limits });
    if (spent) return rateLimitedResponse(c, spent, c.get('requestId'));
    if (outside) {
      return noted(request, principal, tenant, async () => fail(c, 'NETWORK_NOT_ALLOWED'));
    }

    // The tenant was charged above, and is so once per request.
    const limited = await chargeRate(c, { tenantId: tenant.id, limits, subject: principal.rate });
    if (limited) return rateLimitedResponse(c, limited, c.get('requestId'));
    return noted(request, principal, tenant, () => serve(c, tenant, principal, runtime, text));
  };

  /** Answers with `run`; with an API key the request counts in the hour of its key first. */
  const noted = async (
    request: Request,
    principal: ApiPrincipal,
    tenant: TenantInfo,
    run: () => Promise<Response>,
  ): Promise<Response> => {
    if (principal.kind !== 'api_key') return run();
    let status = 500;
    try {
      const response = await run();
      status = response.status;
      return response;
    } catch (error) {
      // The database cap is answered with 429, everything else with a 500 or 503.
      if (busySeconds(error) !== null) status = 429;
      throw error;
    } finally {
      const address = clientIp(request);
      await noteKeyUse({ tenantId: tenant.id, keyId: principal.id, status, address });
    }
  };

  /** Steps 7 to 9: an accepted credential within its rate, with the state read for this request. */
  const serve = async (
    c: Context<AppEnv>,
    tenant: TenantInfo,
    principal: ApiPrincipal,
    runtime: TenantState,
    credential: string,
  ): Promise<Response> => {
    const request = c.req.raw;
    const { limits, features } = runtime;
    const usage = usageOf(request);
    const quota = { tenantId: tenant.id, limits, usage };

    const meta = procedureOf(request);
    if (!meta) return fail(c, 'NOT_FOUND');
    const refused = stageRefusal(meta, runtime.billing.stage);
    if (refused) return fail(c, refused);
    if (!features.includes(meta.feature)) return fail(c, 'NOT_FOUND');
    const spent = await quotaRefusal(quota, API_CALLS_MONTH.key);
    if (spent) return fail(c, 'QUOTA_EXCEEDED', spent);
    usage?.add(principal.meter, 1);

    const context = await withKeyAccess(
      {
        ...baseContext({
          requestId: c.get('requestId'),
          scope: meta.scope,
          host: c.get('host').hostname,
          tenant,
          headers: handlerHeaders(request, credential),
          auth: undefined,
          usage,
          rateStore: rateStoreOf(request),
        }),
        apiKey: principal,
        runtime,
        features,
        limits,
        db: getTenantDb(tenant.id),
      },
      principal,
    );
    if (context === 'role_gone') return fail(c, 'FORBIDDEN');

    if (meta.quota !== undefined) {
      const repeats = async () => {
        if (new URL(request.url).pathname !== `${PREFIX}/records/create`) return false;
        const sent = await sentCommandId(request);
        if (typeof sent !== 'string' || !(await commandRan(tenant.id, sent))) return false;
        // The handler holds the input it parsed to this id.
        context.repeats = sent;
        return true;
      };
      const exceeded = await quotaRefusal(
        { ...quota, count: liveRecordsOf(tenant.id), repeats },
        meta.quota,
      );
      if (exceeded) return fail(c, 'QUOTA_EXCEEDED', exceeded);
    }

    const { matched, response } = await handler.handle(request, { prefix: PREFIX, context });
    if (!matched) return fail(c, 'NOT_FOUND');
    await retryAfterOf(response);
    return withRetryAfter(context, response);
  };

  return async (c) => {
    let response: Response;
    try {
      response = await answer(c);
    } catch (error) {
      // The cap on database work or the tenant's database itself (a move or restore) refused a
      // check: answered here, as in `authorizeProcedure`, so the answer has the `RateLimit-*`
      // headers of the charges already made. A lost connection is the app's `onError`'s (503).
      const requestId = c.get('requestId');
      const busy = busySeconds(error);
      if (busy !== null) {
        response = tenantBusyResponse(busy, requestId);
      } else if (hostingRefusal(error)) {
        response = hostingRefusalResponse(requestId);
      } else {
        throw error;
      }
    } finally {
      overOfTenantWork(c.req.raw, c.get('host').tenant?.id);
    }
    setRateHeaders(c.req.raw, response.headers);
    return response;
  };
}

/** Whether a body is an error in the `{ json, meta }` envelope of `/api/rpc`. */
const enveloped = (body: unknown): body is { json: unknown } =>
  typeof body === 'object' && body !== null && 'json' in body && 'meta' in body;

/**
 * Every answer under `/api/v1`, the refusals of the shared stages (`middleware/errors.ts`) and of
 * `onError` included: an error is plain JSON without the oRPC envelope, and nothing is cached
 * unless the answer says how. Mounted around those stages.
 */
export function plainAnswerStage(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next();
    if (!c.res.headers.has('cache-control')) {
      c.res.headers.set('cache-control', 'private, no-store');
    }
    if (c.res.status < 400) return;
    if (!c.res.headers.get('content-type')?.startsWith('application/json')) return;
    const body: unknown = await c.res
      .clone()
      .json()
      .catch(() => null);
    if (!enveloped(body)) return;
    const { status, headers } = c.res;
    c.res = new Response(JSON.stringify(body.json), { status, headers });
  };
}
