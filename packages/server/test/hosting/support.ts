// A world of its own for the tests of an announced move: one scratch database, which is platform
// and tenant database in one, with two CRM workspaces A and B in `main`. The sweep takes the due
// moves of the whole installation, and a move in a working state keeps other files' tools out, so
// neither may happen in the shared test database. The variables of the run stay pointed at the
// scratch database until the file ends: its module context is its own (vitest.config.ts,
// "stubs env or globals").
import type { MoveState, SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** Filled before the first test of the file. */
export interface HostingWorld {
  db: ScratchDb;
  a: Workspace;
  b: Workspace;
}

/** Call it once at the top level of a test file; `name`: lower-case letters and digits. */
export function hostingWorld(name: string): HostingWorld {
  const scratch = scratchDatabases(`erp_ts6d_${name}_`);
  const world = {} as HostingWorld;
  beforeAll(async () => {
    const db = await scratch.createMigrated();
    for (const [key, url] of Object.entries(db.env)) vi.stubEnv(key, url);
    // Where the moves go: nothing opens it, so it is retired and no connection list has it.
    db.psql(
      `insert into platform.databases (id, region, state, accepts_new)
       select 'other', region, 'retired', false from platform.databases where id = 'main'`,
    );
    Object.assign(world, { db, a: await crmWorkspace(), b: await crmWorkspace() });
  }, SCRATCH_TIMEOUT_MS);
  return world;
}

/** One connection of the migrator to the platform database. */
export const onPlatform = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('migrator', 'platform', fn);

export interface PlantedMove {
  id: string;
  tenantId: string;
  windowAt: Date;
}

/** A move of the tenant out of `main` whose window is `windowIn` ms from now. */
export async function plantMove(
  tenantId: string,
  windowIn: number,
  options: {
    state?: MoveState;
    noticeHours?: number;
    minutes?: number | null;
    /** ms since the move was made. */
    age?: number;
    from?: string;
  } = {},
): Promise<PlantedMove> {
  const id = newId();
  const { state = 'scheduled', noticeHours = 48, minutes = 5, age = 0, from = 'main' } = options;
  const [row] = await onPlatform((c) =>
    c.query<{ at: Date }>(
      `insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, state, window_at, notice_hours,
          expected_minutes, reason, created_at)
       values ($1::uuid, $2::uuid, $3, 'other', $4, now() + $5::int * interval '1 ms', $6::int,
               $7::int, 'staff-reason-sentinel', now() - $8::int * interval '1 ms')
       returning window_at as at`,
      [id, tenantId, from, state, windowIn, noticeHours, minutes, age],
    ),
  );
  return { id, tenantId, windowAt: row?.at as Date };
}

export const removeMoves = (): Promise<unknown> =>
  onPlatform((c) => c.query('delete from platform.tenant_moves'));

/** The state of the tenant in the database it lives in; null: the tenant is served as usual. */
export const setHosting = (
  tenantId: string,
  state: 'read_only' | 'incoming' | null,
): Promise<unknown> =>
  withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, null)', [tenantId, state]),
  );
