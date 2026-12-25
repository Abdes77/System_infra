// Wider prefetch (docs/design/part-13.md 2.13, Q13.14): once per start, after the first page has
// settled and the browser is idle, the page the user lands on (`landingPageOf`) and the pages the
// top-level navigation items open are warmed with `prefetchPage`, one at a time, so a returning
// user's next clicks are instant. It adds requests, so it runs only with the feature `device.copy`,
// never on a data saver or a 2G connection, and never for a preview (the builder mounts
// `AppRuntime` without a device boot, which does not call it).
import type { MeShell } from '@erp/api-contract';
import type { ResolvedNavItem } from '@erp/config';
import type { QueryClient } from '@tanstack/react-query';
import { ME_KEY } from '../data/keys.ts';
import type { RuntimeShared } from '../render/context.tsx';
import { pageHref, pageIdOf } from '../render/location.ts';
import { landingPageOf, lockedPagesOf } from './landing.ts';
import { prefetchPage } from './prefetch.ts';

/** The first page has settled when no query has been fetching for this long. */
export const WARM_SETTLE_MS = 1000;
/** Without `requestIdleCallback`, the warm-up starts this long after the page has settled. */
export const WARM_IDLE_FALLBACK_MS = 2000;
/** The feature without which nothing is warmed. */
const DEVICE_FEATURE = 'device.copy';

/** The clients that were warmed: once per start. */
const warmed = new WeakSet<QueryClient>();

interface NetworkInformation {
  saveData?: boolean;
  effectiveType?: string;
}

/** True when the browser reports a data saver or a 2G connection. */
function constrained(): boolean {
  if (typeof navigator === 'undefined') return false;
  const connection = (navigator as { connection?: NetworkInformation }).connection;
  return (
    connection?.saveData === true ||
    connection?.effectiveType === '2g' ||
    connection?.effectiveType === 'slow-2g'
  );
}

/** The pages to warm, in order: the landing page, then the top-level navigation items' pages. */
function targetsOf(rt: RuntimeShared, locked: readonly string[], max: number): string[] {
  const open = pageIdOf(rt.location.pathname);
  const wanted: (string | undefined)[] = [
    landingPageOf(rt.config, { locked }),
    ...rt.config.navigation.map((item: ResolvedNavItem) => item.pageId),
  ];
  const out: string[] = [];
  for (const id of wanted) {
    // A page that does not open, or that is drawn as the page of a locked module, is not
    // prefetched, so it takes none of the `max` places.
    if (!id || id === open || out.includes(id) || !rt.openable.has(id) || locked.includes(id))
      continue;
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Warms the app: see the file header. Returns the function that cancels it (a warm-up under way
 * stops before its next page). Does nothing on a data saver or 2G, or when the user's `me`
 * lacks `device.copy`; the feature is read when the warm-up starts, after the first page has
 * settled.
 */
export function warmApp(rt: RuntimeShared, client: QueryClient, { max = 8 } = {}): () => void {
  if (constrained() || warmed.has(client)) return () => {};
  let cancelled = false;
  const stops = new Set<() => void>();
  const cancel = () => {
    cancelled = true;
    for (const stop of [...stops]) stop();
    stops.clear();
  };

  /** Resolves once no query has been fetching for `ms` (checked again on every cache change). */
  const calm = (ms: number) =>
    new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const done = () => {
        unsubscribe();
        if (timer !== null) clearTimeout(timer);
        stops.delete(stop);
        resolve();
      };
      const stop = () => done();
      const arm = () => {
        if (client.isFetching() > 0) {
          if (timer !== null) clearTimeout(timer);
          timer = null;
          return;
        }
        if (timer !== null) return;
        timer = setTimeout(() => {
          timer = null;
          if (client.isFetching() === 0) done();
        }, ms);
      };
      const unsubscribe = client.getQueryCache().subscribe(arm);
      stops.add(stop);
      arm();
    });

  /** Resolves once the client is no longer fetching. */
  const notFetching = () =>
    new Promise<void>((resolve) => {
      if (client.isFetching() === 0) {
        resolve();
        return;
      }
      const done = () => {
        unsubscribe();
        stops.delete(stop);
        resolve();
      };
      const stop = () => done();
      const unsubscribe = client.getQueryCache().subscribe(() => {
        if (client.isFetching() === 0) done();
      });
      stops.add(stop);
    });

  /** Resolves when the browser is idle. */
  const idle = () =>
    new Promise<void>((resolve) => {
      let cancelWait: () => void;
      const stop = () => {
        cancelWait();
        stops.delete(stop);
        resolve();
      };
      const run = () => {
        stops.delete(stop);
        resolve();
      };
      if (typeof requestIdleCallback === 'function') {
        const handle = requestIdleCallback(run);
        cancelWait = () => cancelIdleCallback(handle);
      } else {
        const timer = setTimeout(run, WARM_IDLE_FALLBACK_MS);
        cancelWait = () => clearTimeout(timer);
      }
      stops.add(stop);
    });

  const me = () => client.getQueryData<{ features: string[]; shell?: MeShell }>(ME_KEY);
  const allowed = () => !constrained() && (me()?.features ?? []).includes(DEVICE_FEATURE);

  void (async () => {
    await calm(WARM_SETTLE_MS);
    if (cancelled) return;
    await idle();
    if (cancelled || warmed.has(client) || !allowed()) return;
    warmed.add(client);
    for (const id of targetsOf(rt, lockedPagesOf(me()?.shell), max)) {
      if (cancelled) return;
      prefetchPage(rt, client, pageHref(id), true);
      await notFetching();
    }
  })().catch(() => {
    // Warming is an optimisation; nothing it meets is worth showing.
  });
  return cancel;
}
