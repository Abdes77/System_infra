// The Neon restore source against the real Neon API (TRST1S04; docs/HUMAN_TODO.md 12.TRST1-1).
// Run with `pnpm test:live restore-neon`; skipped only without NEON_API_KEY. With a key, a missing
// NEON_PROJECT_ID is a failure, not a skip. It makes a branch at a time ten minutes ago with a
// read-only endpoint, reads `select 1` through `snapshotPlatformDb` with the branch's override
// (the configured admin platform URL with the endpoint's host), and deletes the branch.
// TRST1S11a adds the dry run of tenant number one once the engine exists.
import { closeSnapshot, snapshotPlatformDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { neonProjectIdFromEnv, neonProjectIdsFromEnv, neonSource } from '../../src/restore/neon.ts';
import { PLATFORM_DATABASE } from '../../src/restore/source.ts';

const key = process.env.NEON_API_KEY ?? '';

describe.skipIf(!key)('live Neon: a restore branch', () => {
  it('opens a branch ten minutes back, reads it, and deletes it', async () => {
    const project = process.env.NEON_PROJECT_ID?.trim() ?? '';
    if (!project)
      throw new Error('restore-neon.live: NEON_API_KEY is set but NEON_PROJECT_ID is not');
    const source = neonSource({
      apiUrl: process.env.NEON_API_URL?.trim() || undefined,
      apiKey: key,
      projectIdFor: neonProjectIdFromEnv(process.env),
      projectIds: () => neonProjectIdsFromEnv(process.env),
      readyTimeoutMs: 180_000,
    });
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
});
