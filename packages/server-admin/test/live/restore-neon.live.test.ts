// The Neon restore source against the real Neon API (TRST1S04; docs/HUMAN_TODO.md 12.TRST1-1).
// Run with `pnpm test:live restore-neon`; skipped only without NEON_API_KEY. With a key, a missing
// NEON_PROJECT_ID is a failure, not a skip. It makes a branch at a time ten minutes ago with a
// read-only endpoint, reads `select 1` through `snapshotPlatformDb` with the branch's override
// (the configured admin platform URL with the endpoint's host), and deletes the branch.
// TRST1S11a adds the dry run of tenant number one (the oldest tenant) ten minutes back, requested
// by the first staff owner with the engine (as the command does, `via: 'command'`): it writes the
// run row and the tenant's and the staff log's audit rows, changes no tenant row, and its branch
// is deleted when the run ends. It needs the admin tenant database URL of the project as well.
import { authDb, closeSnapshot, snapshotPlatformDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { advanceRun, loadRestoreRun, requestRun } from '../../src/restore/engine.ts';
import { neonProjectIdFromEnv, neonProjectIdsFromEnv, neonSource } from '../../src/restore/neon.ts';
import { PLATFORM_DATABASE, type RestoreSourceRef } from '../../src/restore/source.ts';

const key = process.env.NEON_API_KEY ?? '';

/** The Neon source of the environment; with a key, a missing project is a failure. */
function liveSource() {
  const project = process.env.NEON_PROJECT_ID?.trim() ?? '';
  if (!project)
    throw new Error('restore-neon.live: NEON_API_KEY is set but NEON_PROJECT_ID is not');
  return neonSource({
    apiUrl: process.env.NEON_API_URL?.trim() || undefined,
    apiKey: key,
    projectIdFor: neonProjectIdFromEnv(process.env),
    projectIds: () => neonProjectIdsFromEnv(process.env),
    readyTimeoutMs: 180_000,
  });
}

describe.skipIf(!key)('live Neon: a restore branch', () => {
  it('opens a branch ten minutes back, reads it, and deletes it', async () => {
    const source = liveSource();
    const window = await source.window();
    expect(window).toBeInstanceOf(Date);
    const opened = await source.open({
      runId: newId(),
      at: new Date(Date.now() - 10 * 60_000),
      databaseIds: [],
    });
    const override = opened.overrides[PLATFORM_DATABASE] ?? {};
    try {
      expect(override.host).toMatch(/\.neon\.tech$/);
      const [row] = await snapshotPlatformDb(override).query<{ one: number }>('select 1 as one');
      expect(row?.one).toBe(1);
      expect(await source.reopen(opened.ref)).toEqual(opened.overrides);
    } finally {
      await closeSnapshot(override);
      await source.close(opened.ref);
    }
    // Closed twice is still fine; the branch is gone.
    await source.close(opened.ref);
  }, 300_000);

  it('runs a dry run of tenant number one ten minutes back to done', async () => {
    const source = liveSource();
    const admin = authDb('admin');
    const [tenant] = await admin.query<{ id: string }>(
      'select id::text as id from platform.tenants order by created_at, id limit 1',
    );
    const [staff] = await admin.query<{ id: string }>(
      `select id::text as id from staff."user"
        where role_key = 'owner' and banned is not true order by created_at, id limit 1`,
    );
    if (!tenant || !staff) throw new Error('restore-neon.live: no tenant or no staff owner');
    const { runId } = await requestRun(
      {
        tenantId: tenant.id,
        at: new Date(Date.now() - 10 * 60_000),
        reason: 'live check: dry run of tenant number one',
      },
      { staffId: staff.id, requestId: newId(), via: 'command' },
      { source },
    );
    const leaseOwner = newId();
    for (let i = 0; i < 1_000; i++) {
      const step = await advanceRun(runId, { leaseOwner, source });
      if (step.done) break;
    }
    const run = await loadRestoreRun(runId);
    expect([run?.state, run?.errorCode, run?.dryRun]).toEqual(['done', null, true]);
    expect(run?.sourceKind).toBe('neon');
    // The run closed its branch when it ended; closing it again is safe and leaves none behind.
    await source.close(run?.sourceRef as unknown as RestoreSourceRef);
  }, 600_000);
});
