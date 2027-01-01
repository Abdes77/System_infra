// No personal data beside staging (TIMPS1S10c; docs/design/part-40-core.md section 6, "Other rules";
// autobuild/SPEC.md Q40.113). Every cell of the files of this test holds a mark that nobody else
// writes, and every name (of a file, a sheet, an entry of a zip, a column the rules do not know)
// another one. The import
// goes its whole way with a failure provoked at each stage, each of them an error that quotes the
// file. After every stage both marks are looked for, in several spellings, in
//   - every column of every tenant table, the audit log and the outbox among them;
//   - `jobs.failures`, the rows of the queue, `usage_daily`;
//   - what was printed, and what `reportError` was given, hidden members and causes included.
// The columns they were found in are compared with the lists below, name by name: one more is a leak,
// one less means that the search is blind.
import { inspect } from 'node:util';
import {
  DatabaseMismatchError,
  registerPreCommitCheck,
  TenantBusyError,
  TenantMovingError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { WORK_QUEUES } from '@erp/db/queue';
import { closeConnections, type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import type { IntakePlan } from '@erp/intake';
import { consumeDead, dispatchOnce, runJob, settleReports } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { ORPCError } from '@orpc/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { zipped } from '../../../intake-files/test/make/archive.ts';
import { askModel, setMockFixtures } from '../../src/adapters/model.ts';
import { intakeAiHooks } from '../../src/intake/ai-map.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import type * as Report from '../../src/middleware/report.ts';
import { answered } from '../../src/procedures/intake/projects.ts';
import { formsOf, foundIn } from '../connectors/needles.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import type { Workspace } from '../procedures/support.ts';
import {
  about,
  answer,
  book,
  call,
  intakeWorkspace,
  item,
  okOf,
  refusalOf,
  sql,
  upload,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What `reportError` was given, whole. */
const reported = vi.hoisted((): unknown[] => []);
vi.mock('../../src/middleware/report.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Report>()),
  reportError: (error: unknown, info: unknown) => {
    reported.push([error, info]);
  },
}));

// ---------- the files ----------

const tag = newId().replaceAll('-', '').slice(-10);
/** In every cell; a number has the digits instead. */
const CELL = `zqcell${tag}`;
const DIGITS = `7${Date.now()}`;
/** In every name. */
const NAME = `zqname${tag}`;
const cell = (text: string) => `${CELL} ${text}`;

const col = {
  // The rules know these by their names, so they bear no mark.
  first: 'First name',
  last: 'Last name',
  email: 'Email',
  firm: 'Company',
  stage: 'Stage',
  amount: 'Amount',
  odd: `Odd ${NAME}`,
};
const PEOPLE = `People ${NAME}`;
const DEALS = `Deals ${NAME}`;
const people = (more = '') => [
  [cell('Ada'), cell('Ek'), `${CELL}.ada@example.com`, cell('Acme'), cell(`odd one${more}`)],
  [cell('Bo'), cell('Lund'), `${CELL}.bo@example.com`, cell('Bolt'), cell(`odd two${more}`)],
];
const deals = [
  [cell('Roof'), cell('Early'), `${DIGITS}.25`],
  [cell('Wall'), cell('Late'), `${DIGITS}.50`],
];
const workbook = book(
  [PEOPLE, [col.first, col.last, col.email, col.firm, col.odd], ...people()],
  [DEALS, ['Name', col.stage, col.amount], ...deals],
);
const firmsOf = (...names: string[]) =>
  bytesOf(
    [
      `Name,Website,Odd ${NAME}`,
      ...names.map((n) => `${cell(n)},https://${CELL}.test,${cell('odd')}`),
    ]
      .map((line) => `${line}\n`)
      .join(''),
  );

// ---------- the search ----------

const NEEDLES = {
  cell: [...formsOf('a cell', CELL), ...formsOf('a number', DIGITS)],
  name: formsOf('a name', NAME),
};
type Mark = keyof typeof NEEDLES;
const STAGING = ['intake_objects', 'intake_rows', 'intake_keys', 'intake_source_info'];
/** Where a value of the file may stand beside staging: what a person maps by name. */
const PLAN = ['plan', 'plan_open', 'plan_to_ask', 'plan_checks', 'plan_settled'].map(
  (column) => `intake_projects.${column}`,
);
/** Where a name may stand besides. */
const NAMES = [
  'intake_sources.name',
  'intake_sources.notices',
  'intake_runs.counts',
  'intake_runs.cursor',
  'intake_runs.progress',
];

const printed: string[] = [];
/** The runs as they stood after each job, since a slice writes over what the one before noted. */
const between: string[] = [];
let ws: Workspace;
let scratch: ScratchQueue;
let projectId = '';

/** Everything of a value, as text: what hides in an error (its cause, the parameters) too. */
const whole = (value: unknown): string =>
  inspect(value, {
    depth: 12,
    showHidden: true,
    maxArrayLength: null,
    maxStringLength: null,
    breakLength: Number.POSITIVE_INFINITY,
  });

/** What stands anywhere outside the tenant's tables, by its place. */
async function besides(): Promise<Record<string, string>> {
  await settleReports();
  const of = async (target: 'tenant' | 'platform', role: 'migrator' | 'dispatch', from: string) =>
    (
      await withConn(role, target, (c) =>
        c.query(`select to_jsonb(x)::text as row from ${from}`, [ws.tenantId]),
      )
    )
      .map(({ row }) => String(row))
      .join('\n');
  return {
    failures: await of('tenant', 'dispatch', 'jobs.failures x where x.tenant_id = $1::uuid'),
    queue: await of(
      'tenant',
      'migrator',
      `${scratch.schema}.job x where x.data->>'tenantId' = $1::text`,
    ),
    usage: await of('platform', 'migrator', 'platform.usage_daily x where x.tenant_id = $1::uuid'),
    printed: printed.join('\n'),
    reported: reported.map(whole).join('\n'),
  };
}

/** Every row of the workspace in every tenant table, in one statement. */
let everyRow = '';
/** The columns of the workspace's rows that hold a mark, and the places beside the tables. */
async function found(): Promise<Record<Mark, string[]>> {
  if (everyRow === '') {
    const tables = await sql<{ name: string }>(
      ws,
      `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') and $1::uuid is not null order by 1`,
    );
    everyRow = tables
      .map(
        ({ name }) =>
          `select '${name}' as name, to_jsonb(x) as row from tenant."${name}" x
            where x.tenant_id = $1::uuid`,
      )
      .join(' union all ');
  }
  const out = { cell: new Set<string>(), name: new Set<string>() };
  const look = (place: string, text: string) => {
    for (const mark of ['cell', 'name'] as const)
      if (foundIn(text, NEEDLES[mark]).length > 0) out[mark].add(place);
  };
  for (const { name, row } of await sql<{ name: string; row: Record<string, unknown> }>(
    ws,
    everyRow,
  )) {
    for (const [column, value] of Object.entries(row))
      if (value !== null) look(`${name}.${column}`, JSON.stringify(value));
  }
  for (const [place, text] of Object.entries(await besides())) look(place, text);
  return { cell: [...out.cell].sort(), name: [...out.name].sort() };
}

/** Fails for every place that holds a mark and may not; answers all of them. */
async function expectNoLeak(stage: string): Promise<Record<Mark, string[]>> {
  const places = await found();
  const isStaging = (place: string) => STAGING.includes(place.split('.')[0] as string);
  const beside = (mark: Mark, allowed: string[]) =>
    places[mark].filter((place) => !isStaging(place) && !allowed.includes(place));
  expect(
    { cell: beside('cell', PLAN), name: beside('name', [...PLAN, ...NAMES]) },
    `${stage}: where a mark stands and may not`,
  ).toEqual({ cell: [], name: [] });
  expect(foundIn(between.splice(0).join('\n'), NEEDLES.cell), `${stage}: between slices`).toEqual(
    [],
  );
  return places;
}

// ---------- the failures ----------

/** A real error of the database that quotes a cell and a name, in an error that quotes them again. */
const failing = new Map<string, number>();
const failed: string[] = [];
const quoting = `${cell('quoted')} of ${NAME}`;

/** The next `times` commits of `action` fail with an error that quotes the file. */
const fail = (action: string, times = Number.POSITIVE_INFINITY) => failing.set(action, times);

/** Runs the jobs until none is ready, on a queue whose rows can be read; `<job> <outcome>` of each. */
async function jobs(): Promise<string[]> {
  const { queue } = scratch;
  const tenantIds = [ws.tenantId];
  const ran: string[] = [];
  for (;;) {
    await dispatchOnce(queue, { tenantIds, workerIds: [] });
    const all = (
      await Promise.all(WORK_QUEUES.map((name) => queue.fetch(name, { batchSize: 50, tenantIds })))
    ).flat();
    if (all.length === 0) break;
    for (const job of all) {
      const outcome = await runJob(job, { queue });
      ran.push(`${(job.data as { job: string }).job} ${outcome}`);
      const runs = 'select to_jsonb(r)::text as run from tenant.intake_runs r where tenant_id = $1';
      between.push(...(await sql<{ run: string }>(ws, runs)).map(({ run }) => run));
    }
  }
  await consumeDead(queue, { tenantIds });
  return ran.filter((one) => one.startsWith('intake.'));
}

const defaults = { ...intakeAiHooks };
let undo = () => {};
beforeAll(async () => {
  useLocalStore();
  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      printed.push(args.map((arg) => (typeof arg === 'string' ? arg : whole(arg))).join(' '));
    });
  }
  ws = await intakeWorkspace(['intake.ai']);
  scratch = await scratchQueue({ retryDelay: 0 });
  resetJobs();
  registerServerJobs();
  undo = registerPreCommitCheck(async (change, tx) => {
    const left = failing.get(change.action) ?? 0;
    if (left === 0 || tx.tenantId !== ws.tenantId) return;
    failing.set(change.action, left - 1);
    failed.push(change.action);
    try {
      await tx.query('select $1::text::int', [quoting]);
    } catch (cause) {
      throw new Error(`could not write ${quoting}`, { cause });
    }
  });
}, 120_000);
afterAll(async () => {
  undo();
  Object.assign(intakeAiHooks, defaults);
  setMockFixtures([]);
  await scratch?.drop();
  await withConn('dispatch', 'tenant', async (c) => {
    for (const table of ['failures', 'due'])
      await c.query(`delete from jobs.${table} where tenant_id = $1::uuid`, [ws.tenantId]);
  });
  resetJobs();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
}, 30_000);

const me = () => ws.members.admin.session;
const as = (path: string, input: object = {}) =>
  call(ws, me(), `intake.${path}`, { projectId, ...input });
const ok = async (path: string, input: object = {}) => okOf(await as(path, input));
const send = async (name: string, bytes: Uint8Array, sent = bytes) =>
  (await upload(ws, me(), projectId, name, bytes, sent)).completed;
/** Runs what `path` started; the run then. */
async function ran(path: string, input: object = {}) {
  const { runId } = await ok(path, input);
  const outcomes = await jobs();
  return { ...(await ok('runs.get', { runId })), outcomes };
}
/** Ends the failures; every action named did fail. */
const failures = (): string[] => {
  failing.clear();
  return [...new Set(failed.splice(0))].sort();
};

it('the search finds a mark wherever it stands, also hidden in an error', () => {
  const error = new Error('no', { cause: Object.assign(new Error('x'), { detail: cell('a') }) });
  Object.defineProperty(error, 'parameters', { value: [NAME], enumerable: false });
  expect(foundIn(whole(error), NEEDLES.cell)).not.toEqual([]);
  expect(foundIn(whole(error), NEEDLES.name)).not.toEqual([]);
  expect(foundIn(`Bearer ${Buffer.from(cell('a')).toString('base64')}`, NEEDLES.cell)).not.toEqual(
    [],
  );
});

it('an error with an answer of its own keeps it, any other leaves without what it holds', async () => {
  const raised = (error: unknown) =>
    answered({}, () => Promise.reject(error)).then(
      () => null,
      (thrown: unknown) => thrown,
    );
  const lost = Object.assign(new Error('lost'), { code: 'ECONNREFUSED', syscall: 'connect' });
  for (const error of [
    new TenantBusyError(3),
    new DatabaseMismatchError('main', 'b'),
    new TenantMovingError(ws.tenantId, 'b'),
    new ORPCError('CONFLICT'),
    lost,
  ]) {
    expect(await raised(error)).toBe(error);
  }
  const error = Object.assign(new TypeError(quoting), { code: '22P02', detail: quoting });
  const thrown = await raised(error);
  expect(thrown).toMatchObject({ name: 'TypeError', message: 'intake: the call failed (22P02)' });
  expect(foundIn(whole(thrown), [...NEEDLES.cell, ...NEEDLES.name])).toEqual([]);
  expect((thrown as Error).stack, 'where it was thrown').toContain('no-values.test.ts');
});

it('an upload: a file that is not the announced one, a corrupt one, one with unread entries', async () => {
  ({ projectId } = okOf(await call(ws, me(), 'intake.projects.create', { name: 'Old system' })));
  expect((await send(`crm ${NAME}.xlsx`, workbook)).status).toBe(200);
  expect((await send(`firms ${NAME}.csv`, firmsOf('Acme', 'Bolt'))).status).toBe(200);
  const other = await send(`other ${NAME}.csv`, firmsOf('Acme'), firmsOf('Bolt'));
  expect(refusalOf(other)).toBe('VALIDATION sourceId:file_content');
  const broken = book([PEOPLE, [col.first], [cell('Ada')]]);
  expect((await send(`broken ${NAME}.xlsx`, broken.slice(0, broken.length / 2))).status).toBe(200);
  const odd = zipped([
    [`more ${NAME}.csv`, `Note ${NAME},Note ${NAME}\n${cell('note')}\n`],
    [`photo ${NAME}.bin`, new Uint8Array([0, 1, 2, 3])],
  ]);
  expect((await send(`odd ${NAME}.zip`, odd)).status).toBe(200);
  fail('intake.file.start');
  const refused = await as('files.start', {
    name: `late ${NAME}.csv`,
    size: 5,
    sha256: 'a'.repeat(64),
  });
  expect(refused.status).toBe(500);
  expect(whole(refused)).not.toContain(NAME);
  expect(failures()).toEqual(['intake.file.start']);
  const places = await expectNoLeak('upload');
  expect(places).toMatchObject({ cell: [], name: ['intake_sources.name'] });
}, 60_000);

it('a collect whose pages cannot be written fails; the next one reads what can be read', async () => {
  fail('intake.table.page');
  const run = await ran('collect.start');
  expect(run).toMatchObject({ state: 'failed', errorCode: 'internal' });
  expect(run.outcomes.length).toBeGreaterThan(1);
  expect(new Set(run.outcomes)).toEqual(new Set(['intake.collect failed']));
  expect(failures()).toEqual(['intake.table.page']);
  await expectNoLeak('a collect that failed');
  // The sinks are live: the failure stands in each of them, without the text of its error.
  const { failures: rows, queue, printed: lines, reported: reports } = await besides();
  for (const text of [rows, queue, lines, reports]) expect(text).toContain('intake.collect');

  // Broken off with a table half read, so that the cursor names it between two attempts.
  const { runId } = await ok('collect.start');
  fail('intake.table.end', 2);
  await jobs();
  expect(failures()).toEqual(['intake.table.end']);
  expect(between.some((run) => JSON.parse(run).cursor.objectKey?.includes(NAME))).toBe(true);
  expect(await ok('runs.get', { runId })).toMatchObject({ state: 'done' });
  const { sources } = await ok('projects.get');
  expect(sources.map((s: Record<string, unknown>) => s.errorCode ?? s.state)).toEqual([
    'staged',
    'staged',
    'file_content',
    'corrupt',
    'staged',
  ]);
  const places = await expectNoLeak('a collect');
  expect(places.cell).toEqual(['intake_objects.profiles', 'intake_rows.cells']);
  expect(places.name).toEqual(
    expect.arrayContaining(['intake_objects.columns', ...NAMES.slice(0, 2)]),
  );
}, 60_000);

let plan: IntakePlan;
it('a proposal that cannot be saved fails; the next one is there', async () => {
  fail('intake.plan.save');
  const run = await ran('plan.propose', { expectedVersion: 0 });
  expect(run).toMatchObject({ state: 'failed', errorCode: 'internal' });
  expect(failures()).toEqual(['intake.plan.save']);
  await expectNoLeak('a proposal that failed');
  expect(await ran('plan.propose', { expectedVersion: 0 })).toMatchObject({ state: 'done' });
  ({ plan } = await ok('plan.get'));
  expect(plan.objects.length).toBeGreaterThan(1);
  await expectNoLeak('a proposal');
}, 60_000);

it('a plan that is refused, one that is no plan, and one whose save breaks', async () => {
  const wrong = structuredClone(plan);
  const object = wrong.objects.find(({ source }) => source === DEALS);
  object?.fields.push({
    to: { fieldKey: 'x_nothing' },
    from: { column: col.stage },
    transform: { kind: 'choice', map: { [cell('Early')]: { optionId: 'none' } }, other: 'empty' },
    onError: 'skip_value',
  });
  const refused = await as('plan.save', { expectedVersion: 1, plan: wrong });
  expect(refusalOf(refused)).toMatch(/unknown_field/);
  expect(foundIn(whole(refused), [...NEEDLES.cell, ...NEEDLES.name])).toEqual([]);
  for (const none of [quoting, { version: 1, objects: [{ source: quoting, [quoting]: 1 }] }]) {
    const said = await as('plan.save', { expectedVersion: 1, plan: none });
    expect(said.status).toBeGreaterThanOrEqual(400);
  }
  fail('intake.plan.save');
  const broken = await as('plan.save', { expectedVersion: 1, plan });
  expect(broken.status).toBe(500);
  expect(foundIn(whole(broken), [...NEEDLES.cell, ...NEEDLES.name])).toEqual([]);
  expect(failures()).toEqual(['intake.plan.save']);
  await expectNoLeak('a refused plan');
}, 60_000);

it('a model that throws, one whose answer cannot be saved, and one that answers', async () => {
  let turn: () => ReturnType<typeof askModel> = () => {
    throw new Error(`the model said ${quoting}`, { cause: { body: quoting } });
  };
  Object.assign(intakeAiHooks, {
    ready: () => true,
    ask: async (input: Parameters<typeof askModel>[0]) => {
      expect(JSON.stringify(input), 'the examples go to the model').toContain(CELL);
      return turn();
    },
  });
  const goOn = (expectedVersion: number) =>
    as('plan.propose', { expectedVersion, goOn: true, useAi: true });
  expect(okOf(await goOn(1))).toMatchObject({ source: 'rules', planVersion: 1 });
  await expectNoLeak('a model that throws');
  // Asked again after a new proposal, since a turn that failed counts as asked.
  expect(await ran('plan.propose', { expectedVersion: 1 })).toMatchObject({ state: 'done' });
  const said = answer(about(PEOPLE, [item(col.odd, 'job_title')], 'contact'));
  let asked: Parameters<typeof askModel>[0];
  Object.assign(intakeAiHooks, {
    ask: (input: Parameters<typeof askModel>[0]) => {
      asked = input;
      return turn();
    },
  });
  turn = () => {
    setMockFixtures([{ match: '', steps: [said] }]);
    return askModel(asked);
  };
  fail('intake.plan.save');
  fail('intake.plan.asked');
  expect((await goOn(2)).status).toBe(500);
  expect(failures()).not.toEqual([]);
  await expectNoLeak('an answer that cannot be saved');
  const answered = okOf(await goOn(2));
  expect(answered.taken).toContainEqual({ table: PEOPLE, column: col.odd });
  await expectNoLeak('an answer of the model');
}, 60_000);

it('a corrected file, a save of what a person maps, and a cancel', async () => {
  expect((await send(`firms new ${NAME}.csv`, firmsOf('Acme', 'Bolt', 'Cog'))).status).toBe(200);
  const { runId } = await ok('collect.start');
  await ok('runs.cancel', { runId });
  await jobs();
  expect(await ok('runs.get', { runId })).toMatchObject({ state: 'cancelled' });
  const run = await ran('collect.start');
  expect(run).toMatchObject({ state: 'done', replaced: { count: 1 } });
  const { plan: now, planVersion } = await ok('plan.get');
  // The cells a person maps to options are the plan's own.
  const mapped = structuredClone(now) as IntakePlan;
  const object = mapped.objects.find(({ source }) => source === DEALS);
  if (!object) throw new Error('the rules know no deals');
  object.fields = object.fields.filter(
    ({ from }) => !('column' in from) || from.column !== col.stage,
  );
  object.fields.push({
    to: { fieldKey: 'stage' },
    from: { column: col.stage },
    transform: { kind: 'choice', map: { [cell('Early')]: { optionId: 'won' } }, other: 'empty' },
    onError: 'skip_value',
  });
  const saved = await as('plan.save', {
    expectedVersion: planVersion,
    plan: mapped,
    checked: [{ table: PEOPLE, column: col.odd }],
  });
  expect(refusalOf(saved)).toBe('answered');
  const places = await expectNoLeak('the whole path');
  expect(places).toEqual({
    cell: ['intake_objects.profiles', 'intake_projects.plan', 'intake_rows.cells'],
    name: [
      'intake_objects.columns',
      'intake_objects.name',
      'intake_objects.object_key',
      'intake_objects.profiles',
      'intake_projects.plan',
      'intake_projects.plan_open',
      'intake_projects.plan_settled',
      'intake_runs.counts',
      'intake_runs.progress',
      'intake_sources.name',
      'intake_sources.notices',
    ],
  });
}, 60_000);

it('a clean-up that breaks off, and then nothing is left at all', async () => {
  await ok('projects.remove');
  fail('intake.project.clear_staging', 2);
  await jobs();
  expect(failures()).toEqual(['intake.project.clear_staging']);
  expect(await expectNoLeak('the clean-up')).toEqual({ cell: [], name: [] });
}, 60_000);
