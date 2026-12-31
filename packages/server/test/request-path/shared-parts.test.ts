// The pieces the request paths share (T09AS03): the fresh read of the tenant's state beside the
// 30 s cache, `Retry-After` of a busy answer in both forms of the body, the error interceptor and
// the context before anybody is known. No database: `platformApi` is replaced, so reads are
// counted.
import { ERRORS } from '@erp/api-contract';
import { TenantBusyError } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { ORPCError } from '@orpc/server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { baseContext, noGrants } from '../../src/middleware/context.ts';
import { errorResponse, retryAfterOf } from '../../src/middleware/errors.ts';
import { procedureErrors } from '../../src/middleware/procedure-errors.ts';
import { RUNTIME_TTL_MS, runtimeReaderWith } from '../../src/middleware/runtime.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const platform = vi.hoisted(() => ({ tenant_runtime: vi.fn(), billing_state: vi.fn() }));

vi.mock('@erp/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/db')>()),
  platformApi: () => platform,
}));

/** What the two platform functions answer for the one known tenant; a test changes it. */
let row: { status: string; features: string[]; limits: Record<string, number> } | null;

beforeEach(() => {
  row = { status: 'active', features: ['core'], limits: {} };
  platform.tenant_runtime.mockReset().mockImplementation(async () => row);
  platform.billing_state.mockReset().mockImplementation(async () => ({ state: 'active' }));
});

describe('runtimeReaderWith: fresh beside get', () => {
  let time: number;
  const limitsOf = vi.fn(async () => ({ 'rate.tenant': 5 }));
  const reader = () => {
    time = 0;
    limitsOf.mockClear();
    return runtimeReaderWith(limitsOf, () => time);
  };
  const reads = () => [
    platform.tenant_runtime.mock.calls.length,
    limitsOf.mock.calls.length,
    platform.billing_state.mock.calls.length,
  ];

  it('get alone reads once in 30 s', async () => {
    const runtime = reader();
    expect((await runtime.get('t1'))?.features).toEqual(['core']);
    time = RUNTIME_TTL_MS - 1;
    await runtime.get('t1');
    expect(reads()).toEqual([1, 1, 1]);
    time = RUNTIME_TTL_MS;
    await runtime.get('t1');
    expect(reads()).toEqual([2, 2, 2]);
  });

  it('fresh reads although the cache is warm, and get then answers that state unread', async () => {
    const runtime = reader();
    await runtime.get('t1');
    row = { status: 'active', features: ['core', 'api.keys'], limits: {} };
    time = 1_000;
    const fresh = await runtime.fresh('t1');
    expect(fresh?.features).toEqual(['core', 'api.keys']);
    expect(fresh?.limits).toEqual({ 'rate.tenant': 5 });
    expect(reads()).toEqual([2, 2, 2]);
    expect(await runtime.get('t1')).toBe(fresh);
    // The 30 s count from the fresh read, not from the first one.
    time = 1_000 + RUNTIME_TTL_MS - 1;
    expect(await runtime.get('t1')).toBe(fresh);
    expect(reads()).toEqual([2, 2, 2]);
  });

  it('answers null for an unknown tenant and keeps no earlier state of it', async () => {
    const runtime = reader();
    await runtime.get('t1');
    row = null;
    expect(await runtime.fresh('t1')).toBeNull();
    expect(await runtime.get('t1')).toBeNull();
    expect(platform.billing_state).toHaveBeenCalledTimes(1);
  });
});

describe('retryAfterOf', () => {
  const plain = (code: string, status: number): Response =>
    new Response(JSON.stringify({ defined: true, code, status, data: { retryAfterSeconds: 7 } }), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  it('sets Retry-After for a busy answer in the oRPC envelope', async () => {
    const response = errorResponse('TENANT_BUSY', { retryAfterSeconds: 3 });
    await retryAfterOf(response);
    expect(response.headers.get('Retry-After')).toBe('3');
    // Only a copy of the body was read.
    expect(await response.json()).toMatchObject({ json: { code: 'TENANT_BUSY' } });
  });

  it('sets Retry-After for a busy answer as a plain error body', async () => {
    const response = plain('TENANT_BUSY', ERRORS.TENANT_BUSY.status);
    await retryAfterOf(response);
    expect(response.headers.get('Retry-After')).toBe('7');
    expect(await response.json()).toMatchObject({ code: 'TENANT_BUSY' });
  });

  it('does the same for a lost database, in either body', async () => {
    for (const response of [
      errorResponse('SERVICE_UNAVAILABLE', { retryAfterSeconds: 7 }),
      plain('SERVICE_UNAVAILABLE', ERRORS.SERVICE_UNAVAILABLE.status),
    ]) {
      await retryAfterOf(response);
      expect(response.headers.get('Retry-After')).toBe('7');
    }
  });

  it('sets nothing for another refusal of status 429 or a body that is not JSON', async () => {
    for (const response of [
      plain('RATE_LIMITED', 429),
      errorResponse('RATE_LIMITED', { retryAfterSeconds: 7 }),
      new Response('slow down', { status: 429 }),
      new Response('null', { status: 429 }),
    ]) {
      await retryAfterOf(response);
      expect(response.headers.get('Retry-After')).toBeNull();
    }
  });
});

describe('procedureErrors', () => {
  const run = (thrown: unknown, report: (error: unknown, at: object) => unknown) =>
    procedureErrors({ report: report as never })({
      context: { requestId: 'req-1' },
      next: async () => {
        throw thrown;
      },
    });

  it('turns a busy database into TENANT_BUSY and reports nothing', async () => {
    const report = vi.fn();
    await expect(run(new TenantBusyError(4), report)).rejects.toMatchObject({
      code: 'TENANT_BUSY',
      status: 429,
      data: { retryAfterSeconds: 4 },
    });
    expect(report).not.toHaveBeenCalled();
  });

  it('reports what is not a contract error or is 500 or more, and nothing else', async () => {
    const report = vi.fn();
    const broken = new Error('broken');
    const unavailable = new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
    const answer = new ORPCError('NOT_FOUND', { status: 404 });
    await expect(run(broken, report)).rejects.toBe(broken);
    await expect(run(unavailable, report)).rejects.toBe(unavailable);
    await expect(run(answer, report)).rejects.toBe(answer);
    expect(report.mock.calls).toEqual([
      [broken, { requestId: 'req-1' }],
      [unavailable, { requestId: 'req-1' }],
    ]);
  });

  it('is not changed by a reporter that throws, rejects or never answers', async () => {
    const broken = new Error('broken');
    const reporters = [
      () => {
        throw new Error('reporter');
      },
      () => Promise.reject(new Error('reporter')),
      () => new Promise(() => {}),
    ];
    for (const report of reporters) await expect(run(broken, report)).rejects.toBe(broken);
  });
});

describe('baseContext', () => {
  it('has no user, state, access or grant', () => {
    const headers = new Headers();
    const ctx = baseContext({
      requestId: 'req-1',
      scope: 'tenant',
      host: 'acme.test',
      tenant: null,
      headers,
      auth: undefined,
      usage: undefined,
      rateStore: undefined,
    });
    expect(ctx).toEqual({
      requestId: 'req-1',
      scope: 'tenant',
      host: 'acme.test',
      tenant: null,
      user: null,
      actor: { userId: null, staffId: null, requestId: 'req-1' },
      headers,
      auth: undefined,
      features: [],
      limits: {},
      db: null,
      session: null,
      runtime: null,
      config: null,
      schema: null,
      policy: null,
      store: null,
      configVersion: 0,
      attributesHash: '',
      grants: noGrants(),
    });
  });
});
