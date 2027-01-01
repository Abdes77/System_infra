// The Cloudflare adapter (design part 19, 2.4 and 4.1) against the fake dispatch server, which
// also plays Cloudflare's API. The run's signature is checked by the platform's own verifier of
// incoming-call signatures (hook-signature.ts), not by a copy of the adapter's code.
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { runtimeFiles } from '@erp/script-sdk/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signWebhookBody } from '../../server/src/workflows/hook-signature.ts';
import {
  CLOUDFLARE_COMPATIBILITY_DATE,
  CloudflareApiError,
  createCloudflareSandbox,
  DISPATCH_HEADER,
  RUN_ANSWER_CAP,
  signDispatchBody,
} from '../src/cloudflare.ts';
import {
  deploymentName,
  type RunRequest,
  SandboxUnavailableError,
  type ScriptSandbox,
  ScriptSandboxConfigError,
  sandboxFromEnv,
} from '../src/index.ts';
import { DEFAULT_LIMITS } from '../src/limits.ts';
import { LOCAL_OUTPUT_CAP } from '../src/local.ts';
import { type FakeDispatch, startFakeDispatch } from './fake-dispatch.ts';

const SECRET = randomBytes(32).toString('base64url');
const TOKEN = `cftoken${randomBytes(16).toString('hex')}`;
const ACCOUNT = `acc${randomBytes(8).toString('hex')}`;
const NAMESPACE = 'erp-scripts';
const VARIABLES = [
  'CF_ACCOUNT_ID',
  'CF_API_TOKEN',
  'CF_DISPATCH_NAMESPACE',
  'SCRIPT_DISPATCH_URL',
  'SCRIPT_DISPATCH_SECRET',
] as const;

const freshName = () => deploymentName(randomUUID());
const JS = 'export default async () => 42;\n';

let fake: FakeDispatch;
let env: Record<string, string>;
let sandbox: ScriptSandbox;

function envFor(url: string): Record<string, string> {
  return {
    CF_ACCOUNT_ID: ACCOUNT,
    CF_API_TOKEN: TOKEN,
    CF_DISPATCH_NAMESPACE: NAMESPACE,
    SCRIPT_DISPATCH_URL: url,
    SCRIPT_DISPATCH_SECRET: SECRET,
  };
}

function request(name: string, wallMs = DEFAULT_LIMITS.wallMs): RunRequest {
  return {
    name,
    input: { n: 1 },
    token: 'erps1_run_token',
    apiBase: 'https://tenant.example.test/api',
    limits: { ...DEFAULT_LIMITS, wallMs },
    run: { id: randomUUID(), key: 'k', attempt: 1, trigger: 'test', readOnly: false },
  };
}

const scriptPath = (name: string) =>
  `/accounts/${ACCOUNT}/workers/dispatch/namespaces/${NAMESPACE}/scripts/${name}`;

/** The error a promise rejects with (fails when it resolves). */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected a rejection');
}

/** A port on 127.0.0.1 that nothing listens on. */
async function closedUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((r) => server.close(() => r()));
  return `http://127.0.0.1:${port}`;
}

beforeEach(async () => {
  fake = await startFakeDispatch(SECRET);
  env = envFor(fake.url);
  sandbox = createCloudflareSandbox(env, { apiBase: fake.url, apiTimeoutMs: 300 });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await fake.close();
});

describe('cloudflare deploy', () => {
  it('uploads the metadata and the three modules with the bearer token', async () => {
    const name = freshName();
    await sandbox.deploy(name, JS);
    expect(fake.requests).toHaveLength(1);
    const req = fake.requests[0];
    if (!req) throw new Error('no request');
    expect(req?.method).toBe('PUT');
    expect(req?.path).toBe(scriptPath(name));
    expect(req?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(String(req?.headers['content-type'])).toMatch(/^multipart\/form-data; boundary=/);

    const form = await req.form();
    expect([...form.keys()].sort()).toEqual(['core.mjs', 'metadata', 'script.mjs', 'worker.mjs']);
    expect(JSON.parse(String(form.get('metadata')))).toEqual({
      main_module: 'worker.mjs',
      compatibility_date: CLOUDFLARE_COMPATIBILITY_DATE,
      observability: { enabled: false },
      logpush: false,
    });
    const runtime = runtimeFiles();
    const expected: Record<string, string> = {
      'worker.mjs': runtime['worker.mjs'],
      'core.mjs': runtime['core.mjs'],
      'script.mjs': JS,
    };
    for (const [file, text] of Object.entries(expected)) {
      const part = form.get(file) as File;
      expect(part).toBeInstanceOf(Blob);
      expect(part.name).toBe(file);
      expect(part.type).toBe('application/javascript+module');
      expect(await part.text()).toBe(text);
    }
  });

  it('pins a compatibility date in the past', () => {
    expect(CLOUDFLARE_COMPATIBILITY_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(CLOUDFLARE_COMPATIBILITY_DATE)).toBeLessThan(Date.now());
  });

  it('refuses a redirect and sends nothing to its target', async () => {
    const target = await startFakeDispatch(SECRET);
    try {
      fake.answer(() => ({ status: 302, headers: { location: `${target.url}/elsewhere` } }));
      const err = await rejection(sandbox.deploy(freshName(), JS));
      expect(err).toBeInstanceOf(SandboxUnavailableError);
      expect(target.requests).toHaveLength(0);
    } finally {
      await target.close();
    }
  });

  for (const status of [500, 502, 503, 429]) {
    it(`throws SandboxUnavailableError on ${status}`, async () => {
      fake.answer(() => ({ status, body: { success: false, errors: [] } }));
      expect(await rejection(sandbox.deploy(freshName(), JS))).toBeInstanceOf(
        SandboxUnavailableError,
      );
    });
  }

  it('throws SandboxUnavailableError when the connection drops', async () => {
    fake.answer(() => ({ status: 200, destroy: true }));
    expect(await rejection(sandbox.deploy(freshName(), JS))).toBeInstanceOf(
      SandboxUnavailableError,
    );
  });

  it('throws SandboxUnavailableError when nothing listens', async () => {
    const url = await closedUrl();
    const offline = createCloudflareSandbox(env, { apiBase: url });
    expect(await rejection(offline.deploy(freshName(), JS))).toBeInstanceOf(
      SandboxUnavailableError,
    );
  });

  it('throws SandboxUnavailableError past its timeout', async () => {
    fake.answer(() => ({ status: 200, body: { success: true }, delayMs: 1_500 }));
    expect(await rejection(sandbox.deploy(freshName(), JS))).toBeInstanceOf(
      SandboxUnavailableError,
    );
  });

  it("throws Cloudflare's error codes on a 4xx, never the token or its text", async () => {
    fake.answer((req) => ({
      status: 400,
      body: {
        success: false,
        errors: [
          { code: 10021, message: `bad script, header was ${req.headers.authorization}` },
          { code: 10068, message: 'other' },
        ],
      },
    }));
    const err = await rejection(sandbox.deploy(freshName(), JS));
    expect(err).toBeInstanceOf(CloudflareApiError);
    expect(err).not.toBeInstanceOf(SandboxUnavailableError);
    expect((err as CloudflareApiError).codes).toEqual([10021, 10068]);
    expect((err as CloudflareApiError).status).toBe(400);
    const message = (err as Error).message;
    expect(message).toContain('10021');
    expect(message).not.toContain(TOKEN);
    expect(message).not.toContain('bad script');
  });

  for (const [label, answer] of [
    ['a 2xx with success false', { status: 200, body: { success: false, errors: [{ code: 1 }] } }],
    ['a 2xx without JSON', { status: 200, body: 'ok' }],
    ['a 2xx with no body', { status: 204 }],
    ['a 3xx without a location', { status: 304 }],
  ] as const) {
    it(`never reads ${label} as success`, async () => {
      fake.answer(() => answer);
      expect(await rejection(sandbox.deploy(freshName(), JS))).toBeInstanceOf(CloudflareApiError);
    });
  }

  it('refuses a name that deploymentName did not make, sending nothing', async () => {
    expect(await rejection(sandbox.deploy('../other', JS))).toBeInstanceOf(TypeError);
    expect(fake.requests).toHaveLength(0);
  });
});

describe('cloudflare remove', () => {
  it('sends DELETE of the same path with the bearer token', async () => {
    const name = freshName();
    await sandbox.remove(name);
    expect(fake.requests[0]?.method).toBe('DELETE');
    expect(fake.requests[0]?.path).toBe(scriptPath(name));
    expect(fake.requests[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('treats 404 as success', async () => {
    fake.answer(() => ({ status: 404, body: { success: false, errors: [{ code: 10007 }] } }));
    await expect(sandbox.remove(freshName())).resolves.toBeUndefined();
  });

  it('throws on a 4xx other than 404 and is unavailable on a 5xx or a redirect', async () => {
    fake.answer(() => ({ status: 403, body: { success: false, errors: [{ code: 10000 }] } }));
    expect(await rejection(sandbox.remove(freshName()))).toBeInstanceOf(CloudflareApiError);
    fake.answer(() => ({ status: 503 }));
    expect(await rejection(sandbox.remove(freshName()))).toBeInstanceOf(SandboxUnavailableError);
    const target = await startFakeDispatch(SECRET);
    try {
      fake.answer(() => ({ status: 307, headers: { location: target.url } }));
      expect(await rejection(sandbox.remove(freshName()))).toBeInstanceOf(SandboxUnavailableError);
      expect(target.requests).toHaveLength(0);
    } finally {
      await target.close();
    }
  });
});

describe('cloudflare run', () => {
  const answer = {
    status: 'ok',
    output: { answer: 42 },
    logs: ['hello'],
    calls: 2,
    cpuMs: 3,
    wallMs: 12,
    hosts: [],
  };

  it('posts the request, signed so the platform verifier accepts it', async () => {
    fake.answer(() => ({ status: 200, body: answer }));
    const req = request(freshName());
    const result = await sandbox.run(req);
    expect(result).toEqual({
      status: 'ok',
      output: { answer: 42 },
      logs: ['hello'],
      calls: 2,
      cpuMs: 3,
      wallMs: 12,
    });
    const sent = fake.requests[0];
    if (!sent) throw new Error('no request');
    expect(sent?.method).toBe('POST');
    expect(sent?.path).toBe('/run');
    expect(sent?.headers['content-type']).toBe('application/json');
    expect(sent?.text).toBe(JSON.stringify(req));
    expect(sent?.headers[DISPATCH_HEADER]).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    expect(sent?.signature?.ok).toBe(true);
    // The oracle refuses the same header over a changed body.
    expect(fake.verify(sent, sent.text.replace('erps1_run_token', 'erps1_run_tokeX'))).toEqual({
      ok: false,
      reason: 'mismatch',
    });
    expect(fake.verify(sent, `${sent.text} `).ok).toBe(false);
  });

  it('signs as signWebhookBody of the platform does', () => {
    const now = new Date('2026-12-17T10:00:00Z');
    expect(signDispatchBody(SECRET, '{"a":1}', now)).toBe(signWebhookBody(SECRET, '{"a":1}', now));
  });

  it('fills wallMs it measured and cpuMs null when the answer has none', async () => {
    fake.answer(() => ({
      status: 200,
      body: { status: 'error', logs: [], calls: 0, errorCode: 'x' },
    }));
    const result = await sandbox.run(request(freshName()));
    expect(result.status).toBe('error');
    expect(result.errorCode).toBe('x');
    expect(result.cpuMs).toBeNull();
    expect(typeof result.wallMs).toBe('number');
    expect(result.wallMs).toBeGreaterThanOrEqual(0);
  });

  it('keeps its own limits for logs, calls and texts the script may have written', async () => {
    const lines = Array.from({ length: 450 }, () => 'L'.repeat(2000));
    fake.answer(() => ({
      status: 200,
      body: { ...answer, calls: 999, logs: lines, errorCode: 'x', errorMessage: 'y' },
    }));
    const req = request(freshName());
    const result = await sandbox.run(req);
    expect(result.calls).toBe(req.limits.calls);
    expect(result.logs).toHaveLength(9);
    expect(result.logs.at(-1)).toBe('[log truncated]');
    expect(result.errorCode).toBeUndefined();
    expect(result.errorMessage).toBeUndefined();

    fake.answer(() => ({
      status: 200,
      body: {
        ...answer,
        status: 'error',
        errorCode: 'E'.repeat(9000),
        errorMessage: 'M'.repeat(9000),
        logs: Array.from({ length: 250 }, (_, i) => String(i)),
      },
    }));
    const failed = await sandbox.run(request(freshName()));
    expect(failed.output).toBeUndefined();
    expect(failed.errorCode).toBe('script_error');
    expect(failed.errorMessage).toBe('M'.repeat(500));
    expect(failed.logs).toHaveLength(201);
    expect(failed.logs.at(-1)).toBe('[log truncated]');

    fake.answer(() => ({ status: 200, body: { ...answer, output: 'x'.repeat(1_048_576) } }));
    expect(await sandbox.run(request(freshName()))).toMatchObject({
      status: 'limit',
      errorCode: 'output_too_large',
    });
  });

  it('posts to <SCRIPT_DISPATCH_URL>/run when the URL has a path', async () => {
    fake.answer(() => ({ status: 200, body: answer }));
    const withPath = createCloudflareSandbox(
      { ...env, SCRIPT_DISPATCH_URL: `${fake.url}/dispatch/` },
      { apiBase: fake.url },
    );
    await withPath.run(request(freshName()));
    expect(fake.requests[0]?.path).toBe('/dispatch/run');
    expect(fake.requests[0]?.signature?.ok).toBe(true);
  });

  for (const status of [400, 401, 403, 404, 413]) {
    it(`answers sandbox_refused on ${status}`, async () => {
      fake.answer(() => ({ status, body: answer }));
      const result = await sandbox.run(request(freshName()));
      expect(result.status).toBe('error');
      expect(result.errorCode).toBe('sandbox_refused');
      expect(result.output).toBeUndefined();
    });
  }

  for (const status of [500, 502, 503, 429]) {
    it(`throws SandboxUnavailableError on ${status}`, async () => {
      fake.answer(() => ({ status, body: answer }));
      expect(await rejection(sandbox.run(request(freshName())))).toBeInstanceOf(
        SandboxUnavailableError,
      );
    });
  }

  it('throws SandboxUnavailableError on a dropped connection or nothing listening', async () => {
    fake.answer(() => ({ status: 200, destroy: true }));
    expect(await rejection(sandbox.run(request(freshName())))).toBeInstanceOf(
      SandboxUnavailableError,
    );
    const offline = createCloudflareSandbox({ ...env, SCRIPT_DISPATCH_URL: await closedUrl() });
    expect(await rejection(offline.run(request(freshName())))).toBeInstanceOf(
      SandboxUnavailableError,
    );
  });

  it('waits wallMs + 2,000 ms and no longer', async () => {
    fake.answer(() => ({ status: 200, body: answer, delayMs: 1_000 }));
    expect((await sandbox.run(request(freshName(), 50))).status).toBe('ok');
    fake.answer(() => ({ status: 200, body: answer, delayMs: 2_700 }));
    const started = Date.now();
    expect(await rejection(sandbox.run(request(freshName(), 50)))).toBeInstanceOf(
      SandboxUnavailableError,
    );
    expect(Date.now() - started).toBeLessThan(2_600);
  });

  it('refuses a redirect and sends nothing to its target', async () => {
    const target = await startFakeDispatch(SECRET);
    try {
      target.answer(() => ({ status: 200, body: answer }));
      fake.answer(() => ({ status: 302, headers: { location: `${target.url}/run` } }));
      expect(await rejection(sandbox.run(request(freshName())))).toBeInstanceOf(
        SandboxUnavailableError,
      );
      expect(target.requests).toHaveLength(0);
    } finally {
      await target.close();
    }
  });

  for (const [label, body] of [
    ['text that is not JSON', 'not json'],
    ['an empty object', {}],
    ['an array', [answer]],
    ['an unknown status', { ...answer, status: 'done' }],
    ['logs that are not strings', { ...answer, logs: [1] }],
    ['negative calls', { ...answer, calls: -1 }],
    ['a cpuMs that is text', { ...answer, cpuMs: '3' }],
    ['an errorCode that is a number', { ...answer, errorCode: 7 }],
  ] as const) {
    it(`answers crashed for ${label}`, async () => {
      fake.answer(() => ({ status: 200, body }));
      const result = await sandbox.run(request(freshName()));
      expect(result.status).toBe('error');
      expect(result.errorCode).toBe('crashed');
    });
  }

  it('reads at most 1.1 MB of the answer', async () => {
    expect(RUN_ANSWER_CAP).toBe(LOCAL_OUTPUT_CAP);
    fake.answer(() => ({
      status: 200,
      body: { ...answer, output: 'x'.repeat(RUN_ANSWER_CAP) },
    }));
    const result = await sandbox.run(request(freshName()));
    expect(result.status).toBe('limit');
    expect(result.errorCode).toBe('output_too_large');
    expect(result.output).toBeUndefined();
  });
});

describe('cloudflare configuration', () => {
  const calls = (s: ScriptSandbox) => [
    () => s.deploy(freshName(), JS),
    () => s.run(request(freshName())),
    () => s.remove(freshName()),
  ];

  function expectConfigError(err: unknown, variable: string, values: string[]) {
    expect(err).toBeInstanceOf(ScriptSandboxConfigError);
    const message = (err as Error).message;
    expect(message).toContain(variable);
    for (const value of values) {
      if (value.trim() !== '') expect(message).not.toContain(value);
    }
  }

  for (const variable of VARIABLES) {
    for (const missing of [undefined, '', '   ']) {
      it(`refuses ${variable} ${JSON.stringify(missing)} at the first use, not at construction`, async () => {
        const partial: Record<string, string | undefined> = { ...env, [variable]: missing };
        const s = createCloudflareSandbox(partial, { apiBase: fake.url });
        expect(s.kind).toBe('cloudflare');
        for (const call of calls(s)) {
          expectConfigError(await rejection(call()), variable, Object.values(env));
        }
        expect(fake.requests).toHaveLength(0);
      });
    }
  }

  it('refuses a dispatch secret under 32 bytes without naming it', async () => {
    const short = 'k'.repeat(31);
    const s = createCloudflareSandbox(
      { ...env, SCRIPT_DISPATCH_SECRET: short },
      { apiBase: fake.url },
    );
    for (const call of calls(s)) {
      expectConfigError(await rejection(call()), 'SCRIPT_DISPATCH_SECRET', [short, TOKEN]);
    }
    expect(fake.requests).toHaveLength(0);
  });

  it('takes a secret of exactly 32 bytes, counted in UTF-8', async () => {
    const s = createCloudflareSandbox(
      { ...env, SCRIPT_DISPATCH_SECRET: 'é'.repeat(16) },
      { apiBase: fake.url },
    );
    await expect(s.deploy(freshName(), JS)).resolves.toBeUndefined();
  });

  for (const url of [
    'not a url',
    'http://dispatch.example.test',
    'ftp://dispatch.example.test',
    'https://user:pass@dispatch.example.test',
    'https://dispatch.example.test/?x=1',
    'https://dispatch.example.test/#f',
  ]) {
    it(`refuses SCRIPT_DISPATCH_URL ${JSON.stringify(url)} without its value`, async () => {
      const s = createCloudflareSandbox(
        { ...env, SCRIPT_DISPATCH_URL: url },
        { apiBase: fake.url },
      );
      expectConfigError(await rejection(s.run(request(freshName()))), 'SCRIPT_DISPATCH_URL', [
        url,
        'dispatch.example.test',
      ]);
    });
  }

  for (const [variable, value] of [
    ['CF_ACCOUNT_ID', 'acc/../x'],
    ['CF_DISPATCH_NAMESPACE', 'ns?x=1'],
    ['CF_API_TOKEN', 'two words'],
  ] as const) {
    it(`refuses a malformed ${variable} without its value`, async () => {
      const s = createCloudflareSandbox({ ...env, [variable]: value }, { apiBase: fake.url });
      expectConfigError(await rejection(s.deploy(freshName(), JS)), variable, [value]);
      expect(fake.requests).toHaveLength(0);
    });
  }
});

describe('sandboxFromEnv with SCRIPT_SANDBOX=cloudflare', () => {
  for (const kind of ['cloudflare', ' Cloudflare']) {
    it(`builds it for ${JSON.stringify(kind)} without the variables and fails at the first use`, async () => {
      const s = sandboxFromEnv({ SCRIPT_SANDBOX: kind });
      expect(s.kind).toBe('cloudflare');
      for (const call of [
        () => s.deploy(freshName(), JS),
        () => s.run(request(freshName())),
        () => s.remove(freshName()),
      ]) {
        expect(await rejection(call())).toBeInstanceOf(ScriptSandboxConfigError);
      }
    });

    it(`builds it for ${JSON.stringify(kind)} with the variables, calling Cloudflare's fixed host`, async () => {
      const seen: { url: string; init: RequestInit | undefined }[] = [];
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        seen.push({ url: String(url), init });
        return new Response(JSON.stringify({ success: true, result: {} }), { status: 200 });
      });
      // No variable moves the API base: a deployment cannot point the token at another host.
      const s = sandboxFromEnv({
        SCRIPT_SANDBOX: kind,
        ...env,
        CF_API_BASE: fake.url,
        CLOUDFLARE_API_BASE: fake.url,
        CLOUDFLARE_API_URL: fake.url,
      });
      expect(s.kind).toBe('cloudflare');
      const name = freshName();
      await s.deploy(name, JS);
      await s.remove(name);
      expect(seen.map((c) => [c.init?.method, c.url])).toEqual([
        ['PUT', `https://api.cloudflare.com/client/v4${scriptPath(name)}`],
        ['DELETE', `https://api.cloudflare.com/client/v4${scriptPath(name)}`],
      ]);
      for (const c of seen) expect(c.init?.redirect).toBe('error');
      expect(fake.requests).toHaveLength(0);
    });
  }
});
