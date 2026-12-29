// pnpm credits:run [--month YYYY-MM] [--apply] [--staff <staff id>] [--target <t>]
//   (no flag)       the monthly run (runMonthlyCredits) until it answers `done`
//   --month M       compute the service credits of month M, page by page until `done`
//   --month M --apply   and then apply them (needs --staff, a staff id, for the audit row)
//   --apply         the same for last month (the month before now, in UTC)
// With --target (dev, test, ...) the command runs against that local database, as
// `pnpm seed` does; without it the process environment is used as it is (a hosted admin
// environment: ADMIN_*_DATABASE_URL, STRIPE_SECRET_KEY) and no local database is ever tried.
// One JSON summary line is printed. Exit code 1 on bad arguments, on an error thrown by a
// function (only its `code` is printed, never a message or a stack) and on any `failed` entry.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandEnv, DbEnvError, loadDbEnv, localDbEnv } from '../../packages/db/src/env.ts';

/** The time one call may take, in milliseconds. */
export const BUDGET_MS = 20_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** More pages than any real run has: a function that never says `done` ends the command. */
const MAX_PAGES = 10_000;

class UsageError extends Error {}

/** The command line as `{ month, apply, staff, target }`; a UsageError for anything else. */
export function parseArgs(argv) {
  const out = { month: undefined, apply: false, staff: undefined, target: undefined };
  const value = (name, inline, i) => {
    if (inline !== undefined) return [inline, i];
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) throw new UsageError(`${name} needs a value`);
    return [next, i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].startsWith('--') ? argv[i].split(/=(.*)/s, 2) : [argv[i]];
    if (name === '--apply') out.apply = true;
    else if (name === '--month') [out.month, i] = value(name, inline, i);
    else if (name === '--staff') [out.staff, i] = value(name, inline, i);
    else if (name === '--target') [out.target, i] = value(name, inline, i);
    else throw new UsageError(`unknown argument ${name}`);
  }
  if (out.month !== undefined && !MONTH.test(out.month)) {
    throw new UsageError('--month must look like 2026-11');
  }
  if (out.apply) {
    if (out.staff === undefined) throw new UsageError('--apply needs --staff <staff id>');
  }
  if (out.staff !== undefined && !UUID.test(out.staff)) {
    throw new UsageError('--staff must be a staff id (a UUID)');
  }
  return out;
}

/** The month before `date`, in UTC, as `YYYY-MM`. */
export function lastMonth(date) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth(); // 0-based: the month before is m - 1
  const year = m === 0 ? y - 1 : y;
  return `${String(year).padStart(4, '0')}-${String(m === 0 ? 12 : m).padStart(2, '0')}`;
}

/** Removes anything that looks like a Stripe key from a line before it is printed. */
export const redact = (text) => text.replace(/\b(?:sk|rk|pk|whsec)_[A-Za-z0-9_]+/g, '[redacted]');

/** The entries of `failed` as `{ tenantId, code }`: nothing else of them is printed. */
const failedOf = (answer) =>
  (Array.isArray(answer?.failed) ? answer.failed : []).map((f) => ({
    tenantId: typeof f?.tenantId === 'string' ? f.tenantId : null,
    code: typeof f?.code === 'string' ? f.code : 'error',
  }));

/**
 * Without --target the environment must name the databases itself: the database package falls
 * back to the local `dev` database when PLATFORM_DATABASE_URL and MIGRATOR_PLATFORM_DATABASE_URL
 * are both unset, and the command must never reach a local database by accident. A DbEnvError
 * names the missing variable (never a value).
 */
export function checkHostedEnv(env = process.env) {
  if (commandEnv(undefined, env) !== env) {
    throw new DbEnvError(
      'PLATFORM_DATABASE_URL (or MIGRATOR_PLATFORM_DATABASE_URL) is not set; use --target <t> for a local database',
    );
  }
  loadDbEnv('admin', env);
}

/** The functions of packages/server-admin/src/credits, loaded when `main` is given none. */
async function defaultDeps(target) {
  if (target !== undefined) {
    Object.assign(process.env, localDbEnv(target));
    process.env.APP_ENV ??= 'development';
  } else {
    checkHostedEnv(process.env);
  }
  const { setDbRole } = await import('../../packages/db/src/index.ts');
  setDbRole('admin');
  const credits = await import('../../packages/server-admin/src/credits/index.ts');
  return creditFunctions(credits);
}

/**
 * The command's three functions on top of the credit functions of packages/server-admin: the
 * options `main` passes (`after`, `resume`, `budgetMs`, `source`, `staffId`) become their
 * `paging` and `deps.audit`. `base`: more `deps` for every call (tests give the Stripe client,
 * the uptime source and the tenants).
 */
export function creditFunctions(credits, base = {}) {
  const deps = (options) => ({
    ...base,
    audit: { source: options?.source ?? 'cli', staffId: options?.staffId ?? null },
  });
  const paging = (options) => ({ after: options?.after ?? null, budgetMs: options?.budgetMs });
  return {
    compute: (month, options) => credits.computeCredits(month, paging(options), deps(options)),
    apply: (month, options) => credits.applyCredits(month, paging(options), deps(options)),
    run: (now, options) =>
      credits.runMonthlyCredits(
        now,
        { budgetMs: options?.budgetMs ?? BUDGET_MS, resume: options?.resume ?? null },
        deps(options),
      ),
  };
}

/** Calls `step(cursor)` until it answers `done`; the cursor of the next call is `cursorOf(answer)`. */
async function pagesOf(step, cursorOf) {
  const answers = [];
  let cursor;
  for (let n = 0; n < MAX_PAGES; n++) {
    const answer = await step(cursor);
    answers.push(answer);
    if (answer?.done === true) return answers;
    const next = cursorOf(answer);
    if (next === undefined || next === null || next === cursor) {
      throw Object.assign(new Error('no progress'), { code: 'credits_no_progress' });
    }
    cursor = next;
  }
  throw Object.assign(new Error('too many pages'), { code: 'credits_no_progress' });
}

/**
 * The command. `deps`: `compute`, `apply`, `run`, `now`, `log`; those not given are the real
 * ones. Resolves to the exit code.
 */
export async function main(argv, deps = {}) {
  const log = deps.log ?? ((line) => console.log(line));
  const now = deps.now ?? (() => new Date());
  const fail = (code, message) => {
    log(JSON.stringify({ ok: false, error: code, ...(message ? { message } : {}) }));
    return 1;
  };
  let args;
  try {
    args = parseArgs(argv);
    if (args.target !== undefined) commandEnv(args.target); // refuses an unknown target
  } catch (error) {
    if (error instanceof UsageError || error instanceof DbEnvError) {
      return fail('bad_arguments', redact(error.message));
    }
    throw error;
  }
  try {
    let { compute, apply, run } = deps;
    if (!compute || !apply || !run) {
      const real = await defaultDeps(args.target);
      compute ??= real.compute;
      apply ??= real.apply;
      run ??= real.run;
    }
    const staffId = args.staff;
    const summary = { ok: true };
    let failed = [];
    if (args.month === undefined && !args.apply) {
      const answers = await pagesOf(
        (resume) => run(now(), { resume, budgetMs: BUDGET_MS, source: 'cli' }),
        (answer) => answer.resume,
      );
      const last = answers.at(-1);
      Object.assign(summary, {
        mode: 'run',
        pages: answers.length,
        month: last?.month ?? null,
        phase: last?.phase ?? null,
        computed: last?.computed ?? null,
        applied: last?.applied ?? null,
        skipped: last?.skipped ?? null,
      });
      failed = answers.flatMap(failedOf);
    } else {
      const month = args.month ?? lastMonth(now());
      const options = (after) => ({ after, budgetMs: BUDGET_MS, source: 'cli', staffId });
      const computed = await pagesOf(
        (after) => compute(month, options(after)),
        (answer) => answer.next,
      );
      failed = computed.flatMap(failedOf);
      Object.assign(summary, {
        mode: args.apply ? 'apply' : 'compute',
        month,
        pages: computed.length,
      });
      if (args.apply) {
        const applied = await pagesOf(
          (after) => apply(month, options(after)),
          (answer) => answer.next,
        );
        failed = [...failed, ...applied.flatMap(failedOf)];
        summary.applyPages = applied.length;
        summary.applied = applied.reduce((sum, a) => sum + (Number(a?.applied) || 0), 0);
      }
    }
    summary.failed = failed;
    summary.ok = failed.length === 0;
    log(redact(JSON.stringify(summary)));
    return failed.length === 0 ? 0 : 1;
  } catch (error) {
    if (error instanceof DbEnvError) return fail('db_env_missing', redact(error.message));
    const code = typeof error?.code === 'string' && /^\w+$/.test(error.code) ? error.code : null;
    return fail(code ?? 'unexpected_error');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
