// The client of the staff API (`/api/rpc`) with TanStack Query, and the calls of the staff sign-in
// (`/api/auth`): the email code, then the authenticator code; a first sign-in enrols an
// authenticator. An answer of `UNAUTHENTICATED` becomes an app event that the shell listens to. A call
// whose work a staff task still does (track T12H) is repeated here until it is answered: a page just
// stays loading.
import type { AdminContract, HealthStateValue } from '@erp/api-contract-admin';
import { askSignOut, signOutOf, stillSignedIn, untilSignedOut } from '@erp/ui/sign-out';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { QueryClient, queryOptions } from '@tanstack/react-query';
import { followStaff, forgetStaff, knownStaffId } from './staff-session';

const events = new EventTarget();

/** Tells every listener that the staff session is gone. */
export function emitUnauthenticated(): void {
  events.dispatchEvent(new Event('unauthenticated'));
}

/** Listens to the end of the staff session; returns the function that stops listening. */
export function onUnauthenticated(listener: () => void): () => void {
  events.addEventListener('unauthenticated', listener);
  return () => events.removeEventListener('unauthenticated', listener);
}

/** The error code of an API answer, when it is one of ours. */
export function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** The `issues` of a `VALIDATION` answer: which field, and why. */
export function issuesOf(error: unknown): { path: string; code: string }[] {
  const data = (error as { data?: { issues?: unknown } } | null)?.data;
  return Array.isArray(data?.issues) ? (data.issues as { path: string; code: string }[]) : [];
}

/** What a call can say of itself, as its second argument: `{ context: { requestId } }`. */
export interface CallContext {
  /**
   * The id of the request (`x-request-id`); without one the server makes it. A write that books once
   * for each id is sent again with the id of the press before it.
   */
  requestId?: string;
  /** The staff task a repeated call waits for. Only the link sets it. */
  staffTask?: string;
}

/** How long a call goes on waiting for the answer of its staff task, and the pause between two calls. */
const TASK_WAIT_MS = 120_000;
const TASK_PAUSE_MS = 1_000;

/** The staff task whose answer an error says to wait for (`CONFLICT` `task_pending`). */
function pendingTask(error: unknown): string | undefined {
  if (errorCode(error) !== 'CONFLICT') return undefined;
  const { data } = error as { data?: { reason?: unknown; fields?: unknown } };
  const id = data?.reason === 'task_pending' && Array.isArray(data.fields) ? data.fields[0] : null;
  return typeof id === 'string' ? id : undefined;
}

/**
 * Asks until the staff API has the answer. Work in a tenant's data is a staff task; while it is not
 * done the API answers `task_pending`, and the same call with the id of the task goes on waiting for
 * it without doing anything twice; it keeps the request id the page gave. No repeat begins later than
 * `TASK_WAIT_MS` after the first call: then the page gets that `CONFLICT`. The error of a repeat holds
 * the id of its task as `staffTask`: the work had been asked for, whatever refused the repeat.
 */
async function untilAnswered<T>(
  given: CallContext,
  ask: (context: CallContext) => Promise<T>,
): Promise<T> {
  const until = performance.now() + TASK_WAIT_MS;
  let context = given;
  for (;;) {
    try {
      return await ask(context);
    } catch (error) {
      const staffTask = pendingTask(error);
      if (context.staffTask !== undefined && error instanceof Error) {
        Object.assign(error, { staffTask: context.staffTask });
      }
      if (staffTask === undefined || performance.now() + TASK_PAUSE_MS > until) throw error;
      context = { ...given, staffTask };
      await new Promise((done) => setTimeout(done, TASK_PAUSE_MS));
    }
  }
}

const link = new RPCLink<CallContext>({
  url: () => `${window.location.origin}/api/rpc`,
  headers: ({ context }) => ({
    ...(context.requestId === undefined ? {} : { 'x-request-id': context.requestId }),
    ...(context.staffTask === undefined ? {} : { 'x-staff-task': context.staffTask }),
  }),
  interceptors: [
    async ({ next, ...call }) => {
      // The person wanted to go: nothing is read for them under the cover.
      if (stillSignedIn()) throw new Error('signing out');
      try {
        return await untilAnswered(call.context, (context) => next({ ...call, context }));
      } catch (error) {
        if (errorCode(error) === 'UNAUTHENTICATED') emitUnauthenticated();
        throw error;
      }
    },
  ],
});

export const api: ContractRouterClient<AdminContract, CallContext> = createORPCClient(link);

// No staff save is kept to be sent by itself later, by then perhaps as somebody else: by default
// TanStack Query holds a mutation back without a connection. It fails at once and is said.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
    // A save without a connection fails at once and the page says so. Held back, it would be sent
    // when the connection returns, by then perhaps under the session of another staff member.
    mutations: { retry: false, networkMode: 'always' },
  },
});

followStaff(queryClient);

/**
 * Everything fetched for a staff member is dropped when the session ends; the platform default
 * design (`['design', 'platform']`, read without a session) stays, so the sign-in page keeps its
 * look.
 */
export function forgetSession(): void {
  forgetStaff(queryClient);
}

export const PAGE_SIZE = 20;

export const meQuery = () =>
  queryOptions({ queryKey: ['me'], queryFn: () => api.staff.me(), staleTime: 30_000 });
/** What the tenants list asks for; the same values are the search parameters of `/tenants`. */
export type TenantsFilter = {
  search?: string;
  status?: 'active' | 'closed';
  planKey?: string;
  region?: string;
  databaseId?: string;
  health?: HealthStateValue;
  sort?: 'created_desc' | 'name_asc';
  /** The `nextCursor` of the page before; absent for the first page. */
  cursor?: string;
};
export const tenantsQuery = (filter: TenantsFilter) =>
  queryOptions({
    queryKey: ['tenants', 'list', filter],
    queryFn: () => {
      const input: Parameters<typeof api.tenants.list>[0] = { limit: PAGE_SIZE };
      if (filter.search) input.search = filter.search;
      if (filter.status) input.status = filter.status;
      if (filter.planKey) input.planKey = filter.planKey;
      if (filter.region) input.region = filter.region;
      if (filter.databaseId) input.databaseId = filter.databaseId;
      if (filter.health) input.health = filter.health;
      if (filter.sort) input.sort = filter.sort;
      if (filter.cursor) input.cursor = filter.cursor;
      return api.tenants.list(input);
    },
  });
export const tenantQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['tenants', 'get', tenantId],
    queryFn: () => api.tenants.get({ tenantId }),
  });
export const staffRolesQuery = () =>
  queryOptions({ queryKey: ['staff', 'roles'], queryFn: () => api.staffRoles.list() });
export const staffUsersQuery = () =>
  queryOptions({ queryKey: ['staff', 'users'], queryFn: () => api.staffUsers.list() });
export const plansQuery = () =>
  queryOptions({ queryKey: ['tenants', 'plans'], queryFn: () => api.tenants.plans() });

// ---------- sign-in (the routes of the staff instance) ----------

export async function post(
  path: string,
  body: unknown,
  signal?: AbortSignal,
  headers?: Record<string, string>,
): Promise<Response> {
  return fetch(path, {
    ...(signal ? { signal } : {}),
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

/** Asks for a sign-in code to be emailed; false when the server refused. */
export async function sendCode(email: string): Promise<boolean> {
  return (await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' })).ok;
}

/**
 * Signs in with the emailed code. `authenticator`: the account has an authenticator, whose code
 * comes next. `enrol`: it has none yet and must set one up. `closed`: it has none and the time to set
 * one up is over. `refused`: the code was not accepted.
 */
export async function verifyEmailCode(
  email: string,
  otp: string,
): Promise<'authenticator' | 'enrol' | 'closed' | 'refused'> {
  const res = await post('/api/auth/sign-in/email-otp', { email, otp });
  const body = (await res.json().catch(() => null)) as {
    twoFactorRedirect?: boolean;
    code?: unknown;
  } | null;
  if (!res.ok) return body?.code === 'ENROLMENT_CLOSED' ? 'closed' : 'refused';
  return body?.twoFactorRedirect === true ? 'authenticator' : 'enrol';
}

/** Starts the enrolment of an authenticator; the `otpauth://` address of its secret, or null. */
export async function startEnrolment(): Promise<string | null> {
  const res = await post('/api/auth/two-factor/enable', { method: 'totp' });
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { totpURI?: string } | null;
  return body?.totpURI ?? null;
}

/** The authenticator code: finishes a sign-in, or an enrolment. False when it was refused. */
export async function verifyAuthenticatorCode(code: string): Promise<boolean> {
  return (await post('/api/auth/two-factor/verify-totp', { code })).ok;
}

// ---------- the passkeys of the signed-in staff member ----------

export interface Passkey {
  id: string;
  name?: string | null;
  createdAt: string;
  /** Kept in a password manager or a cloud account, so it is on more than this device. */
  backedUp: boolean;
}

/**
 * A call of a passkey route that works inside the session: the good answer, or why there is none.
 * `old`: the sign-in is older than the server takes for adding or removing a passkey. A 401 ends
 * the session, as an `UNAUTHENTICATED` of the API does.
 */
export async function passkeyCall(
  path: string,
  body?: unknown,
): Promise<{ res: Response } | 'old' | 'failed'> {
  const res = await (body === undefined
    ? fetch(path, { cache: 'no-store' })
    : post(path, body)
  ).catch(() => null);
  if (!res) return 'failed';
  if (res.ok) return { res };
  const refused = (await res.json().catch(() => null)) as { code?: unknown } | null;
  if (res.status === 403 && refused?.code === 'SIGNIN_REQUIRED') return 'old';
  if (res.status === 401) emitUnauthenticated();
  return 'failed';
}

export async function listPasskeys(): Promise<Passkey[]> {
  const out = await passkeyCall('/api/auth/passkey/list-user-passkeys');
  if (typeof out === 'string') throw new Error('the passkeys could not be read');
  const list = (await out.res.json()) as unknown;
  if (!Array.isArray(list)) throw new Error('the passkeys could not be read');
  return list as Passkey[];
}

export async function removePasskey(id: string): Promise<'ok' | 'old' | 'failed'> {
  const out = await passkeyCall('/api/auth/passkey/delete-passkey', { id });
  return typeof out === 'string' ? out : 'ok';
}

/**
 * Ends the session and forgets everything fetched while it lasted (`forgetSession`). Resolves only
 * once the server has said that the session ended: until then `SignOutGuard` (Root) stands in the
 * place of the page and says that the person is still signed in, and this asks again. Never resolves when
 * the browser holds another sign-in: that one stays, and the page is loaded anew.
 */
export async function signOut(): Promise<void> {
  const which = signOutOf(knownStaffId());
  const ask = () => askSignOut((signal) => post('/api/auth/sign-out', {}, signal, which()));
  const answer = await ask();
  // First the cover, so that no page of the person asks anew for what is dropped.
  const left = answer === 'done' ? undefined : untilSignedOut(ask, answer, forgetSession);
  forgetSession();
  await left;
}
