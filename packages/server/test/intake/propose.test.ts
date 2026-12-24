// `intake.plan.propose` with `goOn: true` (TIMPS1S08; docs/design/part-40-core.md 4.3, 4.4 and 5.2;
// autobuild/SPEC.md Q40.108 and Q40.109): one turn of the model about what the rules left open, saved in
// the project. What may leave, what is handed to the model's side, that a caller who repeats comes to
// an end, and that nothing the model does costs the plan. What the model's side does itself is tested in
// `ai-map*.test.ts`, the rules and their job in `propose-job.test.ts`.
//
// Every plan here is the job's own, and the model is the stand-in.
import type { ConfigObject } from '@erp/config';
import type { Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import type * as Intake from '@erp/intake';
import {
  type IntakePlan,
  loadDictionary,
  type OpenItem,
  type PlanField,
  proposePlan,
} from '@erp/intake';
import { setUserRoles } from '@erp/permissions/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AskModelInput,
  askModel,
  type MockStep,
  ModelUnavailableError,
  setMockFixtures,
} from '../../src/adapters/model.ts';
import type * as AiMap from '../../src/intake/ai-map.ts';
import { intakeAiHooks, type ProposeResult, proposeWithModel } from '../../src/intake/ai-map.ts';
import type { MapAnswer } from '../../src/intake/ai-map-answer.ts';
import {
  checkPlan,
  openAfterTurn,
  samplesOf,
  TURN_BYTES_MAX,
  TURN_ROWS_MAX,
  turnRowsOf,
  wasNobodyAsked,
} from '../../src/intake/plan.ts';
import type { AiSends } from '../../src/intake/settings.ts';
import type * as Store from '../../src/intake/store.ts';
import { type PlanCheck, PROPOSE_JOB, stillToCheck, tablesToAsk } from '../../src/intake/store.ts';
import { runIntakePropose } from '../../src/jobs/intake-propose.ts';
import { setTenantValue } from '../../src/settings-module/store.ts';
import { contextOf } from '../files/jobs-support.ts';
import { AMOUNT, crmWorkspace, DEAL, PROBABILITY, type Workspace } from '../procedures/support.ts';
import { actorOf } from '../settings-module/fixtures.ts';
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

/** The packages themselves; the tests count the calls of the rules and of the model's side. */
vi.mock('@erp/intake', async (importOriginal) => {
  const real = await importOriginal<typeof Intake>();
  return { ...real, proposePlan: vi.fn(real.proposePlan) };
});
vi.mock('../../src/intake/ai-map.ts', async (importOriginal) => {
  const real = await importOriginal<typeof AiMap>();
  return { ...real, proposeWithModel: vi.fn(real.proposeWithModel) };
});
vi.mock('../../src/intake/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof Store>();
  return { ...real, tablesToAsk: vi.fn(real.tablesToAsk) };
});
const reads = vi.mocked(tablesToAsk);
const rules = vi.mocked(proposePlan);
const side = vi.mocked(proposeWithModel);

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

/** The name of this file's connections to the database. */
const APP_NAME = 'intake-propose-test';
let ws: Workspace;
/** The version of the setting, null before its first value. */
let version: number | null = null;

beforeAll(async () => {
  // Before the first connection.
  vi.stubEnv('PGAPPNAME', APP_NAME);
  ws = await crmWorkspace('standard', [partly]);
  for (const feature of ['intake.core', 'intake.ai']) {
    await grantTenantFeature(ws.tenantId, feature);
  }
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
}, 120_000);

const setSends = async (value: AiSends): Promise<void> => {
  const input = { module: 'intake', key: 'ai.sends', value, expectedVersion: version };
  ({ version } = await setTenantValue(ws.db, actorOf(), input));
};

// ---------- the model ----------

type AnswerTable = MapAnswer['tables'][number];
type AnswerField = AnswerTable['fields'][number];
const item = (column: string, fieldKey: string, over: Partial<AnswerField> = {}): AnswerField => ({
  columns: [column],
  join: null,
  to: 'field',
  fieldKey,
  newFieldType: null,
  values: [],
  format: null,
  decimal: null,
  thousands: null,
  currency: null,
  currencyColumn: null,
  part: null,
  separator: null,
  reference: null,
  transform: 'text',
  ...over,
});
const about = (source: string, fields: AnswerField[] = [], typeKey: string | null = null) =>
  ({ source, typeKey, newType: null, fields }) satisfies AnswerTable;
const answer = (...tables: AnswerTable[]): MockStep => ({ object: { tables, unsure: [] } });

const defaults = { ...intakeAiHooks };
/** What was sent, in order. */
let sent: AskModelInput[] = [];
/** What the model says next, or does; an answer without items when there is none. */
let turns: (MockStep | (() => Promise<MockStep>))[] = [];
let isReady = true;
let warned: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  sent = [];
  turns = [];
  isReady = true;
  side.mockClear();
  reads.mockClear();
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.assign(intakeAiHooks, {
    ready: () => isReady,
    ask: async (input: AskModelInput) => {
      sent.push(input);
      const turn = turns.shift() ?? answer();
      const step = typeof turn === 'function' ? await turn() : turn;
      setMockFixtures([{ match: '', steps: [step] }]);
      return askModel(input);
    },
  });
  await setSends('rows');
});
afterEach(() => {
  Object.assign(intakeAiHooks, defaults);
  setMockFixtures([]);
  vi.restoreAllMocks();
});

const textOf = ({ messages: [message] }: AskModelInput): string =>
  message?.role === 'user' ? message.content : '';
interface SentTable {
  name: string;
  ask: { name: string; examples?: string[] }[];
  rows?: (string | null)[][];
}
/** The tables a request asks about, read back from its block. */
const blockOf = (input: AskModelInput): SentTable[] => {
  const [, json = ''] = /<file>\n(.*)\n<\/file>/.exec(textOf(input)) ?? [];
  return JSON.parse(json).tables;
};
/** The columns a request asks about, as `table.column`. */
const askedOf = (input: AskModelInput): string[] =>
  blockOf(input).flatMap(({ name, ask }) => ask.map((column) => `${name}.${column.name}`));

/** Lets the next reading of the tables take `ms` by the clock; the caller puts the clock back. */
const slowRead = (ms: number): void => {
  const now = performance.now.bind(performance);
  reads.mockImplementationOnce(async (...given) => {
    const { tablesToAsk: real } = await vi.importActual<typeof Store>('../../src/intake/store.ts');
    const tables = await real(...given);
    vi.spyOn(performance, 'now').mockImplementation(() => now() + ms);
    return tables;
  });
};

// ---------- projects ----------

const me = () => ws.members.admin;
const as = (path: string, input: unknown, who = me()) =>
  call(ws, who.session, `intake.${path}`, input);
const ok = (reply: Reply): Reply['data'] => {
  expect(reply.status, JSON.stringify(reply.data)).toBe(200);
  return reply.data;
};

/** The rules leave open: an order of day and month, a reference, a number and the whole table `odd`. */
const TABLES: Tables = {
  people: {
    'First name': ['Ada', 'Bo', 'Cy'],
    'Last name': ['Ek', 'Lund', 'Berg'],
    Email: ['ada@example.com', 'bo@example.com', 'cy@example.com'],
    Joined: ['01/02/2024', '03/04/2024', '05/06/2024'],
    Company: ['Acme', 'Acme', 'Bolt'],
    Weight: ['1,234', '2,345', '3,456'],
  },
  odd: {
    Zork: ['North gate', 'South gate', 'East gate'],
    Blip: ['1,234', '2,345', '3,456'],
    Quux: ['a b', 'c d', 'e f'],
  },
};
const OPEN: OpenItem[] = [
  { kind: 'date_order', table: 'people', column: 'Joined' },
  { kind: 'reference_unresolved', table: 'people', column: 'Company' },
  { kind: 'column_unmatched', table: 'people', column: 'Weight' },
  { kind: 'type_unknown', table: 'odd' },
];

/** A project with the plan of the rules, made by their job. */
async function proposed(tables: Tables = TABLES, who = me()): Promise<string> {
  const { projectId } = ok(await as('projects.create', { name: 'Old system' }, who));
  await stageTables(ws, projectId, tables);
  await propose(projectId, 0, who);
  return projectId;
}
async function propose(projectId: string, expectedVersion: number, who = me()): Promise<void> {
  const { runId } = ok(await as('plan.propose', { projectId, expectedVersion }, who));
  await runIntakePropose(contextOf(PROPOSE_JOB, ws.db, { runId }));
  expect(ok(await as('runs.get', { projectId, runId }, who)).state).toBe('done');
  rules.mockClear();
  side.mockClear();
  reads.mockClear();
}
const get = async (projectId: string, who = me()) => ok(await as('plan.get', { projectId }, who));
const goOn = (projectId: string, expectedVersion = 1, who = me(), useAi = true) =>
  as('plan.propose', { projectId, expectedVersion, useAi, goOn: true }, who);
/** What the project holds, whatever a procedure says of it. */
const rowOf = async (projectId: string) =>
  (
    await sql<{ plan: IntakePlan; open: OpenItem[]; toAsk: Json[]; version: number }>(
      ws,
      `select plan, plan_open as open, plan_to_ask as "toAsk", plan_checks as checks,
              plan_version as version, touched_at::text as touched
         from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    )
  )[0];
const setTable = (projectId: string, table: string, state: string) =>
  sql(
    ws,
    `update tenant.intake_objects set state = $4
      where tenant_id = $1::uuid and project_id = $2::uuid and object_key = $3`,
    [projectId, table, state],
  );
const fieldsOf = (plan: IntakePlan, table: string): PlanField[] =>
  plan.objects.find(({ source }) => source === table)?.fields ?? [];
/** The field a column fills. */
const filledBy = (plan: IntakePlan, table: string, column: string): string | undefined => {
  const to = fieldsOf(plan, table).find(
    ({ from }) => 'column' in from && from.column === column,
  )?.to;
  return to && ('fieldKey' in to ? to.fieldKey : 'newField' in to ? 'new' : 'owner');
};
const errorsOf = ({ issues }: { issues: { level: string }[] }) =>
  issues.filter(({ level }) => level === 'error');
/** What a call adds to the answer of `plan.get`. */
const NOTHING = { source: 'rules', stillToAsk: [], taken: [], dropped: [] };
const whole = (code: string, ...tables: string[]) =>
  tables.map((table) => ({ table, column: null, code }));

// ---------- what may leave ----------

describe('what is handed to the model’s side', () => {
  it.each([
    ['names', 'none'],
    ['examples', 'examples'],
    ['rows', 'rows'],
  ] as const)('at `%s`: exactly this, with `samples` %s', async (sends, samples) => {
    await setSends(sends);
    const projectId = await proposed();
    const { plan, targets, stillToAsk } = await get(projectId);
    // The first call after the job: its list says that nothing was asked yet, and the model is asked.
    expect(stillToAsk).toHaveLength(2);
    ok(await goOn(projectId));
    expect(side).toHaveBeenCalledTimes(1);
    const [input] = side.mock.calls[0] ?? [];
    const { timeLimitMs, counters, ...rest } = input as NonNullable<typeof input>;
    expect(rest).toEqual({
      tenantId: ws.tenantId,
      userId: me().userId,
      // Every table whole, with its rows, whatever may leave: `samples` alone says what is sent.
      tables: Object.entries(TABLES).map(([name, cells]) => profiled(name, cells)),
      targets,
      hints: { zone: 'UTC', allowNewFields: true },
      dictionary: loadDictionary(['en', 'sv']),
      samples,
      goOn: { plan, stillToAsk },
    });
    expect(timeLimitMs).toBeGreaterThan(10_000);
    expect(timeLimitMs).toBeLessThan(20_000);
    // The request writes what the turn cost, with its other figures.
    expect(counters).toBeDefined();
  });

  /** Eight rows with a mark in every cell, so that some are no examples. */
  const marks = (text: (row: number) => string) => Array.from({ length: 8 }, (_, r) => text(r + 1));
  const MARKED: Tables = {
    people: {
      'First name': marks((r) => `mark-first-${r}`),
      'Last name': marks((r) => `mark-last-${r}`),
      Email: marks((r) => `mark-mail-${r}@example.com`),
      Joined: marks((r) => `0${r}/02/194${r}`),
      Company: marks((r) => `mark-firm-${r}`),
      Weight: marks((r) => `7${r},${r}13`),
      Stage: marks((r) => (r % 2 ? 'mark-odd' : 'mark-even')),
    },
    odd: {
      Zork: marks((r) => `mark-zork-${r}`),
      Blip: marks((r) => `8${r},${r}57`),
      Quux: marks((r) => (r % 2 ? 'mark-yes' : 'mark-no')),
    },
  };

  it.each(['names', 'examples', 'rows'] as const)(
    'at `%s`: what the model really receives, with a mark in every cell',
    async (sends) => {
      await setSends(sends);
      const projectId = await proposed(MARKED);
      ok(await goOn(projectId));
      expect(sent).toHaveLength(1);
      const [request] = sent as [AskModelInput];
      const { tools, messages, system, output: _, abortSignal: __, ...settings } = request;
      expect(messages).toHaveLength(1);
      // Everything that is sent, not only the block of the file.
      const all = `${textOf(request)}\n${JSON.stringify({ tools, messages, system, settings })}`;
      const asked = new Set(askedOf(request));
      expect([...asked]).toEqual(
        expect.arrayContaining(['people.Weight', 'people.Company', 'odd.Zork', 'odd.Blip']),
      );
      // Which cells are in it, and which may be.
      const cells = Object.entries(MARKED).flatMap(([name, columns]) => {
        const { table, profiles } = profiled(name, columns);
        return table.columns.flatMap((column, c) =>
          table.rows.map((row) => ({
            cell: row[c] as string,
            isAsked: asked.has(`${name}.${column}`),
            isExample: profiles[c]?.examples.includes(row[c] as string) ?? false,
          })),
        );
      });
      const found = cells.filter(({ cell }) => all.includes(cell));
      const may = cells.filter(({ isAsked, isExample }) =>
        sends === 'names' ? false : isAsked && (sends === 'rows' || isExample),
      );
      expect(found).toEqual(may);
      if (sends === 'names') expect(all).not.toContain('mark-');
      // The control: there are cells that only a row holds.
      expect(cells.some(({ isAsked, isExample }) => isAsked && !isExample)).toBe(true);

      for (const table of blockOf(request)) {
        const columns = MARKED[table.name] ?? {};
        const lists = table.ask.map(({ name }) => columns[name] ?? []);
        const rows = marks(String).map((_, r) => lists.map((list) => list[r]));
        expect(table.rows).toEqual(sends === 'rows' ? rows : undefined);
        for (const column of table.ask) {
          const examples = columns[column.name]?.filter((v, n, list) => list.indexOf(v) === n);
          expect(column.examples).toEqual(sends === 'names' ? undefined : examples?.slice(0, 5));
          if (sends === 'names') expect(column).not.toHaveProperty('format');
        }
      }
    },
  );

  it('at `examples` a number the model names is taken, held against rows that were not sent', async () => {
    await setSends('examples');
    const projectId = await proposed();
    turns = [
      answer(
        about('odd', [item('Blip', 'probability', { decimal: ',', transform: 'number' })], 'deal'),
      ),
    ];
    const answered = ok(await goOn(projectId));
    const blip = { table: 'odd', column: 'Blip' };
    expect(filledBy(answered.plan, 'odd', 'Blip')).toBe('probability');
    expect(answered.taken).toContainEqual({ ...blip, check: 'signs' });
    expect(answered.checks).toEqual([{ ...blip, code: 'signs' }]);
    expect(answered.dropped).toEqual([]);
    expect(blockOf(sent[0] as AskModelInput).some(({ rows }) => rows !== undefined)).toBe(false);
  });

  it.each(['names', 'examples', 'rows'] as const)(
    'at `%s` the time spent on reading is taken off the turn',
    async (sends) => {
      await setSends(sends);
      const projectId = await proposed();
      slowRead(8_000);
      ok(await goOn(projectId));
      vi.mocked(performance.now).mockRestore();
      const { timeLimitMs = 0 } = side.mock.calls[0]?.[0] ?? {};
      expect(timeLimitMs).toBeGreaterThan(5_000);
      expect(timeLimitMs).toBeLessThan(12_000);
      expect(sent[0]?.timeoutMs).toBeLessThan(12_000);
    },
  );

  it('at `off`, and with `useAi: false` whatever the setting: it is not called', async () => {
    const projectId = await proposed();
    const before = await rowOf(projectId);
    const got = await get(projectId);
    for (const sends of ['off', 'names', 'examples', 'rows'] as const) {
      await setSends(sends);
      const useAi = sends === 'off';
      // The answer is that of `plan.get`, but that a caller who repeats is told to stop.
      expect(ok(await goOn(projectId, 1, me(), useAi))).toEqual({ ...got, ...NOTHING });
    }
    expect(side).not.toHaveBeenCalled();
    expect(reads).not.toHaveBeenCalled();
    expect(await rowOf(projectId)).toEqual(before);
    expect(got.stillToAsk).not.toEqual([]);
  });

  it('without the feature `intake.ai` it is not called', async () => {
    const other = await crmWorkspace();
    await grantTenantFeature(other.tenantId, 'intake.core');
    const as = async (path: string, input: object) =>
      ok(await call(other, other.members.admin.session, `intake.${path}`, input));
    const { projectId } = await as('projects.create', { name: 'Old system' });
    await stageTables(other, projectId, TABLES);
    const { runId } = await as('plan.propose', { projectId, expectedVersion: 0 });
    await runIntakePropose(contextOf(PROPOSE_JOB, other.db, { runId }));
    const got = await as('plan.get', { projectId });
    const input = { projectId, expectedVersion: 1, useAi: true, goOn: true };
    expect(await as('plan.propose', input)).toEqual({ ...got, ...NOTHING });
    expect(side).not.toHaveBeenCalled();
    expect(reads).not.toHaveBeenCalled();
    expect(await as('plan.get', { projectId })).toEqual(got);
    // Nor for a project of another workspace, with the feature or without.
    expect(refusalOf(await goOn(projectId))).toBe('NOT_FOUND');
  });

  it('a call cannot ask for more: other members count for nothing, and `useAi` has to be said', async () => {
    await setSends('names');
    const projectId = await proposed();
    const input = { projectId, expectedVersion: 1, goOn: true };
    expect(refusalOf(await as('plan.propose', input))).not.toBe('answered');
    const more = { useAi: true, samples: 'rows', sends: 'rows', stillToAsk: [], plan: null };
    ok(await as('plan.propose', { ...input, ...more }));
    expect(side.mock.calls[0]?.[0]).toMatchObject({ samples: 'none' });
    expect(ok(await as('projects.get', { projectId })).runs).toHaveLength(1);
  });

  it('the level of each setting, and how much is read', () => {
    expect((['off', 'names', 'examples', 'rows'] as const).map(samplesOf)).toEqual([
      null,
      'none',
      'examples',
      'rows',
    ]);
    const small = { rows: 10, bytes: 1_000 };
    expect(turnRowsOf([small, { rows: 250_000, bytes: 1_000_000 }])).toEqual([10, TURN_ROWS_MAX]);
    // Of rows of 100 kB only as many as fit beside the small table.
    const [first, second = 0] = turnRowsOf([small, { rows: 4_000, bytes: 400_000_000 }]);
    expect(first).toBe(10);
    expect(second).toBeGreaterThan(70);
    expect(second).toBeLessThan(90);
  });

  it('the bytes that are read have a limit, also when the first rows are far larger than the others', async () => {
    const heavy = (n: number) => 'x'.repeat(n < 20 ? 10_000 : 1);
    const list = (text: (n: number) => string) => Array.from({ length: 200 }, (_, n) => text(n));
    const { projectId } = ok(await as('projects.create', { name: 'Old system' }));
    await stageTables(ws, projectId, {
      large: { Blip: list(heavy) },
      small: { Zork: list((n) => `a${n}`) },
    });
    const read = async (bytes: number) =>
      (await tablesToAsk(ws.db, projectId, (sizes) => sizes.map(({ rows }) => rows), bytes)).map(
        ({ table }) => table.rows.flat(),
      );
    const [large, small] = await read(52_000);
    // The small table is whole, and of the large one the first rows are here.
    expect(small).toEqual(list((n) => `a${n}`));
    expect(large).toEqual(list(heavy).slice(0, 5));
    expect((await read(1_000_000)).map((rows) => rows.length)).toEqual([200, 200]);
    expect(await read(0)).toEqual([[], []]);

    // The turn reads by that limit.
    const asked = await proposed();
    ok(await goOn(asked));
    expect(reads).toHaveBeenCalledWith(expect.anything(), asked, turnRowsOf, TURN_BYTES_MAX);
  });

  it('gives a row of a table that has grown since a cell for every column', async () => {
    const projectId = await proposed();
    await sql(
      ws,
      `update tenant.intake_rows set cells = '["short"]'
        where tenant_id = $1::uuid and project_id = $2::uuid and object_no = 2 and row_no = 1`,
      [projectId],
    );
    ok(await goOn(projectId));
    expect(side.mock.calls[0]?.[0].tables[1]?.table.rows).toEqual([
      ['short', null, null],
      ['South gate', '2,345', 'c d'],
      ['East gate', '3,456', 'e f'],
    ]);
  });
});

// ---------- the calls until the end ----------

describe('a caller who repeats', () => {
  const wide = (name: string): Record<string, string[]> =>
    Object.fromEntries(
      Array.from({ length: 12 }, (_, n) => [
        `${name}${n}`,
        [`${name} ${n} alpha`, `${name} ${n} beta`, `${name} ${n} gamma`],
      ]),
    );
  const THREE: Tables = { vork: wide('vork'), wub: wide('wub'), yig: wide('yig') };
  /** Calls as a client does; the answers. */
  async function toTheEnd(projectId: string): Promise<Reply['data'][]> {
    const answers = [];
    let planVersion = 1;
    do {
      expect(answers.length).toBeLessThan(10);
      const next = ok(await goOn(projectId, planVersion));
      answers.push(next);
      ({ planVersion } = next);
    } while (answers.at(-1).stillToAsk.length > 0);
    return answers;
  }

  it('a file for three calls: each open column is asked once, and then nothing changes', async () => {
    const projectId = await proposed(THREE);
    turns = [
      answer(about('vork', [item('vork3', 'job_title')], 'contact')),
      answer(),
      answer(about('yig', [], 'company')),
    ];
    const answers = await toTheEnd(projectId);
    expect(answers).toHaveLength(3);
    const all = Object.entries(THREE).flatMap(([name, columns]) =>
      Object.keys(columns).map((column) => `${name}.${column}`),
    );
    expect(sent.flatMap(askedOf)).toEqual(all);

    // `taken` and `dropped` are of one call; the plan of the first one is in that of the last.
    expect(answers[0].taken).toContainEqual({ table: 'vork', column: 'vork3' });
    expect(answers[1].taken).toEqual([]);
    expect(answers.map(({ source }) => source)).toEqual(['rules+ai', 'rules+ai', 'rules+ai']);
    // The second call changed nothing of the plan, so its version stays.
    expect(answers.map(({ planVersion }) => planVersion)).toEqual([2, 2, 3]);
    const { plan, tables } = answers[2];
    expect(filledBy(plan, 'vork', 'vork3')).toBe('job_title');
    expect(tables).toEqual([
      { table: 'vork', target: { typeKey: 'contact' } },
      { table: 'wub', target: null },
      { table: 'yig', target: { typeKey: 'company' } },
    ]);
    expect(errorsOf(answers[2])).toEqual([]);
    // The rules never run for the file: only for a table whose type the model gave, inside its side.
    expect(rules.mock.calls.map(([input]) => input.tables.map(({ table }) => table.name))).toEqual([
      ['vork'],
      ['yig'],
    ]);

    const before = await rowOf(projectId);
    expect(before?.toAsk).toEqual([]);
    const { source, taken, dropped, ...got } = ok(await goOn(projectId, 3));
    expect({ source, taken, dropped }).toEqual({ source: 'rules', taken: [], dropped: [] });
    expect(got).toEqual(await get(projectId));
    expect(await rowOf(projectId)).toEqual(before);
    expect(sent).toHaveLength(3);
  });

  it('ends when every turn fails, and the plan is still that of the rules', async () => {
    const projectId = await proposed(THREE);
    const before = await rowOf(projectId);
    intakeAiHooks.ask = async (input) => {
      sent.push(input);
      throw Object.assign(new Error('late'), { name: 'TimeoutError' });
    };
    const answers = await toTheEnd(projectId);
    expect(sent).toHaveLength(3);
    expect(answers.flatMap(({ dropped }) => dropped)).toEqual(
      whole('not_finished', 'vork', 'wub', 'yig'),
    );
    expect(await rowOf(projectId)).toEqual({ ...before, toAsk: [], touched: expect.any(String) });
    expect(rules).not.toHaveBeenCalled();
  });
});

// ---------- a turn that brings nothing ----------

describe('whatever the model does, the plan stays', () => {
  const reject = (error: Error) => () => Promise.reject(error);
  it.each<[string, MockStep | (() => Promise<MockStep>)]>([
    ['times out', reject(Object.assign(new Error('late'), { name: 'TimeoutError' }))],
    ['refuses', { refusal: true }],
    ['answers rubbish', { object: { tables: 'North gate' } }],
    ['answers in words', { text: 'North gate' }],
  ])('it %s: what was asked is not asked again', async (_, turn) => {
    const projectId = await proposed();
    const before = await get(projectId);
    turns = [turn];
    const answered = ok(await goOn(projectId));
    expect(answered).toEqual({
      ...before,
      ...NOTHING,
      dropped: whole('not_finished', 'people', 'odd'),
    });
    expect(await get(projectId)).toEqual({ ...before, stillToAsk: [] });
    ok(await goOn(projectId));
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(warned.mock.calls)).not.toContain('North gate');
    // A new proposal by the person asks again.
    await propose(projectId, 1);
    ok(await goOn(projectId, 2));
    expect(sent).toHaveLength(2);
  });

  it('its side throws: no table of the call is asked again, and the text is nowhere', async () => {
    const projectId = await proposed();
    const before = await get(projectId);
    side.mockRejectedValueOnce(new Error('North gate'));
    const answered = await goOn(projectId);
    expect(ok(answered)).toEqual({
      ...before,
      ...NOTHING,
      dropped: whole('not_finished', 'people', 'odd'),
    });
    expect(await get(projectId)).toEqual({ ...before, stillToAsk: [] });
    ok(await goOn(projectId));
    expect(side).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warned.mock.calls)).toContain('intake.plan.turn_failed');
    expect(JSON.stringify([warned.mock.calls, answered])).not.toContain('North gate');
  });

  it.each<[string, () => void]>([
    ['no model is there', () => (isReady = false)],
    ['no key is taken', () => turns.push(reject(new ModelUnavailableError('provider')))],
    ['no credit', () => (intakeAiHooks.quota = async () => ({ key: 'x', used: 1, limit: 1 }))],
  ])('nobody could be asked, as %s: a later call asks', async (_, without) => {
    const projectId = await proposed();
    const before = await rowOf(projectId);
    const got = await get(projectId);
    without();
    expect(ok(await goOn(projectId))).toEqual({
      ...got,
      ...NOTHING,
      dropped: whole('not_asked', 'people', 'odd'),
    });
    expect(await rowOf(projectId)).toEqual(before);

    isReady = true;
    intakeAiHooks.quota = defaults.quota;
    sent = [];
    turns = [answer(about('people', [item('Weight', 'job_title')]))];
    const later = ok(await goOn(projectId));
    expect(sent).toHaveLength(1);
    expect(filledBy(later.plan, 'people', 'Weight')).toBe('job_title');
    // That turn did ask, so now the empty list is stored.
    expect((await rowOf(projectId))?.toAsk).toEqual([]);
  });

  it('when reading took all of the time the model is not asked, and a later call asks', async () => {
    const projectId = await proposed();
    const before = await rowOf(projectId);
    slowRead(20_000);
    const answered = ok(await goOn(projectId));
    vi.mocked(performance.now).mockRestore();
    expect(answered).toMatchObject({
      stillToAsk: [],
      dropped: whole('not_asked', 'people', 'odd'),
    });
    expect(side).not.toHaveBeenCalled();
    expect(await rowOf(projectId)).toEqual(before);
    ok(await goOn(projectId));
    expect(sent).toHaveLength(1);
  });

  it('tells "nobody could be asked" from an answer that is about nothing it was asked', () => {
    const usage = { input: 10, output: 0, cacheRead: 0, cacheWrite: 0 };
    const none = { stillToAsk: [], taken: [], dropped: whole('not_asked', 'a'), usage };
    const is = (over: object) => wasNobodyAsked({ ...none, ...over } as unknown as ProposeResult);
    expect(is({})).toBe(true);
    expect(is({ usage: { ...usage, output: 5 } })).toBe(false);
    expect(is({ dropped: [] })).toBe(false);
    expect(is({ dropped: whole('not_finished', 'a') })).toBe(false);
    expect(is({ dropped: [{ table: 'a', column: 'b', code: 'not_asked' }] })).toBe(false);
    expect(is({ stillToAsk: [{ table: 'a', from: 0 }] })).toBe(false);
    expect(is({ taken: [{ table: 'a', column: 'b' }] })).toBe(false);
  });
});

// ---------- while it waits ----------

describe('while the model is asked', () => {
  const GOOD = answer(about('people', [item('Weight', 'job_title')]));

  it.each(['names', 'examples', 'rows'] as const)(
    'at `%s` no transaction is open',
    async (sends) => {
      await setSends(sends);
      const open = () =>
        withConn('client', 'tenant', async (c) => {
          const [row] = await c.query<{ n: number }>(
            `select count(*)::int as n from pg_stat_activity
            where usename = current_user and application_name = $1 and pid <> pg_backend_pid() and xact_start is not null`,
            [APP_NAME],
          );
          return row?.n;
        });
      const projectId = await proposed();
      let during: number | undefined;
      turns = [
        async () => {
          during = await open();
          return GOOD;
        },
      ];
      ok(await goOn(projectId));
      expect(reads).toHaveBeenCalledTimes(1);
      expect(during).toBe(0);
      // The control: one that is open is seen.
      expect(await ws.db.read(open)).toBe(1);
    },
  );

  it('somebody saves a plan: `version`, and the answer is dropped', async () => {
    const projectId = await proposed();
    const { plan } = await get(projectId);
    const theirs = structuredClone(plan) as IntakePlan;
    theirs.objects[0]?.fields.pop();
    for (const step of [GOOD, { refusal: true } as MockStep]) {
      const { planVersion } = await get(projectId);
      turns = [
        async () => {
          const input = { projectId, expectedVersion: planVersion, plan: theirs };
          ok(await as('plan.save', input));
          return step;
        },
      ];
      expect(refusalOf(await goOn(projectId, planVersion))).toBe('CONFLICT version');
      const now = await get(projectId);
      expect(now).toMatchObject({ plan: theirs, planVersion: planVersion + 1 });
      expect(now.stillToAsk).not.toEqual([]);
    }
  });

  it('a second call for the same tables, or a new collect: `version`, though no plan was saved', async () => {
    const twice = await proposed();
    turns = [
      async () => {
        turns = [{ refusal: true }];
        ok(await goOn(twice));
        return GOOD;
      },
    ];
    expect(refusalOf(await goOn(twice))).toBe('CONFLICT version');
    expect(await get(twice)).toMatchObject({ planVersion: 1, stillToAsk: [] });

    // Nor may the list of a turn that brought nothing take the place of a newer one.
    const failed = await proposed();
    turns = [
      async () => {
        turns = [{ refusal: true }];
        ok(await goOn(failed));
        return { refusal: true };
      },
    ];
    expect(refusalOf(await goOn(failed))).toBe('CONFLICT version');

    const read = await proposed();
    turns = [
      async () => {
        await addRun(ws, { projectId: read, kind: 'collect', state: 'done' });
        await sql(
          ws,
          `update tenant.intake_projects set plan_to_ask = '[]'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [read],
        );
        return GOOD;
      },
    ];
    expect(refusalOf(await goOn(read))).toBe('CONFLICT version');
    expect((await get(read)).planVersion).toBe(1);

    const busy = await proposed();
    turns = [
      async () => {
        await addRun(ws, { projectId: busy, kind: 'collect' });
        return GOOD;
      },
    ];
    expect(refusalOf(await goOn(busy))).toBe('CONFLICT run_active');
  });

  it('a file goes: the plan would have an error, so it is not saved', async () => {
    const projectId = await proposed();
    const before = await rowOf(projectId);
    turns = [
      async () => {
        await setTable(projectId, 'odd', 'stale');
        return answer(about('odd', [item('Zork', 'name')], 'deal'));
      },
    ];
    const answered = ok(await goOn(projectId));
    expect(answered).toMatchObject({ planVersion: 1, stillToAsk: [], source: 'rules', taken: [] });
    expect(answered.dropped).toContainEqual(whole('not_finished', 'odd')[0]);
    expect(await rowOf(projectId)).toMatchObject({ plan: before?.plan, version: 1, toAsk: [] });
  });
});

// ---------- refusals ----------

describe('refuses, in this order, and asks nobody', () => {
  it('the preview, the project, its state, the version, its tables, the missing plan', async () => {
    const ask = async (projectId: string, expectedVersion = 1, who = me(), headers = {}) => {
      const input = { projectId, expectedVersion, useAi: true, goOn: true };
      return refusalOf(await call(ws, who.session, 'intake.plan.propose', input, headers));
    };
    const projectId = await proposed();
    expect(await ask(newId(), 1, me(), { 'x-config-preview': '1' })).toBe('FORBIDDEN');
    expect(await ask(newId())).toBe('NOT_FOUND');
    expect(await ask(projectId, 1, ws.members.viewer)).toBe('NOT_FOUND');
    expect(await ask(projectId, 0)).toBe('CONFLICT version');

    const { projectId: empty } = ok(await as('projects.create', { name: 'Old system' }));
    expect(await ask(empty, 0)).toBe('CONFLICT nothing_staged');
    await stageTables(ws, empty, TABLES);
    expect(await ask(empty, 0)).toBe('CONFLICT no_plan');
    // A plan made by hand: nobody was asked anything, and `[]` is only what the column starts with.
    const { plan } = await get(projectId);
    ok(await as('plan.save', { projectId: empty, expectedVersion: 0, plan }));
    expect(await ask(empty, 1)).toBe('CONFLICT no_plan');
    // A proposal that did not end `done` is none.
    await addRun(ws, { projectId: empty, kind: 'propose', state: 'failed' });
    expect(await ask(empty, 1)).toBe('CONFLICT no_plan');

    // Read again since: the plan is of the tables as they were.
    await addRun(ws, { projectId, kind: 'collect', state: 'done' });
    expect(await ask(projectId)).toBe('CONFLICT no_plan');
    await propose(projectId, 1);
    expect(await ask(projectId, 2)).toBe('answered');
    side.mockClear();
    await addRun(ws, { projectId, kind: 'propose' });
    expect(await ask(projectId, 0)).toBe('CONFLICT run_active');
    ok(await as('projects.update', { projectId: empty, state: 'closed' }));
    expect(await ask(empty, 1)).toBe('CONFLICT project_closed');
    expect(side).not.toHaveBeenCalled();
  });

  it('does not ask for a plan that has an error already, and asks when it is put right', async () => {
    const projectId = await proposed();
    const before = await rowOf(projectId);
    await setTable(projectId, 'people', 'stale');
    const answered = ok(await goOn(projectId));
    expect(answered).toMatchObject({ stillToAsk: [], dropped: whole('not_asked', 'odd') });
    expect(errorsOf(answered)).not.toEqual([]);
    expect(side).not.toHaveBeenCalled();
    expect(await rowOf(projectId)).toEqual(before);
    await setTable(projectId, 'people', 'ready');
    ok(await goOn(projectId));
    expect(sent).toHaveLength(1);
  });
});

// ---------- what is saved ----------

describe('the plan it saves', () => {
  it('has no error, also for a role with hidden and read-only fields', async () => {
    const who = ws.mover;
    const seed = { userId: null, staffId: null, requestId: 'propose-test' };
    await setUserRoles(ws.db, seed, who.userId, [PARTLY]);
    const deals = {
      Name: ['Roof', 'Wall', 'Door'],
      Stage: ['New', 'Won', 'New'],
      'Expected close': ['2026-01-31', '2026-02-28', '2026-03-31'],
      Amount: ['1,234', '2,345', '3,456'],
      Probability: ['1,234', '2,345', '3,456'],
    };
    const projectId = await proposed({ deals, odd: TABLES.odd ?? {} }, who);
    const number = { decimal: ',', transform: 'number' } as const;
    turns = [
      answer(
        about('deals', [
          item('Amount', 'amount', { ...number, transform: 'money', currency: 'SEK' }),
          item('Probability', 'probability', number),
        ]),
        about('odd', [item('Zork', 'name'), item('Blip', 'probability', number)], 'deal'),
      ),
    ];
    const answered = ok(await goOn(projectId, 1, who));
    expect(answered.planVersion).toBe(2);
    expect(errorsOf(answered)).toEqual([]);
    const { plan, targets } = answered;
    const objects = Object.entries({ deals, odd: TABLES.odd ?? {} }).map(([key, cells]) => ({
      key,
      columns: Object.keys(cells),
    }));
    expect(errorsOf(checkPlan({ plan, objects, targets }))).toEqual([]);
    const filled = ['Name', 'Amount', 'Probability'].map((c) => filledBy(plan, 'deals', c));
    expect(filled).toEqual(['name', undefined, undefined]);
    expect([filledBy(plan, 'odd', 'Zork'), filledBy(plan, 'odd', 'Blip')]).not.toContain(
      'probability',
    );
    expect(answered.dropped).toContainEqual({
      table: 'deals',
      column: 'Amount',
      code: 'unknown_field',
    });
    expect(JSON.stringify(targets)).not.toContain('"amount"');
    expect(textOf(sent[0] as AskModelInput)).not.toContain('"amount"');
  });

  it('writes what changed in numbers only, and clears a preview only with the plan', async () => {
    const projectId = await proposed();
    const preview = await addRun(ws, { projectId, kind: 'preview', state: 'done' });
    const previewOf = async () =>
      (
        await sql(
          ws,
          `update tenant.intake_projects set preview_run_id = coalesce(preview_run_id, $3::uuid)
            where tenant_id = $1::uuid and id = $2::uuid returning plan_version as version`,
          [projectId, preview],
        )
      ).length;
    await previewOf();
    const held = async () =>
      (
        await sql<{ preview: string | null }>(
          ws,
          `select preview_run_id::text as preview from tenant.intake_projects
            where tenant_id = $1::uuid and id = $2::uuid`,
          [projectId],
        )
      )[0]?.preview;
    turns = [{ refusal: true }];
    ok(await goOn(projectId));
    expect(await held()).toBe(preview);

    await propose(projectId, 1);
    await previewOf();
    turns = [answer(about('people', [item('Weight', 'job_title')]))];
    ok(await goOn(projectId, 2));
    expect(await held()).toBeNull();
    const log = await logOf(ws, projectId);
    const entries = log.filter(({ name }) => /^intake\.plan\./.test(name));
    expect(entries.map(({ name, detail }) => [name, detail.planVersion])).toEqual([
      ['intake.plan.save', 1],
      ['intake.plan.asked', 1],
      ['intake.plan.save', 2],
      ['intake.plan.save', 3],
    ]);
    expect(JSON.stringify(log)).not.toMatch(/people|Weight|job_title/);
  });
});

// ---------- what a person should look at ----------

describe('the columns to look at', () => {
  const SIGNS = { table: 'odd', column: 'Blip', code: 'signs' };
  const UNREAD = { table: 'people', column: 'Company', code: 'unread' };
  /** A turn that gives a number whose sign nothing proves, and an address no cell is one of. */
  async function marked() {
    const projectId = await proposed();
    ok(await as('projects.update', { projectId, options: { defaultCountry: 'SE' } }));
    turns = [
      answer(
        about('people', [item('Company', 'phone', { transform: 'phone' })]),
        about('odd', [item('Blip', 'probability', { decimal: ',', transform: 'number' })], 'deal'),
      ),
    ];
    return { projectId, answered: ok(await goOn(projectId)) };
  }

  it('are stored without a cell, shown, and gone when a person says so or changes the field', async () => {
    const { projectId, answered } = await marked();
    expect(answered.checks).toEqual(expect.arrayContaining([SIGNS, UNREAD]));
    expect(answered.checks).toHaveLength(2);
    expect(answered.taken).toContainEqual({ table: 'odd', column: 'Blip', check: 'signs' });
    const { plan, checks, open } = await get(projectId);
    expect(checks).toEqual(answered.checks);

    // They stop no save, and a save that says nothing of them leaves them.
    const save = async (expectedVersion: number, more: object, planned = plan) =>
      ok(await as('plan.save', { projectId, expectedVersion, plan: planned, ...more }));
    const again = await save(2, { checked: [{ table: 'odd', column: 'Zork' }] });
    expect(again).toMatchObject({ checks, open });
    const seen = [{ table: 'odd', column: 'Blip' }];
    expect((await save(3, { checked: seen })).checks).toEqual([UNREAD]);
    const next = structuredClone(plan) as IntakePlan;
    const company = fieldsOf(next, 'people').find(
      ({ from }) => 'column' in from && from.column === 'Company',
    );
    Object.assign(company ?? {}, { transform: { kind: 'phone', defaultCountry: 'NO' } });
    expect((await save(4, {}, next)).checks).toEqual([]);
    // Back as it was: nobody asks again.
    expect((await save(5, {})).checks).toEqual([]);
  });

  it('go with their table, and with a new proposal', async () => {
    const { projectId, answered } = await marked();
    const plan = structuredClone(answered.plan) as IntakePlan;
    plan.objects = plan.objects.filter(({ source }) => source !== 'odd');
    const saved = ok(await as('plan.save', { projectId, expectedVersion: 2, plan }));
    expect(saved.checks).toEqual([UNREAD]);
    await propose(projectId, 3);
    expect((await get(projectId)).checks).toEqual([]);
  });

  it('an agreed order of day and month is settled by `checked`, and a turn does not ask it again', async () => {
    const projectId = await proposed();
    const { plan, open } = await get(projectId);
    expect(open).toEqual(OPEN);
    const save = async (expectedVersion: number, checked: object[]) =>
      ok(await as('plan.save', { projectId, expectedVersion, plan, checked })).open;
    // Only the order can be agreed to: a column without a place needs one.
    const others = ['Company', 'Weight'].map((column) => ({ table: 'people', column }));
    expect(await save(1, [...others, { table: 'odd', column: 'Joined' }])).toEqual(OPEN);
    const settled = OPEN.filter(({ kind }) => kind !== 'date_order');
    expect(await save(2, [{ table: 'people', column: 'Joined' }])).toEqual(settled);

    turns = [answer(about('people', [item('Weight', 'job_title')]))];
    const answered = ok(await goOn(projectId, 3));
    expect(answered.open).toEqual(
      settled.filter((one) => !('column' in one) || one.column !== 'Weight'),
    );
  });

  it('what is open after a turn: what was, what it changed, and nothing somebody settled', () => {
    const open = (table: string, column: string): OpenItem => ({
      kind: 'column_unmatched',
      table,
      column,
    });
    const before: OpenItem[] = [open('a', 'x'), { kind: 'type_unknown', table: 'b' }];
    const order: OpenItem = { kind: 'date_order', table: 'c', column: 'y' };
    const after = [open('a', 'x'), open('a', 'left out'), open('b', 'new'), order, open('d', 'z')];
    const taken = [
      { table: 'c', column: 'y' },
      { table: 'd', column: null },
    ];
    expect(openAfterTurn(before, { open: after, taken })).toEqual([
      open('a', 'x'),
      open('b', 'new'),
      order,
      open('d', 'z'),
    ]);
  });

  it('a mark stays with the same use of its column, however the members are ordered', () => {
    const plan = (field: object, target: object = { typeKey: 'deal' }): IntakePlan =>
      ({ version: 1, objects: [{ source: 'a', target, fields: [field] }] }) as never;
    const at: PlanCheck = { table: 'a', column: 'x', code: 'signs' };
    const field = { to: { fieldKey: 'n' }, from: { column: 'x' }, transform: { kind: 'text' } };
    const turned = { transform: { kind: 'text' }, from: { column: 'x' }, to: { fieldKey: 'n' } };
    const left = (now: IntakePlan | null) => stillToCheck([at], now, plan(field));
    expect(left(plan(turned))).toEqual([at]);
    expect(left(plan({ ...field, to: { fieldKey: 'm' } }))).toEqual([]);
    expect(left(plan(field, { typeKey: 'company' }))).toEqual([]);
    expect(left(plan({ ...field, from: { column: 'z' } }))).toEqual([]);
    expect(left(null)).toEqual([]);
    // A new one takes the place of the one before it; one of a column the plan does not use is none.
    const added: PlanCheck[] = [
      { ...at, code: 'unread' },
      { ...at, column: 'z' },
    ];
    expect(stillToCheck([at], plan(field), plan(field), { added })).toEqual([added[0]]);
  });
});
