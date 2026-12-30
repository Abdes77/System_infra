// The staff tasks `experiments.*` about a tenant's own tests (track T12H; design part 43). What is read
// and moved is in `../../procedures/experiments.ts`, which alone of the staff API may use the engine; here
// the tenant is opened. A read first writes the record of the look, once per staff member and UTC day
// (`noteStaffRead`): when that fails, nothing of the test is read.
//
// Input and result hold a tenant's words and are cleared like those of every task (`../store.ts`). No
// error holds one: the issues of the engine name a place, and a share that is no version's comes as one.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { noteStaffRead } from '../../experiments/staff-read.ts';
import {
  createTestOfTenant,
  getTenantTest,
  listTenantTests,
  type NewTenantTest,
  setSharesOfTenant,
  startTestOfTenant,
  stopTestOfTenant,
  type TenantTestEvents,
  type TenantTestRef,
  type TenantTestShares,
  type TenantTestStart,
  type TenantTestStop,
  type TenantTests,
  tenantTestEvents,
  tenantTestForecast,
  tenantTestReport,
} from '../../procedures/experiments.ts';
import { registerStaffTaskKind, type StaffTaskAnswer } from '../kinds.ts';
import { knownTenant, loggedTenant } from './tenant.ts';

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
      const tenantId = loggedTenant(context);
      const { staffId, requestId } = context;
      await noteStaffRead(tenantId, { staffId, requestId });
      return { output: await read(getTenantDb(tenantId), input) };
    },
  });
}

function moves<I extends { tenantId: string }>(
  name: string,
  move: (db: TenantDb, actor: Actor, input: I) => Promise<StaffTaskAnswer>,
  takesMs?: number,
): void {
  registerStaffTaskKind<I, unknown>({
    name,
    permission: 'experiments.manage',
    access: 'tests_write',
    mode: 'write',
    ...(takesMs === undefined ? {} : { takesMs }),
    tenantOf: knownTenant,
    run(input, context) {
      const { staffId, requestId } = context;
      const db = getTenantDb(loggedTenant(context));
      return move(db, { userId: null, staffId, requestId }, input);
    },
  });
}

reads<TenantTests>('experiments.list', listTenantTests);
reads<TenantTestRef>('experiments.get', getTenantTest);
reads<TenantTestEvents>('experiments.events', tenantTestEvents);
reads<TenantTestRef>('experiments.report', tenantTestReport);
reads<TenantTestRef>('experiments.forecast', tenantTestForecast);

moves<NewTenantTest>('experiments.create', createTestOfTenant);
// It waits up to 5 seconds for the figures of its forecast (`startForecast`), and then makes the move.
moves<TenantTestStart>('experiments.start', startTestOfTenant, 10_000);
moves<TenantTestShares>('experiments.setShares', setSharesOfTenant);
moves<TenantTestStop>('experiments.stop', stopTestOfTenant);
