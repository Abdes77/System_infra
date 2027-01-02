// `pnpm kpi:intake [--print] [--gate] [--step <id>] [--records <n>]`: KIMP5, the speed of an import
// (TIMPSS10; autobuild/SPEC.md, "KPIs of this track"; docs/design/part-40-core.md section 9): the
// preview and the load of 100,000 records of three types with references and money.
//
//  1. The database `erp_intake_kpi` is dropped, created, migrated and given the platform seed. The
//     worker is the product's own (`apps/worker/src/main.ts`, every job, its real queues), a process
//     of its own.
//  2. Another process (`child`) makes a workspace on the CRM template and stages companies (one of
//     four with a company above it, which is written in a second pass), contacts and deals. It sends
//     `plan.save`, `preview.start` and `load.start` to the API as its administrator, and waits.
//     Preview and load are measured from before the call that starts them until their end is seen in
//     the database, the waiting in the queue included.
//  3. Everything is counted in the database: every record, reference, link and amount once.
//  4. Another project of the workspace, of 250,000 staged rows, is previewed twice, by a worker whose transactions are cut off
//     after 5 seconds: the second preview takes off what the first one left. The product logs a
//     transaction that takes more than half of its limit (`tx.slow`), and those lines are read here.
//  5. The database is dropped.
//
// Not counted: collecting the files (KPI "Staging", TIMPR) and the proposal. The rows are put into
// staging with SQL, as a collect leaves them. How the server writes to its disk stands in the detail:
// a machine for tests runs with `fsync` off, where a commit waits for nothing.
//
// The seconds of a load are told apart by its own audit rows, each at the beginning of its commit, and
// add up to the whole: `prepare` ends with the hand-over of a batch, `import` (T06C's job) with the
// end of the import, `settle` with the commit that settles it, `verify` with the end of the load. Each
// holds the waiting for the queue before it; `waiting` tells how much of the load that was in all.
//
// `--step <id>` writes KIMP5 into autobuild/kpi.json and a row of docs/KPI_LOG.md; `--print` and a
// command with neither write nothing. `--records <n>` is a trial of another size (the 250,000 shrink
// with it): it writes nothing and `--gate` refuses it. A miss exits 0, with `--gate` 1; a measurement
// that broke exits 1, an argument nobody knows 2.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { isMain, repoRoot, writeReading } from './lib.mjs';

const DATABASE = 'erp_intake_kpi';
export const RECORDS = 100_000;
export const STAGED = 250_000;
export const LOAD_MAX_MINUTES = 60;
export const PREVIEW_MAX_MINUTES = 10;
export const TX_MAX_MS = 5_000;
export const TARGET =
  `${RECORDS} records of three types with references and money: load <= ${LOAD_MAX_MINUTES} min, ` +
  `preview <= ${PREVIEW_MAX_MINUTES} min; the second preview of ${STAGED} staged rows without a ` +
  `transaction over ${TX_MAX_MS / 1000} s`;
/** Longer than twice the target: then it stands still. */
const GIVE_UP_MS = 150 * 60_000;

// ---------------------------------------------------------------------------------------------
// Pure parts.

/** How many rows each table has: a fifth companies, half contacts, the rest deals. */
export function sizesOf(records) {
  const companies = Math.max(4, Math.round(records / 5));
  const contacts = Math.max(1, Math.round(records / 2));
  return { companies, contacts, deals: records - companies - contacts };
}

/**
 * The seconds between the marks of a load by what each interval ended with. `marks` are
 * `{ what, at }` with `at` in milliseconds, in their order; the first interval begins at `from`.
 */
export function partsOf(from, marks) {
  const parts = { prepare: 0, import: 0, settle: 0, verify: 0 };
  let before = from;
  for (const { what, at } of marks) {
    parts[what] += (at - before) / 1000;
    before = at;
  }
  return parts;
}

const round = (n, places = 1) => Math.round(n * 10 ** places) / 10 ** places;

/** The reading of what the child measured. Throws when the import did not write what it should. */
export function readingOf(r, machine) {
  if (r.wrong.length > 0) throw new Error(`the import is not right: ${r.wrong.join('; ')}`);
  const load = round(r.loadSeconds / 60, 2);
  const preview = round(r.previewSeconds / 60, 2);
  const isCut = r.staged.failed > 0 || r.staged.longestMs > TX_MAX_MS;
  const parts = Object.entries(r.parts)
    .map(([name, seconds]) => `${name} ${round(seconds)} s`)
    .join(', ');
  const longest =
    r.staged.longestMs > 0
      ? `longest transaction ${r.staged.longestMs} ms`
      : `no transaction over ${TX_MAX_MS / 2} ms`;
  return {
    value: { loadMinutes: load, previewMinutes: preview },
    pass:
      r.records === RECORDS &&
      r.staged.rows === STAGED &&
      r.loadSeconds <= LOAD_MAX_MINUTES * 60 &&
      r.previewSeconds <= PREVIEW_MAX_MINUTES * 60 &&
      !isCut,
    detail:
      `${r.records} records (${r.later} written twice for their own reference): load ${load} min ` +
      `(${round(r.loadSeconds)} s, ${round(r.records / r.loadSeconds)} records a second), preview ` +
      `${preview} min (${round(r.previewSeconds)} s); of the load ${parts}, of all that ` +
      `${round(r.waitingSeconds)} s waiting in the queue; ${r.failedRuns} runs of jobs failed; ` +
      `${r.staged.rows} staged rows: first preview ${round(r.staged.firstSeconds)} s, second ` +
      `${round(r.staged.secondSeconds)} s, ${longest}, ${r.staged.failed} runs failed; ` +
      `${machine.cpus} CPUs (${machine.model}), PostgreSQL fsync ${machine.fsync}, ` +
      `synchronous_commit ${machine.commit}`,
  };
}

/** The options of a command line; throws for one nobody knows and for a trial with `--gate`. */
export function optionsOf(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      print: { type: 'boolean', default: false },
      gate: { type: 'boolean', default: false },
      step: { type: 'string' },
      records: { type: 'string' },
    },
  });
  if (values.step !== undefined && !/^[\w.]+(?:-[\w.]+)*$/.test(values.step)) {
    throw new Error('--step takes the id of a step');
  }
  const records = values.records === undefined ? RECORDS : Number(values.records);
  if (!Number.isSafeInteger(records) || records < 100 || records > STAGED) {
    throw new Error(`--records takes a number from 100 to ${STAGED}`);
  }
  if (values.gate && records !== RECORDS) {
    throw new Error(`--gate takes no trial: the target is of ${RECORDS} records`);
  }
  return { ...values, records };
}

// ---------------------------------------------------------------------------------------------
// The processes.

const started = Date.now();
const log = (line) =>
  console.log(`kpi:intake: ${line} (${Math.round((Date.now() - started) / 1000)} s)`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const children = new Set();

/** The environment of the tests with every database URL pointed at the measurement's own database. */
function environment() {
  const test = parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8'));
  const kept = Object.entries(process.env).filter(([name]) => !name.includes('DATABASE_URL'));
  const env = { ...Object.fromEntries(kept), ...test };
  for (const name of Object.keys(test).filter((key) => key.includes('DATABASE_URL'))) {
    const url = new URL(test[name]);
    url.pathname = `/${DATABASE}`;
    env[name] = url.toString();
  }
  // The product's own limit of a transaction, not the one of the tests.
  delete env.TENANT_TX_LIMIT_MS;
  env.FAKE_INBOX_DIR = join('.tmp', 'kpi-intake', 'inbox');
  env.FAKE_EGRESS_DIR = join('.tmp', 'kpi-intake', 'egress');
  env.TSX_TSCONFIG_PATH = join(repoRoot, 'tools/dev/tsconfig.json');
  return env;
}

/** Starts a process whose lines are kept; `echo` says which of them are shown. */
function start(args, env, echo) {
  const proc = spawn(process.execPath, args, {
    ...{ cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'pipe'] },
  });
  children.add(proc);
  const lines = [];
  for (const stream of [proc.stdout, proc.stderr]) {
    let rest = '';
    stream.on('data', (chunk) => {
      const parts = (rest + chunk.toString('utf8')).split('\n');
      rest = parts.pop() ?? '';
      for (const line of parts.filter(Boolean)) {
        lines.push(line);
        if (echo(line)) console.log(`  ${line.slice(0, 600)}`);
      }
    });
  }
  const exited = new Promise((resolve) => {
    proc.once('exit', (code, signal) => {
      children.delete(proc);
      resolve(code ?? signal);
    });
  });
  return { proc, lines, exited };
}

async function stop({ proc, exited }) {
  if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGTERM');
  const timer = setTimeout(() => proc.kill('SIGKILL'), 40_000);
  await exited;
  clearTimeout(timer);
}

async function command(args, env) {
  const code = await start(
    args,
    env,
    (line) => !line.startsWith('migrate: parts') && !line.startsWith('migrate: applied'),
  ).exited;
  if (code !== 0) throw new Error(`${args.join(' ')} failed (${code})`);
}

async function buildDatabase(env) {
  await command(['tools/db/ensure.mjs'], env);
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  await command(['--import', 'tsx', 'packages/db/src/migrate.ts'], env);
  await command(['--import', 'tsx', 'tools/seed/platform.mjs'], env);
}

/** Lines of the worker that say what went wrong or slow; the rest of its log is thousands of lines. */
const isNoted = (line) => /^(job\.failed|tx\.|worker refuses)|Error\b/.test(line);
const startWorker = (env) =>
  start(
    ['--import', 'tsx', 'apps/worker/src/main.ts'],
    { ...env, NODE_ENV: 'production' },
    isNoted,
  );

/** Runs one part of the child beside a worker of its own; what it measured, and the worker's lines. */
async function measured(part, config, env, workerEnv = env) {
  const worker = startWorker(workerEnv);
  const child = start(
    ['--import', 'tsx', fileURLToPath(import.meta.url), 'child', part, JSON.stringify(config)],
    env,
    (line) => !line.startsWith('RESULT '),
  );
  const timer = setTimeout(() => child.proc.kill('SIGKILL'), GIVE_UP_MS);
  try {
    const died = worker.exited.then((code) => {
      if (child.proc.exitCode === null) child.proc.kill('SIGKILL');
      return code;
    });
    const code = await child.exited;
    if (code !== 0) {
      const why = worker.proc.exitCode === null ? '' : `; the worker ended (${await died})`;
      throw new Error(`the part "${part}" failed (${code})${why}`);
    }
    const line = child.lines.findLast((one) => one.startsWith('RESULT '));
    return { ...JSON.parse(line.slice('RESULT '.length)), noted: worker.lines.filter(isNoted) };
  } finally {
    clearTimeout(timer);
    await stop(worker);
  }
}

const failedIn = (lines) => lines.filter((line) => line.startsWith('job.failed')).length;
const slowestIn = (lines) =>
  lines
    .filter((line) => /^tx\.(slow|timeout) /.test(line))
    .reduce((most, line) => Math.max(most, JSON.parse(line.slice(line.indexOf('{'))).ms), 0);

async function measure(records) {
  const env = environment();
  log(`building ${DATABASE}`);
  await buildDatabase(env);
  const machine = {
    cpus: cpus().length,
    model: cpus()[0]?.model.trim() ?? 'unknown',
    fsync: psql('show fsync'),
    commit: psql('show synchronous_commit'),
  };
  log(`${records} records: preview and load`);
  const load = await measured('load', { sizes: sizesOf(records) }, env);
  const rows = Math.round((STAGED / RECORDS) * records);
  log(`${rows} staged rows: two previews`);
  // The same limit for a worker as for a request.
  const strict = { ...env, TENANT_TX_LIMIT_MS: String(TX_MAX_MS) };
  const { workspace, ...result } = load;
  const staged = await measured('staged', { sizes: sizesOf(rows), workspace }, env, strict);
  return {
    machine,
    result: {
      ...result,
      records,
      failedRuns: failedIn(load.noted),
      staged: {
        ...{ rows, firstSeconds: staged.firstSeconds, secondSeconds: staged.secondSeconds },
        ...{ failed: failedIn(staged.noted), longestMs: slowestIn(staged.noted) },
      },
    },
  };
}

async function main(argv) {
  let options;
  try {
    options = optionsOf(argv);
  } catch (error) {
    console.error(`kpi:intake: ${String(error.message).split('\n')[0]}`);
    return 2;
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      for (const proc of children) proc.kill('SIGKILL');
      process.exit(1);
    });
  }
  let reading;
  try {
    const { result, machine } = await measure(options.records);
    reading = readingOf(result, machine);
  } catch (error) {
    reading = { value: null, pass: false, detail: `measurement broke: ${error?.message ?? error}` };
  } finally {
    await Promise.all([...children].map((proc) => stop({ proc, exited: sleep(1_000) })));
    try {
      psql(`drop database if exists ${DATABASE} with (force)`);
    } catch (error) {
      console.error(`kpi:intake: ${DATABASE} not dropped: ${error?.message ?? error}`);
    }
  }
  const isTrial = options.records !== RECORDS;
  const isBroken = reading.value === null;
  const verdict = isBroken ? 'no reading' : reading.pass ? 'target met' : 'target missed';
  console.log(`KIMP5: ${reading.detail}; ${isTrial && !isBroken ? 'a trial' : verdict}`);
  if (options.step !== undefined && !options.print && !isTrial) {
    writeReading('KIMP5', { ...reading, target: TARGET });
    const { loadMinutes, previewMinutes } = reading.value ?? {};
    const shown = isBroken
      ? 'no reading'
      : `load ${loadMinutes} min, preview ${previewMinutes} min`;
    const detail = reading.detail.replace(/[\s|]+/g, ' ').trim();
    const date = new Date().toISOString().slice(0, 10);
    logRow(
      repoRoot,
      `| ${date} | ${options.step} | KIMP5 | ${shown} | ${verdict}; ${detail}; pnpm kpi:intake |`,
    );
  }
  return isBroken || (options.gate && !reading.pass) ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------
// The child, run with tsx: a workspace, its rows, the calls of its administrator.

/** The company above a company, one of four; it stands before or behind it in the file. */
const HAS_PARENT = 'n % 4 = 1';
const parentOf = (companies) => `((n * 7 + 2) % ${companies}) + 1`;
/** The amount of deal `n` in whole units and hundredths, and its currency: as a file and a record has them. */
const UNITS = '(100 + n % 9000)';
const HUNDREDTHS = 'n % 100';
const CURRENCY = `case when n % 3 = 0 then 'SEK' else 'EUR' end`;
/** The number of the row a reference of row `n` leads to, scattered over the table. */
const scattered = (rows) => `((n::bigint * 7919 + 13) % ${rows}) + 1`;
const TABLES = {
  companies: {
    columns: ['Id', 'Name', 'Website', 'Phone', 'Email', 'Parent'],
    cells: ({ companies }) => `n::text, 'Company ' || n, 'https://company-' || n || '.example',
      '+468' || (1000000 + n), 'info@company-' || n || '.example',
      case when ${HAS_PARENT} then (${parentOf(companies)})::text else '' end`,
  },
  contacts: {
    columns: ['Id', 'First name', 'Last name', 'Email', 'Job title', 'Company'],
    cells: ({ companies }) => `n::text, 'First ' || (n % 500), 'Last ' || n,
      'person' || n || '@people.example', 'Title ' || (n % 40), (${scattered(companies)})::text`,
  },
  deals: {
    columns: ['Id', 'Name', 'Company', 'Contact', 'Stage', 'Amount', 'Currency'],
    cells: ({ companies, contacts }) => `n::text, 'Deal ' || n, (${scattered(companies)})::text,
      (${scattered(contacts)})::text, (array['Lead', 'Won'])[1 + n % 2],
      ${UNITS} || '.' || lpad((${HUNDREDTHS})::text, 2, '0'), ${CURRENCY}`,
  },
};

const text = { kind: 'text' };
const reference = (object) => ({ kind: 'reference', object, by: 'sourceId' });
const table = (source, typeKey, fields) => ({
  ...{ source, target: { typeKey }, sourceId: 'Id', match: { by: 'link' } },
  fields: fields.map(([fieldKey, column, transform]) => ({
    ...{ to: { fieldKey }, from: { column }, transform, onError: 'skip_value' },
  })),
});
const planOf = (stages) => ({
  version: 1,
  objects: [
    table('companies', 'company', [
      ['name', 'Name', text],
      ['website', 'Website', { kind: 'url' }],
      ['phone', 'Phone', { kind: 'phone' }],
      ['email', 'Email', { kind: 'email' }],
      ['x_parent', 'Parent', reference('companies')],
    ]),
    table('contacts', 'contact', [
      ['first_name', 'First name', text],
      ['last_name', 'Last name', text],
      ['email', 'Email', { kind: 'email' }],
      ['job_title', 'Job title', text],
      ['company', 'Company', reference('companies')],
    ]),
    table('deals', 'deal', [
      ['name', 'Name', text],
      ['company', 'Company', reference('companies')],
      ['contact', 'Contact', reference('contacts')],
      ['stage', 'Stage', { kind: 'choice', map: stages, other: 'error' }],
      ['amount', 'Amount', { kind: 'money', decimal: '.', currency: { column: 'Currency' } }],
    ]),
  ],
});

/** The workspace of the measurement, made unless `given`, and what its administrator does there. */
async function openWorkspace(given) {
  const { withConn, grantTenantFeature } = await import('../../packages/db/src/testing.ts');
  const { testApp } = await import('../../packages/server/src/testing.ts');
  const support = await import('../../packages/server/test/procedures/support.ts');
  const { crmWorkspace, objectOf, COMPANY, DEAL } = support;
  const parent = {
    ...{ id: '0190f300-0000-7000-8000-00000040c001', kind: 'field', key: 'x_parent', rev: 1 },
    body: {
      ...{ typeId: COMPANY, name: { en: 'Belongs to' }, order: 900 },
      ...{ type: 'reference', targetTypeId: COMPANY },
    },
  };
  const make = async () => {
    const { tenantId, host, members } = await crmWorkspace('standard', [parent]);
    for (const feature of ['intake.core', 'notifications.inbox']) {
      await grantTenantFeature(tenantId, feature);
    }
    return { tenantId, host, cookie: members.admin.session.cookie };
  };
  const workspace = given ?? (await make());
  const { tenantId, host, cookie } = workspace;
  const app = testApp();
  const fieldId = (key, typeId) =>
    key === 'x_parent' ? parent.id : objectOf('field', key, typeId).id;
  return {
    workspace,
    typeIds: { companies: COMPANY, contacts: objectOf('record_type', 'contact').id, deals: DEAL },
    fieldId,
    /** The first and the last stage of a deal, by what the file calls them. */
    stages: (() => {
      const { options } = objectOf('field', 'stage', DEAL).body;
      return { Lead: { optionId: options[0].id }, Won: { optionId: options.at(-1).id } };
    })(),
    /** One call of the administrator through the real API; its answer, which must be 200. */
    async ask(path, input) {
      const reply = await app.fetch(
        new Request(`https://${host}/api/rpc/intake/${path.replace('.', '/')}`, {
          method: 'POST',
          headers: {
            origin: `https://${host}`,
            'content-type': 'application/json',
            cookie,
          },
          body: JSON.stringify({ json: input }),
        }),
      );
      const body = await reply.text();
      if (reply.status !== 200) throw new Error(`intake.${path}: ${reply.status} ${body}`);
      return JSON.parse(body).json;
    },
    /** Statements on the rows of the workspace, `$1` its id, in one transaction. */
    sql: (statement, params = []) =>
      withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        const rows = await c.query(statement, [tenantId, ...params]);
        await c.query('commit');
        return rows;
      }),
  };
}

/** A project with its rows as a collect leaves them, and its plan. */
async function stagedProject(way, sizes) {
  const { projectId } = await way.ask('projects.create', { name: 'Old system' });
  for (const [i, [name, { columns, cells }]] of Object.entries(TABLES).entries()) {
    const at = [projectId, i + 1];
    await way.sql(
      `insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
       select $1::uuid, $2::uuid, $3::int, n, jsonb_build_array(${cells(sizes)})
         from generate_series(1, $4::int) n`,
      [...at, sizes[name]],
    );
    await way.sql(
      `insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes,
          profiles, state)
       select $1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', count(*),
              sum(octet_length(cells::text)), '[]', 'ready'
         from tenant.intake_rows
        where tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int`,
      [...at, name, JSON.stringify(columns)],
    );
  }
  const { planVersion: expectedVersion } = await way.ask('plan.get', { projectId });
  const plan = planOf(way.stages);
  const saved = await way.ask('plan.save', { projectId, expectedVersion, plan });
  return { projectId, planVersion: saved.planVersion };
}

/** Starts a run and waits for its end, which must be `done`; its id, its seconds and its counts. */
async function ran(way, path, input) {
  const from = Date.now();
  const { runId } = await way.ask(path, input);
  let shown = from;
  for (;;) {
    const [run] = await way.sql(
      `select state, error_code as code, phase, cursor->'done' as done, cursor->'total' as total, counts
         from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    const seconds = (Date.now() - from) / 1000;
    if (!['queued', 'running'].includes(run.state)) {
      if (run.state !== 'done') throw new Error(`${path} ended ${run.state} ${run.code}`);
      return { runId, from, seconds, counts: run.counts };
    }
    if (Date.now() - shown >= 60_000) {
      shown = Date.now();
      console.log(
        `${path}: ${run.phase} ${run.done} of ${run.total} after ${Math.round(seconds)} s`,
      );
    }
    await sleep(250);
  }
}
const previewOf = (way, { projectId, planVersion }) =>
  ran(way, 'preview.start', { projectId, planVersion });

/** The marks of a load in their order (`partsOf`). */
const marksOf = async (way, runId, { AUDIT_LOG_SOURCE }) =>
  (
    await way.sql(
      `select what, (extract(epoch from at) * 1000)::float8 as at from (
         select a.at, a.id, case a.action when 'intake.run.settle' then 'settle'
                  when 'intake.run.batch' then
                    case when a.detail ? 'importId' then 'prepare' else 'verify' end
                  else 'verify' end as what
           from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.object_id = $2
            and a.action in ('intake.run.settle', 'intake.run.batch', 'intake.run.end')
          union all
         select a.at, a.id, 'import' from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.action = 'records.import.done'
            and a.object_id in (select w.import_id::text from tenant.intake_writes w
                                 where w.tenant_id = $1::uuid and w.run_id = $2::uuid)) marks
        order by at, id`,
      [runId],
    )
  ).map(({ what, at }) => ({ what, at }));

/** What stands in the workspace that should not, or does not and should. */
async function wrongOf(way, sizes, { projectId, runId, counts, later, table: records }) {
  const { typeIds, fieldId } = way;
  const wrong = [];
  const expect = (what, found, expected) => {
    if (Number(found) !== expected) wrong.push(`${what}: ${found}, not ${expected}`);
  };
  /** The records of a table whose reference is that of the row their link names. */
  const REFERENCES = {
    companies: [['x_parent', HAS_PARENT, parentOf(sizes.companies), 'companies', later]],
    contacts: [['company', 'true', scattered(sizes.companies), 'companies', sizes.contacts]],
    deals: [
      ['company', 'true', scattered(sizes.companies), 'companies', sizes.deals],
      ['contact', 'true', scattered(sizes.contacts), 'contacts', sizes.deals],
    ],
  };
  for (const [name, rows] of Object.entries(sizes)) {
    const [there] = await way.sql(
      `select count(*) as n from ${records} where tenant_id = $1::uuid and type_id = $2::uuid`,
      [typeIds[name]],
    );
    expect(`records of ${name}`, there.n, rows);
    expect(`created of ${name}`, counts.objects[name].created, rows);
    expect(`issues of ${name}`, Object.keys(counts.objects[name].issues).length, 0);
    for (const [key, which, target, to, expected] of REFERENCES[name]) {
      const [right] = await way.sql(
        `with own as (
           select l.record_id, l.source_key, split_part(l.source_key, ':', 2)::int as n
             from tenant.intake_links l
            where l.tenant_id = $1::uuid and l.project_id = $2::uuid and l.source_object = $3)
         select count(*) as n from own
           join ${records} r on r.tenant_id = $1::uuid and r.type_id = $4::uuid and r.id = own.record_id
           join tenant.intake_links t on t.tenant_id = $1::uuid and t.project_id = $2::uuid
                and t.source_object = $5 and t.source_key = 'i:' || (${target})
          where ${which} and r.data->>$6 = t.record_id::text`,
        [projectId, name, typeIds[name], to, fieldId(key, typeIds[name])],
      );
      expect(`right ${key} of ${name}`, right.n, expected);
    }
  }
  // From the records themselves: the sums below are the product's own reading of both sides.
  const [amounts] = await way.sql(
    `with own as (
       select l.record_id, split_part(l.source_key, ':', 2)::int as n from tenant.intake_links l
        where l.tenant_id = $1::uuid and l.project_id = $2::uuid and l.source_object = 'deals')
     select count(*) as n from own
       join ${records} r on r.tenant_id = $1::uuid and r.type_id = $3::uuid and r.id = own.record_id
      where r.data->$4 = jsonb_build_object('amount', ${UNITS} * 100 + ${HUNDREDTHS},
                                            'currency', ${CURRENCY})`,
    [projectId, typeIds.deals, fieldId('amount', typeIds.deals)],
  );
  expect('right amounts of deals', amounts.n, sizes.deals);
  const all = Object.values(sizes).reduce((a, b) => a + b, 0);
  const [links] = await way.sql(
    `select count(*) as n from tenant.intake_links
      where tenant_id = $1::uuid and project_id = $2::uuid`,
    [projectId],
  );
  expect('links', links.n, all);
  const [ledger] = await way.sql(
    `select count(*) filter (where state = 'written') as written, count(*) as n,
            count(distinct (type_id, record_id)) as records
       from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid`,
    [runId],
  );
  expect('written rows of the ledger', ledger.written, all + later);
  expect('rows of the ledger', ledger.n, all + later);
  expect('records in the ledger', ledger.records, all);
  if (counts.totals.length !== 2) wrong.push(`${counts.totals.length} sums of money, not 2`);
  for (const { currency, source, written } of counts.totals) {
    if (source === 0 || source !== written) wrong.push(`${currency}: ${written}, not ${source}`);
  }
  return wrong;
}

async function childLoad({ sizes }) {
  const db = await import('../../packages/db/src/index.ts');
  const { recordTables } = await import('../../packages/records/src/index.ts');
  const { getTenantDb } = db;
  const way = await openWorkspace();
  const project = await stagedProject(way, sizes);
  const { projectId } = project;
  const preview = await previewOf(way, project);
  const { estimatedSeconds, unusedColumns } = await way.ask('preview.get', { projectId });
  console.log(
    `preview: ${Math.round(preview.seconds)} s; it says ${estimatedSeconds} s for the load`,
  );
  const confirm = {
    ...{ updates: [], leaveOut: false, unusedTables: [] },
    unusedColumns: unusedColumns.map(({ object, column }) => ({ object, column })),
  };
  const load = await ran(way, 'load.start', { projectId, previewRunId: preview.runId, confirm });
  const marks = await marksOf(way, load.runId, db);
  // When any job of the queue was at work for this workspace, from the queue's own rows.
  const [busy] = await way.sql(
    `select extract(epoch from sum(upper(r) - lower(r)))::float8 as seconds from (
       select unnest(range_agg(tstzrange(j.started_on, j.completed_on))) as r from pgboss.job j
        where j.data->>'tenantId' = $1::text and j.name = 'bulk' and j.completed_on is not null
          and j.started_on >= to_timestamp($2::float8 / 1000)) busy`,
    [load.from],
  );
  const { tenantId } = way.workspace;
  const later = Math.floor((sizes.companies + 3) / 4);
  const table = await getTenantDb(tenantId).read(async () => recordTables()[0]);
  const wrong = await wrongOf(way, sizes, { projectId, ...load, later, table });
  return {
    workspace: way.workspace,
    ...{
      previewSeconds: preview.seconds,
      loadSeconds: load.seconds,
      estimatedSeconds,
      later,
      wrong,
    },
    parts: partsOf(load.from, marks),
    waitingSeconds: load.seconds - Number(busy.seconds),
  };
}

async function childStaged({ sizes, workspace }) {
  const way = await openWorkspace(workspace);
  const project = await stagedProject(way, sizes);
  const first = await previewOf(way, project);
  const second = await previewOf(way, project);
  // The second one must have judged every row anew.
  if (JSON.stringify(first.counts) !== JSON.stringify(second.counts)) {
    throw new Error('the two previews do not say the same');
  }
  return { firstSeconds: first.seconds, secondSeconds: second.seconds };
}

const CHILD_PARTS = { load: childLoad, staged: childStaged };

if (isMain(import.meta.url)) {
  const [mode, part, config] = process.argv.slice(2);
  if (mode === 'child') {
    try {
      const result = await CHILD_PARTS[part](JSON.parse(config));
      console.log(`RESULT ${JSON.stringify(result)}`);
      process.exit(0);
    } catch (error) {
      console.error(error);
      process.exit(1);
    }
  }
  process.exit(await main(process.argv.slice(2)));
}
