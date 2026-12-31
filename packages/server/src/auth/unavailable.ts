// `SERVICE_UNAVAILABLE` for the sign-in library (docs/design/part-31.md 2.10). The library answers a
// lost database connection itself: it wraps the driver's error in its own 500, turns a session it
// could not read into "no session" (401), answers sign-out with success although nothing was
// deleted, and sends the browser of a Google or Microsoft callback whose state it could not read
// to the sign-in page with an error; `isDbUnavailable` never sees the driver's error. So the connection its adapters use, and
// the reads of our own hooks (`noting`), note that error in the scope of the call, and the call
// throws it instead of the library's answer: the app's `onError` (or the oRPC handler) then maps it
// to 503 and reports it once. Both instances (client and staff) use this file.
//
// A refusal of the tenant's database (a move or restore, design part 30, 2.4) that a read of our own
// hooks meets is noted in the same way: the app then answers `TENANT_MOVING`.
//
// Never when the call may have changed something: once a write of the call succeeded, or a
// transaction started, the library's own answer stays. A sign-in code that was used up is not
// "try again in a minute", and a session that was deleted is a sign-out. The library's 500 for a
// refusal of the tenant's database after such a change becomes the app's own, so it is reported, and so
// does the one for a change of members whose audit row could not be written (`noteUnrecorded`). Our
// own routes that use up a one-time secret outside the library (the hand-off, the code of a signup)
// keep that rule with `afterSpent`.
import { AsyncLocalStorage } from 'node:async_hooks';
import { type AuthDb, isDbUnavailable, type SqlRunner } from '@erp/db';
import { hostingRefusal } from '../middleware/hosting.ts';

interface CallScope {
  /** The first connection failure of the call, or refusal of the tenant's database. */
  failure?: unknown;
  /** A write of the call succeeded, or a transaction of it started. */
  changed?: true;
  /** A change of members could not be made with its audit row (./changes.ts), and why. */
  unrecorded?: { error: unknown };
}

const scope = new AsyncLocalStorage<CallScope>();

const SIGN_OUT = '/sign-out';
/** The return from Google or Microsoft (`/callback/<provider>`): it answers with a redirect. */
const CALLBACK = '/callback/';

/**
 * Whether a statement of the adapters writes: a keyed function `platform_api.auth_…` named for a
 * write (schema `auth`), or anything that is no plain `select` (schema `staff`).
 */
export function writes(statement: string): boolean {
  return (
    !/^\s*select\b/i.test(statement) ||
    /\bauth_\w+?_(insert|update|delete|save|increment)(?![a-z])/.test(statement)
  );
}

/** Notes that a change of the call failed for its audit row: a 500 of the library becomes our own. */
export function noteUnrecorded(error: unknown): void {
  const call = scope.getStore();
  if (call) call.unrecorded ??= { error };
}

/**
 * Runs `work` and notes its connection failure, or the refusal of the tenant's database, in the
 * scope of the call: every statement of the adapters, and the reads a hook of ours makes on another
 * connection before the library changes anything (the library answers their failure with its own 500
 * too).
 */
export async function noting<T>(work: () => Promise<T>): Promise<T> {
  const call = scope.getStore();
  try {
    return await work();
  } catch (error) {
    if (call && (isDbUnavailable(error) || hostingRefusal(error))) call.failure ??= error;
    throw error;
  }
}

/**
 * `db` for the adapters of a sign-in instance: a connection failure outside a transaction is noted
 * in the scope of the call. `counters`: the connection of the rate limits and of the clean-up of
 * expired codes, whose writes change nothing a person asked for.
 */
export function notingAuthDb(db: AuthDb, use: 'adapter' | 'counters' = 'adapter'): AuthDb {
  return {
    async query<R extends Record<string, unknown>>(text: string, params?: readonly unknown[]) {
      const call = scope.getStore();
      const rows = await noting(() => db.query<R>(text, params));
      if (call && use === 'adapter' && writes(text)) call.changed = true;
      return rows;
    },
    async transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
      const call = scope.getStore();
      return noting(() =>
        db.transaction((tx) => {
          if (call) call.changed = true;
          return fn(tx);
        }),
      );
    },
  };
}

/**
 * The error of a refusal of the tenant's database that must not ask for the same call again: named by
 * its code only, not as the `cause`, where `hostingRefusal` would find it.
 */
function refusedTooLate(refusal: unknown, what: string, after: string): Error {
  const code = String((refusal as { code?: unknown }).code ?? 'TENANT_MOVING');
  return new Error(`${what}: the tenant's database refused the request (${code}) after ${after}`);
}

/**
 * Runs `work`, which follows a one-time secret of ours that this request has used up (a hand-off
 * token, the code of a signup): a connection failure of the database in it is thrown as an error
 * `isDbUnavailable` does not know, with the driver's error as its `cause`. The answer is then the
 * 500 of every other failure, reported once, never "try again in a minute": the same request
 * cannot succeed again. So is a refusal of the tenant's database (a move or restore, design part
 * 30, 2.4), whose own answer `TENANT_MOVING` asks for the same request again too (`refusedTooLate`).
 * Every other error passes as it is.
 */
export async function afterSpent<T>(what: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (hostingRefusal(error)) throw refusedTooLate(error, what, 'its one-time secret was used');
    if (!isDbUnavailable(error)) throw error;
    throw new Error(
      `${what}: the database connection was lost after its one-time secret was used`,
      {
        cause: error,
      },
    );
  }
}

/** Whether the library's answer to `path` hides a noted failure. */
function hides(answer: unknown, path: string | undefined): boolean {
  if (path === SIGN_OUT) return !(answer instanceof Response) || answer.ok || answer.status >= 500;
  // A callback that signed somebody in has written; one that has not redirects with an error.
  if (path === CALLBACK && answer instanceof Response && answer.status >= 300) return true;
  return answer instanceof Response && (answer.status >= 500 || answer.status === 401);
}

/** Runs one call of the library; throws the noted failure when its answer or its error hides one. */
async function surfacing<T>(path: string | undefined, run: () => Promise<T>): Promise<T> {
  // A call made inside another one belongs to it: the outer call decides, with all that happened.
  if (scope.getStore()) return run();
  const call: CallScope = {};
  const failed = () => call.failure !== undefined && !call.changed;
  try {
    const answer = await scope.run(call, run);
    const broke = answer instanceof Response && answer.status >= 500;
    if (broke && call.unrecorded) throw call.unrecorded.error;
    if (broke && call.changed && hostingRefusal(call.failure)) {
      throw refusedTooLate(call.failure, 'sign-in', 'the call had changed something');
    }
    if (!failed() || !hides(answer, path)) return answer;
  } catch (error) {
    throw failed() ? call.failure : error;
  }
  throw call.failure;
}

/** What this file reads of a library instance. */
interface Instance {
  handler(request: Request): Promise<Response>;
  api: object;
}

/** `instance` with its handler and every endpoint throwing a noted failure. */
export function surfacingUnavailable<I extends Instance>(instance: I): I {
  const api = Object.fromEntries(
    Object.entries(instance.api).map(([name, endpoint]) => [
      name,
      typeof endpoint !== 'function'
        ? endpoint
        : new Proxy(endpoint, {
            apply: (target, self, args) =>
              surfacing(
                (target as { path?: string }).path,
                async () => (await Reflect.apply(target, self, args)) as unknown,
              ),
          }),
    ]),
  );
  return {
    ...instance,
    api,
    handler: (request: Request) => {
      const { pathname } = new URL(request.url);
      const path = pathname.endsWith(SIGN_OUT)
        ? SIGN_OUT
        : pathname.includes(CALLBACK)
          ? CALLBACK
          : undefined;
      return surfacing(path, () => instance.handler(request));
    },
  };
}
