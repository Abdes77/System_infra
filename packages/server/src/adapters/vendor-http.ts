// The limited vendor request (autobuild/steps/T15VS01.md, design part 15, 4.3): the one small
// transport through which the outside services of track T15V (VIES, the Peppol access point) are
// reached, with hard limits. A slow, huge or redirecting answer can never hang a request, exhaust
// memory or lead the platform (and an API key in the headers) to another host.
//
// Only `adapters/vies.ts`, `adapters/einvoice.ts` and `adapters/speech.ts` may import this file; a
// new importer needs its own line in `tools/checks/egress-allow.json` and in the guard test.
//
// This file never calls the global fetch: it calls the `fetchFn` its caller hands it. The global
// call stays in each adapter file, which is on the egress allow list; this helper is not, so it
// cannot become a way around the gate of `tools/checks/egress-only.mjs`.
//
// Modelled on `download` and `readLimited` of `adapters/fx.ts`, stricter on redirects: no redirect
// is ever followed (docs/DECISIONS.md, T15VS01).

export interface VendorLimits {
  /** How long the whole request may take, reading the body included. */
  timeoutMs: number;
  /** The largest response body accepted, in bytes. */
  maxBytes: number;
}

export interface VendorAnswer {
  status: number;
  headers: Headers;
  text: string;
}

export interface VendorBytesAnswer {
  status: number;
  headers: Headers;
  bytes: Uint8Array;
}

export type VendorHttpFailure = 'timeout' | 'network' | 'redirect' | 'too_large';

/** The URL without user info, query or fragment, for error messages. */
const shown = (url: URL): string => `${url.origin}${url.pathname}`;

const WHAT: Record<VendorHttpFailure, string> = {
  timeout: 'gave no complete answer in time',
  network: 'could not be reached',
  redirect: 'answered with a redirect, which is never followed',
  too_large: 'answered with a body over the byte limit',
};

/**
 * A failed vendor request. It carries only its `kind` and a message built from the kind and the
 * URL's origin and path: never the underlying error, its message or its stack (Node's fetch can
 * put a header value into its own error message), never a header or a body, and no `cause`.
 */
export class VendorHttpError extends Error {
  readonly kind: VendorHttpFailure;

  constructor(kind: VendorHttpFailure, url: URL) {
    super(`vendor-http: ${shown(url)} ${WHAT[kind]} (${kind})`);
    this.name = 'VendorHttpError';
    this.kind = kind;
  }
}

/** Thrown inside `vendorRequestBytes` to end it with a known kind; turned into a VendorHttpError. */
class Stop {
  constructor(readonly kind: VendorHttpFailure) {}
}

/**
 * Sends one request through `fetchFn` within `limits`: `timeoutMs` for the whole request (combined
 * with any signal of `init`), at most `maxBytes` of body (a larger `content-length` is refused at
 * once, the bytes are counted while reading), `redirect: 'manual'` and every 3xx answer refused.
 * Every other status is returned to the caller with the body as text.
 */
export async function vendorRequest(
  fetchFn: typeof fetch,
  url: URL,
  init: RequestInit,
  limits: VendorLimits,
): Promise<VendorAnswer> {
  const { status, headers, bytes } = await vendorRequestBytes(fetchFn, url, init, limits);
  return { status, headers, text: new TextDecoder('utf-8').decode(bytes) };
}

/** `vendorRequest` with the body as bytes (a sound, TAS3S01): the same bounds and refusals. */
export async function vendorRequestBytes(
  fetchFn: typeof fetch,
  url: URL,
  init: RequestInit,
  limits: VendorLimits,
): Promise<VendorBytesAnswer> {
  const timer = AbortSignal.timeout(limits.timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timer]) : timer;

  // A promise that rejects when the signal aborts, so that a `fetchFn` or a body that ignores
  // the signal still cannot outlast the bound.
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(new Stop(timer.aborted ? 'timeout' : 'network'));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  aborted.catch(() => undefined);
  // `aborted` comes first: when both have already settled, the race takes the first, so an
  // aborted signal (the caller's, given already aborted, or the bound) always wins over an answer.
  const bounded = <T>(work: Promise<T>): Promise<T> => Promise.race([aborted, work]);

  let res: Response | undefined;
  try {
    const pending = fetchFn(url, { ...init, redirect: 'manual', signal });
    pending.catch(() => undefined);
    res = await bounded(pending);
    if ((res.status >= 300 && res.status < 400) || res.type === 'opaqueredirect') {
      throw new Stop('redirect');
    }
    const bytes = await readLimited(res, limits.maxBytes, bounded);
    return { status: res.status, headers: res.headers, bytes };
  } catch (error) {
    // The underlying error is dropped here on purpose: nothing of it travels on.
    if (res?.body && !res.bodyUsed) res.body.cancel().catch(() => undefined);
    const kind: VendorHttpFailure =
      error instanceof Stop ? error.kind : timer.aborted ? 'timeout' : 'network';
    throw new VendorHttpError(kind, url);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

async function readLimited(
  res: Response,
  maxBytes: number,
  bounded: <T>(work: Promise<T>) => Promise<T>,
): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > maxBytes) throw new Stop('too_large');
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await bounded(reader.read());
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Stop('too_large');
      chunks.push(value);
    }
  } catch (error) {
    reader.cancel().catch(() => undefined);
    throw error;
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}
