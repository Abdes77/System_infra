// The dispatch Worker in front of the namespace `erp-scripts` (docs/design/part-19.md 2.4, 2.5,
// 4.1 and section 8). The platform's Cloudflare adapter (packages/script-sandbox/src/cloudflare.ts)
// sends each run as one POST /run signed in the header `x-erp-dispatch` with the scheme of
// `x-erp-signature` (packages/server/src/workflows/hook-signature.ts):
//
//   t=<unix seconds>,v1=<hex HMAC-SHA256(SCRIPT_DISPATCH_SECRET, "<t>.<raw body>")>
//
// This Worker refuses everything before the user Worker is looked up: no secret (500), another
// path (404), a body over 1.1 MB (413), a missing, wrong or stale signature (401), a malformed run
// (400). Then it hands the run to the user Worker with the run's CPU and call limits, the tenant's
// API host as the outbound Worker's parameter, and a wall-clock timeout. The secret and the
// signature header never leave this Worker, and an error's text is never passed on.
//
// It runs on Cloudflare Workers as it is: it loads no other module and no Node built-in. Web
// Crypto's `verify` is the constant-time compare.
//
// The error texts of the Workers runtime matched below ("Worker not found", "exceeded CPU",
// "exceeded resource limits", "Too many subrequests") are NOT VERIFIED against Cloudflare's
// documentation (not reachable from the build); the `get` signature and the option names
// `limits.cpuMs`, `limits.subRequests` and `outbound` are those of `@cloudflare/workers-types`.

/** The longest signature header read; a longer one is refused without being parsed. */
const MAX_SIGNATURE_HEADER = 2000;
/** How far the signature's time may be from this Worker's clock, both ways, in seconds. */
const TOLERANCE_SECONDS = 300;
/** The largest run request read (1.1 MB, the cap of the platform's adapter). */
const MAX_BODY_BYTES = 1_153_434;
/** The shortest dispatch secret, in bytes. */
const MIN_SECRET_BYTES = 32;
const SIGNATURE_HEADER = 'x-erp-dispatch';
const NAME = /^erp-s-[0-9a-f]{32}$/;
const AUTHORITY = /^https:\/\/([^/\\?#]*)/;
const JSON_HEADERS = { 'content-type': 'application/json' };

const encoder = new TextEncoder();

/**
 * The parts of a signature header, by the rules of `verifyWebhookSignature`: at most 2,000
 * characters, parts split on `,`, `t=` only 1 to 12 digits (the last one wins), `v1=` only 64
 * lower-case hex digits (several allowed). Null when no `t` or no `v1` is left.
 */
export function parseSignature(header) {
  if (typeof header !== 'string' || header.length > MAX_SIGNATURE_HEADER) return null;
  let t = null;
  const v1 = [];
  for (const part of header.split(',')) {
    const [key, value, ...rest] = part.trim().split('=');
    if (key === undefined || value === undefined || rest.length > 0) continue;
    if (key === 't' && /^\d{1,12}$/.test(value)) t = Number(value);
    if (key === 'v1' && /^[0-9a-f]{64}$/.test(value)) v1.push(value);
  }
  if (t === null || v1.length === 0) return null;
  return { t, v1 };
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** `"<t>."` followed by the body's bytes (a string is taken as UTF-8). */
function signedBytes(t, body) {
  const head = encoder.encode(`${t}.`);
  const rest = typeof body === 'string' ? encoder.encode(body) : body;
  const all = new Uint8Array(head.length + rest.length);
  all.set(head, 0);
  all.set(rest, head.length);
  return all;
}

/**
 * True when one `v1` of `header` is the HMAC-SHA256 of `"<t>.<body>"` under `secret` and `t` is
 * within 300 seconds of `now` (a Date), both ways. `body` is the raw body, as text or bytes.
 */
export async function checkSignature(header, body, secret, now) {
  const parsed = parseSignature(header);
  if (parsed === null) return false;
  if (typeof secret !== 'string' || secret === '') return false;
  if (typeof body !== 'string' && !(body instanceof Uint8Array)) return false;
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return false;
  if (Math.abs(Math.floor(now.getTime() / 1000) - parsed.t) > TOLERANCE_SECONDS) return false;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const data = signedBytes(parsed.t, body);
    let ok = false;
    for (const v1 of parsed.v1) {
      // Every candidate is checked, so the time taken does not tell which one matched.
      if (await crypto.subtle.verify('HMAC', key, hexToBytes(v1), data)) ok = true;
    }
    return ok;
  } catch {
    return false;
  }
}

const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const positive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** True for an absolute `https:` URL with no user-info and no port, its host written plainly. */
function plainHttpsUrl(text) {
  if (typeof text !== 'string') return false;
  const written = AUTHORITY.exec(text);
  if (written === null) return false;
  const authority = written[1].toLowerCase();
  if (authority === '' || /[@:[\]%]/.test(authority)) return false;
  let url;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '' &&
    url.port === '' &&
    url.hostname === authority
  );
}

/** The run request, or null when it is not one. */
function readRun(bytes) {
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (!isPlainObject(value)) return null;
  const { name, input, token, apiBase, limits, run } = value;
  if (typeof name !== 'string' || !NAME.test(name)) return null;
  if (!plainHttpsUrl(apiBase)) return null;
  if (typeof token !== 'string') return null;
  if (!isPlainObject(limits)) return null;
  if (!positive(limits.cpuMs) || !positive(limits.calls) || !positive(limits.wallMs)) return null;
  if (!isPlainObject(run)) return null;
  return { name, input, token, apiBase, limits, run };
}

/** The body's bytes, or null past `MAX_BODY_BYTES` (the rest is not read). */
async function readCapped(request) {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all;
}

const refuse = (status) => new Response('', { status });
const answer = (value) =>
  new Response(JSON.stringify(value), { status: 200, headers: JSON_HEADERS });

function failure(status, wallMs, errorCode, errorMessage) {
  const result = { status, logs: [], calls: 0, cpuMs: null, wallMs };
  if (errorCode !== undefined) result.errorCode = errorCode;
  result.errorMessage = errorMessage;
  return result;
}

/** The run result of an error of the Workers runtime; its text is never passed on. */
function failureOf(error, wallMs, limits) {
  const name = error !== null && typeof error === 'object' ? error.name : undefined;
  const message =
    error !== null && typeof error === 'object' && typeof error.message === 'string'
      ? error.message
      : '';
  if (name === 'TimeoutError' || name === 'AbortError') {
    return failure('timeout', wallMs, undefined, `the run took more than ${limits.wallMs} ms`);
  }
  if (/too many subrequests/i.test(message)) {
    return failure('limit', wallMs, 'limit_calls', `the run made more than ${limits.calls} calls`);
  }
  if (/exceeded (its )?cpu|cpu time limit|exceeded resource limits/i.test(message)) {
    return failure(
      'limit',
      wallMs,
      'limit_cpu',
      `the run used more than ${limits.cpuMs} ms of CPU`,
    );
  }
  if (/^worker not found/i.test(message)) {
    return failure('error', wallMs, 'script_missing', 'the script is not deployed');
  }
  return failure('error', wallMs, 'crashed', 'the run ended without a result');
}

/**
 * What the user Worker answered as a run result. The script can have written it, so only a run's own
 * parts go on and none of the measures: the times are this Worker's (it measures no CPU time), and
 * only this Worker knows that a run ran out of time.
 */
function resultOf(claimed, wallMs, limits) {
  const { status, output, logs, calls, errorCode, errorMessage } = isPlainObject(claimed)
    ? claimed
    : {};
  if (status !== 'ok' && status !== 'error' && status !== 'limit') {
    return failure('error', wallMs, 'crashed', 'the run ended without a result');
  }
  return {
    status,
    output,
    logs,
    calls: typeof calls === 'number' ? Math.min(calls, limits.calls) : calls,
    cpuMs: null,
    wallMs,
    errorCode,
    errorMessage,
  };
}

export default {
  async fetch(request, env) {
    // Fail closed: without a usable secret nothing else runs.
    const secret = env !== null && typeof env === 'object' ? env.SCRIPT_DISPATCH_SECRET : undefined;
    if (
      typeof secret !== 'string' ||
      secret.trim() === '' ||
      encoder.encode(secret).byteLength < MIN_SECRET_BYTES
    ) {
      return refuse(500);
    }
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/run') return refuse(404);
    let bytes;
    try {
      bytes = await readCapped(request);
    } catch {
      return refuse(400);
    }
    if (bytes === null) return refuse(413);
    const signed = await checkSignature(
      request.headers.get(SIGNATURE_HEADER),
      bytes,
      secret,
      new Date(),
    );
    if (!signed) return refuse(401);
    const run = readRun(bytes);
    if (run === null) return refuse(400);

    const { name, input, token, apiBase, limits } = run;
    const started = Date.now();
    const elapsed = () => Date.now() - started;
    try {
      const worker = env.DISPATCHER.get(
        name,
        {},
        {
          limits: { cpuMs: limits.cpuMs, subRequests: limits.calls },
          outbound: { apiHost: new URL(apiBase).hostname },
        },
      );
      // Only the run goes on: never the signature header, the secret or the name.
      const res = await worker.fetch('https://script/run', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ input, token, apiBase, limits, run: run.run }),
        signal: AbortSignal.timeout(limits.wallMs),
      });
      const claimed = JSON.parse(await res.text());
      return answer(resultOf(claimed, elapsed(), limits));
    } catch (error) {
      return answer(failureOf(error, elapsed(), limits));
    }
  },
};
