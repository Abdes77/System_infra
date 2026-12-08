// The client of the tenant API (`/api/rpc`) with TanStack Query. Every request carries the build
// id; an answer of `REFRESH_REQUIRED` or `UNAUTHENTICATED` becomes an app event that the shell
// listens to (the refresh prompt, the way back to the sign-in page). Signing out and any
// `UNAUTHENTICATED` answer wipe every device copy of the address (docs/design/part-13.md 2.9).
import type { TenantContract } from '@erp/api-contract';
import { wipeAllDeviceCopies } from '@erp/runtime';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { QueryClient, queryOptions } from '@tanstack/react-query';

export type AppEventName = 'refresh-required' | 'unauthenticated' | 'signed-out';

const events = new EventTarget();

/** Tells every listener that `name` happened. */
export function emitAppEvent(name: AppEventName): void {
  events.dispatchEvent(new Event(name));
}

/** Listens to an app event; returns the function that stops listening. */
export function onAppEvent(name: AppEventName, listener: () => void): () => void {
  events.addEventListener(name, listener);
  return () => events.removeEventListener(name, listener);
}

/** The error code of an API answer, when it is one of ours. */
export function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

const interceptors = [
  async ({ next }: { next: () => Promise<unknown> }) => {
    try {
      return await next();
    } catch (error) {
      const code = errorCode(error);
      if (code === 'REFRESH_REQUIRED') emitAppEvent('refresh-required');
      if (code === 'UNAUTHENTICATED') emitAppEvent('unauthenticated');
      throw error;
    }
  },
];

const link = new RPCLink({
  url: () => `${window.location.origin}/api/rpc`,
  headers: () => ({ 'x-build-id': __BUILD_ID__ }),
  interceptors,
});

/** The same API with `x-config-preview: 1`: the server answers from the user's draft (§8). */
const previewLink = new RPCLink({
  url: () => `${window.location.origin}/api/rpc`,
  headers: () => ({ 'x-build-id': __BUILD_ID__, 'x-config-preview': '1' }),
  interceptors,
});

export const api: ContractRouterClient<TenantContract> = createORPCClient(link);
export const previewApi: ContractRouterClient<TenantContract> = createORPCClient(previewLink);

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

// A chunk that fails to load means the build changed under the open page.
window.addEventListener('vite:preloadError', () => emitAppEvent('refresh-required'));

/** The longest a sign-out waits for the device copy to be wiped (IndexedDB may hang). */
const WIPE_LIMIT_MS = 2000;

/** `wipe`, never rejecting and never waited for longer than `WIPE_LIMIT_MS`. */
async function bounded(wipe: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, WIPE_LIMIT_MS);
  });
  await Promise.race([wipe.catch(() => undefined), limit]).finally(() => clearTimeout(timer));
}

// A refused session: the copy was sealed under it and is of no use to anyone now.
onAppEvent('unauthenticated', () => {
  void bounded(wipeAllDeviceCopies());
});

export const meQuery = () =>
  queryOptions({ queryKey: ['me'], queryFn: () => api.me.get(), staleTime: 30_000 });
export const configQuery = () =>
  queryOptions({ queryKey: ['config'], queryFn: () => api.config.resolved(), staleTime: 30_000 });
export const myTenantsQuery = () =>
  queryOptions({ queryKey: ['tenants'], queryFn: () => api.tenants.mine(), staleTime: 30_000 });

export type Branding = {
  name: string;
  logoUrl: string | null;
  colors: { primary?: string; accent?: string };
};

const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * What a workspace's sign-in page shows: name and logo from `branding.get`, the colours from the
 * client server's `/api/branding/colors` (the contract's `branding.get` carries no colours).
 * Only plain hex colours are accepted.
 */
async function loadBranding(): Promise<Branding> {
  const [base, colors] = await Promise.all([
    api.branding.get(),
    fetch('/api/branding/colors', { headers: { 'x-build-id': __BUILD_ID__ } })
      .then((r) => (r.ok ? (r.json() as Promise<{ colors?: Record<string, unknown> }>) : {}))
      .catch(() => ({}) as { colors?: Record<string, unknown> }),
  ]);
  const given = (colors as { colors?: Record<string, unknown> }).colors ?? {};
  const pick = (key: string): string | undefined => {
    const value = given[key];
    return typeof value === 'string' && COLOR.test(value) ? value : undefined;
  };
  return { ...base, colors: { primary: pick('primary'), accent: pick('accent') } };
}

export const brandingQuery = () =>
  queryOptions({ queryKey: ['branding'], queryFn: loadBranding, staleTime: 5 * 60_000 });

// ---------- sign-in (the email-code endpoints of the client instance) ----------

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-build-id': __BUILD_ID__ },
    body: JSON.stringify(body),
  });
}

/** Asks for a sign-in code to be emailed; false when the server refused. */
export async function sendCode(email: string): Promise<boolean> {
  return (await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' })).ok;
}

/** Signs in with the emailed code; false when the code was refused. */
export async function verifyCode(email: string, otp: string): Promise<boolean> {
  return (await post('/api/auth/sign-in/email-otp', { email, otp })).ok;
}

/**
 * Ends the session and forgets everything fetched while it lasted: the cache, and every device
 * copy of this address, whether or not the server answered.
 */
export async function signOut(): Promise<void> {
  try {
    await post('/api/auth/sign-out', {});
  } finally {
    queryClient.clear();
    emitAppEvent('signed-out');
    await bounded(wipeAllDeviceCopies());
  }
}
