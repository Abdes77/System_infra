// `/api/scim/v2/*`: the SCIM 2.0 server the tenant's directory (Entra ID, Okta) writes its people to
// (docs/design/part-12.md 2.21; RFC 7644; step T12ES12a), on a workspace's own host while the tenant
// holds `signin.scim`. The design's `/scim/v2` lives under `/api`, where every stage of the app is.
//
// Every path, discovery included, passes `gate` first, in this order:
// 1. an address with too many `401` answers on this host is refused (`429`), before any
//    database read of this route (the app's host stage has found the tenant);
// 2. no tenant of this host, or one without the feature: `404`, as for a path that does not exist;
// 3. a bearer token of this tenant that is not revoked, else `401`; its use is noted;
// 4. the tenant's budget of requests a minute (`429`). Only requests with a valid token reach it, so a
//    flood of bad tokens never spends it.
//
// The tenant's network allow-list (tenancy.md §6.2) is not asked: it says from where members use the
// workspace. The directory's calls come from its vendor's cloud, carry no session and make none.
//
// The answers and the error shape are ../scim/errors.ts; the resources are ../scim/users.ts and
// ../scim/groups.ts. A body over 1 MB is refused by the app's body limit (../app.ts).
import { getTenantDb } from '@erp/db';
import type { Context } from 'hono';
import { signinDeps, tenantFeaturesOf } from '../auth/index.ts';
import { busySeconds } from '../middleware/busy.ts';
import type { AppEnv } from '../middleware/context.ts';
import { fail } from '../middleware/errors.ts';
import { createMemoryRateLimiter, failedAuthLimiter } from '../middleware/route-limiter.ts';
import { resourceTypes, schemas, serviceProviderConfig } from '../scim/discovery.ts';
import {
  errorAnswer,
  invalidSyntax,
  notFound,
  SCIM_CONTENT_TYPE,
  SCIM_PATH,
  ScimError,
  scimAnswer,
  tooManyScimRequests,
  unauthorized,
} from '../scim/errors.ts';
import {
  createGroup,
  type DirectoryGroup,
  deleteGroup,
  getGroup,
  groupLocationOf,
  groupResource,
  leavesMembersOut,
  listGroups,
  patchGroup,
  replaceGroup,
} from '../scim/groups.ts';
import { listResponse, pageOf } from '../scim/list.ts';
import { provisioningHooks } from '../scim/provision.ts';
import { findScimToken, touchScimToken } from '../scim/tokens.ts';
import {
  createUser,
  type DirectoryUser,
  deleteUser,
  etagOf,
  getUser,
  listUsers,
  locationOf,
  patchUser,
  replaceUser,
  type ScimContext,
  type UserHooks,
  userResource,
} from '../scim/users.ts';
import { FEATURE_SCIM } from '../sso/features.ts';
import { ownTenant, tenantOrigin } from './sso.ts';
import type { RouteModule } from './types.ts';

/** Requests with a valid token one tenant may make in a minute, per process. */
export const SCIM_REQUESTS_PER_MINUTE = 600;
/** `401` answers one address gets in a minute on one host, per process, before it gets `429`. */
export const SCIM_FAILURES_PER_MINUTE = 60;

/** The token of the `Authorization` header (RFC 6750 section 2.1), or null. */
const bearerOf = (header: string | undefined): string | null =>
  /^Bearer +([\w.~+/-]+=*) *$/i.exec(header ?? '')?.[1] ?? null;

/** The JSON of the body; throws `invalidSyntax`. */
async function bodyOf(c: Context<AppEnv>): Promise<unknown> {
  const type = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== SCIM_CONTENT_TYPE && type !== 'application/json') {
    throw invalidSyntax(`The content type must be ${SCIM_CONTENT_TYPE} or application/json`);
  }
  const text = await c.req.text();
  try {
    return JSON.parse(text);
  } catch {
    throw invalidSyntax('The body is not JSON');
  }
}

/** What a request that passed the gate works with. */
interface Request extends ScimContext {
  /** The address of the SCIM server on this host. */
  base: string;
}

type Handler = (c: Context<AppEnv>, request: Request) => Promise<Response> | Response;

export interface ScimRouteOptions {
  /** The clock of the tenants' budget and of the count of refused tokens. */
  now?: () => number;
  /** What a change of a user does to the person; `provisioningHooks()` unless a test gives others. */
  hooks?: UserHooks;
}

/** The route module; `scimRoute` is the one of the app. */
export function scimRouteWith({
  now,
  hooks = provisioningHooks(),
}: ScimRouteOptions = {}): RouteModule {
  return {
    name: 'scim',
    stage: 'host',
    mount(app, deps) {
      const auth = deps?.auth;
      const budget = createMemoryRateLimiter({
        max: SCIM_REQUESTS_PER_MINUTE,
        ...(now ? { now } : {}),
      });

      /** Steps 2 to 4 of the gate; null: the path does not exist here. */
      async function gate(c: Context<AppEnv>): Promise<Request | null> {
        const tenant = await ownTenant(c.get('host'));
        if (!tenant) return null;
        const features = await tenantFeaturesOf(tenant.id, signinDeps(auth));
        if (!features.includes(FEATURE_SCIM)) return null;
        const bearer = bearerOf(c.req.header('authorization'));
        const token = bearer === null ? null : await findScimToken(tenant.id, bearer);
        if (!token) throw unauthorized();
        const db = getTenantDb(tenant.id);
        await touchScimToken(db, token.id, new Date());
        const { allowed, retryAfterSeconds } = budget.hit(tenant.id);
        if (!allowed) throw tooManyScimRequests(retryAfterSeconds);
        const base = `${tenantOrigin(c, tenant)}${SCIM_PATH}`;
        return { db, tokenId: token.id, auth, hooks, base };
      }

      /** Every handler runs behind the gate and answers a refusal in SCIM's shape. */
      const guarded =
        (handler: Handler) =>
        async (c: Context<AppEnv>): Promise<Response> => {
          try {
            const request = await gate(c);
            return request ? await handler(c, request) : fail(c, 'NOT_FOUND');
          } catch (error) {
            if (error instanceof ScimError) return errorAnswer(error);
            // The cap on database work (docs/contracts/tenancy.md §4.1). Anything else is the app's: a
            // lost database connection is its 503 `SERVICE_UNAVAILABLE`, a tenant on the move its 503
            // `TENANT_MOVING`, both with `Retry-After`, by which a directory tries again.
            const busy = busySeconds(error);
            if (busy !== null) return errorAnswer(tooManyScimRequests(busy));
            throw error;
          }
        };

      const answerUser = (user: DirectoryUser, base: string, status = 200): Response =>
        scimAnswer(userResource(user, base), status, {
          etag: etagOf(user),
          ...(status === 201 ? { location: locationOf(base, user.id) } : {}),
        });
      const answerGroup = (group: DirectoryGroup, base: string, status = 200): Response =>
        scimAnswer(groupResource(group, base), status, {
          etag: etagOf(group),
          ...(status === 201 ? { location: groupLocationOf(base, group.id) } : {}),
        });
      const bareOf = (c: Context<AppEnv>): boolean =>
        leavesMembersOut(c.req.query('excludedAttributes'));
      const noContent = (): Response =>
        new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
      const idOf = (c: Context<AppEnv>): string => c.req.param('id') ?? '';
      const ifMatchOf = (c: Context<AppEnv>): string | undefined => c.req.header('if-match');
      /** One of a discovery list, by its id. */
      const oneOf = (list: readonly { id: string }[], id: string): Response => {
        const found = list.find((item) => item.id.toLowerCase() === id.toLowerCase());
        if (!found) throw notFound();
        return scimAnswer(found);
      };

      app.use(
        `${SCIM_PATH}/*`,
        failedAuthLimiter({
          max: SCIM_FAILURES_PER_MINUTE,
          windowSeconds: 60,
          keyByHost: true,
          ...(now ? { now } : {}),
          refuse: (_c, seconds) => errorAnswer(tooManyScimRequests(seconds)),
        }),
      );

      app.get(
        `${SCIM_PATH}/ServiceProviderConfig`,
        guarded((_c, { base }) => scimAnswer(serviceProviderConfig(base))),
      );
      for (const [path, listOf] of [
        ['ResourceTypes', resourceTypes],
        ['Schemas', schemas],
      ] as const) {
        app.get(
          `${SCIM_PATH}/${path}`,
          guarded((_c, { base }) => {
            const list = listOf(base);
            return scimAnswer(listResponse(list, list.length));
          }),
        );
        app.get(
          `${SCIM_PATH}/${path}/:id`,
          guarded((c, { base }) => oneOf(listOf(base), idOf(c))),
        );
      }

      app.get(
        `${SCIM_PATH}/Users`,
        guarded(async (c, { db, base }) => {
          const { filter, startIndex, count } = c.req.query();
          const page = pageOf({ startIndex, count });
          const { total, users } = await listUsers(db, filter, page);
          const resources = users.map((user) => userResource(user, base));
          return scimAnswer(listResponse(resources, total, page.startIndex));
        }),
      );
      app.post(
        `${SCIM_PATH}/Users`,
        guarded(async (c, request) =>
          answerUser(await createUser(request, await bodyOf(c)), request.base, 201),
        ),
      );
      app.get(
        `${SCIM_PATH}/Users/:id`,
        guarded(async (c, { db, base }) => answerUser(await getUser(db, idOf(c)), base)),
      );
      app.put(
        `${SCIM_PATH}/Users/:id`,
        guarded(async (c, request) => {
          const user = await replaceUser(request, idOf(c), await bodyOf(c), ifMatchOf(c));
          return answerUser(user, request.base);
        }),
      );
      app.patch(
        `${SCIM_PATH}/Users/:id`,
        guarded(async (c, request) => {
          const user = await patchUser(request, idOf(c), await bodyOf(c), ifMatchOf(c));
          return answerUser(user, request.base);
        }),
      );
      app.delete(
        `${SCIM_PATH}/Users/:id`,
        guarded(async (c, request) => {
          await deleteUser(request, idOf(c), ifMatchOf(c));
          return noContent();
        }),
      );

      app.get(
        `${SCIM_PATH}/Groups`,
        guarded(async (c, { db, base }) => {
          const { filter, startIndex, count } = c.req.query();
          const page = pageOf({ startIndex, count });
          const { total, groups } = await listGroups(db, filter, page, bareOf(c));
          const resources = groups.map((group) => groupResource(group, base));
          return scimAnswer(listResponse(resources, total, page.startIndex));
        }),
      );
      app.post(
        `${SCIM_PATH}/Groups`,
        guarded(async (c, request) =>
          answerGroup(await createGroup(request, await bodyOf(c), bareOf(c)), request.base, 201),
        ),
      );
      app.get(
        `${SCIM_PATH}/Groups/:id`,
        guarded(async (c, { db, base }) =>
          answerGroup(await getGroup(db, idOf(c), bareOf(c)), base),
        ),
      );
      for (const [method, write] of [
        ['PUT', replaceGroup],
        ['PATCH', patchGroup],
      ] as const) {
        app.on(
          method,
          `${SCIM_PATH}/Groups/:id`,
          guarded(async (c, request) => {
            const group = await write(request, idOf(c), await bodyOf(c), ifMatchOf(c), bareOf(c));
            return answerGroup(group, request.base);
          }),
        );
      }
      app.delete(
        `${SCIM_PATH}/Groups/:id`,
        guarded(async (c, request) => {
          await deleteGroup(request, idOf(c), ifMatchOf(c));
          return noContent();
        }),
      );

      // Every other path and method: also behind the gate.
      app.all(
        `${SCIM_PATH}/*`,
        guarded(() => {
          throw notFound();
        }),
      );
    },
  };
}

export const scimRoute: RouteModule = scimRouteWith();
