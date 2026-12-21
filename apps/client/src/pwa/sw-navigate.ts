// The navigation rule of the service worker (docs/design/part-21.md 2.9). A navigation goes to the
// network; when the network has not answered within 4 seconds the installed shell answers, so a
// weak connection starts the app as fast as no connection. `/api` and every request that is not a
// same-origin GET are never answered. sw.ts registers the handler; a unit test drives these
// functions with fakes.

/** How long the network may take before the shell answers. */
export const NAVIGATION_FALLBACK_MS = 4000;

export interface NavigateCaches {
  open(name: string): Promise<{ match(request: string): Promise<Response | undefined> }>;
}

export interface NavigateDeps {
  fetch(request: Request): Promise<Response>;
  caches: NavigateCaches;
  cacheName: string;
  shell: string;
  waitMs?: number;
  setTimeout?: (handler: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
}

export async function navigateWithFallback(
  request: Request,
  deps: NavigateDeps,
): Promise<Response> {
  const waitMs = deps.waitMs ?? NAVIGATION_FALLBACK_MS;
  const setTimer = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimeout ?? ((handle) => clearTimeout(handle as never));
  // A cache that cannot be read counts as no shell: the network's answer or error stands.
  const readShell = async (): Promise<Response | undefined> => {
    try {
      return await (await deps.caches.open(deps.cacheName)).match(deps.shell);
    } catch {
      return undefined;
    }
  };

  const network = deps.fetch(request);
  let handle: unknown;
  const slow = new Promise<'slow'>((resolve) => {
    handle = setTimer(() => resolve('slow'), waitMs);
  });
  // A failed fetch settles the race too; its answer is the shell, or the same error again.
  const answered = network.then(
    () => 'answered' as const,
    () => 'answered' as const,
  );
  try {
    if ((await Promise.race([answered, slow])) === 'slow') {
      // With a shell the late network answer is dropped.
      return (await readShell()) ?? (await network);
    }
    try {
      return await network;
    } catch (error) {
      const shell = await readShell();
      if (shell) return shell;
      throw error;
    }
  } finally {
    clearTimer(handle);
  }
}

/** What the worker does with a request: `null` leaves it alone. */
export function handlesRequest(
  request: { method: string; url: string; mode: string },
  origin: string,
): 'navigate' | 'file' | null {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== origin) return null;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return null;
  return request.mode === 'navigate' ? 'navigate' : 'file';
}
