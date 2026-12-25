// How the Stripe SDK's requests for connected accounts leave the process: through the gate for
// outgoing calls, inside a time budget. The SDK is made with a placeholder key; the gate alone
// puts the real one into the request, so no object, error or stack of the SDK holds it.
import { EgressError, type EgressPolicy, type EgressRequest } from '@erp/egress';
import Stripe from 'stripe';
import { egress } from '../../adapters/egress.ts';

type HttpClient = InstanceType<typeof Stripe.HttpClient>;
type HttpResponse = InstanceType<typeof Stripe.HttpClientResponse>;
type RequestHeaders = Parameters<HttpClient['makeRequest']>[4];
type ResponseHeaders = ReturnType<HttpResponse['getHeaders']>;

/** What the SDK takes for its key. It is sent to the stand-in only, never to Stripe. */
export const PLACEHOLDER_KEY = 'sk_test_erp_placeholder_no_key';

const POLICY = { hosts: ['api.stripe.com'], maxRedirects: 0 } as const satisfies EgressPolicy;
const MAX_REQUEST_MS = 15_000;
/** With less than this no request is begun. */
const LEAST_MS = 5;

// ---- the budget ----

/** The time a provider object has for all its calls together, from the first one on. */
export class TimeBudget {
  readonly #ms: number;
  #from: number | null = null;

  constructor(ms: number) {
    this.#ms = ms;
  }

  /** Whole milliseconds left; 0 when it is spent. */
  left(): number {
    const now = performance.now();
    this.#from ??= now;
    // The elapsed time, which is exactly 0 at the first look; `now + ms - now` can round below `ms`.
    const left = Math.floor(this.#ms - (now - this.#from));
    return left < LEAST_MS ? 0 : left;
  }
}

/** The result of `work`, or the error of `late` once `ms` are over; `work` then goes unheard. */
export function within<T>(work: Promise<T>, ms: number, late: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(late()), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// ---- answers ----

/** The headers the SDK or `stripe.ts` reads; the others go no further (`stripe-notice` is printed). */
const KEPT_HEADERS = ['request-id', 'stripe-should-retry', 'idempotent-replayed'];

/** An answer that was read to its end. */
class ReadResponse extends Stripe.HttpClientResponse {
  readonly #json: object | null;

  constructor(status: number, headers: ResponseHeaders, json: object | null) {
    super(status, headers);
    this.#json = json;
  }
  override getRawResponse(): object {
    return {};
  }
  override async toJSON(): Promise<object> {
    if (this.#json === null) throw new Error('not an answer of the API');
    return this.#json;
  }
}

/**
 * The body as the API writes it, else null: JSON, an object, and with a status that is no success
 * the member `error`. The SDK takes any JSON without `error` for a success, also that of a proxy
 * in between with status 502.
 */
function apiObject(status: number, json: unknown): object | null {
  if (typeof json !== 'object' || json === null) return null;
  const { error } = json as { error?: unknown };
  const isError = typeof error === 'object' && error !== null;
  return isError || (error === undefined && status >= 200 && status < 300) ? json : null;
}

function readResponse(status: number, headers: ResponseHeaders, json: unknown): ReadResponse {
  const kept: ResponseHeaders = {};
  for (const name of KEPT_HEADERS) {
    const value = headers[name];
    if (value !== undefined) kept[name] = value;
  }
  return new ReadResponse(status, kept, apiObject(status, json));
}

// ---- the gate's client ----

/** Headers the gate refuses, and the one it replaces. */
const isForbidden = (name: string): boolean =>
  ['host', 'connection', 'transfer-encoding', 'upgrade', 'te', 'content-length'].includes(name) ||
  name.startsWith('proxy-');

function gateHeaders(headers: RequestHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (value === undefined || value === null || isForbidden(lower)) continue;
    out[lower] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  out.authorization = 'Bearer {{secret:stripeConnectKey}}';
  return out;
}

/** The SDK's requests through `egress()`, with `key` handed to the gate alone. */
export class GateHttpClient extends Stripe.HttpClient {
  readonly #key: string;

  constructor(key: string) {
    super();
    this.#key = key;
  }
  override getClientName(): string {
    return 'gate';
  }
  // Async, so that it never throws at once: the SDK would wait for ever.
  override async makeRequest(
    host: string,
    _port: string,
    path: string,
    method: string,
    headers: RequestHeaders,
    body: string,
    _protocol: string,
    timeout: number,
  ): Promise<HttpResponse> {
    const answer = await egress().request(
      {
        method: method as EgressRequest['method'],
        url: `https://${host}${path}`,
        headers: gateHeaders(headers),
        ...(body ? { body } : {}),
        secrets: { stripeConnectKey: this.#key },
      },
      { ...POLICY, timeoutMs: Math.min(timeout, MAX_REQUEST_MS) },
    );
    let json: unknown = null;
    try {
      json = JSON.parse(new TextDecoder().decode(answer.body));
    } catch {
      // Not the API's answer: `readResponse` says so.
    }
    return readResponse(answer.status, answer.headers, json);
  }
}

// ---- the budget around either client ----

/** What the requests of one operation came to. */
export interface Attempts {
  /** A request got no answer, or one after which Stripe may still have acted. */
  unclear: boolean;
}

/** An error answer that proves the request did nothing. */
export const provesNothingDone = (status: number): boolean =>
  status >= 400 && status < 500 && ![401, 408, 409, 429].includes(status);

/**
 * What the SDK is told of a request without an answer: a timeout, or a bare connection error.
 * Only these two, without the first error: its code would make the SDK repeat a closed connection
 * even where no retry is wanted, and its text is not ours.
 */
function connectionError(error: unknown): Error {
  const code = (error as { code?: unknown } | null)?.code;
  const timedOut =
    error instanceof EgressError
      ? code === 'timeout'
      : code === Stripe.HttpClient.TIMEOUT_ERROR_CODE;
  return timedOut ? Stripe.HttpClient.makeTimeoutError() : new Error('no answer');
}

/** Lets go of the connection of an answer nobody reads to its end. */
function drop(response: HttpResponse | null): void {
  const raw = response?.getRawResponse() as { destroy?: () => void } | undefined;
  raw?.destroy?.();
}

export interface BudgetOptions {
  budget: TimeBudget;
  /** The limit of one request. */
  requestMs: number;
  attempts: Attempts;
}

/**
 * Any client of the SDK inside a budget: each request, its body included, gets the smaller of its
 * own limit and what is left; with nothing left it fails at once and nothing is sent.
 */
export class BudgetHttpClient extends Stripe.HttpClient {
  readonly #inner: HttpClient;
  readonly #options: BudgetOptions;

  constructor(inner: HttpClient, options: BudgetOptions) {
    super();
    this.#inner = inner;
    this.#options = options;
  }
  override getClientName(): string {
    return this.#inner.getClientName();
  }
  override async makeRequest(
    host: string,
    port: string,
    path: string,
    method: string,
    headers: RequestHeaders,
    body: string,
    protocol: string,
  ): Promise<HttpResponse> {
    const { budget, requestMs, attempts } = this.#options;
    const ms = Math.min(requestMs, budget.left());
    if (ms === 0) throw Stripe.HttpClient.makeTimeoutError();
    let opened: HttpResponse | null = null;
    let over = false;
    const exchange = async (): Promise<ReadResponse> => {
      opened = (await this.#inner.makeRequest(
        host,
        port,
        path,
        method,
        headers,
        body,
        protocol,
        ms,
      )) as HttpResponse;
      if (over) drop(opened);
      const json: unknown = await opened.toJSON().catch((error: unknown) => {
        // A whole body that is no JSON; everything else is a body that never came to its end.
        if (opened instanceof ReadResponse || error instanceof SyntaxError) return null;
        throw error;
      });
      return readResponse(opened.getStatusCode(), opened.getHeaders(), json);
    };
    try {
      const response = await within(exchange(), ms, Stripe.HttpClient.makeTimeoutError);
      const status = response.getStatusCode();
      if (status >= 300 && !provesNothingDone(status)) attempts.unclear = true;
      return response;
    } catch (error) {
      over = true;
      attempts.unclear = true;
      drop(opened);
      throw connectionError(error);
    }
  }
}
