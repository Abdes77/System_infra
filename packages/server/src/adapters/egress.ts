// Egress adapter (docs/design/part-08.md 2.11 and 4.1): the one way server code reaches the gate
// for outgoing calls. One gate per process from the environment (`egressFromEnv`), or, when
// FAKE_EGRESS_DIR is set (browser suites, local development), a file fake: it runs the same
// `check`, writes `{ request with placeholders, policy }` as one JSON file per call and answers
// from `<FAKE_EGRESS_DIR>/responses.json`, so no call leaves the platform. With the fake set by
// mistake in production nothing leaves either, which fails safe.
//
// responses.json maps `<host><path>` (the path with its placeholders, no query) or `<host>` to
// `{ "status": 200, "headers": { ... }, "body": "text" | <JSON> }`; a call without an entry
// answers `200 {}`.
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type Egress,
  type EgressCallRecord,
  EgressError,
  type EgressPolicy,
  type EgressRequest,
  type EgressResponse,
  egressFromEnv,
  redactSecrets,
  validatePolicy,
} from '@erp/egress';

/** One call the fake received: the request as built (placeholders kept, no secret) and its policy. */
export interface FakeEgressCall {
  id: string;
  at: string;
  request: {
    method: EgressRequest['method'];
    url: string;
    headers: Record<string, string>;
    body?: string;
    /** The names of the secrets handed to the gate; never their values. */
    secretNames: string[];
  };
  policy: EgressPolicy;
}

/** An answer of responses.json. */
export interface FakeEgressResponse {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
}

const PLACEHOLDER = /\{\{secret:([^{}]*)\}\}/g;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;
const FORBIDDEN_HEADERS = new Set(['host', 'connection', 'transfer-encoding', 'upgrade', 'te']);
const MAX_BODY = 262_144;
const RESPONSES = 'responses.json';
const CALL_FILE = /^call-.*\.json$/;

let override: Egress | null = null;
let fromEnv: Egress | null = null;
let sequence = 0;

/** The path of a URL with its placeholders as written, and its host; null when it does not parse. */
function recordOf(url: string, method: EgressRequest['method']): EgressCallRecord | null {
  const token = `zq${randomUUID().replace(/-/g, '')}`;
  const names: string[] = [];
  const marked = url.replace(PLACEHOLDER, (_m, name: string) => {
    names.push(name);
    return `${token}${names.length - 1}x`;
  });
  const restore = (text: string) =>
    text.replace(new RegExp(`${token}(\\d+)x`, 'g'), (_m, i: string) => {
      return `{{secret:${names[Number(i)] ?? ''}}}`;
    });
  let parsed: URL;
  try {
    parsed = new URL(marked);
  } catch {
    return null;
  }
  // A placeholder anywhere but the path and the query is refused, as by the gate.
  const outside = `${parsed.protocol}//${parsed.username}:${parsed.password}@${parsed.host}${parsed.hash}`;
  if (outside.includes(token)) return null;
  return {
    method,
    host: parsed.hostname.toLowerCase().replace(/\.$/, ''),
    path: restore(parsed.pathname),
  };
}

function placeholderNames(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '');
}

function bodyText(body: EgressRequest['body']): string | undefined {
  if (body === undefined) return undefined;
  return typeof body === 'string' ? body : new TextDecoder().decode(body);
}

function bodySize(body: EgressRequest['body']): number {
  if (body === undefined) return 0;
  return typeof body === 'string' ? Buffer.byteLength(body, 'utf8') : body.byteLength;
}

async function readResponses(dir: string): Promise<Record<string, FakeEgressResponse>> {
  let text: string;
  try {
    text = await readFile(join(dir, RESPONSES), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  const parsed = JSON.parse(text) as unknown;
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`egress fake: ${RESPONSES} must be an object`);
  }
  return parsed as Record<string, FakeEgressResponse>;
}

/** The file fake: the checks of the gate without a socket. */
function fakeEgress(dir: string): Egress {
  // The block list is an operator's production setting; the fake never leaves the platform, so
  // it applies the platform's own domains and the policy only (an invalid list is no error here).
  const checker = egressFromEnv({ ...process.env, EGRESS_BLOCKED_HOSTS: undefined });
  return {
    check: (url, policy) => checker.check(url, policy),
    async request(req, policy) {
      const started = Date.now();
      validatePolicy(policy);
      const call = recordOf(req.url, req.method);
      if (call === null) throw new EgressError('host_not_allowed');
      const checked = checker.check(req.url, policy);
      if (!checked.ok) throw new EgressError(checked.code, call);
      const headers = new Map<string, string>();
      for (const [name, value] of Object.entries(req.headers ?? {})) {
        const lower = name.toLowerCase();
        if (
          !HEADER_NAME.test(name) ||
          FORBIDDEN_HEADERS.has(lower) ||
          lower.startsWith('proxy-') ||
          typeof value !== 'string'
        ) {
          throw new EgressError('header_not_allowed', call);
        }
        headers.set(lower, value);
      }
      if (bodySize(req.body) > (policy.maxRequestBytes ?? MAX_BODY)) {
        throw new EgressError('body_too_large', call);
      }
      const secrets = req.secrets ?? {};
      for (const name of [req.url, ...headers.values()].flatMap(placeholderNames)) {
        const value = Object.hasOwn(secrets, name) ? secrets[name] : undefined;
        if (typeof value !== 'string' || value === '')
          throw new EgressError('secret_unknown', call);
      }
      const redact = (text: string) => redactSecrets(text, secrets);
      const body = bodyText(req.body);
      const record: FakeEgressCall = {
        id: randomUUID(),
        at: new Date().toISOString(),
        request: {
          method: req.method,
          url: redact(req.url),
          headers: Object.fromEntries([...headers].map(([name, value]) => [name, redact(value)])),
          ...(body === undefined ? {} : { body: redact(body) }),
          secretNames: Object.keys(secrets).sort(),
        },
        policy,
      };
      await mkdir(dir, { recursive: true });
      sequence += 1;
      const name = `call-${Date.now()}-${String(sequence).padStart(6, '0')}-${record.id}.json`;
      await writeFile(join(dir, name), JSON.stringify(record), 'utf8');

      const responses = await readResponses(dir);
      const key = `${call.host}${call.path}`;
      const answer = (Object.hasOwn(responses, key) ? responses[key] : undefined) ??
        (Object.hasOwn(responses, call.host) ? responses[call.host] : undefined) ?? {
          status: 200,
          body: {},
        };
      const answerBody =
        answer.body === undefined
          ? ''
          : typeof answer.body === 'string'
            ? answer.body
            : JSON.stringify(answer.body);
      const answerHeaders: Record<string, string> = {};
      if (typeof answer.body !== 'string' && answer.body !== undefined) {
        answerHeaders['content-type'] = 'application/json';
      }
      for (const [n, v] of Object.entries(answer.headers ?? {})) {
        answerHeaders[n.toLowerCase()] = redact(String(v));
      }
      return {
        status: answer.status ?? 200,
        headers: answerHeaders,
        body: new TextEncoder().encode(redact(answerBody)),
        address: '0.0.0.0',
        ms: Date.now() - started,
        call,
      } satisfies EgressResponse;
    },
  };
}

/**
 * The gate of this process: the test seam when set, the file fake when FAKE_EGRESS_DIR is set,
 * otherwise one instance from the environment.
 */
export function egress(): Egress {
  if (override) return override;
  const dir = process.env.FAKE_EGRESS_DIR;
  if (dir) return fakeEgress(dir);
  fromEnv ??= egressFromEnv(process.env);
  return fromEnv;
}

/** The calls the fake wrote, oldest first (tests and local development). */
export async function readFakeEgress(
  dir = process.env.FAKE_EGRESS_DIR ?? '',
): Promise<FakeEgressCall[]> {
  if (dir === '') return [];
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => CALL_FILE.test(n)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const out: FakeEgressCall[] = [];
  for (const name of names) {
    try {
      out.push(JSON.parse(await readFile(join(dir, name), 'utf8')) as FakeEgressCall);
    } catch (error) {
      // Another run cleared the folder after the listing.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
  }
  return out;
}

/**
 * Test seam (like `setMockDomains`): the given gate wins over the fake and the environment;
 * `null` removes it. Refused unless APP_ENV is `test`; the `egress-only` check refuses a use
 * outside test folders.
 */
export function setEgressForTests(e: Egress | null): void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('setEgressForTests: only with APP_ENV=test');
  }
  override = e;
}

/**
 * Builds the process's gate now, so an invalid EGRESS_BLOCKED_HOSTS stops the start-up. No-op
 * with the fake.
 */
export function assertEgressConfig(): void {
  if (process.env.FAKE_EGRESS_DIR) return;
  fromEnv = egressFromEnv(process.env);
}
