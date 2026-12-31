// The independent review of track TRST1 (TRST1S12, design part 38 section 5, item "Permission and
// feature"; design 2.13: the procedures, the job and the command refuse a tenant whose feature
// `tenant_restore` is off). `pnpm tenant:restore status` and `list` ask the feature as
// `tenantRestore.get` and `.list` do: `status` of a run of a tenant whose feature is off and
// `list --tenant` of such a tenant answer `feature_off` (exit 1, nothing on standard output);
// `list` without a tenant shows only the runs of tenants whose feature is on. Before the fix both
// printed the run of the tenant whose feature is off. No snapshot is needed: the runs are finished
// dry runs written as the migrator, dropped in `afterAll`.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../packages/db/src/id.ts';
import { closeConnections, restoreProcessEnv, withConn } from '../../packages/db/src/testing.ts';
import type { StaffAuditEntry } from '../../packages/server-admin/src/audit.ts';
import { adminTestApp } from '../../packages/server-admin/src/testing.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreStaffOwner,
  seedRestoreTenant,
} from '../../packages/server-admin/test/restore/support.ts';
import { main } from './cli.ts';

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

const HOOK_MS = 60_000;
const REASON = 'cli read feature review reason';

let owner: RestoreStaff;
/** On: the feature switched on; Off: switched off. */
let on: RestoreTestTenant;
let off: RestoreTestTenant;
let onRun = '';
let offRun = '';

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (conn) => conn.query<R>(text, params));

async function cli(argv: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { io: { out: (l) => out.push(l), err: (l) => err.push(l) } });
  return { code, out, err };
}

/** A finished dry run of `tenantId`, written as the migrator. */
async function insertRun(tenantId: string): Promise<string> {
  const id = newId();
  await sql(
    `insert into platform.tenant_restore_runs
       (id, tenant_id, at, dry_run, reason, requested_by, via, state, finished_at)
     values ($1::uuid, $2::uuid, now() - interval '1 hour', true, $3, $4::uuid, 'api', 'done', now())`,
    [id, tenantId, REASON, owner.staffId],
  );
  return id;
}

beforeAll(async () => {
  await sql('insert into platform.features (key) values ($1) on conflict do nothing', [
    'tenant_restore',
  ]);
  owner = await restoreStaffOwner();
  [on, off] = await Promise.all([seedRestoreTenant('rn'), seedRestoreTenant('rf')]);
  const api = adminTestApp({
    session: { staffId: owner.staffId, roleKey: 'owner', secondFactor: true },
    audit: async (_entry: StaffAuditEntry) => {},
  });
  for (const [tenant, enabled] of [
    [on, true],
    [off, false],
  ] as const) {
    const res = await api.call('overrides.setFeature', {
      tenantId: tenant.tenantId,
      key: 'tenant_restore',
      enabled,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }
  onRun = await insertRun(on.tenantId);
  offRun = await insertRun(off.tenantId);
}, HOOK_MS);

afterAll(async () => {
  if (on && off) {
    await sql('delete from platform.tenant_restore_runs where tenant_id = any($1::uuid[])', [
      [on.tenantId, off.tenantId],
    ]);
  }
}, HOOK_MS);

describe('status and list ask the feature', () => {
  it('status of a run of a tenant whose feature is off: feature_off, nothing printed', async () => {
    const res = await cli(['status', '--run', offRun]);
    expect([res.code, res.out, res.err]).toEqual([1, [], ['tenant:restore: feature_off']]);
    const ok = await cli(['status', '--run', onRun]);
    expect([ok.code, ok.err]).toEqual([0, []]);
    expect(ok.out.join('\n')).toContain(onRun);
  });

  it('list of a tenant whose feature is off: feature_off, nothing printed', async () => {
    const res = await cli(['list', '--tenant', off.tenantId]);
    expect([res.code, res.out, res.err]).toEqual([1, [], ['tenant:restore: feature_off']]);
    const ok = await cli(['list', '--tenant', on.tenantId]);
    expect([ok.code, ok.err]).toEqual([0, []]);
    expect(ok.out.join('\n')).toContain(onRun);
  });

  it('list without a tenant shows no run of a tenant whose feature is off', async () => {
    const res = await cli(['list']);
    expect([res.code, res.err]).toEqual([0, []]);
    const all = res.out.join('\n');
    expect(all).not.toContain(offRun);
    expect(all).not.toContain(off.tenantId);
  });
});
