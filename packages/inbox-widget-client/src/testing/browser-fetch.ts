// A stand-in for what a browser does around a call: it sets `Origin`, asks the preflight and hides
// from the page whatever the CORS headers do not show it. It reaches a server only through `handle`,
// so it works against the fake of this folder and against the real app alike.

import type { FetchPort, PutPort, WidgetResponse } from '../ports.ts';

/** A server: the fake's `handle`, and the real app's `fetch`. */
export type Handle = (request: Request) => Promise<Response>;

export interface BrowserPage {
  origin: string;
  /** The visitor's address, put into `x-forwarded-for` of every call as a proxy would. */
  address?: string;
}

const SAFELISTED_RESPONSE = new Set([
  'cache-control',
  'content-language',
  'content-length',
  'content-type',
  'expires',
  'last-modified',
  'pragma',
]);
const SIMPLE_METHODS = new Set(['GET', 'HEAD', 'POST']);
const SIMPLE_CONTENT_TYPES = new Set([
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
]);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

const failed = (why: string) => new TypeError(`Failed to fetch: ${why}`);

const list = (header: string | null): string[] =>
  (header ?? '')
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part !== '');

/** A request header that needs the preflight's permission. */
function needsPermission(name: string, value: string): boolean {
  if (name === 'accept' || name === 'accept-language' || name === 'content-language') return false;
  if (name !== 'content-type') return true;
  return !SIMPLE_CONTENT_TYPES.has((value.split(';')[0] ?? '').trim().toLowerCase());
}

/** `work`, given up with the signal's reason as soon as the signal is aborted. */
async function unlessAborted<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let onAbort = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort);
  });
  try {
    return await Promise.race([aborted, work()]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/** What the call of a page may say here. */
interface CallInit {
  method: string;
  headers: Record<string, string>;
  body?: string | Uint8Array;
  credentials: 'omit';
  signal: AbortSignal;
}

function network(handle: Handle, page: BrowserPage) {
  const preflights = new Map<string, { methods: string[]; headers: string[] }>();
  const addressed = (headers: Headers): Headers => {
    if (page.address !== undefined) headers.set('x-forwarded-for', page.address);
    return headers;
  };

  async function preflight(url: URL, method: string, names: string[]): Promise<void> {
    let allowed = preflights.get(url.pathname);
    if (!allowed) {
      const headers = addressed(
        new Headers({ origin: page.origin, 'access-control-request-method': method }),
      );
      if (names.length > 0) headers.set('access-control-request-headers', names.join(','));
      const answer = await handle(new Request(url, { method: 'OPTIONS', headers }));
      if (!answer.ok) throw failed(`preflight answered ${answer.status}`);
      if (answer.headers.get('access-control-allow-origin') !== page.origin) {
        throw failed('preflight does not allow this origin');
      }
      allowed = {
        methods: list(answer.headers.get('access-control-allow-methods')),
        headers: list(answer.headers.get('access-control-allow-headers')),
      };
      preflights.set(url.pathname, allowed);
    }
    if (!SIMPLE_METHODS.has(method) && !allowed.methods.includes(method.toLowerCase())) {
      throw failed(`method ${method} is not allowed`);
    }
    const refused = names.find((name) => !allowed.headers.includes(name));
    if (refused !== undefined) throw failed(`request header ${refused} is not allowed`);
  }

  async function send(url: string, init: CallInit): Promise<WidgetResponse> {
    if (init.credentials !== 'omit') throw failed('this page sends no credentials');
    const target = new URL(url);
    const cross = target.origin !== page.origin;
    const { method } = init;
    const headers = new Headers(init.headers);
    headers.delete('origin');
    if (cross) {
      const names = [...headers]
        .filter(([name, value]) => needsPermission(name, value))
        .map(([name]) => name);
      if (names.length > 0 || !SIMPLE_METHODS.has(method)) await preflight(target, method, names);
    }
    init.signal.throwIfAborted();
    if (cross || (method !== 'GET' && method !== 'HEAD')) headers.set('origin', page.origin);
    const request = new Request(target, {
      method,
      headers: addressed(headers),
      signal: init.signal,
      ...(init.body === undefined ? {} : { body: init.body as string | Uint8Array<ArrayBuffer> }),
    });
    const answer = await handle(request);
    if (REDIRECTS.has(answer.status)) throw failed('redirect');
    if (cross && answer.headers.get('access-control-allow-origin') !== page.origin) {
      throw failed('the answer is not readable by this origin');
    }
    const exposed = list(answer.headers.get('access-control-expose-headers'));
    const visible = (name: string): boolean =>
      name !== 'set-cookie' &&
      (!cross || SAFELISTED_RESPONSE.has(name) || exposed.includes(name) || exposed.includes('*'));
    return {
      status: answer.status,
      headers: {
        get: (name) => (visible(name.toLowerCase()) ? answer.headers.get(name) : null),
      },
      json: () => unlessAborted(init.signal, () => answer.json()),
    };
  }

  return (url: string, init: CallInit) => unlessAborted(init.signal, () => send(url, init));
}

/** The network of one page: its preflight cache lives as long as the returned function. */
export const browserFetch = (handle: Handle, page: BrowserPage): FetchPort => network(handle, page);

/** The same for the `PUT` of a file to its signed address, as `src/browser.ts` makes it. */
export function browserPut(handle: Handle, page: BrowserPage): PutPort {
  const net = network(handle, page);
  return (url, init) => net(url, { ...init, method: 'PUT', credentials: 'omit' });
}
