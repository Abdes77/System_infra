// A tenant's words in the staff tasks (T12HS08a), and the reason of a correction of its money (T12HS08c). The input and the result of a task are rows of the
// platform, and what `experiments.*`, `recordStorage.tenant` and `totalsRollups.*` ask and answer holds
// a tenant's words: the name, subject, key and versions of a test, the key of a record type. One word is
// planted in all of them. Until the tasks are cleared it stands in their rows and nowhere else of the
// platform; never in an error, an audit row, a line or a report; and after the clearing in no table.

import { getTenantDb } from '@erp/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  standIns,
  standInUses,
  useStandInKinds,
} from '../../../server/test/experiments/stand-in-kinds.ts';
import { procedures } from '../../src/procedures/index.ts';
import { staffTaskKinds } from '../../src/staff-tasks/index.ts';
import { setStaffTenantAccessForTests } from '../../src/tenant-access.ts';
import { fund } from '../advertising/support.ts';
import { goal, testInput } from '../experiments/stories/input.ts';
import { KIND_INPUTS, publishedType, useStandInApplies } from './kind-inputs.ts';
import { type Answer, lines, makeTasks, type Tasks, WORLD_MS } from './tasks.ts';

const WORD = `w${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
/** Several staff requests one after the other, each with its task. */
const CASE_MS = 30_000;
const TASKS = 'platform.staff_tenant_tasks';

let t: Tasks;
let tenantId = '';
let typeId = '';
let undoKinds = () => {};
let said: () => string;
let ask: (procedure: string, input: object, headers?: Record<string, string>) => Promise<Answer>;
/** What the app told `reportError`. */
const reported: unknown[] = [];

beforeAll(async () => {
  const undo = [useStandInApplies(), useStandInKinds()];
  undoKinds = () => {
    for (const one of undo) one();
  };
  t = await makeTasks('B');
  const owner = await t.staff();
  tenantId = await t.tenant();
  t.world.prepare();
  // The tenant's own words before staff ask: the key of a type with counted records, and its rollup.
  typeId = (await publishedType(tenantId, `x_${WORD}`)).id;
  await KIND_INPUTS['totalsRollups.tenant']?.input(tenantId);
  await KIND_INPUTS['experiments.list']?.input(tenantId);
  await t.world.owner(
    'b',
    `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
     values ($1::uuid, $2::uuid, 3, now())`,
    [tenantId, typeId],
    tenantId,
  );
  const call = t.app({ router: procedures, reportError: (error) => void reported.push(error) });
  ask = (procedure, input, headers) => call(owner, procedure, input as never, headers);
}, WORLD_MS);

beforeEach(async () => {
  said = lines();
  await t.clear();
  reported.length = 0;
  t.be(true);
});

afterAll(async () => {
  undoKinds();
  setStaffTenantAccessForTests(null);
  await t?.drop();
}, WORLD_MS);

/** Every table of the platform database that holds the word. */
async function tablesWithTheWord(): Promise<string[]> {
  const tables = await t.sql(
    `select format('%I.%I', n.nspname, c.relname) as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and not c.relispartition
        and n.nspname not like 'pg\\_%' and n.nspname <> 'information_schema'
        and has_table_privilege(c.oid, 'select')
      order by 1`,
  );
  const names = tables.map((row) => String(row.name));
  expect(names).toEqual(expect.arrayContaining([TASKS, 'platform.staff_audit', 'staff."user"']));
  // One statement for all: there are some hundred tables, nearly all empty.
  const found = await t.sql(
    names
      .map(
        (name) => `select '${name}' as name where exists
             (select 1 from ${name} x where x::text ilike $1)`,
      )
      .join(' union all '),
    [`%${WORD}%`],
  );
  return found.map((row) => String(row.name));
}
/** The tasks whose column holds the word, by kind. */
const tasksWith = async (column: 'input' | 'result' | 'error') =>
  (
    await t.sql(`select distinct kind from ${TASKS} where ${column}::text ilike $1 order by kind`, [
      `%${WORD}%`,
    ])
  ).map((row) => row.kind);

/** Lets the minutes after the end of every task pass, and one pass of the runner come. */
async function minutesLater(): Promise<void> {
  for (const id of await t.taskIds()) await t.age(id, 11);
  await t.pass();
}

function newTest(over: object = {}) {
  const input = testInput(standIns().tenant.key, {
    name: `The name ${WORD}`,
    subject: `${WORD} ${crypto.randomUUID()}`,
    key: `${WORD} ${crypto.randomUUID()}`,
    versions: [
      { ref: `${WORD} first`, content: { headline: WORD } },
      { ref: 'second', content: { [WORD]: ['deep', { in: WORD }] } },
    ],
    goals: [goal(`goal_${WORD}`)],
  });
  // A test starts only from what is in use.
  const [inUse] = input.versions;
  if (inUse) standInUses(input.subject, inUse);
  return { tenantId, ...input, ...over };
}

describe('a tenant’s words in the staff tasks', () => {
  it(
    'stand in the rows of the tasks alone, and after the clearing in no table of the platform',
    async () => {
      const made = await ask('experiments.create', newTest());
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      const ref = { tenantId, testId: made.data.testId };
      const calls: [procedure: string, input: object, tells: boolean][] = [
        ['experiments.list', { tenantId }, true],
        ['experiments.get', ref, true],
        ['experiments.forecast', ref, false],
        ['experiments.start', { ...ref, rev: 1 }, false],
        ['experiments.setShares', { ...ref, shares: { a: 8000, b: 2000 }, rev: 2 }, false],
        ['experiments.events', ref, false],
        // By its goal.
        ['experiments.report', ref, true],
        // The reason is the staff member's own word, which stands in the staff audit.
        ['experiments.stop', { ...ref, reason: 'seen enough', rev: 3 }, false],
        ['recordStorage.tenant', { tenantId }, true],
        ['totalsRollups.tenant', { tenantId }, true],
      ];
      for (const [procedure, input, tells] of calls) {
        const { status, data } = await ask(procedure, input);
        expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
        expect(JSON.stringify(data).includes(WORD), procedure).toBe(tells);
      }
      // A version of another test is put into use, listed by the subject it is about, and taken back.
      const second = { tenantId, testId: (await ask('experiments.create', newTest())).data.testId };
      expect((await ask('experiments.start', { ...second, rev: 1 })).status).toBe(200);
      const use = { ...second, use: 'b', rev: 2, reason: 'it is better' };
      expect(await ask('experiments.decide', use)).toMatchObject({
        ...{ status: 200, data: { state: 'watching', rev: 3 } },
      });
      const list = await ask('experiments.applies.list', { tenantId, testId: second.testId });
      const [apply, ...none] = list.data.rows as { id: string; subject: string }[];
      expect([list.status, none, apply?.subject.includes(WORD)]).toEqual([200, [], true]);
      const back = { tenantId, applyId: apply?.id, reason: 'it is not' };
      expect(await ask('experiments.undo', back)).toMatchObject({
        ...{ status: 200, data: { result: 'done' } },
      });
      // Every kind that reads a tenant's test, its configuration or its totals was asked.
      const asked = new Set([
        ...['create', 'decide', 'applies.list', 'undo'].map((name) => `experiments.${name}`),
        ...calls.map(([procedure]) => procedure),
      ]);
      const rest = staffTaskKinds().filter(
        ({ name }) => /^(experiments|recordStorage|totalsRollups)\./.test(name) && !asked.has(name),
      );
      expect(rest.map(({ name }) => name).sort()).toEqual([
        'totalsRollups.create',
        'totalsRollups.rebuild',
        'totalsRollups.setEnabled',
      ]);

      // The input goes with the end of the task, the result stays for the answer of a repeated call.
      expect(await tasksWith('input')).toEqual([]);
      expect(await tasksWith('result')).toEqual([
        'experiments.applies.list',
        'experiments.get',
        'experiments.list',
        'experiments.report',
        'recordStorage.tenant',
        'totalsRollups.tenant',
      ]);
      expect(await tasksWith('error')).toEqual([]);
      expect(await tablesWithTheWord()).toEqual([TASKS]);

      const tasks = await t.taskIds();
      await minutesLater();
      expect(await t.taskIds()).toEqual(tasks);
      expect(await tablesWithTheWord()).toEqual([]);
      expect(said()).not.toContain(WORD);
      expect(reported).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'an input that waits holds them, and is cleared with a task that nobody ran',
    async () => {
      // No pass gets to the tenant: the log row waits until the task is looked at.
      let looked: unknown[] = [];
      setStaffTenantAccessForTests({
        write: async () => {
          looked = await tasksWith('input');
          throw new Error(`the row of ${WORD} cannot be written`);
        },
      });
      try {
        const res = await ask('experiments.create', newTest());
        expect(res.status).toBe(500);
        expect(JSON.stringify(res.data)).not.toContain(WORD);
      } finally {
        setStaffTenantAccessForTests(null);
      }
      expect(looked).toEqual(['experiments.create']);
      // Nor is it in the error, though that said it, in a line or in a report.
      expect(await tablesWithTheWord()).toEqual([]);
      expect(said()).toContain('staff task: experiments.create failed');
      expect(said()).not.toContain(WORD);
    },
    CASE_MS,
  );
});

describe('the reason of a correction of advertising money', () => {
  it(
    'stands in no table of the platform once its task ended, and in the answered ledger until the clearing',
    async () => {
      t.world.prepare();
      await fund(getTenantDb(tenantId), { currency: 'EUR' });
      t.be(true);
      const correct = (mediaMinor: number) =>
        ask('advertisingFunds.funds.adjust', {
          tenantId,
          mediaMinor,
          reason: `We were wrong, ${WORD}`,
        });
      // While the task is open its input holds it.
      let looked: unknown[] = [];
      setStaffTenantAccessForTests({
        write: async () => {
          looked = [await tablesWithTheWord(), await tasksWith('input')];
        },
      });
      try {
        expect(await correct(700)).toMatchObject({ status: 200, data: { leftMinor: 700 } });
      } finally {
        setStaffTenantAccessForTests(null);
      }
      expect(looked).toEqual([[TASKS], ['advertisingFunds.funds.adjust']]);
      expect(await tablesWithTheWord()).toEqual([]);
      // One that is refused leaves it nowhere either.
      expect(await correct(-701)).toMatchObject({ status: 409 });
      expect(await tablesWithTheWord()).toEqual([]);

      const list = await ask('advertisingFunds.funds.list', { tenantId });
      expect(JSON.stringify(list.data)).toContain(WORD);
      expect(await tablesWithTheWord()).toEqual([TASKS]);
      expect(await tasksWith('result')).toEqual(['advertisingFunds.funds.list']);
      await minutesLater();
      expect(await t.taskIds()).toHaveLength(3);
      expect(await tablesWithTheWord()).toEqual([]);
      expect(said()).not.toContain(WORD);
      expect(reported).toEqual([]);
    },
    CASE_MS,
  );
});

describe('a refusal', () => {
  const issuesOf = ({ data }: Answer) =>
    (data.data?.issues as { path: string; code: string }[] | undefined) ?? [];

  it(
    'of a new test comes before a task is made, in the words of the engine',
    async () => {
      const long = `${WORD} `.repeat(30);
      for (const [over, issue] of [
        [{ name: long }, { path: 'name', code: 'length' }],
        [{ kind: 'nobody' }, { path: 'kind', code: 'unknown_kind' }],
        [{ kind: standIns().platform.key }, { path: 'kind', code: 'wrong_home' }],
        [{ shares: { a: 9000, b: 1000, [WORD]: 5 } }, { path: `shares.${WORD}`, code: 'unknown' }],
      ] as const) {
        const res = await ask('experiments.create', newTest(over));
        expect(res.status, JSON.stringify(over)).toBe(422);
        expect(issuesOf(res)).toHaveLength(1);
        expect(issuesOf(res)[0]?.path).toBe(issue.path);
        if (issue.path !== 'name') expect(issuesOf(res)[0]).toEqual(issue);
      }
      expect(await t.taskIds()).toEqual([]);
      expect(await tablesWithTheWord()).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'of shares names what the caller wrote in the answer, and its place in the row of the task',
    async () => {
      const made = await ask('experiments.create', newTest());
      const ref = { tenantId, testId: made.data.testId };
      expect((await ask('experiments.start', { ...ref, rev: 1 })).status).toBe(200);
      await minutesLater();
      const long = `${WORD}${'x'.repeat(60)}`;
      const shares = { a: 9000, [WORD]: 1, b: 1000, [long]: 2, '7': 3, '#1': 4 };
      const res = await ask('experiments.setShares', { ...ref, shares });
      expect(res.status).toBe(422);
      // A name that is a number comes first, as in every object; a long one is cut as the engine cuts it.
      expect(issuesOf(res)).toEqual(
        ['7', WORD, long.slice(0, 40), '#1'].map((name) => ({
          path: `shares.${name}`,
          code: 'unknown',
        })),
      );
      expect(await tablesWithTheWord()).toEqual([]);
      // What the engine asks first it still answers first.
      const nowhere = { tenantId, testId: crypto.randomUUID(), shares };
      expect(await ask('experiments.setShares', nowhere)).toMatchObject({ status: 404 });
      const seen = { ...ref, shares, rev: 1 };
      expect(await ask('experiments.setShares', seen)).toMatchObject({
        status: 409,
        data: { data: { reason: 'changed_since' } },
      });
    },
    CASE_MS,
  );

  it('of a stored total names a member by its place', async () => {
    const input = { tenantId, typeId, dateField: null, dims: [WORD], measures: [] };
    const res = await ask('totalsRollups.create', input);
    expect(res.status).toBe(422);
    expect(issuesOf(res)).toEqual([{ path: 'dims.0', code: 'invalid' }]);
    expect(await tasksWith('error')).toEqual([]);
    expect(await tablesWithTheWord()).toEqual([]);
  });
});
