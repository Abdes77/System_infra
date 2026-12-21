// T06AS03: the command line of `pnpm feed:reset`, and `--tenant` raising the feed's epoch of that
// tenant only (against the test database of `.env.test`, which the command reads when no
// `--target` is given). `--all` walks every active tenant of the shared database, so only the
// gate's command runs it, never this file.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../../packages/db/src/contract.ts';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb, readChanges } from '../../packages/db/src/index.ts';
import { createTestTenant, purgeTenant } from '../../packages/db/src/testing.ts';
import { main, parseFeedResetArgs } from './feed-reset.mjs';

async function run(argv: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, {
    out: (l: string) => out.push(l),
    err: (l: string) => err.push(l),
  });
  return { code, out, err };
}

const epochOf = (tenantId: string): Promise<number> =>
  getTenantDb(tenantId, 'client').read(async (tx) => (await readChanges(tx, 0n)).epoch);

describe('feed:reset command line', () => {
  it('reads --all, --tenant and --target, and ignores a lone --', () => {
    const id = newId();
    expect(parseFeedResetArgs(['--', '--all'])).toEqual({
      all: true,
      tenantId: undefined,
      target: undefined,
    });
    expect(parseFeedResetArgs(['--all', '--target', 'test'])).toEqual({
      all: true,
      tenantId: undefined,
      target: 'test',
    });
    expect(parseFeedResetArgs(['--', '--tenant', id.toUpperCase(), '--target=split'])).toEqual({
      all: false,
      tenantId: id,
      target: 'split',
    });
  });

  it('refuses a command line without exactly one of --all and --tenant, or with anything else', () => {
    const id = newId();
    expect(() => parseFeedResetArgs([])).toThrow(/usage/);
    expect(() => parseFeedResetArgs(['--'])).toThrow(/usage/);
    expect(() => parseFeedResetArgs(['--all', '--tenant', id])).toThrow(/exclude each other/);
    expect(() => parseFeedResetArgs(['--tenant', 'acme'])).toThrow(/not a tenant id/);
    expect(() => parseFeedResetArgs(['--tenant'])).toThrow();
    expect(() => parseFeedResetArgs(['--all', 'now'])).toThrow(/unexpected argument "now"/);
    expect(() => parseFeedResetArgs(['--all', '--force'])).toThrow(/--force/);
    expect(() => parseFeedResetArgs(['--all', '--target'])).toThrow();
  });

  it('exits 1 with the reason on a bad command line or an unknown target, raising nothing', async () => {
    for (const argv of [[], ['--tenant', 'acme'], ['--all', '--target', 'nowhere']]) {
      const r = await run(argv);
      expect(r.code).toBe(1);
      expect(r.out).toEqual([]);
      expect(r.err).toHaveLength(1);
      expect(r.err[0]).toMatch(/^feed:reset: /);
    }
  });
});

describe('feed:reset --tenant', () => {
  let target: TestTenant;
  let other: TestTenant;
  beforeAll(async () => {
    target = await createTestTenant();
    other = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(target.tenantId);
    await purgeTenant(other.tenantId);
  });

  it("raises that tenant's epoch only", async () => {
    expect(await epochOf(target.tenantId)).toBe(1);
    const first = await run(['--', '--tenant', target.tenantId]);
    expect(first).toEqual({
      code: 0,
      out: [`tenant ${target.tenantId}: epoch 2`, 'feed:reset 1 tenants'],
      err: [],
    });
    const second = await run(['--tenant', target.tenantId]);
    expect(second.out).toEqual([`tenant ${target.tenantId}: epoch 3`, 'feed:reset 1 tenants']);
    expect(await epochOf(target.tenantId)).toBe(3);
    expect(await epochOf(other.tenantId)).toBe(1);
  });

  it('exits 1 for an unknown tenant and says so', async () => {
    const unknown = newId();
    const r = await run(['--tenant', unknown]);
    expect(r.code).toBe(1);
    expect(r.out).toEqual(['feed:reset 0 tenants']);
    expect(r.err[0]).toMatch(new RegExp(`^tenant ${unknown}: failed: `));
  });
});
