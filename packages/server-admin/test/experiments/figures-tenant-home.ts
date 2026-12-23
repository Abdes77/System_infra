// The tenant home of the figures as the stories see it: tests and units of one tenant planted as the owner of
// the tables, measured by packages/server/src/experiments/tenant-measure.ts. The change of a slice is handed
// in, so a process that dies in it needs no mock.
import { type Actor, commitChange, getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { measureTenantSlice, putTenantTotals } from '@erp/server/experiments';
import { dying } from '../../../server/test/experiments/faulty-db.ts';
import {
  answerMeasured,
  measuredKinds,
  useMeasuredKinds,
} from '../../../server/test/experiments/measured-kinds.ts';
import {
  plantPlanned,
  plantTest,
  tenantTotals,
  tenantUnit,
} from '../../../server/test/experiments/planted-tests.ts';
import type { FiguresHome } from './figure-stories/home.ts';
import { meeting, storyTest } from './figures-platform-home.ts';

export type FiguresTenantHome = FiguresHome & {
  /** Takes the kinds, and everything of the tenant, away again. */
  close(): Promise<void>;
};

export function figuresTenantHome(tenant: TestTenant): FiguresTenantHome {
  const db = getTenantDb(tenant.tenantId);
  const actor: Actor = { userId: null, staffId: newId(), requestId: 'tenant-figures' };
  const undoKinds = useMeasuredKinds();
  const made = new Map<string, readonly string[]>();
  const slice = (testId: string, now: Date, commit: typeof commitChange = commitChange) =>
    measureTenantSlice(db, commit, actor, testId, now);

  return {
    name: 'tenant',
    scope: 'tenant',

    async open(input) {
      const id = await plantTest(tenant, storyTest(measuredKinds().tenant.key, input));
      made.set(
        id,
        input.units.map(({ unit }) => unit),
      );
      await plantPlanned(tenant, id, input.units);
      return id;
    },

    answers: (testId, value) => answerMeasured(made.get(testId) ?? [], value),

    measureOnce: async (testId, now) => (await slice(testId, now)).settled,

    async measureTwice(testId, now) {
      // The change begins after the kind has answered.
      const both = meeting(2);
      const late: typeof commitChange = async (...args) => {
        await both();
        return commitChange(...args);
      };
      await Promise.all([slice(testId, now, late), slice(testId, now, late)]);
    },

    async killedMeasure(testId, now) {
      try {
        await slice(testId, now, (to, change) =>
          commitChange(to, { ...change, apply: (tx) => change.apply(dying(tx)) }),
        );
      } catch (error) {
        if (String(error).includes('the process died')) return;
        throw error;
      }
      throw new Error('killedMeasure: the slice ended before its second write');
    },

    totals: (testId) => tenantTotals(tenant, testId),
    put: (testId, input) => putTenantTotals(db, actor, { testId, ...input }),
    unit: (testId, unit) => tenantUnit(tenant, testId, unit),

    async close() {
      undoKinds();
      await purgeTenant(tenant.tenantId);
    },
  };
}
