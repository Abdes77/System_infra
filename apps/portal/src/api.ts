// The client of the portal's API (`/api/rpc` of the portal's own address) and what its answers mean
// for the whole page (docs/design/part-20.md 4.3; spec of track TUI23, QU23.5 and QU23.6). Every
// request carries the build id. The interceptor of the client is the one place every call passes,
// those of the page runtime (its own query client) too, so three things are done there and nowhere
// else: a read refused for the rate is tried again, a refusal becomes one app event the root view
// shows, and an answer that ends the session or the portal becomes one it acts on. The server's
// English `message` is never shown: a screen goes by `errorCode`.
import type { PortalContract } from '@erp/api-contract';
import { isDesignPackKey } from '@erp/config/design';
import type { LocalizedText } from '@erp/i18n';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { QueryClient } from '@tanstack/react-query';

// ---------- app events ----------

/**
 * Why the API refused something, as far as the page tells it apart: too many requests at the
 * moment, a company whose data can only be read, nothing more can be added, not reachable for a
 * moment.
 */
export type RefusalKind = 'busy' | 'readOnly' | 'full' | 'unavailable';

/** The app events, each with what it carries. */
export interface AppEvents {
  /** The API knows no session (any more). */
  unauthenticated: undefined;
  /** `portal.me` or `portal.config` is not there or shut for the session: the portal may be gone. */
  gone: undefined;
  /** True when the first read has waited long for its next try, false when the last such one ended. */
  slow: boolean;
  /** A call was refused, after the last try of a read. */
  refused: RefusalKind;
  /** The server wants a newer build, or a file of this one is gone. */
  'refresh-required': undefined;
}

const events = new EventTarget();

/** Tells every listener that `name` happened. */
export function emitAppEvent<K extends keyof AppEvents>(
  name: K,
  ...[detail]: AppEvents[K] extends undefined ? [] : [AppEvents[K]]
): void {
  events.dispatchEvent(new CustomEvent(name, { detail }));
}

/** Listens to an app event; returns the function that stops listening. */
export function onAppEvent<K extends keyof AppEvents>(
  name: K,
  listener: (detail: AppEvents[K]) => void,
): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<AppEvents[K]>).detail);
  events.addEventListener(name, handler);
  return () => events.removeEventListener(name, handler);
}

// A chunk that fails to load means the build changed under the open page.
window.addEventListener('vite:preloadError', () => emitAppEvent('refresh-required'));

// ---------- refusals ----------

/** The error code of an API answer, when it is one of ours. */
export function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

const REFUSALS: Readonly<Record<string, RefusalKind>> = {
  RATE_LIMITED: 'busy',
  TENANT_BUSY: 'busy',
  TENANT_READ_ONLY: 'readOnly',
  QUOTA_EXCEEDED: 'full',
  SERVICE_UNAVAILABLE: 'unavailable',
  TENANT_MOVING: 'unavailable',
};

/** The procedures that change something: never tried again. All others only read. */
export const PORTAL_WRITES: readonly string[] = [
  'portal.records.create',
  'portal.records.update',
  'portal.records.remove',
  'portal.profileSet',
];

/** What a signed-in page stands on: refused as not there or shut, the portal itself may be gone. */
const GROUND: readonly string[] = ['portal.me', 'portal.config'];

/** How many times a read refused for the rate is tried again. */
const RETRIES = 2;
/** The longest wait before a next try, whatever the refusal names. */
const LONGEST_WAIT_S = 60;
/** How long a read waits for its next try before the page says so. */
const SLOW_AFTER_MS = 4000;

/** The wait before the next try: the `retryAfterSeconds` of the refusal, one second without. */
function retryAfterMs(error: unknown): number {
  const seconds = (error as { data?: { retryAfterSeconds?: unknown } | null }).data
    ?.retryAfterSeconds;
  const named = typeof seconds === 'number' && seconds > 0 ? seconds : 1;
  return Math.min(named, LONGEST_WAIT_S) * 1000;
}

/**
 * What gives a call up: its caller's signal and the session's. They are not made into one:
 * `AbortSignal.any` is younger than some browsers a portal opens in, and every call passes here.
 */
type Signals = readonly AbortSignal[];
const givenUp = (signals: Signals): AbortSignal | undefined => signals.find((s) => s.aborted);

/** Waits `ms`; rejects with the reason of the first of the signals that is aborted. */
function pause(ms: number, signals: Signals): Promise<void> {
  return new Promise((resolve, reject) => {
    const end = () => {
      clearTimeout(timer);
      for (const signal of signals) signal.removeEventListener('abort', end);
      const stopped = givenUp(signals);
      if (stopped) reject(stopped.reason);
      else resolve();
    };
    const timer = setTimeout(end, ms);
    if (givenUp(signals)) end();
    else for (const signal of signals) signal.addEventListener('abort', end);
  });
}

/** How many reads are slow now: the page says it once, however many there are. */
let slowReads = 0;
function countSlow(change: 1 | -1): void {
  const before = slowReads;
  slowReads += change;
  if (before === 0) emitAppEvent('slow', true);
  if (slowReads === 0) emitAppEvent('slow', false);
}

/** Aborted when the session of the page ends or becomes somebody else's; the next has its own. */
let tenure = new AbortController();

/**
 * The person of the page went. What was called for them says nothing to who comes after, neither a
 * refusal nor that it is slow, and a read that waits for its next try is not made in their name.
 */
export function endTenure(): void {
  tenure.abort();
  tenure = new AbortController();
}

interface Call {
  path: readonly string[];
  signals: Signals;
  next: () => Promise<unknown>;
}

/** Makes the call; a read refused for the rate is tried again, twice at most. */
async function withRetries({ path, signals, next }: Call): Promise<unknown> {
  if (PORTAL_WRITES.includes(path.join('.'))) return next();
  let slow = false;
  try {
    for (let retried = 0; ; retried++) {
      try {
        return await next();
      } catch (error) {
        if (retried === RETRIES || REFUSALS[errorCode(error) ?? ''] !== 'busy') throw error;
        const notice = setTimeout(() => {
          if (slow) return;
          slow = true;
          countSlow(1);
        }, SLOW_AFTER_MS);
        await pause(retryAfterMs(error), signals).finally(() => clearTimeout(notice));
      }
    }
  } finally {
    if (slow) countSlow(-1);
  }
}

/** Tells the page what a refusal means for all of it; `session`: of the session's own client. */
function announce(error: unknown, path: readonly string[], session: boolean): void {
  const code = errorCode(error) ?? '';
  if (code === 'REFRESH_REQUIRED') emitAppEvent('refresh-required');
  const refusal = REFUSALS[code];
  if (refusal) emitAppEvent('refused', refusal);
  // What a link's client is answered says nothing about the session, which it does not use.
  if (!session) return;
  if (code === 'UNAUTHENTICATED') emitAppEvent('unauthenticated');
  if ((code === 'NOT_FOUND' || code === 'TENANT_LOCKED') && GROUND.includes(path.join('.')))
    emitAppEvent('gone');
}

// ---------- the client ----------

export type PortalClient = ContractRouterClient<PortalContract>;

/**
 * A client of the portal's API on the page's own address. With `link`, the token of a public link,
 * every request is that link's (`x-portal-link`) and the session counts for nothing.
 */
export function createPortalClient({ link }: { link?: () => string } = {}): PortalClient {
  return createORPCClient(
    new RPCLink({
      url: () => `${window.location.origin}/api/rpc`,
      headers: (): Record<string, string> => ({
        'x-build-id': __BUILD_ID__,
        ...(link ? { 'x-portal-link': link() } : {}),
      }),
      interceptors: [
        async ({ path, signal: given, next }) => {
          // A link has no part in the session: its calls go on when that ends.
          const mine = link ? [] : [tenure.signal];
          const signals = given ? [...mine, given] : mine;
          try {
            return await withRetries({ path, signals, next });
          } catch (error) {
            // Whoever gave the call up is not interested in its refusal, and it may be about the
            // person before.
            if (!givenUp(signals)) announce(error, path, link === undefined);
            throw error;
          }
        },
      ],
    }),
  );
}

/** The client of the signed-in customer. */
export const portalApi: PortalClient = createPortalClient();

/**
 * The page's own query client. It tries nothing again by itself: the client above does, for every
 * query client. Without a connection a call fails at once and the page says so.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, networkMode: 'always', refetchOnWindowFocus: false },
    mutations: { retry: false, networkMode: 'always' },
  },
});

// ---------- bootstrap ----------

/** What the page shows before anyone signed in. */
export interface Bootstrap {
  /** The company's name. */
  name: string;
  /** The portal's own title; null: the company's name. */
  title: LocalizedText | null;
  logoUrl: string | null;
  colors: { primary?: string; accent?: string };
  /** The key of the design pack; absent for a pack this build does not know. */
  design?: string;
  /** The company's fixed mode; null: the pack's own appearance. */
  mode: 'light' | 'dark' | null;
  /** Whether "stay signed in" is offered. */
  remember: boolean;
  /** The portal is shut for now. */
  locked: boolean;
}

const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
/** The logo is a file of the portal's own API. */
const LOGO = /^\/api\/portal\/[\w/-]+$/;
/** How long bootstrap may take before the page says that the portal could not be loaded. */
const BOOTSTRAP_LIMIT_MS = 20_000;

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/** `value` when it is a text that `form` takes. */
const textOf = (value: unknown, form: RegExp): string | undefined =>
  typeof value === 'string' && form.test(value) ? value : undefined;

/** The texts of a language map; null when it holds none. */
function titleOf(value: unknown): LocalizedText | null {
  const texts = Object.entries(recordOf(value)).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim() !== '',
  );
  return texts.length > 0 ? Object.fromEntries(texts) : null;
}

/** Takes the answer apart: only a plain hex colour, a known pack and a file of this API count. */
function bootstrapOf(body: unknown): Bootstrap {
  const answer = recordOf(body);
  if (typeof answer.name !== 'string') throw new Error('bootstrap: no answer of the portal API');
  const colors = recordOf(answer.colors);
  const primary = textOf(colors.primary, COLOR);
  const accent = textOf(colors.accent, COLOR);
  return {
    name: answer.name,
    title: titleOf(answer.title),
    logoUrl: textOf(answer.logoUrl, LOGO) ?? null,
    colors: { ...(primary ? { primary } : {}), ...(accent ? { accent } : {}) },
    ...(isDesignPackKey(answer.design) ? { design: answer.design } : {}),
    mode: answer.mode === 'light' || answer.mode === 'dark' ? answer.mode : null,
    remember: answer.remember === true,
    locked: answer.locked === true,
  };
}

/**
 * `GET /api/portal/bootstrap`: the company behind this address, or null when there is no portal
 * here. It throws for every other answer and for none: the page then says so and offers to try
 * again, so nothing is tried again by itself.
 */
export async function bootstrap(): Promise<Bootstrap | null> {
  const res = await fetch('/api/portal/bootstrap', {
    headers: { 'x-build-id': __BUILD_ID__ },
    signal: AbortSignal.timeout(BOOTSTRAP_LIMIT_MS),
  });
  if (res.ok) return bootstrapOf(await res.json());
  if (res.status === 404) return null;
  const code = errorCode(recordOf(await res.json().catch(() => null)).json);
  if (code === 'REFRESH_REQUIRED') emitAppEvent('refresh-required');
  throw new Error(`bootstrap: ${res.status}`);
}
