// Helpers of the assistant's tests: a real `TenantContext` of a signed-in member, taken from a
// request, the answer of the request path in the form of `runAction`, and handlers that only tell
// that they were reached.
import { contract, procedurePaths } from '@erp/api-contract';
import type { RoleCache } from '@erp/permissions/server';
import { ORPCError, type Router } from '@orpc/server';
import type { ActionResult } from '../../src/assistant/index.ts';
import {
  type RequestContext,
  type TenantContext,
  tenantContext,
} from '../../src/middleware/context.ts';
import { impl, procedures } from '../../src/procedures/index.ts';
import { type TestApp, type TestSession, testApp } from '../../src/testing.ts';

export type AnyRouter = Router<never, RequestContext>;

/**
 * The context the request path builds for `session` on `host`, with `headers` on the request;
 * `roles`: the cache of role assignments, for a test that changes them.
 */
export async function contextOf(
  session: Pick<TestSession, 'cookie'>,
  host: string,
  headers: Record<string, string> = {},
  roles?: RoleCache,
): Promise<TenantContext> {
  let seen: TenantContext | undefined;
  const get = impl.me.get.handler(({ context }) => {
    seen = tenantContext(context);
    throw new ORPCError('NOT_FOUND');
  });
  const router = { ...procedures, me: { ...procedures.me, get } } as unknown as AnyRouter;
  const res = await testApp({ router, ...(roles && { roles }) }).fetch(
    new Request(`https://${host}/api/rpc/me/get`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        cookie: session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: '{}',
    }),
  );
  if (!seen) throw new Error(`contextOf: the request answered ${res.status}`);
  return seen;
}

/** What every handler of `stubRouter` answers. */
export const REACHED = 'CONFLICT';

/**
 * A handler for every procedure of the contract that calls `act` and answers `REACHED`: the input
 * was checked by then, and nothing is read or written.
 */
export function stubRouter(
  act: (path: string, context: RequestContext) => void = () => {},
): AnyRouter {
  type Node = { [key: string]: Node } & {
    handler(run: (o: { context: RequestContext }) => never): unknown;
  };
  const router: Record<string, unknown> = {};
  for (const path of procedurePaths(contract)) {
    const groups = path.split('.');
    const name = groups.pop() as string;
    let of = impl as unknown as Node;
    let into = router;
    for (const group of groups) {
      of = of[group] as Node;
      into[group] ??= {};
      into = into[group] as Record<string, unknown>;
    }
    into[name] = (of[name] as Node).handler(({ context }) => {
      act(path, context);
      throw new ORPCError(REACHED);
    });
  }
  return router as unknown as AnyRouter;
}

/** The same call over HTTP, as `runAction` would say it (without the grounds). */
export async function overHttp(
  app: TestApp,
  session: Pick<TestSession, 'cookie'>,
  host: string,
  path: string,
  input?: unknown,
): Promise<{ ok: true; output: unknown } | { ok: false; code: string; issues?: unknown }> {
  const { status, data } = await app.as(session, host).call(path, input);
  if (status === 200) return { ok: true, output: data };
  const error = data as { code: string; data?: { issues?: unknown } };
  const issues = error.code === 'VALIDATION' ? error.data?.issues : error.data;
  return { ok: false, code: error.code, ...(issues == null ? {} : { issues }) };
}

/** A result as it would travel over HTTP, without the grounds. */
export function asSent(result: ActionResult): unknown {
  const { grounds: _, ...rest } = result as ActionResult & { grounds?: unknown };
  return JSON.parse(JSON.stringify(rest));
}
