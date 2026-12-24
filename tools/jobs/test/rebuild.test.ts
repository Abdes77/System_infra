// T02AS15 review: the command line of `pnpm jobs:rebuild` and the environment it runs in.
// TS7BS04: the last line names the region the run served, so nobody takes one region for all.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RebuildOptions } from '../../../packages/jobs/src/rebuild.ts';
import { main, parseRebuildArgs, rebuildEnv } from '../rebuild.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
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

  /** Runs the command with a rebuild that finds two tenants; its lines and what it was asked. */
  async function run(argv: string[], region: string | undefined) {
    // Set, so that the command adds nothing to the environment of this process.
    vi.stubEnv('TENANT_TX_LIMIT_MS', '60000');
    vi.stubEnv('APP_REGION', region);
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line) => void lines.push(String(line)));
    const asked: RebuildOptions[] = [];
    await main(argv, async (options = {}) => {
      asked.push(options);
      options.onTenant?.('t1', 3);
      return { tenants: 2, pointers: 5 };
    });
    return { lines, asked: asked.map(({ role, tenantId }) => ({ role, tenantId })) };
  }

  it('ends with the region it served: the one of APP_REGION, eu when unset, all for --staff', async () => {
    const total = '2 tenant(s), 5 pointer(s)';
    for (const [region, name] of [
      [undefined, 'eu'],
      ['', 'eu'],
      ['eu', 'eu'],
      [' NA ', 'na'],
    ] as const) {
      const { lines, asked } = await run([], region);
      expect(lines).toEqual([
        'jobs:rebuild tenant t1: 3 pointer(s)',
        `jobs:rebuild ok region=${name} (client): ${total}`,
      ]);
      expect(asked).toEqual([{ role: 'client', tenantId: undefined }]);
    }
    const staff = await run(['--staff'], 'na');
    expect(staff.lines.at(-1)).toBe(`jobs:rebuild ok region=all (admin): ${total}`);
    expect(staff.asked).toEqual([{ role: 'admin', tenantId: undefined }]);
  });

  it('names the tenant, and no region, with --tenant', async () => {
    const id = '0190f3a2-7c1e-7000-8000-000000000001';
    const { lines, asked } = await run(['--tenant', id], 'na');
    expect(lines.at(-1)).toBe(`jobs:rebuild ok tenant=${id} (client): 2 tenant(s), 5 pointer(s)`);
    expect(asked).toEqual([{ role: 'client', tenantId: id }]);
  });

  it('refuses an APP_REGION that is no deployment, without printing it, before it rebuilds', async () => {
    for (const region of ['ca', 'postgres://u:secret@h/db']) {
      const error = await run([], region).then(
        () => null,
        (e: Error) => e,
      );
      expect(error?.message).toMatch(/^APP_REGION is no region/);
      expect(error?.message).not.toContain('secret');
    }
  });
});
