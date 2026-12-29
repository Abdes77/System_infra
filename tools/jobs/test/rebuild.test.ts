// T02AS15 review: the command line of `pnpm jobs:rebuild` and the environment it runs in.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { parseRebuildArgs, rebuildEnv } from '../rebuild.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

describe('jobs:rebuild command', () => {
  it('switches the tenant transaction limit off unless TENANT_TX_LIMIT_MS is set', () => {
    expect(rebuildEnv(undefined, {})).toEqual({ TENANT_TX_LIMIT_MS: '0' });
    expect(rebuildEnv(undefined, { TENANT_TX_LIMIT_MS: '' })).toEqual({ TENANT_TX_LIMIT_MS: '0' });
    expect(rebuildEnv(undefined, { TENANT_TX_LIMIT_MS: '60000' })).toEqual({});
    const withTarget = rebuildEnv('test', {});
    expect(withTarget.TENANT_TX_LIMIT_MS).toBe('0');
    expect(Object.values(withTarget).some((v) => v?.endsWith('/erp_test'))).toBe(true);
  });

  it('reads --tenant, --staff and --target, and refuses a tenant id that is not a UUID', () => {
    const id = '0190f3a2-7c1e-7000-8000-000000000001';
    expect(parseRebuildArgs(['--target', 'test', '--tenant', id, '--staff'])).toEqual({
      target: 'test',
      tenantId: id,
      staff: true,
    });
    expect(parseRebuildArgs([`--tenant=${id}`])).toEqual({
      target: undefined,
      tenantId: id,
      staff: false,
    });
    expect(() => parseRebuildArgs(['--tenant', 'not-a-uuid'])).toThrow(/not a tenant id/);
    expect(() => parseRebuildArgs(['--what'])).toThrow(/unknown option/);
  });
});
