// The job `intake.propose` and `intake.plan.propose` (TIMPS1S08a; docs/design/part-40-core.md 4.3, 4.5
// and 5.2; autobuild/CORRECTIONS.md, lines 5 to 7): the plan of a run cut into slices is that of one
// call of the rules, a run that does not end `done` leaves the earlier plan as it was, and who asks
// twice gets the same run. The rules themselves are tested in `packages/intake`; that the job believes
// nothing its event says, in `isolation-jobs/intake.ts`.
//
// Slices are cut by `sliceMs: 0` (a table a run) or a clock of the test's own; nothing here waits.
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type Row } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  withConn,
} from '@erp/db/testing';
import type * as Intake from '@erp/intake';
import {
  type ColumnProfile,
  type IntakePlan,
  loadDictionary,
  matchProfile,
  type OpenItem,
  type Profile,
  planFromProfile,
  profileSchema,
  proposePlan,
  type TargetType,
} from '@erp/intake';
import { readSource } from '@erp/intake-files';
import { type JobContext, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROFILES } from '../../../../templates/crm/intake/connected.ts';
import { EXPORTS } from '../../../../templates/crm/intake/fixtures/index.ts';
import type * as Rules from '../../../intake/src/propose.ts';
import { readToAsk } from '../../src/intake/ai-map-open.ts';
import {
  CALL_WORK_MAX,
  headerWork,
  type ProfiledTable,
  type ProposeRules,
  proposeAll,
  proposeLast,
  rankWork,
  rowsToRead,
  typeAlone,
  typedWork,
  usableTypes,
} from '../../src/intake/propose.ts';
import {
  PROPOSE_JOB,
  RUN_JOBS,
  type RunState,
  SWEEP_JOB,
  savePlan,
} from '../../src/intake/store.ts';
import {
  objectsTaken,
  profilesFor,
  setTemplateProfiles,
} from '../../src/intake/template-profiles.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  type IntakeProposeOptions,
  PROPOSE_SLICE_MS,
  registerIntakeProposeJob,
  runIntakePropose,
} from '../../src/jobs/intake-propose.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { contextOf as jobContext } from '../files/jobs-support.ts';
import { AMOUNT, crmWorkspace, DEAL, PROBABILITY, type Workspace } from '../procedures/support.ts';
import {
  addRun,
  call,
  logOf,
  profiled,
  type Reply,
  refusalOf,
  sql,
  stageTables,
  type Tables,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The package itself; the tests count the calls of the rules. */
vi.mock('@erp/intake', async (importOriginal) => {
  const real = await importOriginal<typeof Intake>();
  return {
    ...real,
    proposePlan: vi.fn(real.proposePlan),
    matchProfile: vi.fn(real.matchProfile),
    planFromProfile: vi.fn(real.planFromProfile),
  };
});
const rules = vi.mocked(proposePlan);
const matched = vi.mocked(matchProfile);
const byProfile = vi.mocked(planFromProfile);
/** What the rules are given inside the package: `planFromProfile` asks them for the rest. */
const asked = vi.hoisted(() => ({ inside: [] as unknown[] }));
vi.mock('../../../intake/src/propose.ts', async (importOriginal) => {
  const real = await importOriginal<typeof Rules>();
  return {
    ...real,
    proposePlan: (input: Parameters<typeof real.proposePlan>[0]) => {
      asked.inside.push(input);
      return real.proposePlan(input);
    },
  };
});

// ---------- the workspace ----------

/** May import deals, never sees their amount and may not change their probability. */
const PARTLY = newId();
const partly = {
  id: PARTLY,
  kind: 'role',
  key: 'x_partly',
  rev: 1,
  body: {
    name: { en: 'Partly' },
    grants: {},
    rules: {
      [DEAL]: {
        read: { allow: true },
        create: { allow: true },
        update: { allow: true },
        fields: { [AMOUNT]: 'hidden', [PROBABILITY]: 'readonly' },
      },
    },
  },
} as unknown as ConfigObject;

let ws: Workspace;
/** The options the job is registered with. */
const options: IntakeProposeOptions = {};

beforeAll(async () => {
  ws = await crmWorkspace('standard', [partly]);
  await grantTenantFeature(ws.tenantId, 'intake.core');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
  resetJobs();
  registerIntakeProposeJob(options);
  registerServerJobs();
}, 120_000);
beforeEach(async () => {
  // The events of runs that a test before worked on by hand.
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
  );
  Object.assign(options, { sliceMs: 0, clock: undefined, maxWork: undefined });
  for (const spy of [rules, matched, byProfile]) spy.mockClear();
  asked.inside.length = 0;
});
// The profiles are the process's: a test that sets some has to leave none.
afterEach(() => setTemplateProfiles({}));
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    for (const table of ['failures', 'due']) {
      await c.query(`delete from jobs.${table} where tenant_id = $1::uuid`, [ws.tenantId]);
    }
  });
  resetJobs();
}, 30_000);

const me = () => ws.members.admin;
const as = (path: string, input: unknown, who = me()) =>
  call(ws, who.session, `intake.${path}`, input);
const ok = (reply: Reply): Reply['data'] => {
  expect(reply.status, JSON.stringify(reply.data)).toBe(200);
  return reply.data;
};

// ---------- tables ----------

/** People of two lists refer to the firms and share a new field; nobody knows the table `odd`. */
const TABLES: Tables = {
  people: {
    'First name': ['Ada', 'Bo', 'Cy'],
    'Last name': ['Ek', 'Lund', 'Berg'],
    Email: ['ada@example.com', 'bo@example.com', 'cy@example.com'],
    Company: ['C-1', 'C-1', 'C-2'],
    'Shoe size': ['41 wide', '38 slim', '44 wide'],
  },
  odd: { Zork: ['a b', 'c d', 'e f'], Blip: ['q r', 's t', 'u v'] },
  firms: {
    Id: ['C-1', 'C-2', 'C-3'],
    Name: ['Acme', 'Bolt', 'Cog'],
    Website: ['https://acme.example', 'https://bolt.example', 'https://cog.example'],
    Address: ['1 First Street', '2 Second Street', '3 Third Street'],
  },
  'people 2': {
    'First name': ['Di', 'Eve', 'Flo'],
    'Last name': ['Ahl', 'Falk', 'Grip'],
    Email: ['di@example.com', 'eve@example.com', 'flo@example.com'],
    Company: ['C-3', 'C-2', 'C-3'],
    'Shoe size': ['36 slim', '37 wide', '40 slim'],
  },
};
const HINTS = { zone: 'UTC', allowNewFields: true };

const sizesOf = (tables: ProfiledTable[]) =>
  tables.map(({ table }) => ({ key: table.name, headers: table.columns.length }));

async function project(tables: Tables, who = me(), more: JsonObject = {}): Promise<string> {
  const { projectId } = ok(await as('projects.create', { name: 'Old system', ...more }, who));
  await stageTables(ws, projectId, tables);
  return projectId;
}

// ---------- runs ----------

const start = async (projectId: string, expectedVersion = 0, who = me()): Promise<string> =>
  ok(await as('plan.propose', { projectId, expectedVersion }, who)).runId;
const get = async (projectId: string, who = me()) => ok(await as('plan.get', { projectId }, who));

/** Runs the workspace's jobs; the outcomes of the runs of `intake.propose`. */
const runAll = async (): Promise<string[]> =>
  (await runJobsUntilIdle({ tenantIds: [ws.tenantId] }))
    .filter((r) => r.job === PROPOSE_JOB)
    .map((r) => r.outcome);

/** A context for one direct run of the handler, outside the queue. */
const contextOf = (runId: string, more: Partial<JobContext> = {}): JobContext => ({
  ...jobContext(PROPOSE_JOB, ws.db, { runId }),
  ...more,
});

const runOf = async (runId: string) =>
  (
    await sql<{ state: RunState; code: string | null; progress: JsonObject; counts: JsonObject }>(
      ws,
      `select state, error_code as code, progress, counts from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    )
  )[0];
/** What a proposal may only change when it is done. */
const planOf = async (projectId: string) =>
  (
    await sql<{ plan: IntakePlan | null; open: OpenItem[]; version: number }>(
      ws,
      `select plan, plan_open as open, version from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    )
  )[0];

const EARLIER: IntakePlan = {
  version: 1,
  objects: [
    {
      source: 'firms',
      target: { typeKey: 'company' },
      match: { by: 'link' },
      fields: [
        {
          to: { fieldKey: 'name' },
          from: { column: 'Name' },
          transform: { kind: 'text' },
          onError: 'skip_value',
        },
      ],
    },
  ],
};
const ASKED: OpenItem[] = [{ kind: 'type_unknown', table: 'odd' }];
/** A project that has a plan already, and what it holds of it. */
async function withPlan(who = me()) {
  const projectId = await project(TABLES, who);
  await sql(
    ws,
    `update tenant.intake_projects
        set plan = $3::jsonb, plan_open = $4::jsonb, version = 1, plan_to_ask = '["x"]',
            plan_checks = '[{"table": "firms", "column": "Name", "code": "signs"}]'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId, JSON.stringify(EARLIER), JSON.stringify(ASKED)],
  );
  return { projectId, earlier: { plan: EARLIER, open: ASKED, version: 1 } };
}

let targets: TargetType[];
/** What one call of the rules makes of `tables` for the admin. */
async function oneCall(projectId: string, tables: Tables) {
  targets = (await get(projectId)).targets;
  const input = Object.entries(tables).map(([name, cells]) => profiled(name, cells));
  const dictionary = loadDictionary(['en', 'sv']);
  const made = proposePlan({ tables: input, targets, dictionary, hints: HINTS });
  rules.mockClear();
  return { ...made, input };
}
/** So that a set is wide, but its tables without a type are not. */
const wide = (input: ProfiledTable[]) => rankWork(sizesOf(input), {}, headerWork(targets)) - 1;

describe('intake.propose', () => {
  it('is on bulk, of the feature intake.core, in slices well under the limit of a run', () => {
    expect(jobByName(PROPOSE_JOB)).toMatchObject({ queue: 'bulk', feature: 'intake.core' });
    expect(PROPOSE_SLICE_MS).toBe(10_000);
  });

  it('proposes a small set in one call, saved and ready to correct', async () => {
    const projectId = await project(TABLES);
    const { plan, open } = await oneCall(projectId, TABLES);
    const runId = await start(projectId);
    // Never in the request: nothing can stop the rules half-way.
    expect(rules).not.toHaveBeenCalled();
    expect(await runAll()).toEqual(['done']);
    expect(rules).toHaveBeenCalledTimes(1);

    const answer = await get(projectId);
    expect(answer).toMatchObject({ plan, open, planVersion: 1 });
    expect(answer.issues.filter(({ level }: { level: string }) => level === 'error')).toEqual([]);
    expect(answer.tables.map(({ target }: { target: unknown }) => target)).toEqual([
      { typeKey: 'contact' },
      null,
      { typeKey: 'company' },
      { typeKey: 'contact' },
    ]);
    expect(open).toContainEqual({ kind: 'type_unknown', table: 'odd' });
    // Every table of the input, in the form that says to the model's side "nothing asked yet".
    const toAsk = Object.keys(TABLES).map((table) => ({ table, from: 0, type: true }));
    expect(answer.stillToAsk).toEqual(toAsk);
    const tables = Object.entries(TABLES).map(([name, cells]) => profiled(name, cells));
    expect(readToAsk(answer.stillToAsk, tables)).toEqual(toAsk);

    const run = ok(await as('runs.get', { projectId, runId }));
    expect(run).toMatchObject({ kind: 'propose', state: 'done', errorCode: null });
    // Saved again as it is: a person goes on from it.
    ok(await as('plan.save', { projectId, expectedVersion: 1, plan: answer.plan }));
    rules.mockClear();
    await get(projectId);
    expect(rules).not.toHaveBeenCalled();
  });

  it('the plan made in slices is the plan of one call', async () => {
    const projectId = await project(TABLES);
    const { plan, open, input } = await oneCall(projectId, TABLES);
    const text = JSON.stringify(plan);
    // References between tables, a new field two tables of one type share, and a table left open.
    expect(text.match(/"kind":"reference","object":"firms","by":"sourceId"/g)).toHaveLength(2);
    expect(text.match(/"newField":\{"key":"shoe_size"/g)).toHaveLength(2);
    expect(open).toContainEqual({ kind: 'type_unknown', table: 'odd' });

    options.maxWork = wide(input);
    const runId = await start(projectId);
    expect(await runAll()).toEqual(['again', 'again', 'again', 'again', 'done']);
    // One call for each table alone, and the last one with all of them.
    expect(rules.mock.calls.map(([{ tables }]) => tables.length)).toEqual([1, 1, 1, 1, 4]);
    const types = { people: 'contact', firms: 'company', 'people 2': 'contact' };
    expect(rules.mock.calls.at(-1)?.[0].types).toEqual(types);
    expect(await planOf(projectId)).toEqual({ plan, open, version: 1 });
    // Between slices stand names of tables and keys of types, nothing else.
    expect(await runOf(runId)).toMatchObject({ state: 'done', progress: { types } });
    const run = ok(await as('runs.get', { projectId, runId }));
    expect(run).toMatchObject({ done: 4, total: 4 });
  });

  it('types as many tables as fit a slice, by the clock', async () => {
    const projectId = await project(TABLES);
    const { plan, input } = await oneCall(projectId, TABLES);
    let now = 0;
    // Each look at the clock is 5 s later: two tables fill the 10 s of a slice.
    Object.assign(options, {
      maxWork: wide(input),
      sliceMs: undefined,
      clock: () => (now += 5000),
    });
    await start(projectId);
    expect(await runAll()).toEqual(['again', 'again', 'done']);
    expect((await planOf(projectId))?.plan).toEqual(plan);
  });

  it('a name two tables have stays out of the types, and the plan is that of one call', () => {
    const people = TABLES.people as Record<string, string[]>;
    const firms = TABLES.firms as Record<string, string[]>;
    const odd = TABLES.odd as Record<string, string[]>;
    const tables = [
      profiled('Sheet1', odd),
      profiled('firms', firms),
      profiled('Sheet1', people),
      profiled('people', people),
    ];
    const by: ProposeRules = {
      targets,
      dictionary: loadDictionary(['en', 'sv']),
      hints: HINTS,
      perHeader: headerWork(targets),
    };
    const found = Object.fromEntries(
      tables.flatMap((table) => {
        const type = typeAlone(table, by);
        return type === undefined ? [] : [[table.table.name, type]];
      }),
    );
    expect(found).toEqual({ firms: 'company', Sheet1: 'contact', people: 'contact' });
    const types = usableTypes(sizesOf(tables), found, targets);
    expect(types).toEqual({ firms: 'company', people: 'contact' });
    const once = proposePlan({ tables, targets, dictionary: by.dictionary, hints: HINTS });
    expect(proposeAll(tables, by, types)).toEqual(once);
    // With the name the first table would get the type of the second.
    expect(proposeAll(tables, by, found)).not.toEqual(once);
    // A type the person may not import into any more is no type.
    expect(usableTypes(sizesOf(tables), found, targets.slice(0, 0))).toEqual({});
  });

  it('keeps a foreign currency as proposed, and leaves amounts in a doubtful unit open', async () => {
    const deals = {
      Name: ['Roof', 'Wall', 'Door'],
      Stage: ['New', 'Won', 'New'],
      Probability: ['10', '20', '30'],
      Amount: ['€100.50', '€200.75', '€300.25'],
      'Cost kEUR': ['€1.50', '€2.50', '€3.25'],
    };
    const projectId = await project({ deals }, me(), { options: { defaultCurrency: 'SEK' } });
    await start(projectId);
    expect(await runAll()).toEqual(['done']);
    const { plan, open } = await get(projectId);
    const amounts = (of: IntakePlan) =>
      of.objects[0]?.fields.filter(({ transform }) => transform.kind === 'money');
    expect(amounts(plan)).toEqual([
      {
        to: { fieldKey: 'amount' },
        from: { column: 'Amount' },
        transform: { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } },
        onError: 'skip_value',
      },
    ]);
    expect(open).toEqual([{ kind: 'column_unmatched', table: 'deals', column: 'Cost kEUR' }]);
    expect(JSON.stringify(plan)).not.toContain('Cost kEUR');
    const saved = ok(await as('plan.save', { projectId, expectedVersion: 1, plan }));
    expect(saved).toMatchObject({ plan, open });
    expect(await get(projectId)).toMatchObject({ plan, open });
  });

  it('asks nothing when nothing is open', async () => {
    const { firms = {} } = TABLES;
    const projectId = await project({ firms });
    await start(projectId);
    await runAll();
    expect(await get(projectId)).toMatchObject({ planVersion: 1, open: [], stillToAsk: [] });
  });

  it('proposes with the rights of the person: no hidden and no read-only field', async () => {
    const who = ws.mover;
    const seed = { userId: null, staffId: null, requestId: 'propose-test' };
    await setUserRoles(ws.db, seed, who.userId, [PARTLY]);
    const deals = {
      Name: ['Roof', 'Wall', 'Door'],
      Stage: ['New', 'Won', 'New'],
      'Expected close': ['2026-01-31', '2026-02-28', '2026-03-31'],
      Amount: ['100.50', '200.75', '300.25'],
      Probability: ['10', '20', '30'],
    };
    const projectId = await project({ deals, ...TABLES }, who);
    // In slices: `deals` is typed, and there is room for the others, whose types they may not import.
    const others = Object.entries(TABLES).map(([name, cells]) => profiled(name, cells));
    const { targets: mine } = await get(projectId, who);
    options.maxWork =
      rankWork(sizesOf(others), {}, headerWork(mine)) +
      typedWork([profiled('deals', deals)], { deals: 'deal' }, mine);
    await start(projectId, 0, who);
    expect(await runAll()).toEqual([...Array(5).fill('again'), 'done']);
    const answer = await get(projectId, who);
    expect(answer.planVersion).toBe(1);
    expect(answer.issues.filter(({ level }: { level: string }) => level === 'error')).toEqual([]);
    const [object, ...more] = (answer.plan as IntakePlan).objects;
    expect(more).toEqual([]);
    expect(object?.target).toEqual({ typeKey: 'deal' });
    expect(object?.fields.flatMap(({ to }) => ('fieldKey' in to ? [to.fieldKey] : []))).toEqual([
      'name',
      'stage',
      'expected_close',
    ]);
    const columns = answer.open.flatMap((o: OpenItem) => ('column' in o ? [o.column] : []));
    expect(columns).toContain('Probability');
  });

  it('writes no name of a table, column or cell into an entry or an event', async () => {
    const projectId = await project(TABLES);
    const { input } = await oneCall(projectId, TABLES);
    options.maxWork = wide(input);
    const runId = await start(projectId);
    await runAll();
    const log = await logOf(ws, projectId);
    const names = log.map(({ name }) => name);
    for (const name of ['intake.propose.start', 'intake.run.progress', 'intake.plan.save']) {
      expect(names).toContain(name);
    }
    expect(log.find(({ name }) => name === 'intake.plan.save')?.detail).toEqual({
      projectId,
      planVersion: 1,
      runId,
    });
    const said = JSON.stringify(log);
    for (const text of ['people', 'firms', 'odd', 'Shoe', 'Zork', 'Acme', 'contact']) {
      expect(said).not.toContain(text);
    }
  });
});

describe('a run that does not end `done` leaves the earlier plan', () => {
  it('cancelled while it waits, between two slices, and at the very end', async () => {
    const cancel = async (projectId: string, runId: string) =>
      ok(await as('runs.cancel', { projectId, runId }));
    expect(RUN_JOBS.propose).toBe('intake.propose');

    const waits = await withPlan();
    const queued = await start(waits.projectId, 1);
    expect(await cancel(waits.projectId, queued)).toMatchObject({ state: 'queued' });
    const topics = (await logOf(ws, queued)).filter(({ name }) => name === 'job.intake.propose');
    expect(topics).toHaveLength(2);
    await runAll();
    expect(rules).not.toHaveBeenCalled();

    const between = await withPlan();
    const { input } = await oneCall(between.projectId, TABLES);
    options.maxWork = wide(input);
    const sliced = await start(between.projectId, 1);
    expect(await runIntakePropose(contextOf(sliced), options)).toEqual({
      again: { afterSeconds: 0 },
    });
    await cancel(between.projectId, sliced);
    await runAll();

    // Asked to end after the rules are through, just before the plan is saved.
    const late = await withPlan();
    const last = await start(late.projectId, 1);
    let asked = false;
    const ctx = contextOf(last, {
      commit: async (change) => {
        if (!asked) await cancel(late.projectId, last);
        asked = true;
        return commitChange(ws.db, change);
      },
    });
    await runIntakePropose(ctx, {});

    for (const [{ projectId, earlier }, runId] of [
      [waits, queued],
      [between, sliced],
      [late, last],
    ] as const) {
      expect(await runOf(runId)).toMatchObject({ state: 'cancelled', code: null });
      expect(await planOf(projectId)).toEqual(earlier);
    }
  });

  it('cut off: nothing is written, and the next attempt goes on after the last table', async () => {
    const { projectId, earlier } = await withPlan();
    const { plan, open, input } = await oneCall(projectId, TABLES);
    options.maxWork = wide(input);
    const runId = await start(projectId, 1);
    await runIntakePropose(contextOf(runId), options);
    // The runner gives a slice up while it types a table.
    const cut = new AbortController();
    rules.mockImplementationOnce((given) => {
      cut.abort();
      return proposePlan(given);
    });
    const ctx = contextOf(runId, { signal: cut.signal });
    await expect(runIntakePropose(ctx, options)).rejects.toThrow('cut off');
    expect(await runOf(runId)).toMatchObject({
      state: 'running',
      progress: { types: { people: 'contact' } },
    });
    expect(await planOf(projectId)).toEqual(earlier);

    // The process dies in the commit that would have saved the plan.
    options.sliceMs = undefined;
    await runIntakePropose(contextOf(runId), options);
    const dies = contextOf(runId, { commit: () => Promise.reject(new Error('gone')) });
    await expect(runIntakePropose(dies, options)).rejects.toThrow('gone');
    expect(await runOf(runId)).toMatchObject({ state: 'running' });
    expect(await planOf(projectId)).toEqual(earlier);

    expect(await runAll()).toEqual(['done']);
    expect(await planOf(projectId)).toEqual({ plan, open, version: 2 });
  });

  it('too wide: known only when the tables are typed, and told in numbers', async () => {
    const { projectId, earlier } = await withPlan();
    const { input } = await oneCall(projectId, TABLES);
    // Just too little for the one table nobody knows.
    options.maxWork = rankWork(sizesOf(input).slice(1, 2), {}, headerWork(targets)) - 1;
    const runId = await start(projectId, 1);
    expect(await runAll()).toEqual(['again', 'again', 'again', 'again', 'done']);
    // The call that might not end was never begun.
    expect(rules.mock.calls.map(([{ tables }]) => tables.length)).toEqual([1, 1, 1, 1]);
    const targetFields = targets.reduce((sum, { fields }) => sum + fields.length, 0);
    const run = ok(await as('runs.get', { projectId, runId }));
    expect(run).toMatchObject({ state: 'failed', errorCode: 'too_wide' });
    expect(run.counts.tooWide).toEqual({ tables: 4, headers: 16, targetFields });
    expect(await planOf(projectId)).toEqual(earlier);

    // Room for exactly that table is too little still: the others are held against their own types.
    options.maxWork++;
    const types = { people: 'contact', firms: 'company', 'people 2': 'contact' };
    const typed = typedWork(input, types, targets);
    expect(typed).toBeGreaterThan(0);
    options.maxWork += typed - 1;
    rules.mockClear();
    const almost = await start(projectId, 1);
    await runAll();
    expect(rules.mock.calls.map(([{ tables }]) => tables.length)).toEqual([1, 1, 1, 1]);
    expect(await runOf(almost)).toMatchObject({ state: 'failed', code: 'too_wide' });
    expect(await planOf(projectId)).toEqual(earlier);

    // With room for that too it is proposed.
    options.maxWork++;
    await start(projectId, 1);
    expect((await runAll()).at(-1)).toBe('done');
    expect(await planOf(projectId)).toMatchObject({ version: 2 });
  });

  it('a plan with an error is not saved', async () => {
    const { projectId, earlier } = await withPlan();
    const runId = await start(projectId, 1);
    const broken = structuredClone(EARLIER);
    Object.assign(broken.objects[0] ?? {}, { source: 'gone' });
    rules.mockReturnValueOnce({ plan: broken, open: [] });
    await runAll();
    expect(await runOf(runId)).toMatchObject({ state: 'failed', code: 'invalid_plan' });
    expect(await planOf(projectId)).toEqual(earlier);
  });

  it('no table left: `nothing_staged`; five failures: `internal`', async () => {
    const { projectId, earlier } = await withPlan();
    const runId = await start(projectId, 1);
    await sql(ws, `update tenant.intake_objects set state = 'stale' where tenant_id = $1::uuid`);
    await runAll();
    expect(await runOf(runId)).toMatchObject({ state: 'failed', code: 'nothing_staged' });
    expect(await planOf(projectId)).toEqual(earlier);

    const other = await withPlan();
    const fails = await start(other.projectId, 1);
    rules.mockImplementationOnce(() => {
      throw new Error('broken');
    });
    const ctx = contextOf(fails, { lastAttempt: true });
    await expect(runIntakePropose(ctx, {})).rejects.toThrow('broken');
    expect(await runOf(fails)).toMatchObject({ state: 'failed', code: 'internal' });
    expect(await planOf(other.projectId)).toEqual(other.earlier);
  });

  it('tables that go out of date while the last slice reads them', async () => {
    const { projectId, earlier } = await withPlan();
    const runId = await start(projectId, 1);
    // As the erasure of a person does (`markStagingStale`), here after the first table was read.
    let reads = 0;
    const { read } = ws.db;
    const spy = vi.spyOn(ws.db, 'read').mockImplementation((work) =>
      read((tx) =>
        work({
          ...tx,
          query: async <R extends Row>(text: string, params?: unknown[]) => {
            if (text.includes('select object_key as key, columns, profiles') && ++reads === 2) {
              await sql(
                ws,
                `update tenant.intake_objects set state = 'stale' where tenant_id = $1::uuid`,
              );
            }
            return tx.query<R>(text, params);
          },
        }),
      ),
    );
    const slice = await runIntakePropose(contextOf(runId), {}).finally(() => spy.mockRestore());
    expect(reads).toBe(2);
    expect(slice).toEqual({ again: { afterSeconds: 0 } });
    expect(rules).not.toHaveBeenCalled();
    expect(await planOf(projectId)).toEqual(earlier);
    await runAll();
    expect(await runOf(runId)).toMatchObject({ state: 'failed', code: 'nothing_staged' });
    expect(await planOf(projectId)).toEqual(earlier);
  });

  it('a member who leaves midway: `no_access` at the next slice', async () => {
    const leaving = ws.members.sales;
    const { projectId, earlier } = await withPlan(leaving);
    options.maxWork = 0;
    const runId = await start(projectId, 1, leaving);
    await runIntakePropose(contextOf(runId), options);
    expect(await runOf(runId)).toMatchObject({ state: 'running' });
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        leaving.userId,
      ]),
    );
    await runAll();
    expect(await runOf(runId)).toMatchObject({ state: 'failed', code: 'no_access' });
    expect(await planOf(projectId)).toEqual(earlier);
  });

  it('that stands still is asked again by the sweep, and goes on', async () => {
    const { projectId } = await withPlan();
    const runId = await start(projectId, 1);
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
    );
    await runIntakeSweep(jobContext(SWEEP_JOB, ws.db, {}), {
      clock: () => Date.now() + 2 * 3_600_000,
    });
    expect(await runAll()).toEqual(['done']);
    expect(await runOf(runId)).toMatchObject({ state: 'done' });
  });
});

describe('a profile that knows the tables', () => {
  const [TEMPLATE, OF_CRM] = Object.entries(PROFILES)[0] as [string, (typeof PROFILES)[string]];
  /** The tables of a fixture export as the reader gives them. */
  async function exported(id: string): Promise<Tables> {
    const made = EXPORTS.find((one) => one.id === id);
    if (!made) throw new Error(`no fixture export ${id}`);
    const tables: Tables = {};
    for (const { name, content } of made.files) {
      const read = await readSource({ bytes: content, fileName: name });
      if (!read.ok) throw new Error(`${name}: ${read.code}`);
      for (const { name: table, columns, rows } of read.bundle.tables) {
        tables[table] = Object.fromEntries(
          columns.map((column, at) => [column, rows.map((row) => String(row[at] ?? ''))]),
        );
      }
    }
    return tables;
  }
  const tablesOf = (tables: Tables) =>
    Object.entries(tables).map(([name, cells]) => profiled(name, cells));
  const profileOf = (id: string): Profile => {
    const data = OF_CRM.files.find((one) => (one as { id: string }).id === id);
    return profileSchema.parse(data);
  };
  /** What the profile makes of the tables for the admin, asked by hand. */
  async function byHand(projectId: string, id: string, tables: Tables) {
    targets = (await get(projectId)).targets;
    const input = tablesOf(tables);
    const profile = profileOf(id);
    const match = matchProfile(
      input.map(({ table }) => table),
      [profile],
    );
    if (!match) throw new Error(`${id} does not know its own export`);
    const dictionary = loadDictionary(['en', 'sv']);
    const made = planFromProfile(profile, match, input, targets, { dictionary, hints: HINTS });
    for (const spy of [rules, matched, byProfile]) spy.mockClear();
    asked.inside.length = 0;
    return { ...made, input };
  }

  it('files: an export is planned by its profile, asked once and only for the plan', async () => {
    setTemplateProfiles(PROFILES);
    const tables = await exported('pipedrive-en');
    const projectId = await project(tables);
    const { plan, open, input } = await byHand(projectId, 'pipedrive', tables);
    const byRules = proposePlan({
      tables: input,
      targets,
      dictionary: loadDictionary(['en', 'sv']),
      hints: HINTS,
    });
    rules.mockClear();
    expect(plan).not.toEqual(byRules.plan);
    await start(projectId);
    expect(await runAll()).toEqual(['done']);
    expect(await planOf(projectId)).toEqual({ plan, open, version: 1 });
    expect(rules).not.toHaveBeenCalled();
    const { issues } = await get(projectId);
    expect(issues.filter(({ level }: { level: string }) => level === 'error')).toEqual([]);

    // In slices: the rules alone find the types, and the profile is asked in the last one.
    const inSlices = await project(tables);
    options.maxWork = wide(input);
    await start(inSlices);
    byProfile.mockClear();
    matched.mockClear();
    const outcomes = await runAll();
    expect(outcomes).toEqual([...input.map(() => 'again'), 'done']);
    expect(rules.mock.calls.map(([given]) => given.tables.length)).toEqual(input.map(() => 1));
    expect(matched).toHaveBeenCalledTimes(1);
    expect(matched.mock.calls[0]?.[0]).toHaveLength(input.length);
    expect(await planOf(inSlices)).toEqual({ plan, open, version: 1 });
  });

  it('files: a field the person may not write is no target', async () => {
    setTemplateProfiles(PROFILES);
    const who = ws.members.viewer;
    const seed = { userId: null, staffId: null, requestId: 'propose-job-test' };
    await setUserRoles(ws.db, seed, who.userId, [PARTLY]);
    const tables = await exported('pipedrive-en');
    const projectId = await project(tables, who);
    await start(projectId, 0, who);
    expect(await runAll()).toEqual(['done']);
    expect(byProfile).toHaveBeenCalledTimes(1);
    const { plan, issues } = await get(projectId, who);
    const typesOf = plan.objects.map(({ target }: IntakePlan['objects'][number]) => target);
    expect(typesOf).toEqual([{ typeKey: 'deal' }]);
    const text = JSON.stringify(plan);
    expect(text).not.toContain('"fieldKey":"amount"');
    expect(text).not.toContain('"fieldKey":"probability"');
    expect(issues.filter(({ level }: { level: string }) => level === 'error')).toEqual([]);
  });

  it('files: what no profile knows has the plan of the rules, to the letter', async () => {
    setTemplateProfiles(PROFILES);
    const projectId = await project(TABLES);
    const { plan, open } = await oneCall(projectId, TABLES);
    await start(projectId);
    expect(await runAll()).toEqual(['done']);
    expect(await planOf(projectId)).toEqual({ plan, open, version: 1 });
    expect(matched).toHaveBeenCalledTimes(1);
    expect(byProfile).not.toHaveBeenCalled();
  });

  it('broken: a damaged profile is left out with a line of ids, the others stay', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const secret = 'a text of the file';
    const [damaged, ...others] = OF_CRM.files as { id: string }[];
    setTemplateProfiles({
      [TEMPLATE]: {
        files: [{ ...damaged, tables: secret }, null, ...others],
        connected: { pipedrive: { id: 'pipedrive_api', version: secret } },
      },
    });
    const lines = log.mock.calls.map((line) => JSON.stringify(line));
    log.mockRestore();
    expect(lines).toEqual(
      [
        { templateId: TEMPLATE, source: null, id: damaged?.id },
        { templateId: TEMPLATE, source: null, id: null },
        { templateId: TEMPLATE, source: 'pipedrive', id: 'pipedrive_api' },
      ].map((ids) => JSON.stringify(['intake.template_profile_invalid', ids])),
    );
    const files = { sourceKind: 'files', sourceConfig: null } as const;
    const known = (await profilesFor(ws.tenantId, files)).map(({ id }) => id);
    expect(known).toEqual(others.map(({ id }) => id));

    // The job goes on: its own file is planned by the rules, another by its profile.
    const [own, other] = [await exported('google-contacts-new'), await exported('pipedrive-en')];
    expect(damaged?.id).toBe('google-contacts');
    for (const [tables, times] of [
      [own, 0],
      [other, 1],
    ] as const) {
      byProfile.mockClear();
      await start(await project(tables));
      expect(await runAll()).toEqual(['done']);
      expect(byProfile).toHaveBeenCalledTimes(times);
    }
  });

  it('not in the workspace: the profiles of a template that is not pinned are not asked', async () => {
    setTemplateProfiles({ [newId()]: OF_CRM });
    const tables = await exported('pipedrive-en');
    const projectId = await project(tables);
    const { plan, open } = await oneCall(projectId, tables);
    await start(projectId);
    expect(await runAll()).toEqual(['done']);
    expect(await planOf(projectId)).toEqual({ plan, open, version: 1 });
    expect(byProfile).not.toHaveBeenCalled();
  });

  it('not in the workspace: a tenant without a configuration has none', async () => {
    setTemplateProfiles(PROFILES);
    const files = { sourceKind: 'files', sourceConfig: null } as const;
    const { tenantId } = await createTestTenant();
    expect(await profilesFor(tenantId, files)).toEqual([]);
    await purgeTenant(tenantId);
  });

  it('a connected project has the profile of its source or none, never one of an export', async () => {
    const own = { ...(OF_CRM.files[0] as object), id: 'made_up_api' };
    // Of two templates that know a source, the pinned one counts.
    setTemplateProfiles({
      [newId()]: { files: [], connected: { made_up: { ...own, id: 'other_api' } } },
      [TEMPLATE]: { files: OF_CRM.files, connected: { made_up: own } },
    });
    const of = async (source: string) => {
      const sourceConfig = { source, params: {}, objects: [], account: null };
      const found = await profilesFor(ws.tenantId, { sourceKind: 'connector', sourceConfig });
      return found.map(({ id }) => id);
    };
    expect(await of('made_up')).toEqual(['made_up_api']);
    expect(await of('google_contacts')).toEqual([]);
    expect(await of('constructor')).toEqual([]);
    expect(await profilesFor(ws.tenantId, { sourceKind: 'connector', sourceConfig: null })).toEqual(
      [],
    );
  });

  it('the objects it takes: those of its tables with an object, in its own order', () => {
    const profile = profileOf('pipedrive');
    const [first, second] = profile.tables.filter((table) => 'object' in table);
    if (!first || !second) throw new Error('the profile has no two tables');
    const named = (table: Profile['tables'][number], fileNames: string[]) => ({
      ...table,
      recognise: { ...table.recognise, fileNames },
    });
    const { id, recognise } = first;
    const made: Profile = {
      ...profile,
      tables: [
        named(second, ['contact groups', 'people']),
        { id: `${id}_out`, recognise: { ...recognise, fileNames: ['leads'] }, leaveOut: 'other' },
        named(first, ['deals', 'people']),
      ] as Profile['tables'],
    };
    const objects = ['deals', 'leads', 'contact_groups', 'People', 'notes'];
    expect(objectsTaken(made, objects)).toEqual(['contact_groups', 'People', 'deals']);
    expect(objectsTaken(made, [])).toEqual([]);
  });

  // ---------- the bound of the last call ----------

  /** The work of the rules inside `planFromProfile`, by what they were given. */
  const workInside = (): number =>
    (asked.inside as Parameters<typeof proposePlan>[0][]).reduce((sum, given) => {
      const { tables, targets: held, types = {} } = given;
      const ranked = rankWork(sizesOf(tables), types, headerWork(held));
      return sum + ranked + typedWork(tables, types, held);
    }, 0);
  const lastRules = (held: TargetType[]): ProposeRules => ({
    targets: held,
    dictionary: loadDictionary(['en', 'sv']),
    hints: HINTS,
    perHeader: headerWork(held),
  });

  it('too wide: a wide upload with one table a profile knows is planned by the rules', async () => {
    setTemplateProfiles(PROFILES);
    const known = await exported('google-contacts-new');
    const more = Object.fromEntries(
      Object.entries(Object.values(known)[0] ?? {}).concat([
        ['Zork', []],
        ['Shoe size', []],
      ]),
    );
    const rows = Object.values(more)[0]?.length ?? 0;
    for (const name of ['Zork', 'Shoe size']) {
      more[name] = Array.from({ length: rows }, (_, n) => `${n} wide`);
    }
    const tables: Tables = { ...TABLES, contacts: more };
    const projectId = await project(tables);
    const { plan, open, input } = await oneCall(projectId, tables);

    // The least room in which the profile is taken: what it does stays within that.
    const by = lastRules(targets);
    const profiles = await profilesFor(ws.tenantId, { sourceKind: 'files', sourceConfig: null });
    const isByProfile = (maxWork: number): boolean => {
      byProfile.mockClear();
      asked.inside.length = 0;
      proposeLast(input, by, {}, { profiles, maxWork });
      return byProfile.mock.calls.length > 0;
    };
    let [below, enough] = [0, CALL_WORK_MAX];
    while (enough - below > 1) {
      const middle = Math.floor((below + enough) / 2);
      if (isByProfile(middle)) enough = middle;
      else below = middle;
    }
    expect(isByProfile(enough)).toBe(true);
    // For the table it knows, and for the four it does not.
    expect(asked.inside).toHaveLength(2);
    expect(workInside()).toBeGreaterThan(rankWork(sizesOf(input).slice(0, 4), {}, by.perHeader));
    expect(workInside()).toBeLessThanOrEqual(enough);

    // With less the job goes by the rules, for which there is room with the types found.
    options.maxWork = wide(input);
    expect(options.maxWork).toBeLessThan(enough);
    rules.mockClear();
    byProfile.mockClear();
    const runId = await start(projectId);
    await runAll();
    expect(await runOf(runId)).toMatchObject({ state: 'done' });
    expect(byProfile).not.toHaveBeenCalled();
    expect(rules.mock.calls.at(-1)?.[0]).toMatchObject({
      types: { people: 'contact', firms: 'company', 'people 2': 'contact' },
    });
    expect(await planOf(projectId)).toEqual({ plan, open, version: 1 });
  });

  it('too wide: at the real bound, by record types of 10,000 fields', async () => {
    // Each header of a table nobody knows is held against 20,000 names.
    const many: TargetType[] = Array.from({ length: 50 }, (_, t) => ({
      key: `type_${t}`,
      labels: [`Type ${t}`],
      fields: Array.from({ length: 200 }, (_, f) => ({
        key: `f_${t}_${f}`,
        labels: [`Label ${t} of ${f}`],
        type: 'text' as const,
        required: false,
        writable: true,
        indexed: false,
      })),
    }));
    const known = tablesOf(await exported('google-contacts-new'));
    const own = (await get(await project({ odd: TABLES.odd ?? {} }))).targets as TargetType[];
    const by = lastRules([...own, ...many]);
    const tablesCount = Math.ceil(CALL_WORK_MAX / (500 * by.perHeader));
    const wideTables = Array.from({ length: tablesCount }, (_, t): ProfiledTable => {
      const columns = Array.from({ length: 500 }, (_, c) =>
        c < 200 ? `Label ${t} of ${c}` : `Zork ${t} ${c}`,
      );
      return {
        table: { name: `wide ${t}`, columns, rows: [] },
        profiles: columns.map(
          (name, index): ColumnProfile => ({
            index,
            name,
            filled: 1,
            distinct: 1,
            kind: 'text',
            confidence: 1,
            examples: [],
          }),
        ),
      };
    });
    expect(tablesCount).toBeLessThan(50);
    const types: Record<string, string> = Object.fromEntries([
      ...wideTables.map(({ table }, t) => [table.name, `type_${t}`]),
      ...known.map(({ table }) => [table.name, 'contact']),
    ]);
    const input = [...wideTables, ...known];
    const profiles = [profileOf('google-contacts')];
    rules.mockClear();
    const bound = { profiles, maxWork: CALL_WORK_MAX };
    const made = proposeLast(input, by, types, bound);
    expect(byProfile).not.toHaveBeenCalled();
    expect(rules).toHaveBeenCalledTimes(1);
    expect(made?.plan.objects).toHaveLength(input.length);
    // A table less, and the profile has room.
    asked.inside.length = 0;
    expect(proposeLast(input.slice(1), by, types, bound)).not.toBeNull();
    expect(byProfile).toHaveBeenCalledTimes(1);
    expect(workInside()).toBeLessThanOrEqual(CALL_WORK_MAX);
  });
});

describe('intake.plan.propose', () => {
  it('answers the run that is active, asked again and twice at once', async () => {
    const { projectId } = await withPlan();
    const both = await Promise.all([start(projectId, 1), start(projectId, 1)]);
    const [runId] = both;
    expect(both).toEqual([runId, runId]);
    const log = await logOf(ws, projectId);
    expect(await start(projectId, 1)).toBe(runId);
    await sql(
      ws,
      `update tenant.intake_runs set state = 'running' where id = $2::uuid and tenant_id = $1::uuid`,
      [runId],
    );
    // Whatever version it names: the run is the answer to that too.
    expect(await start(projectId, 7)).toBe(runId);
    expect(await logOf(ws, projectId)).toEqual(log);
    expect(ok(await as('projects.get', { projectId })).runs).toHaveLength(1);
    await runAll();
    expect(await start(projectId, 2)).not.toBe(runId);
  });

  it('empties what was still to ask and to check, as a new collect does', async () => {
    const left = async (projectId: string) =>
      (
        await sql(
          ws,
          `select plan_to_ask as "toAsk", plan_checks as checks from tenant.intake_projects
            where tenant_id = $1::uuid and id = $2::uuid`,
          [projectId],
        )
      )[0];
    const proposed = await withPlan();
    await start(proposed.projectId, 1);
    expect(await left(proposed.projectId)).toEqual({ toAsk: [], checks: [] });
    expect(await planOf(proposed.projectId)).toEqual(proposed.earlier);

    const read = await withPlan();
    await sql(
      ws,
      `update tenant.intake_projects set source_kind = 'connector'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [read.projectId],
    );
    ok(await as('collect.start', { projectId: read.projectId }));
    expect(await left(read.projectId)).toEqual({ toAsk: [], checks: [] });
  });

  it('refuses, in this order, and then starts no run', async () => {
    const ask = async (projectId: string, expectedVersion = 1, who = me(), headers = {}) =>
      refusalOf(
        await call(ws, who.session, 'intake.plan.propose', { projectId, expectedVersion }, headers),
      );
    const { projectId } = await withPlan();
    const preview = { 'x-config-preview': '1' };
    expect(await ask(newId(), 1, me(), preview)).toBe('FORBIDDEN');
    expect(await ask(newId())).toBe('NOT_FOUND');
    expect(await ask(projectId, 1, ws.members.viewer)).toBe('NOT_FOUND');
    expect(await ask(projectId, 0)).toBe('CONFLICT version');
    const empty = await project({});
    expect(await ask(empty, 1)).toBe('CONFLICT version');
    expect(await ask(empty, 0)).toBe('CONFLICT nothing_staged');
    for (const state of ['queued', 'running', 'paused'] as const) {
      const busy = await withPlan();
      await addRun(ws, { projectId: busy.projectId, kind: 'collect', state });
      expect(await ask(busy.projectId, 0)).toBe('CONFLICT run_active');
    }
    ok(await as('projects.update', { projectId, state: 'closed' }));
    expect(await ask(projectId)).toBe('CONFLICT project_closed');
    expect(ok(await as('projects.get', { projectId })).runs).toEqual([]);
  });
});

describe('savePlan at the end of a run', () => {
  it('excepts that one run, and no other that is active', async () => {
    const { projectId, earlier } = await withPlan();
    const save = (runId: string) =>
      savePlan(ws.db, contextOf(runId).actor, {
        projectId,
        expectedVersion: 1,
        plan: EARLIER,
        open: [],
        ends: { runId, commit: (change) => commitChange(ws.db, change) },
      });
    const done = await addRun(ws, { projectId, kind: 'propose', state: 'done' });
    await expect(save(done)).rejects.toThrow('run_ended');
    const active = await addRun(ws, { projectId, kind: 'preview', state: 'running' });
    await expect(save(done)).rejects.toThrow('run_active');
    await expect(save(newId())).rejects.toThrow('run_active');
    // A person's save too, while a proposal is active.
    const plain = { projectId, expectedVersion: 1, plan: EARLIER };
    await expect(savePlan(ws.db, contextOf(active).actor, plain)).rejects.toThrow('run_active');
    expect(await planOf(projectId)).toEqual(earlier);
    expect(await save(active)).toBe(2);
    expect(await runOf(active)).toMatchObject({ state: 'done' });
  });
});

describe('how much a call may hold', () => {
  /** One type with these labels, a field each. */
  const withLabels = (labels: string[]): TargetType[] => [
    {
      key: 'made_up',
      labels: [],
      fields: labels.map((label, f) => ({
        key: `f${f}`,
        labels: [label],
        type: 'text' as const,
        required: false,
        writable: true,
        indexed: false,
      })),
    },
  ];
  const table = (key: string, headers = 10) => ({ key, headers });

  it('counts the headers of the tables without a type, up to the last a plan has room for', () => {
    expect(rankWork([table('a'), table('b', 5)], {}, 7)).toBe(15 * 7);
    expect(rankWork([table('a'), table('b', 5)], { a: 't0' }, 7)).toBe(5 * 7);
    const fifty = Array.from({ length: 50 }, (_, i) => table(`typed ${i}`));
    const known = Object.fromEntries(fifty.map(({ key }) => [key, 't0']));
    expect(rankWork([table('first'), ...fifty, table('behind')], known, 7)).toBe(10 * 7);
  });

  it('a header costs a hundred times more against long labels that are nearly the same', () => {
    const ends = Array.from({ length: 300 }, (_, i) => String.fromCharCode(97 + (i % 26)));
    const start = 'how satisfied are you with the following part of our service during the last';
    const alike = headerWork(withLabels(ends.map((end) => `${start} ${end}year`)));
    // As long, but each with other letters, or with another number of words.
    const apart = headerWork(
      withLabels(ends.map((end, i) => `${end.repeat(76)}${' x'.repeat(Math.floor(i / 26))}`)),
    );
    expect(headerWork([])).toBe(0);
    // A few such labels among thousands of others count too: a file may be made of just those.
    const others = Array.from({ length: 6000 }, (_, i) => `x${i.toString(26)}`);
    const some = Array.from(
      { length: 20 },
      (_, i) => `${start} ${String.fromCharCode(97 + i)}year`,
    );
    const longer = 'z'.repeat(120);
    expect(headerWork(withLabels([longer, ...others, ...some]))).toBeGreaterThan(
      12_000 + 20 * 80 * 80 * 0.2,
    );
    expect(alike).toBeGreaterThan(300 * 80 * 80 * 0.1);
    expect(apart).toBeLessThan(alike / 20);
  });

  it('counts of a table with a type the headers its own type does not name', () => {
    const [type] = withLabels(['Full name', 'Shoe size']);
    const made = [type as TargetType, { ...(type as TargetType), key: 'other' }];
    const of = (name: string, columns: string[]): ProfiledTable => ({
      table: { name, columns, rows: [] },
      profiles: [],
    });
    const tables = [
      // Two that are named, one misspelt, one too long to be compared.
      of('a', ['full_name', 'F1', 'Shoe sise', 'y'.repeat(201)]),
      of('b', ['Colour', 'Weight']),
      of('open', ['Colour']),
    ];
    const each = headerWork([type as TargetType]);
    expect(typedWork(tables, { a: 'made_up', b: 'made_up' }, made)).toBe(3 * each);
    expect(typedWork(tables, {}, made)).toBe(0);
  });

  it('reads all rows where they fit, else shares the bytes', () => {
    const small = { rows: 10, bytes: 100 };
    const large = { rows: 1000, bytes: 10_000 };
    expect(rowsToRead([large, small], 20_000)).toEqual([1000, 10]);
    expect(rowsToRead([large, small, large], 2100)).toEqual([100, 10, 100]);
    expect(rowsToRead([])).toEqual([]);
  });
});
