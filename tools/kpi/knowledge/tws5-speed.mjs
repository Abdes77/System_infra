// TWS5-SPEED: how long an answer of `readKnowledge` takes with 5,000 tenants of 500 active facts
// (Q45.508). `KWS_STEP=<step> node tools/kpi/knowledge.mjs --only TWS5-SPEED`, about two minutes.
//
//  1. A leftover database `erp_knowledge_kpi` is dropped. Less than 15 GB free where PostgreSQL
//     keeps its data: refused before anything is made.
//  2. The database is created, migrated and given the platform seed; speed-child.ts mode `load`
//     writes the tenants, mode `measure` makes the calls one after another and explains the
//     statements of one tenant.
//  3. The rows are counted, and how often `knowledge_items_search_idx` was used: that index is
//     shared by all tenants, so a plan that walks it gets slower with the platform. One use, in a
//     call or in an explained plan, and the measurement fails.
//  4. The database is dropped, also after an error, a signal or the hard stop after 30 minutes.
//
// The value is the largest p95 of the five asks. A run that cannot answer throws, which the
// runner records as `value: null` with the reason.
import { spawn } from 'node:child_process';
import { statfsSync } from 'node:fs';
import { join } from 'node:path';
import { psql } from '../../db/lib.mjs';
import { DEFAULT_STEP } from '../knowledge.mjs';
import { repoRoot } from '../lib.mjs';
import { limitsEnv, percentile } from '../limits.mjs';

export const id = 'TWS5-SPEED';
export const DATABASE = 'erp_knowledge_kpi';
export const TENANTS = 5000;
export const ACTIVE_FACTS = 500;
export const CALLS = 2000;
export const ASKS = ['empty', 'core', 'search', 'categories', 'everything'];
export const MAX_P95_MS = 20;
export const MAX_QUERIES = 3;
export const MIN_FREE_BYTES = 15e9;
export const TOTAL_MAX_MS = 30 * 60_000;
export const SHARED_INDEX = 'knowledge_items_search_idx';
export const target =
  'readKnowledge p95 <= 20 ms with at most 3 queries (500 facts a tenant, 5,000 tenants)';

const tenth = (n) => Math.round(n * 10) / 10;

/**
 * Throws unless every database URL of `env` leads to `DATABASE`: the load drops an index all
 * tenants share and writes thousands of tenants, which may happen in no other database.
 */
export function assertOwnDatabase(env) {
  const urls = Object.entries(env).filter(([name, url]) => name.includes('DATABASE_URL') && url);
  const other = urls.filter(([, url]) => new URL(url).pathname !== `/${DATABASE}`);
  if (urls.length === 0 || other.length > 0) {
    const names = other.map(([name]) => name).join(', ') || 'no database URL is set';
    throw new Error(`this runs in the database ${DATABASE} only: ${names}`);
  }
}

/**
 * The reading of a run. Throws when it is none: too few tenants, facts or calls, or a plan that
 * walks the shared index. `r.ms` and `r.indexes` are lists by ask and by statement; `r.freshMs` are
 * the calls whose tenant was not in the 30 s memory of the features, the slower ones.
 */
export function speedReading(r, { step, at, tenants = TENANTS }) {
  if (r.tenants !== tenants || r.activeFacts !== tenants * ACTIVE_FACTS) {
    throw new Error(`${r.tenants} tenants with ${r.activeFacts} active facts were loaded`);
  }
  for (const ask of ASKS) {
    const calls = r.ms[ask]?.length ?? 0;
    if (calls < CALLS / ASKS.length) throw new Error(`only ${calls} calls of the ask ${ask}`);
  }
  const p95 = Object.fromEntries(ASKS.map((ask) => [ask, percentile(r.ms[ask], 0.95)]));
  const times = ASKS.map(
    (ask) => `${ask} ${tenth(percentile(r.ms[ask], 0.5))} / ${tenth(p95[ask])}`,
  ).join(', ');
  const walked = Object.keys(r.indexes).filter((name) => r.indexes[name].includes(SHARED_INDEX));
  if (walked.length > 0 || r.sharedIndexScans > 0) {
    throw new Error(
      `a plan walks ${SHARED_INDEX}, which all tenants share: ${r.sharedIndexScans} scans, ` +
        `explained statements ${walked.join(', ') || 'none'} (p50 / p95 in ms: ${times})`,
    );
  }
  const highest = Math.max(...Object.values(p95));
  const fresh = ASKS.map(
    (ask) =>
      `${ask} ${r.freshMs[ask].length} calls ${tenth(percentile(r.freshMs[ask], 0.95) ?? 0)}`,
  ).join(', ');
  const indexes = Object.entries(r.indexes)
    .map(([name, used]) => `${name} ${used.join(' + ') || 'none'}`)
    .join(', ');
  return {
    value: tenth(highest),
    pass: highest <= MAX_P95_MS && r.maxQueries <= MAX_QUERIES,
    detail:
      `step ${step} at ${at}; ${CALLS} calls one after another, p50 / p95 in ms: ${times}; at ` +
      `most ${r.maxQueries} queries a call; ${r.nothing} calls answered with nothing (setting ` +
      `off); p95 of only the calls of a tenant not read in the last 30 s: ${fresh}; ${r.tenants} tenants, ` +
      `${r.activeFacts} active facts, database ${tenth(r.bytes / 1e9)} GB, loaded in ` +
      `${r.loadSeconds} s; indexes: ${indexes}; ${SHARED_INDEX} never used`,
  };
}

/**
 * Runs the parts in their order and always ends with `stop` and `drop`, also when a part throws
 * or `maxMs` has passed. After `stop` a running part must end.
 */
export async function runParts(parts, maxMs = TOTAL_MAX_MS) {
  let timer;
  const tooLong = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`stopped: not finished after ${maxMs / 60_000} minutes`)),
      maxMs,
    );
  });
  let work = Promise.resolve();
  try {
    await parts.drop();
    const free = await parts.freeBytes();
    if (free < MIN_FREE_BYTES) {
      throw new Error(`${tenth(free / 1e9)} GB free where PostgreSQL keeps its data; needs 15`);
    }
    work = parts.run();
    return await Promise.race([work, tooLong]);
  } finally {
    clearTimeout(timer);
    parts.stop();
    // Nothing of it may still make the database again after the drop.
    await Promise.allSettled([work]);
    await parts.drop();
  }
}

// ---------------------------------------------------------------------------------------------
// The run.

const CHILD_FILE = join(repoRoot, 'tools', 'kpi', 'knowledge', 'speed-child.ts');
const log = (line) => console.log(`tws5-speed: ${line}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The environment of the tests with every database URL pointed at `DATABASE`. */
function speedEnv() {
  const env = limitsEnv();
  for (const name of Object.keys(env).filter((key) => key.includes('DATABASE_URL'))) {
    const url = new URL(env[name]);
    url.pathname = `/${DATABASE}`;
    env[name] = url.toString();
  }
  return env;
}

function realParts(tenants) {
  const env = speedEnv();
  const children = new Set();
  let stopped = false;

  /** Runs a node process to its end; resolves to its lines. */
  const run = (args) =>
    new Promise((resolve, reject) => {
      if (stopped) throw new Error('stopped');
      const child = spawn(process.execPath, args, {
        cwd: repoRoot,
        env,
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      children.add(child);
      let out = '';
      child.stdout.on('data', (chunk) => {
        out += chunk;
      });
      child.once('error', reject);
      child.once('close', (code, signal) => {
        children.delete(child);
        if (code === 0) resolve(out.split('\n'));
        else reject(new Error(`${args.join(' ').slice(0, 200)} ended with ${code ?? signal}`));
      });
    });
  const child = async (mode) => {
    const lines = await run(['--import', 'tsx', CHILD_FILE, mode, String(tenants)]);
    const line = lines.find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(`speed-child ${mode} printed no result`);
    return JSON.parse(line.slice('RESULT '.length));
  };
  const number = (sql) => Number(psql(sql, { db: DATABASE }));

  return {
    drop: () => psql(`drop database if exists ${DATABASE} with (force)`),
    freeBytes: () => {
      const { bavail, bsize } = statfsSync(psql('show data_directory'));
      return bavail * bsize;
    },
    stop: () => {
      stopped = true;
      for (const process of children) process.kill('SIGKILL');
    },
    run: async () => {
      await run([join(repoRoot, 'tools/db/ensure.mjs')]);
      psql(`create database ${DATABASE} owner erp_migrator`);
      await run(['--import', 'tsx', 'packages/db/src/migrate.ts']);
      await run(['--import', 'tsx', 'tools/seed/platform.mjs']);
      log(`loading ${tenants} tenants`);
      const started = Date.now();
      await child('load');
      const loadSeconds = Math.round((Date.now() - started) / 1000);
      log(`loaded in ${loadSeconds} s; measuring`);
      const measured = await child('measure');
      // A session counts its index scans for good when it ends.
      const sessions = `select count(*) from pg_stat_activity
        where datname = '${DATABASE}' and usename = 'erp_client'`;
      for (let i = 0; number(sessions) > 0; i++) {
        if (i === 100) throw new Error('the sessions of the measurement did not end');
        await sleep(100);
      }
      return {
        ...measured,
        loadSeconds,
        tenants: number(`select count(distinct tenant_id) from tenant.knowledge_items`),
        activeFacts: number(
          `select count(*) from tenant.knowledge_items where archived_at is null`,
        ),
        bytes: number(`select pg_database_size('${DATABASE}')`),
        sharedIndexScans: number(
          `select idx_scan from pg_stat_user_indexes where indexrelname = '${SHARED_INDEX}'`,
        ),
      };
    },
  };
}

/** `tenants`: fewer only to try the measurement out; the KPI is measured with all of them. */
export async function measure({ tenants = TENANTS } = {}) {
  const parts = realParts(tenants);
  const signals = ['SIGINT', 'SIGTERM'];
  const onSignal = () => {
    parts.stop();
    parts.drop();
    process.exit(1);
  };
  for (const signal of signals) process.once(signal, onSignal);
  try {
    const result = await runParts(parts);
    const step = process.env.KWS_STEP || DEFAULT_STEP;
    return speedReading(result, { step, at: new Date().toISOString(), tenants });
  } finally {
    for (const signal of signals) process.off(signal, onSignal);
  }
}
