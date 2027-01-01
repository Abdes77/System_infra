// pnpm db:online [--target dev|test|split|e2e|perf]: runs the steps of packages/db/online in
// order. A step saves its progress with ctx.saveState; progress lives in meta.online_steps of
// the platform database, so a step that stops halfway continues from its saved state.
// The advisory lock belongs to one connection: when that was cut, another run may be in the step, so
// the holder is compared before each write of the progress and the run ends with `LockLostError`;
// the next run continues.
// A row of meta.online_steps whose step has no file any more (the old example 0001_example)
// is never changed or removed; the run logs one line naming such rows and goes on.
// While a move of a tenant is between `copying` and `switched` no step starts (docs/contracts/
// tenancy.md §8): the migrator's writes pass a move's window and its catch-up unseen. A step
// that is done is skipped as ever, so a run with nothing left to do still ends with exit 0.
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'tsx/esm/api';
import type { Json, OnlineStep, OnlineStepContext } from './contract.ts';
import { type Env, loadDbEnv, targetFromArgs } from './env.ts';
import {
  connect,
  databaseName,
  ensureMetaTables,
  quoteIdent,
  requireLock,
  withTryLock,
} from './migrate.ts';
import { registryEnv } from './migrate-targets.ts';
import { movesInProgress, platformRunner } from './move-guard.ts';
import { platformApi } from './platform-api.ts';
import { tenantDbFor } from './tenant-db.ts';

export interface OnlineOptions {
  env?: Env;
  target?: string;
  /** Folder of the step files; default `packages/db/online`. */
  stepsDir?: string;
  /** Steps to run instead of the files of `stepsDir` (tests). */
  steps?: OnlineStep[];
  /** Schema of the bookkeeping tables; `meta` except in tests. */
  schema?: string;
  log?: (line: string) => void;
}

export interface OnlineResult {
  ran: string[];
  skipped: string[];
}

export const defaultStepsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'online');
const stepFile = /^(\d{4}_[a-z0-9_]+)\.ts$/;

/**
 * Reads the step files of a folder in file order; with `only`, the file of that step alone.
 * The files of one call share what they import, which is then loaded once and not once per file; the
 * next call loads everything anew. The loader stays registered: a step may import while it runs.
 */
export async function loadSteps(
  dir: string = defaultStepsDir,
  only?: string,
): Promise<OnlineStep[]> {
  const names = readdirSync(dir)
    .filter((n) => n.endsWith('.ts') && (only === undefined || n === `${only}.ts`))
    .sort();
  const steps: OnlineStep[] = [];
  const loader = register({ namespace: `online-steps-${randomUUID()}` });
  for (const name of names) {
    const m = stepFile.exec(name);
    if (!m?.[1])
      throw new Error(`online step ${name}: the name must look like 0001_what_it_does.ts`);
    // The step files are code of this repository, not data; tsx loads TypeScript.
    const mod = (await loader.import(join(dir, name), import.meta.url)) as Partial<OnlineStep> & {
      default?: Partial<OnlineStep>;
    };
    const exported = typeof mod.run === 'function' ? mod : (mod.default ?? {});
    if (typeof exported.run !== 'function' || typeof exported.id !== 'string') {
      throw new Error(`online step ${name}: it must export { id, run(ctx) }`);
    }
    if (exported.id !== m[1]) {
      throw new Error(`online step ${name}: its id "${exported.id}" must be "${m[1]}"`);
    }
    steps.push({ id: exported.id, run: exported.run });
  }
  return steps;
}

/**
 * The next 100 tenants of `platform.tenants` after `after`, whatever their status, in id order:
 * the walk of `forEachTenant(fn, { all: true })`, on the runner's own platform connection.
 */
async function everyTenant(
  sql: ReturnType<typeof connect>,
  after: string | null,
): Promise<string[]> {
  const rows = await sql.unsafe(
    `select t.id::text as id from platform.tenants t
      where t.id > coalesce($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      order by t.id limit 100`,
    [after],
  );
  return rows.map((r) => String(r.id));
}

/**
 * Throws while a tenant is being moved. The caller holds the lock `erp:online:meta`, which the
 * start of a copy and the window of a move take too, so none begins until the caller lets go.
 */
async function refuseDuringMove(sql: ReturnType<typeof connect>, stepId: string): Promise<void> {
  const moves = await movesInProgress(platformRunner(sql));
  if (moves.length === 0) return;
  const names = moves.map((m) => `${m.id} (tenant ${m.tenantId}, ${m.state})`).join(', ');
  throw new Error(
    `refused before ${stepId}: ${moves.length} move(s) of a tenant in progress: ${names}; run this again when they have ended`,
  );
}

export async function runOnline(options: OnlineOptions = {}): Promise<OnlineResult> {
  const env = registryEnv(options.target, options.env);
  const { platformUrl } = loadDbEnv('migrator', env);
  const schema = options.schema ?? 'meta';
  const log = options.log ?? ((line) => console.log(line));
  const steps = options.steps ?? (await loadSteps(options.stepsDir));
  const table = `${quoteIdent(schema)}.online_steps`;

  const sql = connect(platformUrl);
  const result: OnlineResult = { ran: [], skipped: [] };
  try {
    await withTryLock(sql, `erp:online:${schema}`, async (holder) => {
      await ensureMetaTables(sql, schema);
      for (const step of steps) {
        // A step that is done is not run again, so it needs no look: a release that brings no
        // new step passes while a move waits for its window, and the refusal names the first
        // step that would have run.
        const [was] = await sql.unsafe(`select status from ${table} where id = $1`, [step.id]);
        if (was?.status === 'done') {
          result.skipped.push(step.id);
          continue;
        }
        // Another run may have the lock by now; what keeps a move out is that this one has it.
        await requireLock(sql, holder);
        if (schema === 'meta') await refuseDuringMove(sql, step.id);
        await sql.unsafe(`insert into ${table} (id) values ($1) on conflict (id) do nothing`, [
          step.id,
        ]);
        const [row] = await sql.unsafe(`select status, state from ${table} where id = $1`, [
          step.id,
        ]);
        if (row?.status === 'done') {
          result.skipped.push(step.id);
          continue;
        }
        const api = platformApi('migrator', env);
        const ctx: OnlineStepContext = {
          platform: api,
          env,
          state: (row?.state ?? null) as Json | null,
          async saveState(state) {
            await requireLock(sql, holder);
            await sql.unsafe(
              `update ${table} set state = $2::jsonb, updated_at = now() where id = $1`,
              [step.id, state === null ? null : JSON.stringify(state)],
            );
            ctx.state = state;
          },
          async forEachTenant(fn, walk) {
            // The last finished tenant is kept as a job cursor of the platform database, apart
            // from the state of the step; an empty cursor means the pass is complete. With
            // `{ all: true }` the walk lists `platform.tenants` itself, closed tenants too.
            const cursor = `online:${schema}:${step.id}`;
            // It is written on another connection, so the lock is looked at before each write.
            const setCursor = async (value: string): Promise<void> => {
              await requireLock(sql, holder);
              await api.job_cursor_set(cursor, value);
            };
            let after = (await api.job_cursor_get(cursor)) || null;
            for (;;) {
              const ids = walk?.all
                ? await everyTenant(sql, after)
                : await api.sweep_tenants(after, 100);
              if (ids.length === 0) break;
              for (const id of ids) {
                await fn(tenantDbFor(id, 'migrator', env), id);
                after = id;
                await setCursor(id);
              }
            }
            await setCursor('');
          },
        };
        log(`online: running ${step.id}${ctx.state === null ? '' : ' (continuing)'}`);
        await step.run(ctx);
        await requireLock(sql, holder);
        await sql.unsafe(`update ${table} set status = 'done', updated_at = now() where id = $1`, [
          step.id,
        ]);
        result.ran.push(step.id);
      }
      const known = new Set(steps.map((x) => x.id));
      const recorded = (await sql.unsafe(`select id from ${table}`)) as unknown as { id: string }[];
      const orphans = recorded
        .map((r) => r.id)
        .filter((id) => !known.has(id))
        .sort();
      if (orphans.length > 0) {
        log(
          `online: ${orphans.length} recorded step(s) without a file, left as they are: ${orphans.join(', ')}`,
        );
      }
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
  log(
    `online: ok on ${databaseName(platformUrl)}, ${result.ran.length} step(s) run, ${result.skipped.length} already done`,
  );
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await runOnline({ target: targetFromArgs(process.argv.slice(2)) });
  } catch (e) {
    console.error(`online: ${(e as Error).message}`);
    process.exit(1);
  }
}
