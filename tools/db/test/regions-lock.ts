// The test files that use the shared local target `regions` (`erp_reg_*`) take turns: one of them
// drops its databases, another runs a stack on them and counts what each region holds.
import { connect } from '../../../packages/db/src/migrate.ts';
import { localUrl } from '../regions-target.mjs';

/** Waits until no other test file has the target; resolves to what gives it back. */
export async function holdRegionsTarget(): Promise<() => Promise<void>> {
  // In a database no test drops; the lock ends with its connection, also when the run is killed.
  const sql = connect(localUrl('migrator', 'postgres'));
  try {
    await sql.unsafe('select pg_advisory_lock(hashtextextended($1, 0))', [
      'erp:regions-target:test-file',
    ]);
  } catch (error) {
    await sql.end({ timeout: 5 });
    throw error;
  }
  return () => sql.end({ timeout: 5 });
}
