// What stands beside the tests of the procedures that ask for staff tasks (T12HS08a), on their first
// lines:
//
//   useOwnDatabase();
//
// The runner is the pass each request starts in its own process, so it works with the mocks, the kinds
// and the seams of the file. In the shared `erp_test` a pass of another file would take the task first,
// without them, or end in the middle with that file: so the file gets a database of its own.
//
// The runner asks the database for the staff member and the role; `adminTestApp` is that of
// `src/testing.ts`, whose session's staff member is there. Nothing is registered when
// this module loads.
import { STAFF_ROLES } from '@erp/api-contract-admin';
import { closeConnections, scratchInState, withConn } from '@erp/db/testing';
import { afterAll, beforeAll } from 'vitest';
import { forgetReach } from '../../../db/src/reach.ts';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { leadProcess } from '../../../db/test/ops-role/support.ts';
import { forgetLooks } from '../../src/ops/look.ts';
import { passesEnded, passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import {
  type AdminTestApp,
  type AdminTestOptions,
  adminTestApp as appOf,
} from '../../src/testing.ts';

const HOOK_MS = 240_000;

/** What the process keeps about the databases it knew. */
function forget(): void {
  resetRegistryCaches();
  forgetReach('main');
  forgetLooks();
}

/**
 * From here to the end of the file the process works in a scratch database of its own, platform and
 * tenant side in one, in `state`: in B the runner opens a tenant as `erp_ops`. Called before any other
 * hook of the file, so that it goes last.
 */
export function useOwnDatabase(state: 'A' | 'B' = 'A'): void {
  // The self-test of K1 (packages/server/test/isolation/faults.ts) has led the file to a scratch copy.
  if (process.env.K1_SCRATCH_DATABASE) return;
  let undo = async (): Promise<void> => {};
  beforeAll(async () => {
    const own = await scratchInState(state);
    const back = leadProcess(own.env);
    forget();
    undo = async () => {
      back();
      forget();
      await own.drop();
    };
  }, HOOK_MS);
  afterAll(async () => {
    await passesEnded();
    await closeConnections();
    await undo();
  }, HOOK_MS);
}

/**
 * For a file that stays in the shared `erp_test` and asks for an export, a deletion or a restore: the passes its
 * requests start take the operations and runs of its own tenants alone, never those of a file beside it.
 */
export function useOwnWork(tenantIds: () => readonly string[]): void {
  beforeAll(() => startPassesBy(() => passHere({ tenantIds: tenantIds() })));
  afterAll(async () => {
    await passesEnded();
    startPassesBy(passHere);
  });
}

/** Writes the staff member of a session, unless the role or the id is none the database can hold. */
async function enter(staffId: string, roleKey: string): Promise<void> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(staffId)) return;
  const seeded = STAFF_ROLES[roleKey as keyof typeof STAFF_ROLES];
  await withConn('migrator', 'platform', async (c) => {
    if (seeded) {
      await c.query(
        'insert into staff.roles (key, permissions) values ($1, $2) on conflict (key) do nothing',
        [roleKey, [...seeded]],
      );
    }
    await c.query(
      `insert into staff."user"
         (id, name, email, email_verified, two_factor_enabled, role_key, created_at, updated_at)
       select $1::uuid, $2, $1 || '@staff.test', true, true, key, now(), now()
         from staff.roles where key = $2
       on conflict do nothing`,
      [staffId, roleKey],
    );
  });
}

/** `adminTestApp` for a member of the staff the database knows; written with the first request. */
export function adminTestApp(options: AdminTestOptions): AdminTestApp {
  const app = appOf(options);
  const { session } = options;
  let entered: Promise<void> | undefined;
  const known = () => {
    entered ??= session ? enter(session.staffId, session.roleKey) : Promise.resolve();
    return entered;
  };
  return {
    fetch: (request) => known().then(() => app.fetch(request)),
    call: (procedure, input) => known().then(() => app.call(procedure, input)),
    get: (path) => known().then(() => app.get(path)),
  };
}

/** What the minutes after the end of a task do: every task of the database ended long ago, and is cleared. */
export const clearTasks = (): Promise<unknown> =>
  withConn('migrator', 'platform', async (c) => {
    await c.query(
      `update platform.staff_tenant_tasks set finished_at = finished_at - interval '11 minutes'`,
    );
    return c.query('select platform_api.staff_tasks_clean()');
  });

/** The tasks a member of the staff asked for, as `kind state`, the oldest first. */
export const tasksOf = async (staffId: string): Promise<string[]> => {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query<{ said: string }>(
      `select kind || ' ' || state as said from platform.staff_tenant_tasks
        where staff_id = $1::uuid order by created_at, id`,
      [staffId],
    ),
  );
  return rows.map((row) => row.said);
};
