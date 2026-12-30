// The work of the online step 1200_tenant_config_state (packages/db/online; track T12H): every
// tenant's published version and pins, read as the migrator (`tenantDbFor(tenantId, 'migrator',
// ctx.env)`), go to `platform.tenant_config_state` through `reportConfigStates`, which leaves a row
// alone that says the same or was reported since the read. `ctx.forEachTenant` lists the tenants in
// pages, closed ones too, and resumes after the last finished one. A tenant that cannot be read is
// kept in the step's state as `{ tenantId, reason }`; a run that continues reads those first. When
// the platform database refuses a report the step stops, and the next run goes on there.
import { getPublished } from '../../packages/config/src/server/index.ts';
import type { ConfigStateReport } from '../../packages/db/src/config-state.ts';
import {
  configStateMoment,
  configStateOf,
  reportConfigStates,
} from '../../packages/db/src/config-state.ts';
import type { OnlineStepContext, SqlRunner } from '../../packages/db/src/contract.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import { type FailedTenant, failedOf, reasonOf } from './online.ts';

export interface ReportSummary {
  /** Tenants this run read. */
  read: number;
  /** Rows this run wrote. */
  written: number;
  /** Every tenant that could not be read and was not since, this run and the runs before it. */
  failed: FailedTenant[];
}

/** The whole step; resolves to what it did. */
export async function reportEveryTenant(
  ctx: OnlineStepContext,
  log: (line: string) => void = (line) => console.log(line),
): Promise<ReportSummary> {
  const failed = failedOf(ctx.state);
  const listed = () => [...failed].map(([tenantId, reason]) => ({ tenantId, reason }));
  const save = () => ctx.saveState({ failed: listed() });
  let read = 0;
  let written = 0;

  const connection = connect(loadDbEnv('migrator', ctx.env).platformUrl);
  const platform: SqlRunner = {
    query: async (text, params = []) =>
      [...(await connection.unsafe(text, params as never[]))] as never[],
  };

  const one = async (tenantId: string): Promise<void> => {
    const before = await configStateMoment(platform);
    let state: ConfigStateReport;
    try {
      const published = await getPublished(tenantDbFor(tenantId, 'migrator', ctx.env));
      state = configStateOf(tenantId, published);
    } catch (error) {
      failed.set(tenantId, reasonOf(error));
      await save();
      return;
    }
    written += await reportConfigStates(platform, [state], before);
    read += 1;
    if (failed.delete(tenantId)) await save();
  };

  try {
    const again = [...failed.keys()];
    for (const tenantId of again) {
      // Deleted since: there is nothing to report.
      if ((await ctx.platform.tenant_runtime(tenantId)) === null) {
        failed.delete(tenantId);
        await save();
      } else {
        await one(tenantId);
      }
    }
    const seen = new Set(again);
    await ctx.forEachTenant(
      async (_db, tenantId) => {
        if (!seen.has(tenantId)) await one(tenantId);
      },
      { all: true },
    );
  } finally {
    await connection.end({ timeout: 5 });
  }

  const summary: ReportSummary = { read, written, failed: listed() };
  log(
    `config state: ${read} tenant(s) read, ${written} row(s) written, ${summary.failed.length} tenant(s) not read`,
  );
  for (const f of summary.failed) log(`config state: NOT READ ${f.tenantId}: ${f.reason}`);
  if (summary.failed.length > 0) {
    log('config state: the health refresh reports each of them that is active and reached there');
  }
  return summary;
}
