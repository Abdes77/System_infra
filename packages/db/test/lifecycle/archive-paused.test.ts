// The owner's archive drop does not wait for a paused automatic deletion (`pausedDeletionSql`): with
// its tenant's key off it may stay for years, and it removes nothing. Any other open deletion is
// waited for. The run names a part that does not exist, so a drop that is not waited for ends
// refused with `not_archive_part` and no part of the shared test database is touched.
import { afterAll, expect, it } from 'vitest';
import { finishArchiveRuns } from '../../src/archive-drop.ts';
import { newId } from '../../src/id.ts';
import { withConn } from '../../src/testing.ts';

const DATABASE = `t11f_paused_${newId().replaceAll('-', '').slice(-10)}`;
const PART = `tenant_time.${DATABASE}`;
const tenantId = newId();
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

afterAll(async () => {
  await sql('delete from platform.tenant_operations where tenant_id = $1::uuid', [tenantId]);
  await sql('delete from platform.archive_runs where database_id = $1', [DATABASE]);
});

it('goes on past a paused deletion and waits for every other open one', async () => {
  const operation = newId();
  await sql(
    `insert into platform.tenant_operations (id, tenant_id, kind, state, reason)
     values ($1::uuid, $2::uuid, 'delete', 'queued', 'automatic')`,
    [operation, tenantId],
  );
  await sql(
    `insert into platform.archive_runs (database_id, part, period_from, period_to, state, expected)
     values ($1, $2, '2020-01-01T00:00:00Z', '2020-02-01T00:00:00Z', 'copied',
             jsonb_build_object($3::text, 1))`,
    [DATABASE, PART, tenantId],
  );
  const env = {
    ...process.env,
    [`MIGRATOR_TENANT_DATABASE_URL_${DATABASE.toUpperCase()}`]:
      process.env.MIGRATOR_TENANT_DATABASE_URL,
  };
  const finish = () => finishArchiveRuns({ env, databaseIds: [DATABASE] });
  const waits = [{ databaseId: DATABASE, part: PART, outcome: 'waits', for: 'deletion' }];
  expect(await finish()).toEqual(waits);

  // Marked, but taken over by staff: it runs, so it is waited for.
  await sql(
    `update platform.tenant_operations
        set progress = '{"paused":"switched_off"}', requested_by = $2::uuid where id = $1::uuid`,
    [operation, newId()],
  );
  expect(await finish()).toEqual(waits);

  await sql('update platform.tenant_operations set requested_by = null where id = $1::uuid', [
    operation,
  ]);
  expect(await finish()).toMatchObject([{ outcome: 'refused', code: 'not_archive_part' }]);
});
