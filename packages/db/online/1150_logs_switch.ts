// Moves every tenant database to the dated audit table (docs/design/part-11.md 2.3, 2.4 and 3.1;
// track T11A): sets the flag `logs` of each database to `v2`, waits until no process can still
// write the old tables, makes the months back to each tenant's oldest audit row, copies every
// active tenant's audit rows into `tenant.audit_log_v2` and deletes from `tenant.audit_log` only
// the rows that have an identical twin there. The work is the engine of
// packages/db/src/logs-switch.ts; it saves its progress after every batch, so a stopped step
// continues where it was, and a second run changes nothing. Release the migrations 1120 to 1123
// and the build that follows the flag first, and let the old build end (design 2.3).
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';
import { stepLogsSwitchOptions, switchLogs } from '../src/logs-switch.ts';

export const id = '1150_logs_switch';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await switchLogs(stepLogsSwitchOptions(ctx));
}

export const step: OnlineStep = { id, run };
