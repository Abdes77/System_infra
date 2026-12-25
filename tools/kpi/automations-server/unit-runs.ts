// KSI 3, part units: runs of an automation whose act is a row of `tenant.kpi_acts`, stored in the
// transaction that notes the run. A run with a `point` stops there for good and says so; the parent
// then kills the process. What stops it is here and not in the product: the run itself at `picked`,
// `committed` and `done`, and at `totals` the platform's answer, which has come and is not handed on.
import { AsyncLocalStorage } from 'node:async_hooks';
import { writeSync } from 'node:fs';
import {
  commitChange,
  getTenantDb,
  platformApi,
  setTransactionLimitMs,
} from '../../../packages/db/src/index.ts';
import {
  automationHooks,
  registerAutomation,
  withVersion,
} from '../../../packages/server/src/automations/index.ts';
import { change, serve, UNIT_KEY, unitDefinition } from './child.ts';

interface UnitRun {
  tenant: string;
  unit: string;
  run: string;
  failed: boolean;
  touched: boolean;
  tokens: number;
  point?: string;
}

setTransactionLimitMs(30_000); // as `pnpm worker`
registerAutomation(unitDefinition(), { results: async () => [] });

/** Written at once, so that a kill right after it loses nothing. */
const tell = (what: 'at' | 'passed', { run }: UnitRun) => writeSync(1, `${what} ${run}\n`);
const stopAt = (point: string, run: UnitRun): Promise<void> => {
  if (run.point !== point) return Promise.resolve();
  tell('at', run);
  return new Promise(() => {});
};

const current = new AsyncLocalStorage<UnitRun>();
const api = platformApi();
automationHooks.platform = {
  automation_state: (...args) => api.automation_state(...args),
  automation_content: (...args) => api.automation_content(...args),
  async automation_totals_put(...args) {
    const written = await api.automation_totals_put(...args);
    const run = current.getStore();
    if (run) await stopAt('totals', run);
    return written;
  },
};

/** One run. The text of the code is recorded nowhere: such a run does nothing and is begun again. */
async function perform(run: UnitRun): Promise<number> {
  const db = getTenantDb(run.tenant);
  let again = 0;
  for (;;) {
    const { signal } = new AbortController();
    const acted = await withVersion(
      { tenantId: run.tenant, key: UNIT_KEY, unit: run.unit, signal },
      async (v) => {
        if (v.number === 0) return false;
        await stopAt('picked', run);
        if (run.touched) await v.mayAct({ name: 'store', facts: { same: false } });
        await commitChange(
          db,
          change('kpi.act', async (tx) => {
            await tx.query(
              `insert into tenant.kpi_acts (tenant_id, run, unit, number, failed, touched, tokens)
               values ($1::uuid, $2::uuid, $3, $4::int, $5::boolean, $6::boolean, $7::int)`,
              [tx.tenantId, run.run, run.unit, v.number, run.failed, run.touched, run.tokens],
            );
            const { tokens } = run;
            await v.noteRun(
              tx,
              run.failed ? { ok: false, code: 'measured', tokens } : { ok: true, tokens },
            );
          }),
        );
        await stopAt('committed', run);
        return true;
      },
    );
    if (acted) break;
    again += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await stopAt('done', run);
  // A run that was to stop and is here has gone past its point.
  if (run.point) tell('passed', run);
  return again;
}

serve(async ({ runs }: { runs: UnitRun[] }) => {
  const again = await Promise.all(runs.map((run) => current.run(run, () => perform(run))));
  return { again: again.reduce((a, b) => a + b, 0) };
});
