// The default legal entity of every tenant (docs/design/part-14.md D5 and 3.3).
//
// Online step 1415_money_default_entity (packages/db/online) calls `ensureDefaultEntities`: for
// every active tenant (`ctx.forEachTenant`, in id order, resuming after the last finished one),
// with the tenant's own handle as the migrator (`tenantDbFor(tenantId, 'migrator', ctx.env)`),
// `ensureDefaultEntity` of @erp/records/entities makes sure it has exactly one default entity:
// one read, and only when there is none one `commitChange` (a new `MAIN` row with an empty name,
// or the existing `MAIN` row made default). One tenant per transaction. A tenant that fails is
// recorded in the step's state as `{ tenantId, reason }` in `failed`, listed in the last output
// lines with the repair command below, and does not stop the others; a later run of the step
// (or a run resumed after a stop) first retries the tenants of `failed` and removes each that
// succeeds. Closed tenants are not visited (`sweep_tenants` returns active tenants only), and a
// tenant of `failed` closed or deleted since is dropped from the list without a write.
//
// The repair command, for one tenant by hand (for example a failed or reopened tenant):
//
//   tsx tools/money/default-entities.ts --tenant <id> [--target dev|test|...]
//
// prints what it did (created, made default, or already there); exits 2 with the usage on an
// unknown argument, 1 when the tenant failed or is in the window of a move, which refuses it
// (packages/db/src/move-guard.ts). The online step needs no such look: `pnpm db:online` keeps moves out.
import { fileURLToPath } from 'node:url';
import { commandEnv, type Env, targetFromArgs } from '../../packages/db/src/env.ts';
import type { Actor, Json, OnlineStepContext, TenantDb } from '../../packages/db/src/index.ts';
import { WINDOW_STATES, withToolLocks } from '../../packages/db/src/move-guard.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import {
  ensureDefaultEntity,
  type LegalEntity,
  listEntities,
} from '../../packages/records/src/entities.ts';

export const STEP_ID = '1415_money_default_entity';
export const STEP_ACTOR: Actor = { userId: null, staffId: null, requestId: `online:${STEP_ID}` };
export const REPAIR_COMMAND = 'tsx tools/money/default-entities.ts --tenant <id>';
const USAGE = 'usage: tsx tools/money/default-entities.ts --tenant <id> [--target <t>]';

export interface FailedTenant {
  tenantId: string;
  reason: string;
}
export interface EnsureSummary {
  /** Tenants that have their default entity after this run (written now or before). */
  ensured: number;
  /** Tenants of `failed` from an earlier run that succeeded now. */
  retried: number;
  /** Every tenant that failed and has not succeeded since, this run and the runs before it. */
  failed: FailedTenant[];
}
export type EnsureFn = (db: TenantDb, actor: Actor, init: { name: string }) => Promise<LegalEntity>;
export interface EnsureOptions {
  log?: (line: string) => void;
  /** The helper that does the work; tests wrap it to inject a failure. */
  ensure?: EnsureFn;
}

/** The first line of an error, without the stack. */
export const reasonOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0] || 'unknown error';

/** The failures saved by an earlier run, if any. */
function failedOf(state: Json | null): Map<string, string> {
  const list = (state as Record<string, unknown> | null)?.failed;
  const failed = new Map<string, string>();
  if (!Array.isArray(list)) return failed;
  for (const item of list) {
    const { tenantId, reason } = (item ?? {}) as Partial<FailedTenant>;
    if (typeof tenantId === 'string') failed.set(tenantId, String(reason ?? ''));
  }
  return failed;
}

/** The whole online step; resolves to what it did. */
export async function ensureDefaultEntities(
  ctx: OnlineStepContext,
  options: EnsureOptions = {},
): Promise<EnsureSummary> {
  const log = options.log ?? ((line: string) => console.log(line));
  const ensure = options.ensure ?? ensureDefaultEntity;
  const failed = failedOf(ctx.state);
  const listed = () => [...failed].map(([tenantId, reason]) => ({ tenantId, reason }));
  const save = () => ctx.saveState({ failed: listed() });
  let ensured = 0;
  let retried = 0;

  /** One tenant in its own transaction(s); true when it has its default entity. */
  const one = async (tenantId: string): Promise<boolean> => {
    try {
      await ensure(tenantDbFor(tenantId, 'migrator', ctx.env), STEP_ACTOR, { name: '' });
      ensured += 1;
      if (failed.delete(tenantId)) await save();
      return true;
    } catch (error) {
      failed.set(tenantId, reasonOf(error));
      await save();
      return false;
    }
  };

  // First the tenants an earlier run could not do; each that succeeds leaves the list. The pass
  // visits active tenants only, so a tenant closed or deleted since it failed leaves the list
  // without a write (a reopened tenant is repaired with the command below).
  const again = [...failed.keys()];
  for (const tenantId of again) {
    const runtime = await ctx.platform.tenant_runtime(tenantId).catch(() => undefined);
    if (runtime === null || (runtime !== undefined && runtime.status !== 'active')) {
      failed.delete(tenantId);
      await save();
      log(`default entity: ${tenantId} is no longer active, left alone`);
      continue;
    }
    if (await one(tenantId)) retried += 1;
  }
  const seen = new Set(again);
  await ctx.forEachTenant(async (_db, tenantId) => {
    if (seen.has(tenantId)) return;
    await one(tenantId);
  });

  const summary: EnsureSummary = { ensured, retried, failed: listed() };
  log(
    `default entity: ${ensured} tenant(s) have one (${retried} retried from an earlier run), ${summary.failed.length} failed`,
  );
  for (const f of summary.failed) log(`default entity: FAILED ${f.tenantId}: ${f.reason}`);
  if (summary.failed.length > 0) log(`default entity: repair each with ${REPAIR_COMMAND}`);
  return summary;
}

// ---------- the repair command ----------

export class UsageError extends Error {}

export interface RepairCommand {
  tenantId: string;
  target: string | undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads the command line; throws a `UsageError` on anything else. */
export function parseArgs(argv: string[]): RepairCommand {
  let tenantId: string | null = null;
  let target: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--tenant' || arg === '--target') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new UsageError(`${arg} needs a value`);
      if (arg === '--tenant') tenantId = value;
      else target = value;
      i++;
    } else if (arg.startsWith('--target=')) {
      target = targetFromArgs([arg]);
    } else if (arg.startsWith('--tenant=')) {
      tenantId = arg.slice('--tenant='.length);
    } else {
      throw new UsageError(`unknown argument "${arg}"`);
    }
  }
  if (!tenantId) throw new UsageError('--tenant is required');
  if (!UUID.test(tenantId)) throw new UsageError(`--tenant takes a tenant id, not "${tenantId}"`);
  return { tenantId, target };
}

export type RepairOutcome = 'created' | 'made default' | 'already there';

/** Makes sure one tenant has its default entity, as the migrator; resolves to what it did. */
export async function repairTenant(
  tenantId: string,
  env: Env,
): Promise<{ outcome: RepairOutcome; entity: LegalEntity }> {
  const db = tenantDbFor(tenantId, 'migrator', env);
  const before = await listEntities(db);
  const current = before.find((e) => e.isDefault);
  if (current) return { outcome: 'already there', entity: current };
  const entity = await ensureDefaultEntity(db, STEP_ACTOR, { name: '' });
  const existed = before.find((e) => e.id === entity.id);
  const outcome: RepairOutcome = !existed
    ? 'created'
    : existed.isDefault
      ? 'already there'
      : 'made default';
  return { outcome, entity };
}

/** Runs the command; resolves to the exit code. `lockMs`: how long to try for the tenant's lock (tests). */
export async function runRepair(
  { tenantId, target }: RepairCommand,
  log: (line: string) => void = (line) => console.log(line),
  env: Env = commandEnv(target),
  { lockMs }: { lockMs?: number } = {},
): Promise<number> {
  let done: string | undefined;
  try {
    const { refused } = await withToolLocks(env, { refusing: WINDOW_STATES, lockMs }, (guarded) =>
      guarded(tenantId, async () => {
        const { outcome, entity } = await repairTenant(tenantId, env);
        done = `${tenantId}: default entity ${outcome} (${entity.code}, ${entity.baseCurrency}, id ${entity.id})`;
      }),
    );
    log(refused ? `${tenantId}: refused: ${refused.reason}` : (done as string));
    return refused ? 1 : 0;
  } catch (error) {
    const how =
      done === undefined ? `${tenantId}: FAILED, nothing written` : `${done}; FAILED after it`;
    log(`${how}: ${reasonOf(error)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let code = 1;
  try {
    code = await runRepair(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`default entity: ${(error as Error).message}`);
    if (error instanceof UsageError) {
      console.error(USAGE);
      code = 2;
    }
  }
  // The connection pools of the tenant handles stay open; the command ends here.
  process.exit(code);
}
