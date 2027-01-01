// The one client of Neon's API v2 (`@erp/db/neon-api`, TS6BS03): the checked API base, one bounded
// call, the rule of an endpoint host, a paged list and a bounded wait. The restore source
// (`packages/server-admin/src/restore/neon.ts`) and the database host `neon` are built on it.
//
// The key goes only in the `Authorization` header, only to the origin of the API base; redirects
// are refused. An error is a fixed sentence with the HTTP status at most: never the key, a URL, a
// body or what `fetch` threw. This file reaches no database and imports none of the hosts.

/** Neon's API: the default of `NEON_API_URL`. */
export const NEON_API_URL = 'https://console.neon.tech/api/v2';

/** The suffix every Neon endpoint host ends with. */
export const NEON_HOST_SUFFIX = '.neon.tech';

/** Neon's id pattern (projects, branches, endpoints). */
export const NEON_ID = /^[a-z0-9-]{1,60}$/;

/** A lower-case host name or IPv4 address, without a port. */
export const HOST_NAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/** The hosts a local stand-in (`tools/neon-mock`) may have. */
const STAND_IN_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1']);

/** How many pages `neonPages` reads at most. */
const MAX_PAGES = 100;

/** Whether the process runs in production: a loopback endpoint host is then refused. */
export const inProduction = (): boolean =>
  ['NODE_ENV', 'APP_ENV', 'VERCEL_ENV'].some(
    (name) => (process.env[name] ?? '').trim().toLowerCase() === 'production',
  );

/** `config`: the key or the API base is refused, no call was made; `failed`: a call or a wait. */
export class NeonApiError extends Error {
  readonly kind: 'config' | 'failed';
  /** The HTTP status, when Neon answered. */
  readonly status?: number;
  constructor(kind: 'config' | 'failed', message: string, status?: number) {
    super(message);
    this.name = 'NeonApiError';
    this.kind = kind;
    if (status !== undefined) this.status = status;
  }
}

export interface NeonClient {
  /** True when the API base is `http` on the loopback host (the stand-in `tools/neon-mock`). */
  readonly local: boolean;
  /**
   * One call to Neon. `path` is relative to the API base and built from checked ids only; `what`
   * names the call in an error (a fixed text). An answer that is not 2xx throws, unless its
   * status is in `accept`: then, as for 204, `json` is null.
   */
  call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    what: string,
    body?: unknown,
    accept?: readonly number[],
  ): Promise<{ status: number; json: unknown }>;
}

export interface NeonClientOptions {
  /** Neon's API, `NEON_API_URL` by default. */
  apiUrl?: string;
  /** The platform's Neon API key (a secret). */
  apiKey: string;
  /** Injected for tests; `globalThis.fetch` by default. */
  fetch?: typeof fetch;
  /** How long one call may take, answer included (default 30 s). */
  callTimeoutMs?: number;
}

const refused = (why: string): NeonApiError => new NeonApiError('config', why);

/** Whether the API base is a loopback `http` stand-in. */
const isStandIn = (base: URL): boolean =>
  base.protocol === 'http:' && STAND_IN_HOSTS.has(base.hostname);

/** The checked API base: https (http only for a local stand-in), no credentials. */
function apiBase(apiUrl: string): URL {
  let u: URL;
  try {
    u = new URL(apiUrl);
  } catch {
    throw refused('NEON_API_URL is not a URL');
  }
  if (u.username || u.password || u.search || u.hash) {
    throw refused('NEON_API_URL holds credentials, a query or a fragment');
  }
  if (u.protocol !== 'https:' && !isStandIn(u)) {
    throw refused('NEON_API_URL is not an https URL');
  }
  if (!u.pathname.endsWith('/')) u.pathname = `${u.pathname}/`;
  return u;
}

/** A client of Neon's API; throws `NeonApiError('config')` for a missing key or a refused base. */
export function neonClient(o: NeonClientOptions): NeonClient {
  const apiKey = o.apiKey.trim();
  if (!apiKey) throw refused('NEON_API_KEY is not set');
  const base = apiBase(o.apiUrl?.trim() || NEON_API_URL);
  const fetchFn = o.fetch ?? globalThis.fetch;
  const callTimeoutMs = o.callTimeoutMs ?? 30_000;

  return {
    local: isStandIn(base),

    async call(method, path, what, body, accept = []) {
      const failed = (status?: number): NeonApiError =>
        new NeonApiError(
          'failed',
          status === undefined ? `Neon ${what}: no answer` : `Neon ${what}: HTTP ${status}`,
          status,
        );
      let url: URL;
      try {
        url = new URL(path, base);
      } catch {
        throw failed();
      }
      // The key never leaves for another host than the configured API's.
      if (url.origin !== base.origin) throw failed();
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      // Every call is bounded, answer included: a hung connection ends as `failed`.
      const signal = AbortSignal.timeout(callTimeoutMs);
      let response: Response;
      try {
        response = await fetchFn(url.toString(), {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          redirect: 'error',
          signal,
        });
      } catch {
        throw failed();
      }
      if (!response.ok && !accept.includes(response.status)) {
        await response.body?.cancel().catch(() => undefined);
        throw failed(response.status);
      }
      let json: unknown = null;
      if (response.ok && response.status !== 204) {
        try {
          json = await response.json();
        } catch {
          throw new NeonApiError(
            'failed',
            `Neon ${what}: HTTP ${response.status}, no JSON`,
            response.status,
          );
        }
      } else {
        await response.body?.cancel().catch(() => undefined);
      }
      return { status: response.status, json };
    },
  };
}

/**
 * The lower-cased host when it is a Neon endpoint host or, with `local` (the client's) and outside
 * production, the loopback host of a stand-in; else null.
 */
export function neonEndpointHost(host: unknown, local = false): string | null {
  const h = typeof host === 'string' ? host.toLowerCase() : '';
  // `neon.tech` itself does not end with the suffix, which starts with a dot.
  if (HOST_NAME.test(h) && h.endsWith(NEON_HOST_SUFFIX)) return h;
  if (local && STAND_IN_HOSTS.has(h) && !inProduction()) return h;
  return null;
}

/**
 * Every item of a paged list. `read` takes the items and the cursor of the next page from one
 * answer (`pagination.next` for branches, `pagination.cursor` for projects) and throws for an
 * answer without a list. It ends at a page without items or cursor, at a cursor that repeats the
 * one just used, and after 100 pages with what it has; `onCut` is called when that leaves more to
 * read. An empty page that repeats the cursor is Neon's own end of a list.
 */
export async function neonPages<T>(
  client: NeonClient,
  path: string,
  query: Record<string, string>,
  what: string,
  read: (json: unknown) => { items: T[]; next?: string },
  onCut?: () => void,
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let page = 1; ; page++) {
    const q = new URLSearchParams(query);
    if (cursor) q.set('cursor', cursor);
    const { json } = await client.call('GET', `${path}?${q}`, what);
    const { items, next } = read(json);
    out.push(...items);
    if (!next || (items.length === 0 && next === cursor)) break;
    if (items.length === 0 || next === cursor || page === MAX_PAGES) {
      onCut?.();
      break;
    }
    cursor = next;
  }
  return out;
}

/**
 * Calls `step`, then looks at the time, then sleeps, until `step` answers a value (anything but
 * `undefined`). After `timeoutMs` it throws `onTimeout()`, else `NeonApiError('failed')`.
 */
export async function neonUntil<T>(
  what: string,
  o: {
    timeoutMs: number;
    pollMs: number;
    now(): number;
    sleep(ms: number): Promise<void>;
    onTimeout?: () => Error;
  },
  step: () => Promise<T | undefined>,
): Promise<T> {
  const deadline = o.now() + o.timeoutMs;
  for (;;) {
    const value = await step();
    if (value !== undefined) return value;
    if (o.now() >= deadline) {
      throw (
        o.onTimeout?.() ??
        new NeonApiError(
          'failed',
          `Neon ${what}: not done within ${Math.round(o.timeoutMs / 1000)} s`,
        )
      );
    }
    await o.sleep(o.pollMs);
  }
}
