// The refusals of the fair-use limits in the client (T06CS07, docs/design/part-06.md 4.2,
// "Browser"): a query refused with RATE_LIMITED or TENANT_BUSY is tried again after the seconds
// the refusal names, twice at most; no other error is tried again; a mutation never is; a
// refused write raises one `limits-refused` app event with the code and the quota key; and the
// text of each refusal is in the catalog namespace `limits`. The API client is a fake.
import { readFileSync } from 'node:fs';
import { initI18n } from '@erp/i18n';
import { MutationObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@orpc/client', () => ({ createORPCClient: () => ({}) }));
// The link is a fake that keeps its interceptors, so a call can pass them as `api`'s calls do.
type Interceptor = (options: { next: () => Promise<unknown> }) => Promise<unknown>;
const links = vi.hoisted(() => [] as { interceptors: Interceptor[] }[]);
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    constructor(options: { interceptors: Interceptor[] }) {
      links.push(options);
    }
  },
}));

const { limitsRefusalOf, limitsTextKey, onAppEvent, queryClient } = await import('../src/api.ts');
type Refusal = import('../src/api.ts').LimitsRefusal;

/** An API error as the oRPC client throws it: a code and its data. */
const refused = (code: string, data?: Record<string, unknown>) =>
  Object.assign(new Error(code), { code, data });

/** A call of `api` that the server answers with `error`: it passes the link's interceptors. */
const callFailing = (error: unknown): Promise<unknown> => {
  const [interceptor] = links[0]?.interceptors ?? [];
  if (!interceptor) throw new Error('the API link has no interceptor');
  return interceptor({ next: () => Promise.reject(error) });
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  queryClient.clear();
});

describe('reads refused by a rate limit', () => {
  it('is tried again after retryAfterSeconds, and answered when the second try passes', async () => {
    const queryFn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(refused('RATE_LIMITED', { scope: 'user', retryAfterSeconds: 3 }))
      .mockResolvedValueOnce('ok');
    const result = queryClient.fetchQuery({ queryKey: ['retry-ok'], queryFn });
    await vi.advanceTimersByTimeAsync(0);
    expect(queryFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2999);
    expect(queryFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(queryFn).toHaveBeenCalledTimes(2);
    await expect(result).resolves.toBe('ok');
  });

  it('TENANT_BUSY is tried again too, and at most twice: three tries in all', async () => {
    const queryFn = vi.fn<() => Promise<string>>(() =>
      Promise.reject(refused('TENANT_BUSY', { retryAfterSeconds: 1 })),
    );
    const result = queryClient.fetchQuery({ queryKey: ['retry-busy'], queryFn });
    const outcome = result.then(
      () => 'resolved',
      (error: unknown) => (error as { code: string }).code,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(queryFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(queryFn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(queryFn).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(queryFn).toHaveBeenCalledTimes(3);
    await expect(outcome).resolves.toBe('TENANT_BUSY');
  });

  it('waits a second when the refusal names no seconds', async () => {
    const queryFn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(refused('RATE_LIMITED'))
      .mockResolvedValueOnce('ok');
    const result = queryClient.fetchQuery({ queryKey: ['retry-default'], queryFn });
    await vi.advanceTimersByTimeAsync(999);
    expect(queryFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(queryFn).toHaveBeenCalledTimes(2);
    await expect(result).resolves.toBe('ok');
  });

  it.each(['FORBIDDEN', 'QUOTA_EXCEEDED', 'TENANT_READ_ONLY', 'NOT_FOUND', undefined])(
    'an error with the code %s is not tried again',
    async (code) => {
      const queryFn = vi.fn<() => Promise<string>>(() =>
        Promise.reject(code ? refused(code, { retryAfterSeconds: 1 }) : new Error('network')),
      );
      const outcome = queryClient.fetchQuery({ queryKey: ['no-retry', String(code)], queryFn });
      const settled = outcome.then(
        () => 'resolved',
        () => 'rejected',
      );
      await vi.advanceTimersByTimeAsync(60_000);
      expect(queryFn).toHaveBeenCalledTimes(1);
      await expect(settled).resolves.toBe('rejected');
    },
  );
});

describe('writes refused by a limit', () => {
  /** Runs a mutation that fails with `error`; returns how often it ran and the events raised. */
  async function write(error: unknown) {
    const seen: Refusal[] = [];
    const stop = onAppEvent<Refusal>('limits-refused', (detail) => seen.push(detail));
    const mutationFn = vi.fn<() => Promise<unknown>>(() => callFailing(error));
    await new MutationObserver(queryClient, { mutationFn }).mutate().catch(() => undefined);
    await vi.advanceTimersByTimeAsync(60_000);
    stop();
    return { calls: mutationFn.mock.calls.length, seen };
  }

  it('is never tried again, and RATE_LIMITED raises the event without a key', async () => {
    const { calls, seen } = await write(
      refused('RATE_LIMITED', { scope: 'tenant', retryAfterSeconds: 1 }),
    );
    expect(calls).toBe(1);
    expect(seen).toEqual([{ code: 'RATE_LIMITED' }]);
  });

  it('TENANT_BUSY raises the event once, and is not tried again', async () => {
    const { calls, seen } = await write(refused('TENANT_BUSY', { retryAfterSeconds: 1 }));
    expect(calls).toBe(1);
    expect(seen).toEqual([{ code: 'TENANT_BUSY' }]);
  });

  it('QUOTA_EXCEEDED raises the event with the quota key', async () => {
    const { calls, seen } = await write(
      refused('QUOTA_EXCEEDED', { key: 'records.count', used: 10, limit: 10 }),
    );
    expect(calls).toBe(1);
    expect(seen).toEqual([{ code: 'QUOTA_EXCEEDED', key: 'records.count' }]);
  });

  it('QUOTA_EXCEEDED of a write outside these mutations (the page runtime) raises the event', async () => {
    const seen: Refusal[] = [];
    const stop = onAppEvent<Refusal>('limits-refused', (detail) => seen.push(detail));
    await callFailing(refused('QUOTA_EXCEEDED', { key: 'storage.bytes', used: 5, limit: 5 })).catch(
      () => undefined,
    );
    stop();
    expect(seen).toEqual([{ code: 'QUOTA_EXCEEDED', key: 'storage.bytes' }]);
  });

  it('raises nothing for any other failure', async () => {
    expect((await write(refused('FORBIDDEN'))).seen).toEqual([]);
    expect((await write(new Error('network'))).seen).toEqual([]);
  });

  it('a refused read raises no event (reads are retried, not toasted)', async () => {
    const seen: Refusal[] = [];
    const stop = onAppEvent<Refusal>('limits-refused', (detail) => seen.push(detail));
    const queryFn = vi.fn<() => Promise<string>>(() => Promise.reject(refused('RATE_LIMITED')));
    const settled = queryClient.fetchQuery({ queryKey: ['read-no-event'], queryFn }).catch(() => 0);
    await vi.advanceTimersByTimeAsync(60_000);
    await settled;
    stop();
    expect(seen).toEqual([]);
  });
});

describe('the texts of the refusals', () => {
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;

  it('limitsRefusalOf names the refusals and limitsTextKey their catalog keys', () => {
    expect(limitsRefusalOf(refused('FORBIDDEN'))).toBeUndefined();
    expect(limitsTextKey({ code: 'RATE_LIMITED' })).toBe('limits:rate.write');
    expect(limitsTextKey({ code: 'TENANT_BUSY' })).toBe('limits:rate.write');
    expect(limitsTextKey({ code: 'QUOTA_EXCEEDED', key: 'storage.bytes' })).toBe(
      'limits:quota.storage.bytes',
    );
  });

  it('each key resolves through i18next with the limits namespace loaded', async () => {
    vi.useRealTimers();
    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
    await i18n.loadNamespaces('limits');
    expect(i18n.t('limits:rate.write')).toBe('Too many requests: try again in a few seconds.');
    expect(i18n.t('limits:quota.records.count')).toBe(
      'This workspace has reached its record limit.',
    );
    for (const key of ['quota.storage.bytes', 'quota.ai.tokens_month', 'quota.other']) {
      const text = i18n.t(`limits:${key}`);
      expect([key, text === `limits:${key}` || text === key]).toEqual([key, false]);
    }
    for (const refusal of [
      { code: 'RATE_LIMITED' },
      { code: 'TENANT_BUSY' },
      { code: 'QUOTA_EXCEEDED', key: 'records.count' },
      { code: 'QUOTA_EXCEEDED', key: 'storage.bytes' },
      { code: 'QUOTA_EXCEEDED', key: 'ai.tokens_month' },
    ] as const) {
      const key = limitsTextKey(refusal);
      expect([key, i18n.exists(key)]).toEqual([key, true]);
    }
  });
});
