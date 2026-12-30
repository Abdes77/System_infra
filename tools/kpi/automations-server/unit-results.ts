// KSI 3, part units: `automations.results` once for every tenant, queued as an event and taken by a
// real worker of the queue `bulk`. The figures of a finished unit are 1 each when it has an act.
import {
  commitChange,
  getTenantDb,
  setTransactionLimitMs,
  type TenantDb,
} from '../../../packages/db/src/index.ts';
import { jobEvent, startWorker } from '../../../packages/jobs/src/index.ts';
import {
  registerAutomation,
  type UnitResult,
  type UnitRow,
} from '../../../packages/server/src/automations/index.ts';
import {
  AUTOMATIONS_RESULTS_JOB,
  registerAutomationsResultsJob,
} from '../../../packages/server/src/automations/results-job.ts';
import { change, serve, unitDefinition } from './child.ts';

async function results(db: TenantDb, units: readonly UnitRow[]): Promise<UnitResult[]> {
  const acts = await db.read((tx) =>
    tx.query<{ unit: string }>(
      'select distinct unit from tenant.kpi_acts where tenant_id = $1::uuid',
      [tx.tenantId],
    ),
  );
  const acted = new Set(acts.map((act) => act.unit));
  return units.flatMap((unit) =>
    unit.due.map((figure) => ({ unit, figure, value: acted.has(unit.unit) ? 1 : 0 })),
  );
}

setTransactionLimitMs(30_000);
registerAutomation(unitDefinition(), { results });
registerAutomationsResultsJob();

serve(async ({ tenants }: { tenants: string[] }) => {
  for (const tenantId of tenants) {
    await commitChange(
      getTenantDb(tenantId),
      change(
        'kpi.results',
        async () => {},
        () => [jobEvent(AUTOMATIONS_RESULTS_JOB, null)],
      ),
    );
  }
  // No schedule: it would run the job a second time.
  await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['bulk'],
    dispatch: true,
    build: null,
    scheduleNames: [],
  });
});
