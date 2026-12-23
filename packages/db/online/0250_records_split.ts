// Moves the records of every tenant to the split tables (docs/design/part-02.md section 3, "the
// online step"; track T02B): every tenant of `platform.tenants` whatever its status, tenant by
// tenant, while people keep working, then each tenant database's default to `split`. The work is
// the engine of packages/db/src/records-split.ts; it saves its progress after every batch, so a
// stopped step continues where it was, and a second run changes nothing. Release the migrations
// 0250 to 0253 and the build that reads the storage state first (the order of design section 3).
// It visits every database in use, those only the registry knows too, and stops before it starts
// when the migrator cannot reach one of them (`migratorDatabaseIds`, TS6BS09).
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';
import { migratorDatabaseIds } from '../src/migrate-targets.ts';
import { splitRecords, stepSplitOptions } from '../src/records-split.ts';

export const id = '0250_records_split';

export async function run(ctx: OnlineStepContext): Promise<void> {
  const databases = await migratorDatabaseIds(ctx.env);
  await splitRecords({ ...stepSplitOptions(ctx), databases });
}

export const step: OnlineStep = { id, run };
