// KWS26: whether the price a visitor sees on the site of the platform's owner is the price signup answers
// to the link beside it (docs/design/part-45.md section 13; autobuild/SPEC.md Q45.1504, KWS26a).
//
//   node tools/kpi/sites.mjs --only KWS26 [--gate]          the measurement, about a minute
//     [--seed <n>]                                          other visits; the seed is in the detail
//     [--visits <n>] [--plant mode|link|page|kept]          a trial, any of these
//
// What `measure` answers and when it throws is the contract in the head of ../sites.mjs.
//
//  1. Database `erp_kws26_kpi` is dropped, created, migrated and seeded.
//  2. A child (./kws26-child.ts) has ten sites of the platform's owner, each with three plans and offers
//     of its own, on the real site app, and the real client API with the stand-in of Stripe. Before every
//     visit staff change something (./kws26-world.ts): a price, its currency, interval or tax, an offer
//     made, changed, ended, paused, used up, with its own price, with a card, without an end. Ten visits at
//     a time; now and then one more to a site that names no plan and shows all of them. In one turn of ten
//     the platform refuses the site an answer, or is late with it (./kws26-plan.mjs).
//  3. Each page is read as HTML by a reader of its own (./kws26-read.mjs), in English or Swedish. Then
//     the link of each card is followed: somebody signed in asks `signup.terms` with its query.
//  4. The database is dropped, with everything in it.
//
// Targets: 0 cards whose amount, currency, interval, tax, days or card is not that of the answer, and 0
// prices shown while they could not be read. A page without a price where signup has one differs too,
// unless the site could not read it. Counted as well: a plan, or an offer with its code, that the site
// was told to show and signup sells, and the page leaves out; an answer of signup that is not what staff
// sell (the page has its terms from the same code, `plan-terms`, and would say the same wrong thing); a
// reading of the site that failed though the platform was there, for any reason but time.
// Fewer than 600 visits with a price are no measurement, nor is a run with a kind of change that no visit
// with a price came after, or one in which the site was too slow at more than one visit in fifty.
//
// `--plant`: one fault on purpose, which has to be found at the visits it was planted in, or the run is an
// error. `mode`: the site is set to the prices of real money, signup to those of a test. `page`: the last
// digit of an amount. `link`: the code of the offer gets lost. `kept`: a page from before is shown while
// the platform is out of reach. Nothing is recorded, and the trial ends as missed.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { psql } from '../../db/lib.mjs';
import { repoRoot } from '../lib.mjs';
import { childEnv as testEnv } from './kws9.mjs';
import { judge } from './kws26-judge.mjs';
import { SEED, VISITS } from './kws26-plan.mjs';
import { running } from './lib.mjs';

export const DATABASE = 'erp_kws26_kpi';
/** All commands of a run together. */
const RUN_MAX_MS = 10 * 60_000;
export const PLANTS = ['mode', 'link', 'page', 'kept'];

export const kpi = {
  id: 'KWS26',
  target:
    '1,000 generated visits with offers and changes in between, at least 600 of them with a price: 0 differences of amount, currency, interval, tax, days or card between the page and signup.terms with its link; 0 prices shown that could not be read; 0 plans left out that signup sells',
};

/** `{ visits, seed, plant }`; `plant` null without one. */
export function parseArgs(argv) {
  const said = (name) => {
    const at = argv.indexOf(name);
    return at === -1 ? undefined : (argv[at + 1] ?? '');
  };
  const number = (name, otherwise, from, to) => {
    const text = said(name);
    if (text === undefined) return otherwise;
    const value = Number(text);
    if (!/^\d+$/.test(text) || value < from || value > to) {
      throw new Error(`${name} takes a whole number from ${from} to ${to}`);
    }
    return value;
  };
  const plant = said('--plant') ?? null;
  if (plant !== null && !PLANTS.includes(plant)) {
    throw new Error(`--plant takes one of ${PLANTS.join(', ')}`);
  }
  return {
    visits: number('--visits', VISITS, 100, VISITS),
    seed: number('--seed', SEED, 0, 2 ** 31),
    plant,
  };
}

/** The test environment (.env.test) on `DATABASE`; nothing that leads to a real payment service. */
export function childEnv(base = process.env, root = repoRoot) {
  const env = testEnv(base, root);
  for (const name of Object.keys(env)) {
    if (!name.includes('DATABASE_URL')) continue;
    const url = new URL(env[name]);
    url.pathname = `/${DATABASE}`;
    env[name] = url.toString();
  }
  for (const name of Object.keys(env)) {
    if (/^(?:STRIPE_|DEPLOY_MODE$|TENANT_DOMAIN$|SITES_|PLAN_PRICES_MODE$)/.test(name)) {
      delete env[name];
    }
  }
  return env;
}

const drop = () => psql(`drop database if exists ${DATABASE} with (force)`);

/** One run at a time: it has one database. It is dropped also after an error and on a signal. */
export async function measure({ argv, root = repoRoot }) {
  const asked = parseArgs(argv);
  const started = Date.now();
  return running(async (defer) => {
    const env = childEnv(process.env, root);
    /** Runs a file of ours in a process group of its own; answers the `result` it sends, if any. */
    const run = async (args) => {
      const child = spawn(process.execPath, args, {
        cwd: root,
        env,
        detached: true,
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      });
      const closed = once(child, 'close');
      const kill = () => {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          // Nobody of it is left.
        }
      };
      const late = setTimeout(kill, started + RUN_MAX_MS - Date.now());
      defer(async () => {
        kill();
        await closed.catch(() => {});
      });
      let result = null;
      child.on('message', (message) => {
        result = message?.result ?? result;
      });
      const [code, signal] = await closed.finally(() => clearTimeout(late));
      if (code !== 0) throw new Error(`${args.join(' ')} ended with ${code ?? signal}`);
      return result;
    };
    await run(['tools/db/ensure.mjs']);
    defer(drop);
    drop();
    psql(`create database ${DATABASE} owner erp_migrator`);
    await run(['--import', 'tsx', 'packages/db/src/migrate.ts']);
    await run(['--import', 'tsx', 'tools/seed/platform.mjs']);
    const result = await run([
      ...['--import', 'tsx', 'tools/kpi/sites/kws26-child.ts'],
      JSON.stringify(asked),
    ]);
    if (result === null) throw new Error('the visits gave no result');
    return judge(result, { ...asked, seconds: Math.round((Date.now() - started) / 1000) });
  });
}
