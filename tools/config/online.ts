// The online steps of the configuration storage (packages/db/online).
//
// 0400_config_object_rows: moves every tenant from storage 1
// (whole documents) to storage 2 (rows per object) with `toRows` of
// packages/config/src/server/convert.ts, one tenant per transaction. A tenant that fails is
// rolled back by its transaction, recorded in the step's state as `{ tenantId, reason }`, listed
// in the last lines of the output, and does not stop the others; `tsx tools/config/storage.ts
// --to-rows --tenant <id>` moves it once its cause is repaired. A tenant already in storage 2 or
// without a configuration is left alone, so a resumed or repeated run changes nothing. Tools
// only: the step file in packages/db/online only calls `moveToRows`.
//
// 0401_config_overrides: turns every whole-body override of a tenant in storage 2 into a patch
// entry with `toPatches` (`convertOverrides`), one tenant per transaction after the proof that
// nothing anyone sees changes. A failing tenant is handled as above (`--to-patches --tenant
// <id>`); a tenant still in storage 1 is reported as skipped and kept in the step's state as
// such until a later run converts it; a tenant already converted is left alone.
import { toPatches, toRows } from '../../packages/config/src/server/convert.ts';
import type { Json, OnlineStepContext } from '../../packages/db/src/index.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';

export interface FailedTenant {
  tenantId: string;
  reason: string;
}
export interface MoveSummary {
  moved: number;
  leftAlone: number;
  /** Every tenant that failed and was not moved since, this run and the runs before it. */
  failed: FailedTenant[];
}

/** The failures (or with `key` `skipped`, the skipped tenants) saved by an earlier run, if any. */
export function failedOf(
  state: Json | null,
  key: 'failed' | 'skipped' = 'failed',
): Map<string, string> {
  const list = (state as Record<string, unknown> | null)?.[key];
  const failed = new Map<string, string>();
  if (!Array.isArray(list)) return failed;
  for (const item of list) {
    const { tenantId, reason } = (item ?? {}) as Partial<FailedTenant>;
    if (typeof tenantId === 'string') failed.set(tenantId, String(reason ?? ''));
  }
  return failed;
}

/** The first line of an error, without the stack. */
export const reasonOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? 'unknown error';

/**
 * The whole step: every active tenant in id order, resuming after the last finished one. As in
 * tools/search/backfill.ts, the handle of each tenant is opened here, in this module's copy of
 * `packages/db`, on the runner's target.
 */
export async function moveToRows(
  ctx: OnlineStepContext,
  log: (line: string) => void = (line) => console.log(line),
): Promise<MoveSummary> {
  const failed = failedOf(ctx.state);
  const save = () =>
    ctx.saveState({
      failed: [...failed].map(([tenantId, reason]) => ({ tenantId, reason })),
    });
  let moved = 0;
  let leftAlone = 0;
  await ctx.forEachTenant(async (_db, tenantId) => {
    try {
      const result = await toRows(tenantDbFor(tenantId, 'migrator', ctx.env));
      if (result.moved) moved += 1;
      else leftAlone += 1;
      if (failed.delete(tenantId)) await save();
    } catch (error) {
      failed.set(tenantId, reasonOf(error));
      await save();
    }
  });
  const summary: MoveSummary = {
    moved,
    leftAlone,
    failed: [...failed].map(([tenantId, reason]) => ({ tenantId, reason })),
  };
  log(
    `config rows: ${moved} tenant(s) moved to storage 2, ${leftAlone} left alone, ${summary.failed.length} failed`,
  );
  for (const f of summary.failed) log(`config rows: FAILED ${f.tenantId}: ${f.reason}`);
  if (summary.failed.length > 0) {
    log('config rows: move them with tsx tools/config/storage.ts --to-rows --tenant <id>');
  }
  return summary;
}

export interface ConvertSummary {
  converted: number;
  leftAlone: number;
  /** Every tenant still in storage 1, this run and the runs before it, not converted since. */
  skipped: FailedTenant[];
  /** Every tenant that failed and was not converted since, this run and the runs before it. */
  failed: FailedTenant[];
}

const SKIPPED_REASON = 'in storage 1; move it with tsx tools/config/storage.ts --to-rows first';
const listOf = (map: Map<string, string>): FailedTenant[] =>
  [...map].map(([tenantId, reason]) => ({ tenantId, reason }));

/**
 * The whole step 0401: every active tenant in id order, resuming after the last finished one;
 * each converted by `toPatches` on its own migrator handle, in one transaction.
 */
export async function convertOverrides(
  ctx: OnlineStepContext,
  log: (line: string) => void = (line) => console.log(line),
): Promise<ConvertSummary> {
  const failed = failedOf(ctx.state, 'failed');
  const skipped = failedOf(ctx.state, 'skipped');
  const save = () =>
    ctx.saveState({
      failed: [...failed].map(([tenantId, reason]) => ({ tenantId, reason })),
      skipped: [...skipped].map(([tenantId, reason]) => ({ tenantId, reason })),
    });
  let converted = 0;
  let leftAlone = 0;
  const recorded = () => JSON.stringify([listOf(failed), listOf(skipped)]);
  await ctx.forEachTenant(async (_db, tenantId) => {
    const before = recorded();
    try {
      const result = await toPatches(tenantDbFor(tenantId, 'migrator', ctx.env));
      failed.delete(tenantId);
      if (result.storage === 1) {
        skipped.set(tenantId, SKIPPED_REASON);
      } else {
        skipped.delete(tenantId);
        if (result.converted) converted += 1;
        else leftAlone += 1;
      }
    } catch (error) {
      skipped.delete(tenantId);
      failed.set(tenantId, reasonOf(error));
    }
    if (recorded() !== before) await save();
  });
  const summary: ConvertSummary = {
    converted,
    leftAlone,
    skipped: listOf(skipped),
    failed: listOf(failed),
  };
  log(
    `config patches: ${converted} tenant(s) converted, ${leftAlone} left alone, ${summary.skipped.length} skipped, ${summary.failed.length} failed`,
  );
  for (const s of summary.skipped) log(`config patches: SKIPPED ${s.tenantId}: ${s.reason}`);
  for (const f of summary.failed) log(`config patches: FAILED ${f.tenantId}: ${f.reason}`);
  if (summary.failed.length + summary.skipped.length > 0) {
    log('config patches: convert them with tsx tools/config/storage.ts --to-patches --tenant <id>');
  }
  return summary;
}
