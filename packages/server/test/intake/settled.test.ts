// What a person settled of a plan, the model leaves alone (TIMPS1S08b; docs/design/part-40-core.md 5.2;
// autobuild/SPEC.md Q40.108): what a save settles, that a turn puts it back and says so, that the
// writer refuses a turn that does not, and when the list is emptied.
//
// The turns go through the procedures and the real `proposeWithModel`, the model is the stand-in. What
// its side never makes of a plan (another own id, another type) is held against `keepSettled` by itself.
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import type { IntakePlan, OpenItem, PlanField, PlanObject, TargetType } from '@erp/intake';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AskModelInput,
  askModel,
  type MockStep,
  setMockFixtures,
} from '../../src/adapters/model.ts';
import { intakeAiHooks } from '../../src/intake/ai-map.ts';
import type { Taken } from '../../src/intake/ai-map-answer.ts';
import { columnsOf } from '../../src/intake/ai-map-util.ts';
import { checkPlan, keepSettled } from '../../src/intake/plan.ts';
import {
  amongOf,
  changedParts,
  type PlanPart,
  type PlanSettled,
  PROPOSE_JOB,
  savePlan,
} from '../../src/intake/store.ts';
import { runIntakePropose } from '../../src/jobs/intake-propose.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { setTenantValue } from '../../src/settings-module/store.ts';
import { contextOf } from '../files/jobs-support.ts';
import type { Workspace } from '../procedures/support.ts';
import { actorOf } from '../settings-module/fixtures.ts';
import {
  about,
  answer,
  call,
  intakeWorkspace,
  item,
  logOf,
  type Reply,
  sql,
  stageTables,
  type Tables,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

let ws: Workspace;
let targets: TargetType[];

beforeAll(async () => {
  ws = await intakeWorkspace();
  await grantTenantFeature(ws.tenantId, 'intake.ai');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
  const sends = { module: 'intake', key: 'ai.sends', value: 'rows', expectedVersion: null };
  await setTenantValue(ws.db, actorOf(), sends);
  const { projectId } = ok(await as('projects.create', { name: 'Old system' }));
  ({ targets } = await get(projectId));
}, 120_000);

/** What the model says next; an answer without items when there is none. */
let turns: MockStep[] = [];
let asks = 0;
/** The messages of each call to the model, as text. */
let sent: string[] = [];
const defaults = { ...intakeAiHooks };
beforeEach(() => {
  turns = [];
  asks = 0;
  sent = [];
  Object.assign(intakeAiHooks, {
    ready: () => true,
    ask: (input: AskModelInput) => {
      asks++;
      sent.push(JSON.stringify(input.messages));
      setMockFixtures([{ match: '', steps: [turns.shift() ?? answer()] }]);
      return askModel(input);
    },
  });
});
afterEach(() => {
  Object.assign(intakeAiHooks, defaults);
  setMockFixtures([]);
});

// ---------- projects ----------

const me = () => ws.members.admin;
const as = (path: string, input: unknown) => call(ws, me().session, `intake.${path}`, input);
const ok = (reply: Reply): Reply['data'] => {
  expect(reply.status, JSON.stringify(reply.data)).toBe(200);
  return reply.data;
};
const get = async (projectId: string) => ok(await as('plan.get', { projectId }));

/** The rules guess the order of `Joined`, map all but `Weight`, `Blip` and the table `odd`. */
const TABLES: Tables = {
  people: {
    Id: ['p1', 'p2', 'p3'],
    'First name': ['Ada', 'Bo', 'Cy'],
    'Last name': ['Ek', 'Lund', 'Berg'],
    Email: ['ada@example.com', 'bo@example.com', 'cy@example.com'],
    Joined: ['01/02/2024', '03/04/2024', '05/06/2024'],
    Company: ['Acme', 'Acme', 'Bolt'],
    Weight: ['1,234', '2,345', '3,456'],
    'Shoe size': ['41 wide', '38 slim', '44 wide'],
  },
  sales: {
    Name: ['Roof', 'Wall', 'Door'],
    Stage: ['New', 'Won', 'New'],
    Amount: ['1.50', '2.75', '3.25'],
    Currency: ['SEK', 'EUR', 'SEK'],
    Blip: ['1,234', '2,345', '3,456'],
  },
  firms: {
    Name: ['Acme', 'Bolt', 'Cog'],
    Website: ['https://acme.example', 'https://bolt.example', 'https://cog.example'],
  },
  odd: { Zork: ['a b', 'c d', 'e f'], Quux: ['g h', 'i j', 'k l'] },
};

const runPropose = async (projectId: string, expectedVersion: number): Promise<string> => {
  const { runId } = ok(await as('plan.propose', { projectId, expectedVersion }));
  await runIntakePropose(contextOf(PROPOSE_JOB, ws.db, { runId }));
  return ok(await as('runs.get', { projectId, runId })).state;
};
async function proposed(tables: Tables = TABLES): Promise<{ projectId: string; plan: IntakePlan }> {
  const { projectId } = ok(await as('projects.create', { name: 'Old system' }));
  await stageTables(ws, projectId, tables);
  expect(await runPropose(projectId, 0)).toBe('done');
  return { projectId, plan: (await get(projectId)).plan };
}
const save = async (projectId: string, expectedVersion: number, plan: IntakePlan, more = {}) =>
  ok(await as('plan.save', { projectId, expectedVersion, plan, ...more }));
const goOn = async (projectId: string, expectedVersion: number) =>
  ok(await as('plan.propose', { projectId, expectedVersion, useAi: true, goOn: true }));

/** What the project holds as settled, by whom and when. */
const settledOf = async (projectId: string): Promise<PlanSettled[]> =>
  (
    await sql<{ settled: PlanSettled[] }>(
      ws,
      `select plan_settled as settled from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    )
  )[0]?.settled ?? [];
/** The names of it, as `table` and `table.column`. */
const named = (parts: readonly PlanPart[]): string[] =>
  parts.map(({ table, column }) => (column === null ? table : `${table}.${column}`)).sort();

const tableOf = (plan: IntakePlan, table: string): PlanObject => {
  const object = plan.objects.find(({ source }) => source === table);
  if (!object) throw new Error(`no table ${table}`);
  return object;
};
const fieldOf = (plan: IntakePlan, table: string, column: string): PlanField => {
  const found = tableOf(plan, table).fields.find(
    ({ from }) => 'column' in from && from.column === column,
  );
  if (!found) throw new Error(`no field of ${column}`);
  return found;
};
/** A copy of the plan that `change` was done to. */
const changed = (plan: IntakePlan, change: (plan: IntakePlan) => void): IntakePlan => {
  const copy = structuredClone(plan);
  change(copy);
  return copy;
};
const drop = (plan: IntakePlan, table: string, column: string): void => {
  const object = tableOf(plan, table);
  const field = fieldOf(plan, table, column);
  object.fields = object.fields.filter((one) => one !== field);
};
const text = (column: string, to: PlanField['to'] | string): PlanField => ({
  to: typeof to === 'string' ? { fieldKey: to } : to,
  from: { column },
  transform: { kind: 'text' },
  onError: 'skip_value',
});
const phone = (column: string): PlanField => ({
  ...text(column, 'phone'),
  transform: { kind: 'phone' },
});
const newText = (key: string, label: string): PlanField['to'] => ({
  newField: { key, type: 'text', label },
});

const by = (table: string, column: string | null) => ({ table, column, code: 'settled_by_person' });
const withTable = (table: string, column: string) => ({ table, column, code: 'table_kept' });
/** The model turns a guessed order of day and month round. */
const TURNED = item('Joined', '', { to: 'newField', transform: 'date', format: 'MM/dd/yyyy' });
/** An item about a column nobody settles, to see that the rest of an answer stands. */
const OTHER = item('Weight', 'job_title');

// ---------- a turn against a person ----------

describe('a turn of the model leaves what a person settled', () => {
  /**
   * The person saves `mine`, the model answers with `fields` for `table` and with `OTHER`: that one
   * stands, and the columns `lost` are as the person left them, with a word about each.
   */
  async function against(
    mine: (plan: IntakePlan) => void,
    table: string,
    fields: Parameters<typeof about>[1],
    lost: string[],
    more = {},
  ) {
    const { projectId, plan } = await proposed();
    const saved = await save(projectId, 1, changed(plan, mine), more);
    const own = table === 'people' ? [OTHER, ...(fields ?? [])] : [OTHER];
    turns = [answer(about('people', own), ...(table === 'people' ? [] : [about(table, fields)]))];
    const answered = await goOn(projectId, 2);
    expect(answered.taken).toEqual([{ table: 'people', column: 'Weight' }]);
    expect(answered.dropped).toEqual(lost.map((column) => by(table, column)));
    expect(answered.checks).toEqual([]);
    const expected = changed(saved.plan, (next) => {
      tableOf(next, 'people').fields.push(text('Weight', 'job_title'));
    });
    expect(answered.plan).toEqual(expected);
    expect(await get(projectId)).toMatchObject({ plan: expected, planVersion: 3 });
    const isOther = (one: OpenItem) => 'column' in one && one.column === 'Weight';
    expect(answered.open).toEqual(saved.open.filter((one: OpenItem) => !isOther(one)));
  }

  it('a guessed order of day and month they agreed to', async () => {
    const checked = [{ table: 'people', column: 'Joined' }];
    await against(() => {}, 'people', [TURNED], ['Joined'], { checked });
  });

  it('an order they saved in the plan', async () => {
    const mine = (plan: IntakePlan) =>
      Object.assign(fieldOf(plan, 'people', 'Joined').transform, { format: 'MM/dd/yyyy' });
    const other = item('Joined', 'last_contacted', { transform: 'dateTime' });
    await against(mine, 'people', [other], ['Joined']);
  });

  it('a field they gave a column', async () => {
    const mine = (plan: IntakePlan) => {
      drop(plan, 'people', 'Last name');
      Object.assign(fieldOf(plan, 'people', 'Shoe size'), { to: newText('shoe', 'Shoe size') });
    };
    await against(mine, 'people', [item('Shoe size', 'last_name')], ['Shoe size']);
  });

  it('a column without a place they agreed to, without a mark of the model’s', async () => {
    const checked = [{ table: 'sales', column: 'Blip' }];
    const number = item('Blip', 'probability', { decimal: ',', transform: 'number' });
    await against(() => {}, 'sales', [number], ['Blip'], { checked });
  });

  it('a column they left out, and one that is not the own id any more', async () => {
    const mine = (plan: IntakePlan) => {
      drop(plan, 'people', 'Email');
      delete tableOf(plan, 'people').sourceId;
    };
    const email = item('Email', 'email', { transform: 'email' });
    const id = item('Id', '', { to: 'newField', newFieldType: 'text' });
    await against(mine, 'people', [email, id], ['Email', 'Id']);
  });

  it('a column that gives no currency any more, and one that gives it now', async () => {
    const fixed = (plan: IntakePlan) =>
      Object.assign(fieldOf(plan, 'sales', 'Amount').transform, { currency: { fixed: 'SEK' } });
    await against(fixed, 'sales', [item('Currency', 'description')], ['Currency']);
    // The model's side answers for this one itself: nobody asked about it.
    const { projectId, plan } = await proposed();
    await save(projectId, 1, changed(plan, fixed));
    await save(projectId, 2, plan);
    turns = [answer(about('sales', [item('Currency', 'description')]))];
    const answered = await goOn(projectId, 3);
    expect(answered).toMatchObject({ plan, planVersion: 3, taken: [] });
  });

  it('a table they took out; the columns the model settled in it are named too', async () => {
    const { projectId, plan } = await proposed();
    const mine = changed(plan, ({ objects }) => objects.splice(1, 1));
    const { open } = await save(projectId, 1, mine);
    // Its save takes the table off the list; one saved before that was so still has it there.
    await sql(
      ws,
      `update tenant.intake_projects set plan_to_ask = plan_to_ask || $3::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, JSON.stringify([{ table: 'sales', from: 0, type: true }])],
    );
    const number = item('Blip', 'probability', { decimal: ',', transform: 'number' });
    turns = [answer(about('people', [OTHER]), about('sales', [number], 'deal'))];
    const answered = await goOn(projectId, 2);
    expect(answered.tables[1]).toEqual({ table: 'sales', target: null });
    expect(answered.taken).toEqual([{ table: 'people', column: 'Weight' }]);
    expect(answered.dropped).toEqual([by('sales', null), withTable('sales', 'Blip')]);
    expect(answered.checks).toEqual([]);
    // It is no question again: what is open of it is what was.
    const ofSales = (items: OpenItem[]) => items.filter(({ table }) => table === 'sales');
    expect(ofSales(answered.open)).toEqual(ofSales(open));
  });

  it('a type they gave a table: the model maps its columns, and gives it no other', async () => {
    const { projectId, plan } = await proposed();
    const mine = changed(plan, ({ objects }) =>
      objects.push({
        source: 'odd',
        target: { typeKey: 'lead' },
        match: { by: 'link' },
        fields: [],
      }),
    );
    await save(projectId, 1, mine);
    expect(named(await settledOf(projectId))).toEqual(['odd']);
    turns = [answer(about('odd', [item('Zork', 'name')], 'company'))];
    const answered = await goOn(projectId, 2);
    expect(tableOf(answered.plan, 'odd').target).toEqual({ typeKey: 'lead' });
    expect(answered.taken).toEqual([{ table: 'odd', column: 'Zork' }]);
  });

  it('only what they settled: a plan saved as it was is still the rules’', async () => {
    const { projectId, plan } = await proposed();
    // As a screen may send it: the fields in another order.
    await save(
      projectId,
      1,
      changed(plan, ({ objects }) => {
        objects[0]?.fields.reverse();
      }),
    );
    expect(await settledOf(projectId)).toEqual([]);
    turns = [answer(about('people', [TURNED]))];
    const answered = await goOn(projectId, 2);
    expect(answered.taken).toEqual([{ table: 'people', column: 'Joined' }]);
    expect(answered.dropped).toEqual([]);
    expect(fieldOf(answered.plan, 'people', 'Joined').transform).toMatchObject({
      format: 'MM/dd/yyyy',
    });
  });

  it('a client that repeats comes to the end when every answer goes against it', async () => {
    const wide = (name: string) =>
      Object.fromEntries(
        Array.from({ length: 12 }, (_, n) => [`${name}${n}`, [`${name} ${n} a`, `${name} ${n} b`]]),
      );
    const tables: Tables = { vork: wide('vork'), wub: wide('wub'), yig: wide('yig') };
    const { projectId, plan } = await proposed(tables);
    const columns = Object.entries(tables).flatMap(([table, own]) =>
      Object.keys(own).map((column) => ({ table, column })),
    );
    await save(projectId, 1, plan, { checked: columns });
    turns = Object.entries(tables).map(([table, own]) =>
      answer(
        about(
          table,
          Object.keys(own).map((column) => item(column, '', { to: 'newField' })),
          'contact',
        ),
      ),
    );
    const dropped: PlanPart[] = [];
    let last: Reply['data'] = { planVersion: 2 };
    do {
      expect(asks).toBeLessThan(6);
      last = await goOn(projectId, last.planVersion);
      dropped.push(...last.dropped);
    } while (last.stillToAsk.length > 0);
    expect(asks).toBe(3);
    // The types stand, for only the columns were agreed to; they are not used and nobody asks again.
    expect(last.plan.objects.map(({ fields }: PlanObject) => fields)).toEqual([[], [], []]);
    expect(named(dropped)).toEqual(expect.arrayContaining(named(columns)));
    expect(last.open).toEqual([]);
  });

  it('an answer that leaves it as it is says nothing of it', async () => {
    const { projectId, plan } = await proposed();
    const { open } = await save(projectId, 1, plan, {
      checked: [{ table: 'people', column: 'Joined' }],
    });
    const same = item('Joined', '', { to: 'newField', transform: 'date', format: 'dd/MM/yyyy' });
    turns = [answer(about('people', [same, OTHER]))];
    const answered = await goOn(projectId, 2);
    expect(fieldOf(answered.plan, 'people', 'Joined')).toEqual(fieldOf(plan, 'people', 'Joined'));
    expect(answered.taken).toEqual([{ table: 'people', column: 'Weight' }]);
    expect(answered.dropped).toEqual([]);
    const isOther = (one: OpenItem) => 'column' in one && one.column === 'Weight';
    expect(answered.open).toEqual(open.filter((one: OpenItem) => !isOther(one)));
    // What nobody settled the model does settle by agreeing.
    const free = await proposed();
    turns = [answer(about('people', [same]))];
    const agreed = await goOn(free.projectId, 1);
    expect(agreed.taken).toEqual([{ table: 'people', column: 'Joined' }]);
  });

  it('a type they corrected: its columns are the model’s to map again, but for those they settled', async () => {
    const { projectId, plan } = await proposed();
    // They agreed to `Email` as the field of a contact, and left `Last name` out on purpose.
    const first = changed(plan, (next) => drop(next, 'people', 'Last name'));
    await save(projectId, 1, first, { checked: [{ table: 'people', column: 'Email' }] });
    expect(named(await settledOf(projectId))).toEqual(['people.Email', 'people.Last name']);
    const lead = changed(first, (next) => {
      Object.assign(tableOf(next, 'people'), {
        target: { typeKey: 'lead' },
        fields: [text('First name', 'name')],
      });
    });
    const checked = [{ table: 'people', column: 'Company' }];
    const { stillToAsk } = await save(projectId, 2, lead, { checked });
    expect(stillToAsk).toContainEqual({ table: 'people', from: 0, type: true });
    expect(named(await settledOf(projectId))).toEqual([
      'people',
      'people.Company',
      'people.First name',
      'people.Id',
      'people.Last name',
    ]);
    const email = item('Email', 'email', { transform: 'email' });
    const size = item('Shoe size', '', { to: 'newField', newFieldType: 'text' });
    const company = item('Company', '', { to: 'newField', newFieldType: 'text' });
    turns = [answer(about('people', [email, size, company]))];
    const answered = await goOn(projectId, 3);
    expect(answered.taken).toEqual([
      { table: 'people', column: 'Email' },
      { table: 'people', column: 'Shoe size' },
    ]);
    expect(answered.dropped).toEqual([by('people', 'Company')]);
    expect(tableOf(answered.plan, 'people').target).toEqual({ typeKey: 'lead' });
    expect(fieldOf(answered.plan, 'people', 'Email').to).toEqual({ fieldKey: 'email' });

    // With the list at its end nobody is asked, and only the issues name the columns that are free.
    expect(answered.stillToAsk).toEqual([]);
    const firm = changed(answered.plan, (next) => {
      Object.assign(tableOf(next, 'people'), { target: { typeKey: 'company' }, fields: [] });
    });
    const later = await save(projectId, 4, firm);
    expect(named(await settledOf(projectId))).not.toContain('people.Email');
    const at = Object.keys(TABLES.people ?? {}).indexOf('Email');
    const o = later.plan.objects.findIndex(({ source }: PlanObject) => source === 'people');
    const unused = { path: `objects.${o}.columns.${at}`, code: 'column_not_used' };
    expect(later.issues).toContainEqual({ ...unused, level: 'warning' });
    expect(later.open).not.toContainEqual(expect.objectContaining({ column: 'Email' }));
    expect(await goOn(projectId, 5)).toMatchObject({ planVersion: 5, taken: [], dropped: [] });
    expect(asks).toBe(1);
  });

  it('when nothing else is in the answer only the list is saved', async () => {
    const { projectId, plan } = await proposed();
    await save(projectId, 1, plan, { checked: [{ table: 'people', column: 'Joined' }] });
    turns = [answer(about('people', [TURNED]))];
    const answered = await goOn(projectId, 2);
    expect(answered).toMatchObject({ planVersion: 2, source: 'rules', taken: [], stillToAsk: [] });
    expect(answered.dropped).toEqual([by('people', 'Joined')]);
    expect(await get(projectId)).toMatchObject({ plan, planVersion: 2, stillToAsk: [] });
  });
});

// ---------- the writer ----------

describe('savePlan', () => {
  it('refuses a turn that changes something settled, whoever forgot to put it back', async () => {
    const { projectId, plan } = await proposed();
    await save(projectId, 1, plan, { checked: [{ table: 'people', column: 'Joined' }] });
    const before = await get(projectId);
    const turn = (next: IntakePlan) =>
      savePlan(ws.db, actorOf(me().userId), {
        projectId,
        expectedVersion: 2,
        plan: next,
        turn: { asked: before.stillToAsk, checks: [] },
      });
    const against = changed(plan, (next) => {
      Object.assign(fieldOf(next, 'people', 'Joined').transform, { format: 'MM/dd/yyyy' });
    });
    await expect(turn(against)).rejects.toThrow('changes what a person settled');
    await expect(turn(against)).rejects.not.toHaveProperty('reason');
    expect(await get(projectId)).toEqual(before);
    const settled = await settledOf(projectId);
    // The rest of the plan it may change, and what is settled stays so.
    expect(await turn(changed(plan, (next) => drop(next, 'people', 'Email')))).toBe(3);
    expect(await settledOf(projectId)).toEqual(settled);
  });
});

// ---------- what a save settles ----------

describe('what a save settles', () => {
  it('each thing it changes and each column looked at, by whom and when; the entry a number', async () => {
    const { projectId, plan } = await proposed();
    const from = Date.now();
    const mine = changed(plan, (next) => {
      drop(next, 'people', 'Email');
      tableOf(next, 'people').sourceId = 'Weight';
      Object.assign(fieldOf(next, 'sales', 'Amount').transform, { currency: { fixed: 'SEK' } });
      Object.assign(fieldOf(next, 'people', 'Company'), { onError: 'skip_row' });
    });
    const checked = [
      { table: 'people', column: 'Joined' },
      { table: 'people', column: 'Joined' },
      { table: 'people', column: 'Weight' },
      { table: 'people', column: 'not there' },
      { table: 'not there', column: 'Joined' },
    ];
    await save(projectId, 1, mine, { checked });
    const settled = await settledOf(projectId);
    expect(named(settled)).toEqual([
      'people.Company',
      'people.Email',
      'people.Id',
      'people.Joined',
      'people.Weight',
      'sales.Amount',
      'sales.Currency',
    ]);
    const [{ at }] = settled as [PlanSettled];
    expect(at).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    expect(Date.parse(at)).toBeGreaterThanOrEqual(from);
    expect(Date.parse(at)).toBeLessThanOrEqual(Date.now());
    for (const one of settled) expect(one).toMatchObject({ by: me().userId, at });

    const log = await logOf(ws, projectId);
    const saves = log.filter(({ name }) => name === 'intake.plan.save');
    expect(saves.map(({ detail }) => detail.settled)).toEqual([undefined, 7]);
    expect(JSON.stringify(log)).not.toMatch(/people|sales|Email|Joined|Amount/);

    // The same columns again: a newer entry takes the place of the older, and nobody is refused.
    const again = changed(mine, (next) => tableOf(next, 'people').fields.push(phone('Email')));
    await save(projectId, 2, again);
    const later = await settledOf(projectId);
    expect(named(later)).toEqual(named(settled));
    const atOf = (list: PlanSettled[], column: string) => list.find((o) => o.column === column)?.at;
    expect(Date.parse(String(atOf(later, 'Email')))).toBeGreaterThan(Date.parse(at));
    expect(atOf(later, 'Joined')).toBe(at);
  });

  it('a corrected type and what the new one makes of a column, not what went with the old one', async () => {
    const { projectId, plan } = await proposed();
    const mine = changed(plan, (next) => {
      Object.assign(tableOf(next, 'sales'), { target: { typeKey: 'company' }, fields: [] });
      Object.assign(tableOf(next, 'people'), {
        target: { newType: { key: 'person', label: 'Person' } },
        sourceId: 'Email',
        fields: [text('Last name', newText('last', 'Last name'))],
      });
    });
    await save(projectId, 1, mine);
    // Of `sales` also the column that only gave the currency of an amount is free.
    expect(named(await settledOf(projectId))).toEqual([
      'people',
      'people.Email',
      'people.Id',
      'people.Last name',
      'sales',
    ]);
    // Another label is no other type: what is left out then is left out on purpose.
    const label = changed(mine, (next) => {
      const target = { newType: { key: 'person', label: 'People' } };
      Object.assign(tableOf(next, 'people'), { target, fields: [] });
    });
    await save(projectId, 2, label);
    expect(named(await settledOf(projectId))).toContain('people.Last name');
  });

  it('a table by its type and by being put in or out, and nothing of one that cannot be imported', async () => {
    const { projectId, plan } = await proposed();
    const mine = changed(plan, ({ objects }) => {
      objects.splice(1, 1);
      objects.push({
        source: 'odd',
        target: { newType: { key: 'odd', label: 'Odd' } },
        match: { by: 'link' },
        fields: [text('Zork', newText('zork', 'Zork'))],
      });
    });
    await save(projectId, 1, mine);
    const sales = ['Amount', 'Currency', 'Name', 'Stage'].map((column) => `sales.${column}`);
    expect(named(await settledOf(projectId))).toEqual(['odd', 'odd.Zork', 'sales', ...sales]);
    // The label of a type is its own; and what is gone from the project goes from the list.
    await sql(
      ws,
      `update tenant.intake_objects set state = 'stale'
        where tenant_id = $1::uuid and project_id = $2::uuid and object_key = 'sales'`,
      [projectId],
    );
    const [before] = await settledOf(projectId);
    const label = changed(mine, (next) => {
      tableOf(next, 'odd').target = { newType: { key: 'odd', label: 'Odd things' } };
    });
    await save(projectId, 2, label, { checked: [{ table: 'sales', column: 'Blip' }] });
    const now = await settledOf(projectId);
    expect(named(now)).toEqual(['odd', 'odd.Zork']);
    expect(now.find(({ column }) => column === 'Zork')?.at).toBe(before?.at);
    expect(now.find(({ column }) => column === null)?.at).not.toBe(before?.at);
  });
});

// ---------- who chose, as an answer tells it ----------

describe('settled of an answer', () => {
  /** The columns of the answer of `table`, each with its `withType`. */
  const ofTable = (answer: Reply['data'], table: string) =>
    Object.fromEntries(
      answer.settled
        .filter((one: PlanPart) => one.table === table)
        .map(({ column, withType }: { column: string | null; withType: boolean }) => [
          column ?? '',
          withType,
        ]),
    );
  const typed = (plan: IntakePlan, typeKey: string, ...fields: PlanField[]) =>
    changed(plan, ({ objects }) => {
      const at = objects.findIndex(({ source }) => source === 'odd');
      const object: PlanObject = {
        source: 'odd',
        target: { typeKey },
        match: { by: 'link' },
        fields,
      };
      if (at < 0) objects.push(object);
      else objects[at] = object;
    });

  it('names table and column and nothing else, in every answer of the plan', async () => {
    const { projectId, plan } = await proposed();
    expect((await get(projectId)).settled).toEqual([]);
    const checked = [{ table: 'people', column: 'Joined' }];
    const joined = [{ table: 'people', column: 'Joined', withType: false }];
    const saved = await save(projectId, 1, plan, { checked });
    expect(saved.settled).toEqual(joined);
    expect((await get(projectId)).settled).toEqual(joined);
    turns = [answer(about('people', [OTHER]))];
    const answered = await goOn(projectId, 2);
    expect(answered.taken).toHaveLength(1);
    expect(answered.settled).toEqual(joined);
    expect(JSON.stringify(answered.settled)).not.toContain(me().userId);
  });

  it('withType: what came with a type, until the column is changed by itself', async () => {
    const { projectId, plan } = await proposed();
    const lead = typed(plan, 'lead', text('Zork', 'name'), text('Quux', newText('q', 'Quux')));
    expect(ofTable(await save(projectId, 1, lead), 'odd')).toEqual({
      '': false,
      Zork: true,
      Quux: true,
    });
    const other = typed(plan, 'lead', text('Zork', 'name'), text('Quux', newText('r', 'Other')));
    await save(projectId, 2, other);
    expect(ofTable(await get(projectId), 'odd')).toEqual({ '': false, Zork: true, Quux: false });
    // Another type settles all that it makes of the columns, whoever chose them before.
    const company = typed(
      plan,
      'company',
      text('Zork', newText('z', 'Zork')),
      text('Quux', 'name'),
    );
    await save(projectId, 3, company);
    expect(ofTable(await get(projectId), 'odd')).toEqual({ '': false, Zork: true, Quux: true });
    // Of the same save, but of a table whose type nobody chose.
    const both = changed(typed(plan, 'lead', text('Zork', 'name')), (next) =>
      drop(next, 'people', 'Email'),
    );
    const answered = await save(projectId, 4, both);
    expect(ofTable(answered, 'people')).toEqual({ Email: false });
    expect(ofTable(answered, 'odd')).toEqual({ '': false, Zork: true });
  });
});

// ---------- a table left out on purpose ----------

describe('a table left out on purpose', () => {
  const ODD = { table: 'odd', column: null };
  const listed = ({ stillToAsk }: Reply['data']): string[] =>
    stillToAsk.map(({ table }: { table: string }) => table);

  it('one without a type: it is settled, and no turn asks about it or sends a word of it', async () => {
    const control = await proposed();
    await goOn(control.projectId, 1);
    expect(sent.join()).toMatch(/odd.*Zork.*c d/);

    const { projectId, plan } = await proposed();
    sent = [];
    const saved = await save(projectId, 1, plan, { checked: [ODD] });
    expect(saved.settled).toEqual([{ ...ODD, withType: false }]);
    expect(saved.plan).toEqual(plan);
    expect(listed(saved)).toEqual(['people', 'sales', 'firms']);
    turns = [answer(about('people', [OTHER]), about('odd', [item('Zork', 'name')], 'lead'))];
    let last = await goOn(projectId, 2);
    expect(last.taken).toEqual([{ table: 'people', column: 'Weight' }]);
    expect(last.tables).toContainEqual({ table: 'odd', target: null });
    while (last.stillToAsk.length > 0) last = await goOn(projectId, last.planVersion);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.join()).toContain('Weight');
    expect(sent.join()).not.toMatch(/\bodd\b|Zork|Quux|a b|k l/);
  });

  it('given a type later, it is asked about again only when the save leaves something open', async () => {
    const { projectId, plan } = await proposed();
    await save(projectId, 1, plan, { checked: [ODD] });
    const lead = changed(plan, ({ objects }) =>
      objects.push({
        source: 'odd',
        target: { typeKey: 'lead' },
        match: { by: 'link' },
        fields: [text('Zork', 'name')],
      }),
    );
    expect(listed(await save(projectId, 2, lead))).not.toContain('odd');
    await save(projectId, 3, plan);
    const open = [{ kind: 'column_unmatched', table: 'odd', column: 'Quux' }];
    expect(listed(await save(projectId, 4, lead, { open }))).toContain('odd');
  });

  it('one the person takes out leaves the list too, and the notes stay on its first entry', async () => {
    const { projectId, plan } = await proposed();
    const list = [
      { table: 'people', from: 3, done: { ai: true, dates: [{ table: 'sales', columns: [1] }] } },
      { table: 'sales', from: 0, type: true },
      { table: 'odd', from: 0, type: true },
    ];
    await sql(
      ws,
      `update tenant.intake_projects set plan_to_ask = $3::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, JSON.stringify(list)],
    );
    const out = changed(plan, ({ objects }) => {
      objects.splice(0, 1);
    });
    expect((await save(projectId, 1, out)).stillToAsk).toEqual([
      { ...list[1], done: list[0]?.done },
      list[2],
    ]);
    // The one that is out already is not put out again by a later save, and the last one ends the list.
    const none = changed(out, ({ objects }) => {
      objects.splice(0, 1);
    });
    expect((await save(projectId, 2, none, { checked: [ODD] })).stillToAsk).toEqual([]);
  });

  it('one that has a type is agreed to: its columns may still be asked about', async () => {
    const { projectId, plan, stillToAsk } = await (async () => {
      const made = await proposed();
      return { ...made, stillToAsk: (await get(made.projectId)).stillToAsk };
    })();
    const saved = await save(projectId, 1, plan, { checked: [{ table: 'people', column: null }] });
    expect(saved.settled).toEqual([{ table: 'people', column: null, withType: false }]);
    expect(saved.stillToAsk).toEqual(stillToAsk);
  });

  it('a table that is not there settles nothing', async () => {
    const { projectId, plan } = await proposed();
    const before = await get(projectId);
    const saved = await save(projectId, 1, plan, { checked: [{ table: 'gone', column: null }] });
    expect(saved).toEqual({ ...before, planVersion: 2 });
    expect(await settledOf(projectId)).toEqual([]);
  });
});

// ---------- columns that only the person can fill again ----------

/** The warning that says a column of the plan is not used. */
const unused = (plan: IntakePlan, table: string, column: string) => ({
  path: `objects.${plan.objects.findIndex(({ source }) => source === table)}.columns.${Object.keys(TABLES[table] ?? {}).indexOf(column)}`,
  code: 'column_not_used',
  level: 'warning',
});

describe('a column that stays left out, which the model will not fill again, is named in issues', () => {
  it('a table taken out and put in again with another type', async () => {
    const { projectId, plan } = await proposed();
    const out = changed(plan, ({ objects }) => {
      objects.splice(1, 1);
    });
    await save(projectId, 1, out);
    const back = changed(plan, (next) => {
      Object.assign(tableOf(next, 'sales'), {
        target: { typeKey: 'company' },
        fields: [text('Name', 'name')],
      });
    });
    const saved = await save(projectId, 2, back);
    const left = ['Stage', 'Amount', 'Currency'];
    expect(named(await settledOf(projectId))).toEqual(
      expect.arrayContaining(left.map((column) => `sales.${column}`)),
    );
    const read = await get(projectId);
    for (const column of left) {
      expect(saved.issues).toContainEqual(unused(saved.plan, 'sales', column));
      expect(read.issues).toContainEqual(unused(read.plan, 'sales', column));
    }
  });

  it('a reference that had to go because the type it leads to was corrected', async () => {
    const { projectId, plan } = await proposed();
    const corrected = changed(plan, (next) => {
      Object.assign(tableOf(next, 'firms'), {
        target: { typeKey: 'lead' },
        fields: [text('Name', 'name')],
      });
    });
    // With the reference left in, the plan is refused: it has to go.
    const refused = await as('plan.save', { projectId, expectedVersion: 1, plan: corrected });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.data)).toContain('reference_type_mismatch');
    drop(corrected, 'people', 'Company');
    const saved = await save(projectId, 1, corrected);
    expect(named(await settledOf(projectId))).toContain('people.Company');
    const read = await get(projectId);
    expect(saved.issues).toContainEqual(unused(saved.plan, 'people', 'Company'));
    expect(read.issues).toContainEqual(unused(read.plan, 'people', 'Company'));
  });
});

// ---------- how long it holds ----------

describe('it holds', () => {
  it('until a new proposal is done, not when that fails or is cancelled, and through a collect', async () => {
    const { projectId, plan } = await proposed();
    await save(projectId, 1, plan, { checked: [{ table: 'people', column: 'Joined' }] });
    const settled = await settledOf(projectId);
    expect(named(settled)).toEqual(['people.Joined']);
    const setTables = (state: string) =>
      sql(
        ws,
        `update tenant.intake_objects set state = $3
          where tenant_id = $1::uuid and project_id = $2::uuid`,
        [projectId, state],
      );
    const start = async () =>
      ok(await as('plan.propose', { projectId, expectedVersion: 2 })).runId as string;
    const work = async (runId: string) => {
      await runIntakePropose(contextOf(PROPOSE_JOB, ws.db, { runId }));
      return ok(await as('runs.get', { projectId, runId })).state;
    };

    const failing = await start();
    await setTables('stale');
    expect(await work(failing)).toBe('failed');
    await setTables('ready');
    expect(await settledOf(projectId)).toEqual(settled);

    const cancelled = await start();
    ok(await as('runs.cancel', { projectId, runId: cancelled }));
    expect(await work(cancelled)).toBe('cancelled');
    expect(await settledOf(projectId)).toEqual(settled);

    const setKind = (kind: string) =>
      sql(
        ws,
        `update tenant.intake_projects set source_kind = $3
          where tenant_id = $1::uuid and id = $2::uuid`,
        [projectId, kind],
      );
    await setKind('connector');
    const { runId } = ok(await as('collect.start', { projectId }));
    await sql(
      ws,
      `update tenant.intake_runs set state = 'done', finished_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    await setKind('files');
    expect(await settledOf(projectId)).toEqual(settled);

    expect(await runPropose(projectId, 2)).toBe('done');
    expect(await settledOf(projectId)).toEqual([]);
  });

  it('as long as the project: its erasure takes the list with it', async () => {
    const { projectId, plan } = await proposed();
    await save(projectId, 1, plan, { checked: [{ table: 'people', column: 'Joined' }] });
    ok(await as('projects.remove', { projectId }));
    for (let runs = 0; runs < 10; runs++) {
      const last = await runIntakeSweep(contextOf('intake.sweep', ws.db, undefined));
      if (last?.again?.afterSeconds !== 0) break;
    }
    const rows = await sql(
      ws,
      `select id from tenant.intake_projects where tenant_id = $1::uuid
        and (id = $2::uuid or plan_settled::text like '%Joined%' and state = 'removing')`,
      [projectId],
    );
    expect(rows).toEqual([]);
  });
});

// ---------- keepSettled by itself ----------

describe('keepSettled', () => {
  const COLUMNS = Object.entries(TABLES).map(([key, cells]) => ({
    key,
    columns: Object.keys(cells),
  }));
  const settledAs = (parts: [string, string | null][]): PlanSettled[] =>
    parts.map(([table, column]) => ({ table, column, by: newId(), at: new Date().toISOString() }));
  const errorsOf = (plan: IntakePlan) =>
    checkPlan({ plan, objects: COLUMNS, targets }).issues.filter(({ level }) => level === 'error');
  const keep = (
    before: IntakePlan,
    after: IntakePlan,
    settled: [string, string | null][],
    taken: Taken[],
    open: { before?: OpenItem[]; after?: OpenItem[] } = {},
  ) => {
    expect(errorsOf(before)).toEqual([]);
    expect(errorsOf(after)).toEqual([]);
    const { dropped, ...kept } = keepSettled({
      before,
      after,
      settled: settledAs(settled),
      open: open.before ?? [],
      result: { open: open.after ?? [], taken, dropped: [] },
      tables: COLUMNS,
      targets,
    });
    return { ...kept, dropped };
  };

  const object = (
    source: string,
    typeKey: string,
    fields: PlanField[],
    more: Partial<PlanObject> = {},
  ): PlanObject => ({ source, target: { typeKey }, match: { by: 'link' }, fields, ...more });
  const planOf = (...objects: PlanObject[]): IntakePlan => ({ version: 1, objects });
  const money = (currency: { column: string } | { fixed: string }): PlanField => ({
    ...text('Amount', 'amount'),
    transform: { kind: 'money', decimal: '.', currency },
  });
  const company = (by: 'sourceId' | { column: string }): PlanField => ({
    ...text('Company', 'company'),
    transform: { kind: 'reference', object: 'firms', by },
  });
  const firms = object('firms', 'company', [text('Name', 'name')], { sourceId: 'Name' });
  const people = (...fields: PlanField[]) => object('people', 'contact', fields);
  const SHOE = text('Shoe size', 'job_title');
  const tookShoe = { table: 'people', column: 'Shoe size' };

  it('puts back the own id, and the column that took its place', () => {
    const before = planOf(object('people', 'contact', [], { sourceId: 'Id' }));
    const after = planOf(
      object('people', 'contact', [text('Id', 'last_name'), SHOE], { sourceId: 'Email' }),
    );
    const taken = [{ table: 'people', column: 'Id' }, tookShoe];
    expect(keep(before, after, [['people', 'Id']], taken)).toEqual({
      plan: planOf(object('people', 'contact', [SHOE], { sourceId: 'Id' })),
      open: [],
      taken: [tookShoe],
      dropped: [by('people', 'Id'), by('people', 'Email')],
    });
  });

  it('puts back the column of a currency with the amount, also when it was to give none', () => {
    const name = text('Name', 'name');
    const blip = text('Blip', 'description');
    const with_ = (field: PlanField, ...more: PlanField[]) =>
      planOf(object('sales', 'deal', [field, name, ...more]));
    const taken = ['Amount', 'Blip'].map((column) => ({ table: 'sales', column }));
    const ways = [{ column: 'Currency' }, { fixed: 'SEK' }] as const;
    for (const [mine, its] of [ways, [ways[1], ways[0]]]) {
      const kept = keep(
        with_(money(mine)),
        with_(money(its), blip),
        [['sales', 'Currency']],
        taken,
      );
      expect(kept.plan).toEqual(with_(money(mine), blip));
      expect(kept.taken).toEqual([taken[1]]);
      expect(kept.dropped).toHaveLength(2);
      expect(kept.dropped).toEqual(
        expect.arrayContaining([by('sales', 'Amount'), by('sales', 'Currency')]),
      );
    }
    // The column that was to give it is a question again when the amount goes back.
    const asked: OpenItem = { kind: 'column_unmatched', table: 'sales', column: 'Currency' };
    const amount: [string, string][] = [['sales', 'Amount']];
    const both = [with_(money(ways[1])), with_(money(ways[0]))] as const;
    expect(keep(...both, amount, [taken[0] as Taken], { before: [asked] })).toEqual({
      plan: both[0],
      open: [asked],
      taken: [],
      dropped: [by('sales', 'Amount')],
    });
    // Another amount in the same currency changes nothing of the column.
    const other = { ...text('Blip', newText('cost', 'Cost')), transform: money(ways[0]).transform };
    Object.assign(other.to, { newField: { key: 'cost', type: 'money', label: 'Cost' } });
    const more = with_(money(ways[0]), other);
    expect(keep(with_(money(ways[0])), more, [['sales', 'Currency']], [taken[1] as Taken])).toEqual(
      {
        plan: more,
        open: [],
        taken: [taken[1]],
        dropped: [],
      },
    );
  });

  it('a new column in the field of a settled one goes, with what it is joined with', () => {
    const before = planOf(people(text('Email', 'last_name'), text('Weight', 'first_name')));
    const joined = {
      ...text('', 'last_name'),
      from: { columns: ['Company', 'Weight'], join: ' ' },
    };
    const after = planOf(people(joined, SHOE));
    const taken = ['Company', 'Weight', 'Shoe size'].map((column) => ({ table: 'people', column }));
    expect(keep(before, after, [['people', 'Email']], taken)).toEqual({
      plan: planOf(people(text('Email', 'last_name'), text('Weight', 'first_name'), SHOE)),
      open: [],
      taken: [tookShoe],
      dropped: [by('people', 'Company'), by('people', 'Weight'), by('people', 'Email')],
    });
  });

  it('a table with another type goes back whole, and names what goes with it', () => {
    const before = planOf(firms, people(phone('Email')));
    const after = planOf(firms, object('people', 'lead', [phone('Email'), text('Weight', 'name')]));
    const taken = [
      { table: 'people', column: null },
      { table: 'people', column: 'Email' },
      { table: 'people', column: 'Weight' },
    ];
    // By a column that keeps its field, or by the table itself.
    for (const [column, email] of [
      ['Email', by('people', 'Email')],
      [null, withTable('people', 'Email')],
    ] as const) {
      expect(keep(before, after, [['people', column]], taken)).toEqual({
        plan: before,
        open: [],
        taken: [],
        dropped: [by('people', null), email, withTable('people', 'Weight')],
      });
    }
  });

  it('keeps a column the model only agreed about when its table goes back', () => {
    const constant = { ...text('', 'last_name'), from: { constant: 'Unknown' } };
    const before = planOf(people(constant, phone('Email')));
    const after = planOf(people(phone('Email'), SHOE));
    const agreed = { table: 'people', column: 'Email' };
    const order: OpenItem = { kind: 'date_order', ...agreed };
    const part: [string, null][] = [['people', null]];
    expect(keep(before, after, part, [agreed, tookShoe], { before: [order] })).toEqual({
      plan: before,
      open: [],
      taken: [agreed],
      dropped: [by('people', null), withTable('people', 'Shoe size')],
    });
  });

  it('every member of a table counts, and a table that is gone comes back in its place', () => {
    const constant = { ...text('', 'last_name'), from: { constant: 'Unknown' } };
    const before = planOf(people(constant), firms);
    const other = planOf(people({ ...constant, from: { constant: 'None' } }), firms);
    expect(keep(before, other, [['people', null]], []).plan).toEqual(before);
    expect(keep(before, planOf(firms), [['people', null]], []).plan).toEqual(before);
    const matched = (fieldKey: string) => planOf({ ...people(), match: { by: 'field', fieldKey } });
    const part = [{ table: 'people', column: null }];
    expect(changedParts(part, matched('email'), matched('phone'))).toEqual(part);
    // A column with a field of its own that becomes the own id, or stops being it.
    const mail = [{ table: 'people', column: 'Email' }];
    const withId = planOf({ ...people(phone('Email')), sourceId: 'Email' });
    expect(changedParts(mail, withId, planOf(people(phone('Email'))))).toEqual(mail);
    const labelled = (label: string) =>
      planOf({ ...people(), target: { newType: { key: 'person', label } } });
    expect(changedParts(part, labelled('Person'), labelled('People'))).toEqual(part);
  });

  it('a reference to a table that goes back goes too; one to a settled column stands', () => {
    const before = planOf(people());
    const after = planOf(people(company({ column: 'Name' }), SHOE), firms);
    const taken = [
      { table: 'firms', column: null },
      { table: 'people', column: 'Company' },
      tookShoe,
    ];
    expect(keep(before, after, [['firms', null]], taken)).toEqual({
      plan: planOf(people(SHOE)),
      open: [],
      taken: [tookShoe],
      dropped: [by('firms', null), by('people', 'Company')],
    });
    const known = planOf(people(), firms);
    expect(
      keep(
        known,
        after,
        [
          ['firms', 'Name'],
          ['firms', null],
        ],
        taken.slice(1),
      ),
    ).toEqual({
      plan: after,
      open: [],
      taken: taken.slice(1),
      dropped: [],
    });
  });

  it('a settled reference leads to the same records', () => {
    const before = planOf(people(company('sourceId')), firms);
    const after = planOf(people(company('sourceId'), SHOE), { ...firms, sourceId: 'Website' });
    const kept = keep(before, after, [['people', 'Company']], [tookShoe]);
    expect(kept.plan).toEqual(planOf(people(company('sourceId'), SHOE), firms));
    expect(kept.taken).toEqual([tookShoe]);
    expect(kept.dropped).toContainEqual(by('firms', null));
  });

  it('of two tables of one type that want one new field, the one of the model gives way', () => {
    const size = newText('size', 'Size');
    const list = (field: PlanField, ...more: PlanField[]) =>
      planOf(object('odd', 'contact', more), people(field));
    const number: PlanField = {
      ...text('Zork', { newField: { key: 'size', type: 'number', label: 'Size' } }),
      transform: { kind: 'number', decimal: '.' },
    };
    const before = list(text('Shoe size', size));
    const quux = text('Quux', 'last_name');
    const after = list(SHOE, number, quux);
    const taken = [{ table: 'odd', column: 'Zork' }, { table: 'odd', column: 'Quux' }, tookShoe];
    const kept = keep(before, after, [['people', 'Shoe size']], taken);
    expect(kept.plan).toEqual(list(text('Shoe size', size), quux));
    expect(kept.taken).toEqual([taken[1]]);
    expect(kept.dropped).toEqual([by('odd', 'Zork'), by('people', 'Shoe size')]);
  });

  it('asks again only what was open before, and takes no word of agreement for its own', () => {
    const open = (column: string, kind = 'column_unmatched') =>
      ({ kind, table: 'people', column }) as OpenItem;
    const before = planOf(people(phone('Email')));
    const after = planOf(people(phone('Email'), text('Weight', 'last_name'), SHOE));
    const taken = [
      { table: 'people', column: 'Weight' },
      { table: 'people', column: 'Email', check: 'signs' as const },
      tookShoe,
    ];
    const kept = keep(
      before,
      after,
      [
        ['people', 'Id'],
        ['people', 'Email'],
        ['people', 'Weight'],
      ],
      taken,
      {
        before: [open('Id'), open('Joined'), open('Weight'), open('Shoe size')],
        after: [open('Id'), open('Email', 'date_order'), open('Joined')],
      },
    );
    // Each once, also one that is settled and still without a place.
    expect(kept.open).toEqual([open('Id'), open('Joined'), open('Weight')]);
    expect(kept.taken).toEqual([tookShoe]);
    expect(kept.dropped).toEqual([by('people', 'Weight')]);
  });

  it('a member that is not there and one without a value are the same', () => {
    const plan = (transform: object) =>
      planOf(people({ ...text('Weight', 'first_name'), transform } as PlanField));
    const part = [{ table: 'people', column: 'Weight' }];
    const loose = plan({ maxLength: undefined, kind: 'text' });
    expect(changedParts(part, loose, plan({ kind: 'text' }))).toEqual([]);
    expect(changedParts(part, plan({ kind: 'text', maxLength: 5 }), loose)).toEqual(part);
    expect(changedParts(part, null, null)).toEqual([]);
    // Nor does the order of two fields that read one column mean anything.
    const halves = [text('Weight', 'first_name'), text('Weight', 'last_name')];
    const turned = planOf(people(...halves.toReversed()));
    expect(changedParts(part, turned, planOf(people(...halves)))).toEqual([]);
  });

  it('whatever two plans it gets: what is settled is as it was, no error, and each taken has its word', () => {
    // Always the same numbers, so that a failure comes back.
    let seed = 7;
    const pick = <T>(items: readonly T[]): T => {
      seed = (seed * 48_271) % 2_147_483_647;
      return items[seed % items.length] as T;
    };
    const FIELDS = ['first_name', 'last_name', 'email', 'phone', 'job_title', 'name', 'address'];
    const COLS = ['Id', 'Email', 'Weight', 'Name', 'Zork', 'Amount', 'Currency'];
    const tables = ['one', 'two', 'three'].map((key) => ({ key, columns: COLS }));
    const madeUp = (): IntakePlan => {
      for (;;) {
        const objects = tables.flatMap(({ key }): PlanObject[] => {
          if (pick([1, 2, 3, 4]) === 1) return [];
          const fields = Array.from({ length: pick([0, 1, 2, 3]) }, (): PlanField => {
            const way = pick(['text', 'text', 'join', 'new', 'reference', 'money']);
            if (way === 'join') {
              const columns = [pick(COLS), pick(COLS)];
              return { ...text('', pick(FIELDS)), from: { columns, join: ' ' } };
            }
            if (way === 'new') return text(pick(COLS), newText(pick(['x', 'y']), pick(['X', 'Y'])));
            if (way === 'reference') {
              const by = pick(['sourceId', { column: pick(COLS) }] as const);
              const reference = { kind: 'reference', object: pick(tables).key, by } as const;
              return { ...text(pick(COLS), 'company'), transform: reference };
            }
            if (way === 'money') {
              const currency = pick([{ fixed: 'SEK' }, { column: pick(COLS) }]);
              return { ...text(pick(COLS), 'amount'), transform: { ...money(currency).transform } };
            }
            return text(pick(COLS), pick(FIELDS));
          });
          const sourceId = pick([undefined, ...COLS]);
          const own = object(key, pick(['contact', 'company', 'deal']), fields);
          return [sourceId === undefined ? own : { ...own, sourceId }];
        });
        const plan = planOf(...objects);
        const { issues } = checkPlan({ plan, objects: tables, targets });
        if (!issues.some(({ level }) => level === 'error')) return plan;
      }
    };
    const parts = tables.flatMap(({ key: table }) =>
      [null, ...COLS].map((column): PlanPart => ({ table, column })),
    );
    let stood = 0;
    for (let round = 0; round < 300; round++) {
      const [before, after] = [madeUp(), madeUp()];
      const settled = parts.filter(() => pick([1, 2, 3, 4, 5, 6]) === 1);
      const isOther = amongOf(changedParts(parts, after, before));
      const isTheirs = amongOf(settled);
      // Now and then also one the model only agreed about.
      const taken = parts.filter((part) => pick(isOther(part) ? [1, 2] : [1, 2, 3, 4, 5]) === 1);
      const kept = keepSettled({
        before,
        after,
        settled: settled.map((part) => ({ ...part, by: 'me', at: '' })),
        open: [],
        result: { open: [], taken, dropped: [] },
        tables,
        targets,
      });
      const { issues } = checkPlan({ plan: kept.plan, objects: tables, targets });
      expect(issues.filter(({ level }) => level === 'error')).toEqual([]);
      expect(changedParts(settled, kept.plan, before)).toEqual([]);
      const words = new Set(named([...kept.taken, ...kept.dropped]));
      const isOwed = (part: PlanPart) => isOther(part) || !isTheirs(part);
      expect(named(taken.filter(isOwed)).filter((name) => !words.has(name))).toEqual([]);
      expect(kept.taken.filter(isTheirs)).toEqual([]);
      // `settled_by_person` stands only at what the model wanted otherwise.
      const wrongly = kept.dropped.filter(
        (one) => one.column !== null && !isOther(one as PlanPart),
      );
      expect(wrongly).toEqual([]);
      // What is said to stand does: every field the model read it by, and some use of it.
      for (const { table, column } of kept.taken) {
        const reads = (plan: IntakePlan) =>
          plan.objects
            .filter(({ source }) => source === table)
            .flatMap(({ fields }) => fields)
            .filter(({ from }) => columnsOf(from).includes(column ?? ''));
        expect(reads(kept.plan)).toEqual(expect.arrayContaining(reads(after)));
      }
      const uses = (plan: IntakePlan) => changedParts(kept.taken, plan, null).length;
      expect(uses(kept.plan)).toBe(uses(after));
      stood += kept.taken.length;
    }
    expect(stood).toBeGreaterThan(300);
  });
});
