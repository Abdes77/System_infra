// Work that goes on after the answer of a request. On Vercel a function is frozen once it has
// answered; the platform's request context keeps it alive until a promise handed to `waitUntil`
// has settled (the same lookup `@vercel/functions` makes). A long-lived process (the local server,
// the worker, the tests) has no such context and needs nothing. Used by `afterAnswer` of
// `@erp/server` and by the touch (touch.ts).
type RequestContext = { get?: () => { waitUntil?: (promise: Promise<unknown>) => void } };

const VERCEL_CONTEXT = Symbol.for('@vercel/request-context');

/**
 * Keeps the process of the running request alive until `promise` has settled; without a request
 * context it does nothing. The caller handles a rejection of `promise` itself.
 */
export function keepAlive(promise: Promise<unknown>): void {
  const context = (globalThis as Record<symbol, RequestContext | undefined>)[VERCEL_CONTEXT];
  context?.get?.()?.waitUntil?.(promise);
}
