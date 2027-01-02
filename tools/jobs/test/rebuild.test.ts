// T02AS15 review: the command line of `pnpm jobs:rebuild` and the environment it runs in.
// TS7BS04: the last line names the region the run served, so nobody takes one region for all.
// `--staff` goes on past a database another region serves (the last describe, on `twoRegions`).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestTenant } from '../../../packages/db/src/contract.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { commitChange, getTenantDb } from '../../../packages/db/src/index.ts';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../packages/db/test/regions/two-regions.ts';
import type { RebuildOptions } from '../../../packages/jobs/src/rebuild.ts';
import { main, parseRebuildArgs, REGION_LEFT_OUT, rebuildEnv } from '../rebuild.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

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

/** `jobs:rebuild --staff` as a process on two regions (fifth security review of TS7B, F2). */
describe('jobs:rebuild --staff and a database of another region that does not answer', () => {
  const PW = 'rebuild-pw-4417';
  const DEAD = `postgres://erp_admin:${PW}@127.0.0.1:1/gone?connect_timeout=2`;
  /** The database `name` answers neither role of the staff side (T12H: it is opened by its reach). */
  const dead = (name: string) => ({ [`ADMIN_${name}`]: DEAD, [`OPS_${name}`]: DEAD });
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  let db: TwoRegions;
  let far: TestTenant[];
  let near: TestTenant;

  beforeAll(async () => {
    db = await twoRegions();
    // In id order the tenants of `na` come first: the walk has to go past them.
    far = [await db.createTenant('na'), await db.createTenant('na')];
    near = await db.createTenant('eu');
  }, SCRATCH_TIMEOUT_MS);
  afterAll(async () => {
    await db?.drop();
  }, SCRATCH_TIMEOUT_MS);

  /** A waiting staff event of the EU's tenant, so its part of the run has a pointer to write. */
  async function waiting(): Promise<void> {
    for (const [name, value] of Object.entries(db.stub('eu'))) vi.stubEnv(name, value);
    await commitChange(getTenantDb(near.tenantId, 'admin'), {
      actor: { userId: null, staffId: newId(), requestId: 'rebuild-regions' },
      action: 'rebuildtest.write',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => [{ topic: 'job.staff.rebuildtest', payload: {} }],
    });
  }
  const command = (env: Record<string, string | undefined>) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'tools/jobs/rebuild.ts', '--staff'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...db.stub('eu'), ...env },
    });

  it('goes on past it: one line without a secret, the EU done, and an exit code of its own', async () => {
    await waiting();
    const run = command(dead('TENANT_DATABASE_URL_NA1'));
    expect(run.stderr.trim().split('\n')).toEqual([
      'jobs:rebuild: database na1 (region na) left out: ECONNREFUSED',
    ]);
    expect(run.stdout.trim().split('\n')).toEqual([
      `jobs:rebuild tenant ${near.tenantId}: 1 pointer(s)`,
      'jobs:rebuild without na1 region=all (admin): 1 tenant(s), 1 pointer(s)',
    ]);
    expect(run.status).toBe(REGION_LEFT_OUT);
    expect(run.stdout + run.stderr).not.toContain(PW);
  });

  it('ends with 1 when the EU’s own database does not answer, or one tenant is asked for', async () => {
    const eu = command(dead('TENANT_DATABASE_URL'));
    expect([eu.status, eu.stdout]).toEqual([1, '']);
    expect(eu.stderr).toMatch(/^jobs:rebuild: /);
    vi.stubEnv('TENANT_TX_LIMIT_MS', '60000');
    const refused = new Error('no answer');
    const one = main(['--staff', '--tenant', far[0]?.tenantId as string], async (options = {}) => {
      expect(options.visit).toBeUndefined();
      throw refused;
    });
    await expect(one).rejects.toBe(refused);
  });

  it('with every database there it ends as before', () => {
    const run = command({});
    expect(run.stdout).toMatch(/^jobs:rebuild ok region=all \(admin\): /m);
    expect([run.status, run.stderr]).toEqual([0, '']);
  });
});
