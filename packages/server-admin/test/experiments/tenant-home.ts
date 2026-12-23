// The tenant home of the tests as the stories see it: the functions of
// packages/server/src/experiments/tenant-store.ts for one tenant. The test file mocks `@erp/db` with
// `faultyDb`, whose switches this home throws.
import {
  type Actor,
  authDb,
  commitChange,
  getTenantDb,
  platformApi,
  type Row,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { type Draw, drawArm } from '@erp/experiments';
import {
  createTenantTest,
  noteTenantUnits,
  readTenantTest,
  replaceTenantDraft,
  resendIndexRows,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
} from '@erp/server/experiments';
import { dbFaults } from '../../../server/test/experiments/faulty-db.ts';
import { standIns, useStandInKinds } from '../../../server/test/experiments/stand-in-kinds.ts';
import { storedTestOf, tamperWith, type UnitMembers } from './platform-home.ts';
import type { StoryHome } from './stories/home.ts';

type IndexMembers = 'indexRow' | 'withoutIndex' | 'repairIndex' | 'putIndexRow';

export type TenantHome = StoryHome &
  UnitMembers &
  Required<Pick<StoryHome, IndexMembers>> & {
    /** Takes the kinds, and everything of the tenant, away again. */
    close(): Promise<void>;
  };

export function tenantHome({ tenantId, target }: TestTenant): TenantHome {
  const db = getTenantDb(tenantId);
  const actor: Actor = { userId: null, staffId: newId(), requestId: 'tenant-stories' };
  const since = new Date();
  const undoKinds = useStandInKinds();

  return {
    name: 'tenant',
    scope: 'tenant',
    kind: standIns().tenant.key,
    kindWithoutGate: standIns().noGateTenant.key,
    kindWatchedByKind: standIns().watchedByKindTenant.key,

    create: async (input) => (await createTenantTest(db, actor, input)).testId,
    replace: async (id, rev, input) => {
      await replaceTenantDraft(db, actor, id, rev, input);
    },
    start: (id, rev, now) => startTenantTest(db, actor, id, { rev, now }),
    setShares: async (id, shares, now) =>
      (await setTenantShares(db, actor, id, shares, { now })).stage,
    stop: (id, why, now) => stopTenantTest(db, actor, id, why, { now }),

    async read(id) {
      const row = await readTenantTest(db, id);
      return row && storedTestOf(row);
    },
    // Ids count up in one process; `at` is the `now` a move was given.
    events: (id) =>
      db.read((tx) =>
        tx.query<{ event: string; origin: string }>(
          `select event, origin from tenant.experiment_events
            where tenant_id = $1::uuid and test_id = $2::uuid order by id`,
          [tenantId, id],
        ),
      ),

    async killedAfterFirstWrite(fn) {
      dbFaults.killing = true;
      await fn();
      dbFaults.killing = false;
    },

    tamper: (id, what) =>
      withConn('client', target, async (conn) => {
        await conn.query('begin');
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        const answer = await tamperWith(conn, 'tenant', id, what);
        await conn.query(answer === 'changed' ? 'commit' : 'rollback');
        return answer;
      }),

    async indexRow(id) {
      const [row] = await authDb('admin').query<{
        state: string;
        outcome: string | null;
        rev: number;
      }>(
        `select state, outcome, rev from platform.experiment_index
          where tenant_id = $1::uuid and test_id = $2::uuid`,
        [tenantId, id],
      );
      return row ?? null;
    },
    async withoutIndex(fn) {
      dbFaults.indexPut = async () => {
        throw new Error('the platform is away');
      };
      await fn();
      dbFaults.indexPut = null;
    },
    async repairIndex() {
      let after: string | null = null;
      do {
        const page: Awaited<ReturnType<typeof resendIndexRows>> = await resendIndexRows(db, {
          since,
          limit: 5,
          ...(after === null ? {} : { after }),
        });
        after = page.next;
      } while (after !== null);
    },
    async putIndexRow(id, state, rev) {
      const kind = standIns().tenant.key;
      await platformApi().experiment_index_put(tenantId, id, kind, state, null, rev);
    },

    async note(id, unit, o = {}) {
      const test = await readTenantTest(db, id);
      if (!test) return null;
      const { version, stage } = o.draw ?? drawArm(test, unit, o.stage);
      const { stored } = await commitChange(db, {
        actor,
        action: 'experiments.story_note',
        object: { kind: 'experiment', id },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) =>
          noteTenantUnits(tx, id, [{ unit, version, stage, seenAt: new Date().toISOString() }]),
        audit: ({ added }) => ({ added }),
        events: ({ added }) => [
          { topic: 'experiments.story_note', payload: { testId: id, added } },
        ],
      });
      return stored[0] ?? null;
    },
    async unitRow(id, unit) {
      const [row] = await db.read((tx) =>
        tx.query<Row & Draw & { counted: boolean }>(
          `select version, stage, share, counted from tenant.experiment_units
            where tenant_id = $1::uuid and test_id = $2::uuid and unit = $3`,
          [tenantId, id, unit],
        ),
      );
      return row ? { ...row, userId: null } : null;
    },

    async close() {
      undoKinds();
      await deleteIndexRows(tenantId);
      await purgeTenant(tenantId);
    },
  };
}

/** Deletes a tenant's index rows, as the owner of the table. */
async function deleteIndexRows(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_index where tenant_id = $1::uuid', [tenantId]),
  );
}
