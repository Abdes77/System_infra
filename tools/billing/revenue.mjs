// pnpm billing:revenue --from YYYY-MM-DD [--target <t>]
//   Stores what companies paid from that day (UTC) on: paid invoices, refunds and disputes, read
//   from Stripe's lists (backfillRevenue of packages/server-admin). Run it once for the time before
//   this was built; it may run again at any time and stores nothing twice.
// With --target (dev, test, ...) it runs against that local database, and without a Stripe key
// against the stand-in; without it the process environment is used as it is (a hosted admin
// environment: PLATFORM_DATABASE_URL, TENANT_DATABASE_URL, STRIPE_SECRET_KEY) and no local database is ever tried.
// One JSON line is printed: counts, and for each object that could not be stored its Stripe id
// (invoice, refund or dispute) and a code. Exit code 1 on bad arguments, on an error (only its code
// is printed, never a message of it) and on any `failed` entry.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { commandEnv, DbEnvError, localDbEnv } from '../../packages/db/src/env.ts';
import { checkHostedEnv, redact } from '../credits/run.mjs';

/** The time of one call of `backfillRevenue`, in milliseconds. */
const BUDGET_MS = 20_000;

class UsageError extends Error {}

/** The command line as `{ from, target }`; an error for anything else. */
function argumentsOf(argv, now) {
  const { from: day, target } = parseArgs({
    args: argv,
    options: { from: { type: 'string' }, target: { type: 'string' } },
  }).values;
  if (day === undefined) throw new UsageError('--from YYYY-MM-DD is missing');
  const from = new Date(`${day}T00:00:00.000Z`);
  // The round trip refuses 2026-02-30, which Date would read as a day of March.
  const real = /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(from.getTime());
  if (!real || from.toISOString().slice(0, 10) !== day) {
    throw new UsageError('--from must be a day such as 2026-01-31');
  }
  if (from > now) throw new UsageError('--from must not be in the future');
  if (target !== undefined) commandEnv(target); // refuses an unknown target
  return { day, from, target };
}

/** `backfillRevenue` on the databases and the Stripe account of the environment. */
async function realBackfill(target) {
  if (target !== undefined) {
    Object.assign(process.env, localDbEnv(target));
    process.env.APP_ENV ??= 'development';
  } else {
    checkHostedEnv(process.env);
    if (!process.env.STRIPE_SECRET_KEY) {
      throw Object.assign(new Error('no key'), { code: 'stripe_key_missing' });
    }
  }
  const { platformApi, setDbRole } = await import('../../packages/db/src/index.ts');
  setDbRole('admin');
  const { createStripeClient } = await import('../../packages/server/src/index.ts');
  const { backfillRevenue } = await import('../../packages/server-admin/src/revenue/index.ts');
  const deps = { stripe: createStripeClient(), platform: platformApi('admin') };
  return (input) => backfillRevenue(deps, input);
}

/** The code of an error; Stripe names some of its errors by their type only. */
function codeOf(error) {
  for (const value of [error?.code, error?.type]) {
    if (typeof value === 'string' && /^\w{1,64}$/.test(value)) return value;
  }
  return 'unexpected_error';
}

/** The command. `deps`: `backfill`, `now`, `log`; those not given are the real ones. */
export async function main(argv, deps = {}) {
  const log = deps.log ?? ((line) => console.log(line));
  const now = deps.now ?? new Date();
  const fail = (error, message) => {
    log(JSON.stringify({ ok: false, error, ...(message ? { message: redact(message) } : {}) }));
    return 1;
  };
  let args;
  try {
    args = argumentsOf(argv, now);
  } catch (error) {
    // The other messages repeat what was typed, which may be a key or an address.
    const usage = 'use --from YYYY-MM-DD [--target <t>]';
    return fail('bad_arguments', error instanceof UsageError ? error.message : usage);
  }
  try {
    const backfill = deps.backfill ?? (await realBackfill(args.target));
    const sum = { read: 0, added: 0, skipped: 0, failed: [] };
    let resume = null;
    for (;;) {
      const answer = await backfill({ from: args.from, now, budgetMs: BUDGET_MS, resume });
      for (const name of ['read', 'added', 'skipped']) sum[name] += answer[name];
      sum.failed.push(...answer.failed.map(({ id, code }) => ({ id, code })));
      if (answer.done) break;
      if (answer.resume === resume) {
        throw Object.assign(new Error('no progress'), { code: 'no_progress' });
      }
      resume = answer.resume;
    }
    const ok = sum.failed.length === 0;
    log(redact(JSON.stringify({ ok, from: args.day, ...sum })));
    return ok ? 0 : 1;
  } catch (error) {
    if (error instanceof DbEnvError) return fail('db_env_missing', error.message);
    return fail(codeOf(error));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Without waiting for the database connections, which close only after some idle seconds.
  process.exit(await main(process.argv.slice(2)));
}
