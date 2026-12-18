// The guard of design part 33, 2.3: a generated table (`tenant.rt_m_…`) on the `test` target
// would break the frozen catalog tests, so any test that makes one belongs on `moved`.
import { describe, expect, it } from 'vitest';
import { tenantDatabases, withConn } from '../../src/testing.ts';
import { generatedTablesIn, movedMissingMigrations } from './support.ts';

describe('no generated table on the databases of this run', () => {
  it('finds no tenant.rt_m_ table in any tenant database', async () => {
    const found: string[] = [];
    for (const db of tenantDatabases()) {
      const names = await withConn('migrator', db.target, generatedTablesIn);
      found.push(...names.map((n) => `${db.name}: tenant.${n}`));
    }
    expect(
      found,
      `generated tables on the test target; a test that makes one runs on "moved": ${found.join(', ')}`,
    ).toEqual([]);
  });

  it('has both databases of the moved target answering, with every migration', async () => {
    // The global setup migrated them; nothing here migrates.
    expect(await movedMissingMigrations()).toEqual([]);
  });
});
