import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { limitsMode, over } from '../../src/limits/mode.ts';
import { UsageCounters } from '../../src/usage.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const TENANT = '0190a0b0-0000-7000-8000-000000000001';

afterEach(() => vi.restoreAllMocks());

describe('limitsMode', () => {
  it('the tenant limit decides: 1 enforces and 0 observes, whatever the environment', () => {
    expect(limitsMode({ 'limits.enforce': 1 }, {})).toBe('enforce');
    expect(limitsMode({ 'limits.enforce': 1 }, { LIMITS_ENFORCE: '0' })).toBe('enforce');
    expect(limitsMode({ 'limits.enforce': 0 }, { LIMITS_ENFORCE: '1' })).toBe('observe');
  });

  it('without a tenant value LIMITS_ENFORCE=1 enforces, anything else observes', () => {
    expect(limitsMode({}, { LIMITS_ENFORCE: '1' })).toBe('enforce');
    expect(limitsMode({}, { LIMITS_ENFORCE: '0' })).toBe('observe');
    expect(limitsMode({}, { LIMITS_ENFORCE: '' })).toBe('observe');
    expect(limitsMode({}, {})).toBe('observe');
  });

  it('a limits.enforce that is not 0 or 1 is absent', () => {
    expect(limitsMode({ 'limits.enforce': 2 }, { LIMITS_ENFORCE: '1' })).toBe('enforce');
    expect(limitsMode({ 'limits.enforce': 2 }, {})).toBe('observe');
  });

  it('reads process.env by default', () => {
    vi.stubEnv('LIMITS_ENFORCE', '1');
    expect(limitsMode({})).toBe('enforce');
    vi.stubEnv('LIMITS_ENFORCE', '');
    expect(limitsMode({})).toBe('observe');
    vi.unstubAllEnvs();
  });
});

describe('over', () => {
  it('in a request adds over.<key> to its counters and logs the tenant and the key only', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const usage = new UsageCounters();
    over({ usage, tenantId: TENANT }, 'rate.user');
    over({ usage, tenantId: TENANT }, 'rate.user');
    expect(usage.items(TENANT, new Date('2026-03-04T05:06:07Z'))).toEqual([
      { tenantId: TENANT, day: '2026-03-04', metric: 'over.rate.user', value: 2 },
    ]);
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toEqual({
      msg: 'limit.over',
      tenantId: TENANT,
      key: 'rate.user',
    });
  });

  it('outside a request writes one usage_add item for today', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const batches: unknown[] = [];
    await over(
      {
        tenantId: TENANT,
        write: async (b) => void batches.push(b),
        at: new Date('2026-03-04T23:59:59Z'),
      },
      'db.concurrent',
    );
    expect(batches).toEqual([
      [{ tenantId: TENANT, day: '2026-03-04', metric: 'over.db.concurrent', value: 1 }],
    ]);
  });

  it('outside a request a failing writer is logged and swallowed', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      over({ tenantId: TENANT, write: () => Promise.reject(new Error('down')) }, 'import.rows'),
    ).resolves.toBeUndefined();
    await expect(
      over(
        {
          tenantId: TENANT,
          write: () => {
            throw new Error('sync');
          },
        },
        'import.rows',
      ),
    ).resolves.toBeUndefined();
    expect(err).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(2);
  });
});
