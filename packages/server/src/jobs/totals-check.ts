// The job `totals.check` (docs/design/part-32.md 2.11, track TS9B), once a day for every tenant.
//
// In a tenant with the feature `totals.rollups` it compares each live rollup that was not checked
// for `TOTALS_CHECK_HOURS`: every stored row with the sum of its members, slice after slice, then
// the members of the next `TOTALS_CHECK_RECORDS` records with those records. The position is stored
// with the rollup, so a large one is finished over many runs, and the next day goes on where a
// stopped comparison was. A difference replaces the rollup (reason `mismatch`) and leaves one log
// line with ids and the kind, never a value.
//
// In a tenant without the feature nothing answers from stored totals any more, but the members are
// copies of record values: the rollups are switched off (reason `feature_off`) and their data is
// deleted. That is why the job's own feature is `core`. A tenant that never had them costs one read.
import { platformApi, type TenantDb } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import type { RecordTypeDef } from '@erp/records';
import {
  checkMembers,
  checkRows,
  isActive,
  isDataError,
  readPass,
  rebuildReasonOf,
  rebuildRollups,
  type StoredRollup,
  saveCheck,
  setRollupState,
  storedRollups,
  TotalsBusy,
} from '@erp/records/rollup-maintenance';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { SLICE_MS } from '../limits/bulk.ts';
import { defaultSchemaOf } from '../usage-sweep.ts';
import {
  changeTotals,
  logDataError,
  logRollup,
  purge,
  startWork,
  type TotalsCounts,
  type TotalsJobOptions,
  type TotalsWork,
} from './totals-sync.ts';

export const TOTALS_CHECK_JOB = 'totals.check';
export const TOTALS_CHECK_EVERY_SECONDS = 86_400;
export const TOTALS_CHECK_TOPIC = 'totals.checked';

// Never a reason to ask before a save: the job compares sums with saved records and has wrong ones
// built again. Nothing takes its event, so it starts nothing else and reaches nobody.
registerRecordReaction(TOTALS_CHECK_JOB, async () => false);
/** A rollup checked less than this many hours ago is left alone. */
export const TOTALS_CHECK_HOURS = 20;

const HOUR_MS = 3_600_000;

/** What the comparison of one rollup came to in this run. */
type Finding =
  | { kind: 'rows' | 'members' }
  | { kind: 'data'; error: unknown }
  | { kind: 'position'; checkRow: StoredRollup['checkRow'] }
  | { kind: 'complete'; checkAfter: string | null };

/**
 * Compares one rollup from its position on until it is done or the time is up. The members follow
 * the last rows without a look at the time: the position between the two could not be stored.
 */
async function compare(
  db: TenantDb,
  rollup: StoredRollup,
  type: RecordTypeDef,
  expired: () => boolean,
): Promise<Finding> {
  let { checkRow } = rollup;
  do {
    const from = checkRow;
    const rows = await db.read((tx) => checkRows(tx, { ...rollup, checkRow: from }));
    if (!rows.ok) return { kind: 'rows' };
    checkRow = rows.next;
  } while (checkRow !== null && !expired());
  if (checkRow !== null) return { kind: 'position', checkRow };
  try {
    const members = await db.read((tx) => checkMembers(tx, rollup, type));
    return members.ok ? { kind: 'complete', checkAfter: members.next } : { kind: 'members' };
  } catch (error) {
    if (isDataError(error)) return { kind: 'data', error };
    throw error;
  }
}

/** The day's comparison; true when some of it is left. */
async function checkTenant(work: TotalsWork, options: TotalsCheckOptions): Promise<boolean> {
  const { db, tenantId, attempt } = work.ctx;
  const began = Date.now();
  const at = (options.now ?? (() => new Date()))();
  const live = await db.read((tx) => storedRollups(tx, { states: ['live'] }));
  const before = at.getTime() - TOTALS_CHECK_HOURS * HOUR_MS;
  const old = live.filter((r) => r.checkedAt === null || r.checkedAt.getTime() <= before);
  if (old.length === 0) return false;
  const schema = await (options.schemaOf ?? defaultSchemaOf)(tenantId);
  const typeOf = (r: StoredRollup) => schema.types.find((t) => t.id === r.typeId);
  // One that `totals.sync` is about to replace is not compared. The pass is read after the rollups.
  const pass = await db.read((tx) => readPass(tx));
  const due = old.filter((r) => rebuildReasonOf(r, typeOf(r), pass) === null);
  // A comparison under way first, then the one checked longest ago.
  const place = (r: StoredRollup) => (r.checkRow ? -1 : (r.checkedAt?.getTime() ?? 0));
  due.sort((a, b) => place(a) - place(b));
  // A retry begins one further on, so that those that fail are not always the first.
  if (due.length > 0) due.push(...due.splice(0, (attempt - 1) % due.length));

  const found = new Map<string, Finding>();
  let left = false;
  let failure: { error: unknown } | undefined;
  let { expired } = work;
  for (const rollup of due) {
    left = expired();
    if (left) break;
    try {
      const finding = await compare(db, rollup, typeOf(rollup) as RecordTypeDef, expired);
      found.set(rollup.id, finding);
      left = finding.kind === 'position';
    } catch (error) {
      // One that fails (its statement takes longer than it may) must not keep the others from ever
      // being compared: they get a slice of their own, then the run fails. After a slow failure they
      // wait for the retry: a second one would pass the runner's limit, and nothing would be stored.
      failure = { error };
      if (Date.now() - began >= (options.goOnMs ?? SLICE_MS)) break;
      ({ expired } = startWork(work.ctx, work.name, options.sliceMs));
    }
    if (left) break;
  }

  const wrong: [string, Finding][] = [];
  if (found.size > 0) {
    await changeTotals(work, async (tx) => {
      const counts: TotalsCounts = { checked: 0, rebuilt: 0, failed: 0 };
      // A rollup switched off meanwhile has nothing to store.
      const still = await storedRollups(tx, { ids: [...found.keys()], states: ['live'] });
      for (const { id, checkAfter } of still) {
        const finding = found.get(id) as Finding;
        if (finding.kind === 'position') {
          await saveCheck(tx, id, { checkRow: finding.checkRow, checkAfter });
        } else if (finding.kind === 'complete') {
          const next = { checkedAt: at, checkRow: null, checkAfter: finding.checkAfter };
          await saveCheck(tx, id, next);
          counts.checked = (counts.checked ?? 0) + 1;
        } else {
          wrong.push([id, finding]);
        }
      }
      const failed = wrong.filter(([, f]) => f.kind === 'data').map(([id]) => id);
      const mismatched = wrong.filter(([, f]) => f.kind !== 'data').map(([id]) => id);
      counts.failed = await setRollupState(tx, failed, 'failed', 'data');
      counts.rebuilt = (await rebuildRollups(tx, mismatched, 'mismatch', schema)).disabled;
      return counts;
    });
  }
  for (const [id, finding] of wrong) {
    if (finding.kind === 'data') logDataError(tenantId, id, finding.error);
    else logRollup('totals.mismatch', tenantId, id, { kind: finding.kind });
  }
  if (failure) throw failure.error;
  return left;
}

/** Switches off and deletes what a tenant without the feature still holds; true when data is left. */
async function clearTenant(work: TotalsWork): Promise<boolean> {
  const stored = () => work.ctx.db.read((tx) => storedRollups(tx));
  let rollups = await stored();
  if (rollups.some(isActive)) {
    work.expired(); // This change is the one every run may make.
    await changeTotals(work, async (tx) => {
      const active = (await storedRollups(tx)).filter(isActive).map((r) => r.id);
      if (active.length === 0) throw new TotalsBusy();
      return { disabled: await setRollupState(tx, active, 'disabled', 'feature_off') };
    });
    rollups = await stored();
  }
  return !(await purge(work, rollups));
}

export interface TotalsCheckOptions extends TotalsJobOptions {
  /** The clock of `TOTALS_CHECK_HOURS`; default the process's. */
  now?: () => Date;
  /** A comparison that fails later than this in a run ends it; default `SLICE_MS`. */
  goOnMs?: number;
}

/** The handler of `totals.check`. The event's payload is not read: the run is the tenant's. */
export async function checkTotals(
  ctx: JobContext,
  options: TotalsCheckOptions = {},
): Promise<JobResult> {
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  if (!runtime) return;
  const name = { action: TOTALS_CHECK_JOB, topic: TOTALS_CHECK_TOPIC };
  const work = startWork(ctx, name, options.sliceMs);
  const left = await (runtime.features.includes('totals.rollups')
    ? checkTenant(work, options)
    : clearTenant(work)
  ).catch((error: unknown) => {
    if (error instanceof TotalsBusy) return true;
    throw error;
  });
  if (left && !ctx.event) return { again: { afterSeconds: 0, loop: true } };
}

/** Defines `totals.check` and its schedule, unless this process knows the job already. */
export function registerTotalsCheckJob(options: TotalsCheckOptions = {}): void {
  if (jobByName(TOTALS_CHECK_JOB)) return;
  const job = defineJob({
    name: TOTALS_CHECK_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => checkTotals(ctx, options),
  });
  defineSchedule({ name: TOTALS_CHECK_JOB, job, everySeconds: TOTALS_CHECK_EVERY_SECONDS });
}
