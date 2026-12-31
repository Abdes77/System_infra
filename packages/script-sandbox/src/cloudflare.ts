// The Cloudflare Workers for Platforms sandbox (design part 19, 2.4 and 4.1). A deployment is a
// user Worker in the operator's dispatch namespace made of three ES modules: `worker.mjs` (the
// entry) and `core.mjs` of the runtime, and the compiled `script.mjs`. A run is one signed POST to
// the operator's dispatch Worker (`SCRIPT_DISPATCH_URL`), which checks the signature and hands the
// request to the user Worker of that name.
//
// The request shapes were checked against Cloudflare's own published code (T19AS07): the npm
// package `cloudflare` 7.5.0 (Apache-2.0, generated from Cloudflare's OpenAPI description,
// `resources/workers-for-platforms/dispatch/namespaces/scripts`: the PUT and DELETE path, the
// `metadata` members `main_module`, `compatibility_date`, `logpush` and `observability.enabled`,
// the module type `application/javascript+module`) and `wrangler` 4.175.0 (MIT OR Apache-2.0,
// its upload form: the `metadata` part as JSON text and one part per module named by its file
// name). Nothing was copied from either; neither is a dependency.
//
// Every call is a global `fetch` to a fixed vendor host (api.cloudflare.com) or to the operator's
// dispatch URL from the environment, never a host a tenant chooses (tools/checks/egress-allow.json).
// Redirects are refused. No error message carries the value of a variable, the token or the secret.
import { createHmac } from 'node:crypto';
import type { Json } from '@erp/script-sdk';
import { runtimeFiles } from '@erp/script-sdk/runtime';
import { boundedResult, type RunClaim } from './claims.ts';
import {
  type RunRequest,
  type RunResult,
  SandboxUnavailableError,
  type ScriptSandbox,
  ScriptSandboxConfigError,
} from './types.ts';

type Env = Record<string, string | undefined>;

/** Cloudflare's API; changed only by the test options of the factory, never by a variable. */
export const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4';
/** The Workers runtime version every deployment targets (pinned; change it with a test run). */
export const CLOUDFLARE_COMPATIBILITY_DATE = '2026-11-01';
/** The header that carries the run's signature, the scheme of `x-erp-signature`. */
export const DISPATCH_HEADER = 'x-erp-dispatch';
/** The longest wait for Cloudflare's API on deploy and remove. */
export const CLOUDFLARE_API_TIMEOUT_MS = 30_000;
/** What the platform waits beyond a run's wall-clock limit. */
export const RUN_TIMEOUT_MARGIN_MS = 2_000;
/** What is read of the dispatch Worker's answer (1.1 MB, the cap of the local stand-in). */
export const RUN_ANSWER_CAP = 1_153_434;
/** What is read of an answer of Cloudflare's API. */
const API_ANSWER_CAP = 262_144;
/** The shortest dispatch secret, in bytes. */
export const DISPATCH_SECRET_MIN_BYTES = 32;
const MODULE_TYPE = 'application/javascript+module';
/** A deployment name as `deploymentName` makes it. */
const NAME = /^erp-s-[0-9a-f]{32}$/;
/** An account id or a namespace name: one path segment, nothing to escape. */
const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const STATUSES = new Set(['ok', 'error', 'timeout', 'limit']);
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

const VARIABLES = [
  'CF_ACCOUNT_ID',
  'CF_API_TOKEN',
  'CF_DISPATCH_NAMESPACE',
  'SCRIPT_DISPATCH_URL',
  'SCRIPT_DISPATCH_SECRET',
] as const;

/** Test-only options: the fake dispatch server plays Cloudflare's API at `apiBase`. */
export interface CloudflareSandboxOptions {
  apiBase?: string;
  /** The wait for Cloudflare's API (default 30 s). */
  apiTimeoutMs?: number;
}

interface Config {
  accountId: string;
  token: string;
  namespace: string;
  runUrl: string;
  secret: string;
}

/** Cloudflare refused a deploy or a remove (a 4xx): its error codes, never its text. */
export class CloudflareApiError extends Error {
  readonly status: number;
  readonly codes: number[];
  constructor(action: string, status: number, codes: number[]) {
    super(
      `Cloudflare refused the ${action} (HTTP ${status}${codes.length > 0 ? `; error codes ${codes.join(', ')}` : ''})`,
    );
    this.name = 'CloudflareApiError';
    this.status = status;
    this.codes = codes;
  }
}

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`, the scheme of `x-erp-signature`. */
export function signDispatchBody(secret: string, body: string, now: Date): string {
  const t = Math.floor(now.getTime() / 1000);
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`, 'utf8').digest('hex');
  return `t=${t},v1=${v1}`;
}

function readConfig(env: Env): Config {
  const value = (name: (typeof VARIABLES)[number]): string => {
    const raw = env[name];
    if (typeof raw !== 'string' || raw.trim() === '') {
      throw new ScriptSandboxConfigError(`SCRIPT_SANDBOX=cloudflare needs ${name}`);
    }
    return raw;
  };
  const accountId = value('CF_ACCOUNT_ID').trim();
  const token = value('CF_API_TOKEN').trim();
  const namespace = value('CF_DISPATCH_NAMESPACE').trim();
  const dispatchUrl = value('SCRIPT_DISPATCH_URL').trim();
  const secret = value('SCRIPT_DISPATCH_SECRET');
  if (!SEGMENT.test(accountId)) {
    throw new ScriptSandboxConfigError('CF_ACCOUNT_ID is not an account id');
  }
  if (!SEGMENT.test(namespace)) {
    throw new ScriptSandboxConfigError('CF_DISPATCH_NAMESPACE is not a namespace name');
  }
  if (/\s/.test(token)) {
    throw new ScriptSandboxConfigError('CF_API_TOKEN is not a token');
  }
  if (Buffer.byteLength(secret, 'utf8') < DISPATCH_SECRET_MIN_BYTES) {
    throw new ScriptSandboxConfigError(
      `SCRIPT_DISPATCH_SECRET must be at least ${DISPATCH_SECRET_MIN_BYTES} bytes`,
    );
  }
  let url: URL;
  try {
    url = new URL(dispatchUrl);
  } catch {
    throw new ScriptSandboxConfigError('SCRIPT_DISPATCH_URL is not a URL');
  }
  const secure =
    url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname));
  if (
    !secure ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new ScriptSandboxConfigError(
      'SCRIPT_DISPATCH_URL must be an https URL without credentials, query or fragment',
    );
  }
  const runUrl = `${url.origin}${url.pathname.replace(/\/+$/, '')}/run`;
  return { accountId, token, namespace, runUrl, secret };
}

function checkName(name: unknown): string {
  if (typeof name !== 'string' || !NAME.test(name)) {
    throw new TypeError('a deployment name is "erp-s-" and 32 lower-case hex digits');
  }
  return name;
}

/** The body as text, or undefined past `cap` bytes (the rest is not read). */
async function readCapped(res: Response, cap: number): Promise<string | undefined> {
  if (res.body === null) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel().catch(() => {});
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Drops an unread body so the connection is released. */
async function discard(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => {});
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Cloudflare's error codes of an answer `{ errors: [{ code }] }`; non-numbers are dropped. */
function errorCodes(text: string | undefined): number[] {
  if (text === undefined) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isPlainObject(parsed) || !Array.isArray(parsed.errors)) return [];
  return parsed.errors
    .map((e: unknown) => (isPlainObject(e) ? e.code : undefined))
    .filter((c): c is number => typeof c === 'number' && Number.isInteger(c))
    .slice(0, 20);
}

/** A 5xx or a 429 is transient: the caller may try again later. */
const transient = (status: number): boolean => status >= 500 || status === 429;

const nonNegative = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * The dispatch Worker's answer as a RunResult, or undefined when it is not one. Its times are the
 * Worker's own; the rest is what the script's process answered, taken within the run's limits.
 */
function toRunResult(
  value: unknown,
  limits: RunRequest['limits'],
  measuredWallMs: number,
): RunResult | undefined {
  if (!isPlainObject(value)) return undefined;
  const { status, logs, calls, cpuMs, wallMs, errorCode, errorMessage } = value;
  if (typeof status !== 'string' || !STATUSES.has(status)) return undefined;
  if (!Array.isArray(logs) || !logs.every((l) => typeof l === 'string')) return undefined;
  if (!nonNegative(calls) || !Number.isInteger(calls)) return undefined;
  if (cpuMs !== undefined && cpuMs !== null && !nonNegative(cpuMs)) return undefined;
  if (wallMs !== undefined && !nonNegative(wallMs)) return undefined;
  if (errorCode !== undefined && typeof errorCode !== 'string') return undefined;
  if (errorMessage !== undefined && typeof errorMessage !== 'string') return undefined;
  const claim: RunClaim = {
    status: status as RunResult['status'],
    logs,
    calls,
    errorCode,
    errorMessage,
  };
  if (value.output !== undefined) claim.output = value.output as Json;
  const measured = { cpuMs: cpuMs ?? null, wallMs: wallMs ?? measuredWallMs };
  return boundedResult(claim, limits, measured);
}

function failure(
  status: RunResult['status'],
  wallMs: number,
  errorCode: string,
  errorMessage: string,
): RunResult {
  return { status, logs: [], calls: 0, cpuMs: null, wallMs, errorCode, errorMessage };
}

/**
 * The Cloudflare sandbox. The variables are read now but checked at the first `deploy`, `run` or
 * `remove` (a missing or short one rejects that call with ScriptSandboxConfigError), so building
 * it never throws. `opts` is for tests only.
 */
export function createCloudflareSandbox(
  env: Env,
  opts: CloudflareSandboxOptions = {},
): ScriptSandbox {
  const snapshot: Env = {};
  for (const name of VARIABLES) snapshot[name] = env[name];
  const apiBase = (opts.apiBase ?? CLOUDFLARE_API_BASE).replace(/\/+$/, '');
  const apiTimeoutMs = opts.apiTimeoutMs ?? CLOUDFLARE_API_TIMEOUT_MS;

  const scriptUrl = (config: Config, name: string): string =>
    `${apiBase}/accounts/${config.accountId}/workers/dispatch/namespaces/${config.namespace}/scripts/${name}`;

  /** One call of Cloudflare's API; a network failure, a timeout or a refused redirect is transient. */
  async function callApi(
    action: string,
    url: string,
    init: { method: string; token: string; body?: FormData },
  ): Promise<Response> {
    try {
      return await fetch(url, {
        method: init.method,
        headers: { authorization: `Bearer ${init.token}` },
        body: init.body,
        redirect: 'error',
        signal: AbortSignal.timeout(apiTimeoutMs),
      });
    } catch {
      throw new SandboxUnavailableError(
        `the Cloudflare API could not be reached for the ${action}`,
      );
    }
  }

  /** A 2xx answer with `success: true` passes; a 5xx is transient; anything else is refused. */
  async function settle(action: string, res: Response): Promise<void> {
    if (transient(res.status)) {
      await discard(res);
      throw new SandboxUnavailableError(
        `the Cloudflare API failed the ${action} (HTTP ${res.status})`,
      );
    }
    let text: string | undefined;
    try {
      text = await readCapped(res, API_ANSWER_CAP);
    } catch {
      throw new SandboxUnavailableError(`the Cloudflare API answer to the ${action} was cut off`);
    }
    if (res.status >= 200 && res.status < 300) {
      let parsed: unknown;
      try {
        parsed = text === undefined ? undefined : JSON.parse(text);
      } catch {
        parsed = undefined;
      }
      if (isPlainObject(parsed) && parsed.success === true) return;
    }
    throw new CloudflareApiError(action, res.status, errorCodes(text));
  }

  async function deploy(name: string, js: string): Promise<void> {
    const config = readConfig(snapshot);
    checkName(name);
    if (typeof js !== 'string') throw new TypeError('the script code is a string');
    const runtime = runtimeFiles();
    const form = new FormData();
    form.set(
      'metadata',
      JSON.stringify({
        main_module: 'worker.mjs',
        compatibility_date: CLOUDFLARE_COMPATIBILITY_DATE,
        // Logging off (decision 018): the provider keeps no console output of a script.
        observability: { enabled: false },
        logpush: false,
      }),
    );
    const modules: [string, string][] = [
      ['worker.mjs', runtime['worker.mjs']],
      ['core.mjs', runtime['core.mjs']],
      ['script.mjs', js],
    ];
    for (const [file, text] of modules) {
      form.set(file, new Blob([text], { type: MODULE_TYPE }), file);
    }
    const res = await callApi('deployment', scriptUrl(config, name), {
      method: 'PUT',
      token: config.token,
      body: form,
    });
    await settle('deployment', res);
  }

  async function remove(name: string): Promise<void> {
    const config = readConfig(snapshot);
    checkName(name);
    const res = await callApi('removal', scriptUrl(config, name), {
      method: 'DELETE',
      token: config.token,
    });
    if (res.status === 404) {
      await discard(res);
      return;
    }
    await settle('removal', res);
  }

  async function run(req: RunRequest): Promise<RunResult> {
    const config = readConfig(snapshot);
    checkName(req?.name);
    const wallLimit = req.limits?.wallMs;
    if (!nonNegative(wallLimit)) throw new TypeError('a run needs limits.wallMs');
    const body = JSON.stringify(req);
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const unavailable = (why: string) =>
      new SandboxUnavailableError(`the script dispatch Worker ${why}`);

    let res: Response;
    try {
      res = await fetch(config.runUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [DISPATCH_HEADER]: signDispatchBody(config.secret, body, new Date()),
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(wallLimit + RUN_TIMEOUT_MARGIN_MS),
      });
    } catch {
      throw unavailable('could not be reached');
    }
    if (transient(res.status)) {
      await discard(res);
      throw unavailable(`failed (HTTP ${res.status})`);
    }
    if (res.status !== 200) {
      await discard(res);
      return failure(
        'error',
        elapsed(),
        'sandbox_refused',
        `the script dispatch Worker refused the run (HTTP ${res.status})`,
      );
    }
    let text: string | undefined;
    try {
      text = await readCapped(res, RUN_ANSWER_CAP);
    } catch {
      throw unavailable('answer was cut off');
    }
    const wallMs = elapsed();
    if (text === undefined) {
      return failure(
        'limit',
        wallMs,
        'output_too_large',
        `the run answered more than ${RUN_ANSWER_CAP} bytes`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    return (
      toRunResult(parsed, req.limits, wallMs) ??
      failure('error', wallMs, 'crashed', 'the script dispatch Worker answered no run result')
    );
  }

  return { kind: 'cloudflare', deploy, run, remove };
}
