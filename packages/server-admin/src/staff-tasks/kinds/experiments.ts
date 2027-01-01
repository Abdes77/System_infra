// The staff tasks `experiments.*` about a tenant's own tests (track T12H; design part 43). What is read
// and moved is in `../../procedures/experiments.ts`, which alone of the staff API may use the engine; here
// the tenant is opened. What shows a test (a read, a decision, an undo) first writes the record of the
// look, once per staff member and UTC day (`noteStaffRead`): when that fails, nothing of the test is read
// or moved.
//
// Input and result hold a tenant's words and are cleared like those of every task (`../store.ts`). No
// error holds one: the issues of the engine name a place, and a share that is no version's comes as one.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { noteStaffRead } from '../../experiments/staff-read.ts';
import {
  createTestOfTenant,
  decideTestOfTenant,
  getTenantTest,
  listTenantApplies,
  listTenantTests,
  type NewTenantTest,
  setSharesOfTenant,
  startTestOfTenant,
  stopTestOfTenant,
  type TenantApplies,
  type TenantApplyUndo,
  type TenantTestDecision,
  type TenantTestEvents,
  type TenantTestRef,
  type TenantTestShares,
  type TenantTestStart,
  type TenantTestStop,
  type TenantTests,
  tenantTestEvents,
  tenantTestForecast,
  tenantTestReport,
  undoApplyOfTenant,
} from '../../procedures/experiments.ts';
import { registerStaffTaskKind, type StaffTaskAnswer, type StaffTaskContext } from '../kinds.ts';
import { knownTenant, loggedTenant } from './tenant.ts';

/** The tenant whose tests the task may now show: the log has the row, and then the record of the look. */
async function shown(context: StaffTaskContext): Promise<TenantDb> {
  const tenantId = loggedTenant(context);
  const { staffId, requestId } = context;
  await noteStaffRead(tenantId, { staffId, requestId });
  return getTenantDb(tenantId);
}

function reads<I extends { tenantId: string }>(
  name: string,
  read: (db: TenantDb, input: I) => Promise<unknown>,
): void {
  registerStaffTaskKind<I, unknown>({
    name,
    permission: 'experiments.read',
    access: 'tests_read',
    mode: 'read',
    tenantOf: knownTenant,
    async run(input, context) {
      return { output: await read(await shown(context), input) };
    },
  });
}

/** `shows`: the move reads the test, or says of it what the caller may not have seen. */
function moves<I extends { tenantId: string }>(
  name: string,
  move: (db: TenantDb, actor: Actor, input: I) => Promise<StaffTaskAnswer>,
  { takesMs, shows = false }: { takesMs?: number; shows?: boolean } = {},
): void {
  registerStaffTaskKind<I, unknown>({
    name,
    permission: 'experiments.manage',
    access: 'tests_write',
    mode: 'write',
    ...(takesMs === undefined ? {} : { takesMs }),
    tenantOf: knownTenant,
    async run(input, context) {
      const { staffId, requestId } = context;
      const db = shows ? await shown(context) : getTenantDb(loggedTenant(context));
      return move(db, { userId: null, staffId, requestId }, input);
    },
  });
}

reads<TenantTests>('experiments.list', listTenantTests);
reads<TenantTestRef>('experiments.get', getTenantTest);
reads<TenantTestEvents>('experiments.events', tenantTestEvents);
reads<TenantTestRef>('experiments.report', tenantTestReport);
reads<TenantTestRef>('experiments.forecast', tenantTestForecast);
reads<TenantApplies>('experiments.applies.list', listTenantApplies);

moves<NewTenantTest>('experiments.create', createTestOfTenant);
// It waits up to 5 seconds for the figures of its forecast (`startForecast`), and then makes the move.
moves<TenantTestStart>('experiments.start', startTestOfTenant, { takesMs: 10_000 });
moves<TenantTestShares>('experiments.setShares', setSharesOfTenant);
moves<TenantTestStop>('experiments.stop', stopTestOfTenant);
// The record of the look, the test as it stands, the move and what it left: each its own transaction.
moves<TenantTestDecision>('experiments.decide', decideTestOfTenant, {
  takesMs: 10_000,
  shows: true,
});
moves<TenantApplyUndo>('experiments.undo', undoApplyOfTenant, { takesMs: 10_000, shows: true });
