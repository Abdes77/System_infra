// What a person's save leaves open (TIMPSCS01, for new fields nobody settled TIMPSCS02;
// autobuild/SPEC.md Q40.738): which questions `open` of
// `intake.plan.save` may name, that they are there when the plan is read again, that none is settled,
// that the model is really asked about their tables, and that a save without `open` is as it was.
//
// The turns go through the procedures and the real `proposeWithModel`; the model is the stand-in.
import { grantTenantFeature, withConn } from '@erp/db/testing';
import type { IntakePlan, OpenItem, PlanField, PlanObject } from '@erp/intake';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AskModelInput,
  askModel,
  type MockStep,
  setMockFixtures,
} from '../../src/adapters/model.ts';
import { intakeAiHooks } from '../../src/intake/ai-map.ts';
import { PROPOSE_JOB } from '../../src/intake/store.ts';
import { runIntakePropose } from '../../src/jobs/intake-propose.ts';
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
  type Reply,
  refusalOf,
  sql,
  stageTables,
  type Tables,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

let ws: Workspace;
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
}, 120_000);

/** What the model says next; an answer without items when there is none. */
let turns: MockStep[] = [];
let sent: AskModelInput[] = [];
const defaults = { ...intakeAiHooks };
beforeEach(() => {
  turns = [];
  sent = [];
  Object.assign(intakeAiHooks, {
    ready: () => true,
    ask: (input: AskModelInput) => {
      sent.push(input);
      setMockFixtures([{ match: '', steps: [turns.shift() ?? answer()] }]);
      return askModel(input);
    },
  });
});
afterEach(() => {
  Object.assign(intakeAiHooks, defaults);
  setMockFixtures([]);
});

/** What the calls asked, a line a table: its name, whether its type was asked, the columns. */
const askedOf = (inputs: readonly AskModelInput[]): string[] =>
  inputs.flatMap(({ messages: [message] }) => {
    const text = message?.role === 'user' ? message.content : '';
    const [, json = ''] = /<file>\n(.*)\n<\/file>/.exec(text) ?? [];
    type Sent = { name: string; type: string; ask: { name: string }[] };
    return (JSON.parse(json).tables as Sent[]).map(
      ({ name, type, ask }) => `${name} ${type}: ${ask.map((column) => column.name).join(', ')}`,
    );
  });

// ---------- projects ----------

const as = (path: string, input: unknown) =>
  call(ws, ws.members.admin.session, `intake.${path}`, input);
const ok = (reply: Reply): Reply['data'] => {
  expect(reply.status, JSON.stringify(reply.data)).toBe(200);
  return reply.data;
};
const get = async (projectId: string) => ok(await as('plan.get', { projectId }));
const saving = (projectId: string, expectedVersion: number, plan: IntakePlan, more = {}) =>
  as('plan.save', { projectId, expectedVersion, plan, ...more });
const save = async (...given: Parameters<typeof saving>) => ok(await saving(...given));
const goOn = async (projectId: string, expectedVersion: number) =>
  ok(await as('plan.propose', { projectId, expectedVersion, useAi: true, goOn: true }));

/** The rules leave open: the order of `Joined`, `Weight`, `Blip` and the type of `odd`. */
const TABLES: Tables = {
  people: {
    Id: ['p1', 'p2', 'p3'],
    'First name': ['Ada', 'Bo', 'Cy'],
    'Last name': ['Ek', 'Lund', 'Berg'],
    Email: ['ada@example.com', 'bo@example.com', 'cy@example.com'],
    Joined: ['01/02/2024', '03/04/2024', '05/06/2024'],
    Weight: ['1,234', '2,345', '3,456'],
  },
  sales: {
    Name: ['Roof', 'Wall', 'Door'],
    Stage: ['New', 'Won', 'New'],
    Amount: ['1.50', '2.75', '3.25'],
    Currency: ['SEK', 'EUR', 'SEK'],
    Blip: ['1,234', '2,345', '3,456'],
  },
  odd: { Zork: ['a b', 'c d', 'e f'], Quux: ['g h', 'i j', 'k l'] },
};
const JOINED = 4;

/** A project with the plan of the rules, made by their job. */
async function proposed(tables = TABLES): Promise<{ projectId: string; plan: IntakePlan }> {
  const { projectId } = ok(await as('projects.create', { name: 'Old system' }));
  await stageTables(ws, projectId, tables);
  const { runId } = ok(await as('plan.propose', { projectId, expectedVersion: 0 }));
  await runIntakePropose(contextOf(PROPOSE_JOB, ws.db, { runId }));
  expect(ok(await as('runs.get', { projectId, runId })).state).toBe('done');
  return { projectId, plan: (await get(projectId)).plan };
}
/** The same after the model was asked about everything and settled nothing: its list is empty. */
async function askedOut(tables = TABLES): Promise<{ projectId: string; plan: IntakePlan }> {
  const made = await proposed(tables);
  while ((await goOn(made.projectId, 1)).stillToAsk.length > 0);
  sent = [];
  return made;
}

type Stored = Record<'open' | 'toAsk' | 'checks', unknown[]> & {
  plan: IntakePlan;
  version: number;
  settled: { table: string; column: string | null }[];
};
/** What the project holds, whatever a procedure says of it. */
const rowOf = async (projectId: string): Promise<Stored> =>
  (
    await sql<Stored>(
      ws,
      `select plan, plan_open as open, plan_to_ask as "toAsk", plan_checks as checks,
              plan_settled as settled, version
         from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    )
  )[0] as Stored;
const setList = (projectId: string, list: object[]) =>
  sql(
    ws,
    `update tenant.intake_projects set plan_to_ask = $3::jsonb
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId, JSON.stringify(list)],
  );
/** What is settled, as `table` and `table.column`. */
const settledOf = async (projectId: string): Promise<string[]> =>
  (await rowOf(projectId)).settled
    .map(({ table, column }) => (column === null ? table : `${table}.${column}`))
    .sort();

const tableOf = (plan: IntakePlan, table: string): PlanObject => {
  const object = plan.objects.find(({ source }) => source === table);
  if (!object) throw new Error(`no table ${table}`);
  return object;
};
/** A copy of the plan that `change` was done to. */
const changed = (plan: IntakePlan, change: (plan: IntakePlan) => void): IntakePlan => {
  const copy = structuredClone(plan);
  change(copy);
  return copy;
};
const drop = (plan: IntakePlan, table: string, column: string): void => {
  const object = tableOf(plan, table);
  object.fields = object.fields.filter(({ from }) => !('column' in from && from.column === column));
};
const without = (plan: IntakePlan, table: string) =>
  changed(plan, (next) => {
    next.objects = next.objects.filter(({ source }) => source !== table);
  });
const text = (column: string, fieldKey: string): PlanField => ({
  to: { fieldKey },
  from: { column },
  transform: { kind: 'text' },
  onError: 'skip_value',
});
const joined = (format = 'dd/MM/yyyy'): PlanField => ({
  to: { newField: { key: 'joined', type: 'date', label: 'Joined' } },
  from: { column: 'Joined' },
  transform: { kind: 'date', format },
  onError: 'skip_value',
});
/** `table` as records of another type, with these fields only. */
const retyped = (plan: IntakePlan, table: string, typeKey: string, ...fields: PlanField[]) =>
  changed(plan, (next) => {
    const object = { source: table, target: { typeKey }, match: { by: 'link' as const }, fields };
    next.objects = [...next.objects.filter(({ source }) => source !== table), object];
  });

const unmatched = (table: string, column: string): OpenItem => ({
  kind: 'column_unmatched',
  table,
  column,
});
const order = (table: string, column: string): OpenItem => ({ kind: 'date_order', table, column });
const typeless = (table: string): OpenItem => ({ kind: 'type_unknown', table });

// ---------- what stays open ----------

describe('a save that leaves something open', () => {
  it('a type given with open columns: read again they are there, and the model is asked', async () => {
    const { projectId, plan } = await askedOut();
    const before = await get(projectId);
    expect(before.stillToAsk).toEqual([]);
    const lead = retyped(plan, 'odd', 'lead', text('Zork', 'name'));
    const open = [unmatched('odd', 'Quux')];
    await save(projectId, 1, lead, { open });

    const read = await get(projectId);
    const others = before.open.filter(({ table }: OpenItem) => table !== 'odd');
    expect(read.open).toEqual([...others, ...open]);
    expect(read.stillToAsk).toEqual([{ table: 'odd', from: 0 }]);
    expect(await settledOf(projectId)).toEqual(['odd', 'odd.Zork']);

    turns = [answer(about('odd', [item('Quux', '', { to: 'newField', newFieldType: 'text' })]))];
    const answered = await goOn(projectId, 2);
    expect(askedOf(sent)).toEqual(['odd known: Quux']);
    expect(answered.taken).toEqual([{ table: 'odd', column: 'Quux' }]);
    expect(answered.dropped).toEqual([]);
    expect(answered.open).toEqual(others);
  });

  it('a table taken out with its type open: the model is asked for the type, and may give one', async () => {
    const { projectId, plan } = await askedOut();
    const saved = await save(projectId, 1, without(plan, 'sales'), { open: [typeless('sales')] });
    expect(saved.open).toContainEqual(typeless('sales'));
    expect(saved.stillToAsk).toEqual([{ table: 'sales', from: 0, type: true }]);
    // Neither the table nor what it lost, or every answer about it would be put back.
    expect(await settledOf(projectId)).toEqual([]);

    turns = [answer(about('sales', [item('Name', 'name')], 'company'))];
    const answered = await goOn(projectId, 2);
    expect(askedOf(sent)).toEqual([expect.stringMatching(/^sales open: Name, /)]);
    expect(answered.taken).toContainEqual({ table: 'sales', column: null });
    expect(tableOf(answered.plan, 'sales').target).toEqual({ typeKey: 'company' });
    const { settled, dropped } = answered;
    expect(settled).toEqual([]);
    expect(JSON.stringify(dropped)).not.toMatch(/settled_by_person|table_kept/);

    // Taken out without a word of it, it is settled, and nobody is asked.
    const plain = await askedOut();
    const out = await save(plain.projectId, 1, without(plain.plan, 'sales'));
    expect(out.stillToAsk).toEqual([]);
    expect(await settledOf(plain.projectId)).toContain('sales');
    await goOn(plain.projectId, 2);
    expect(sent).toHaveLength(0);
  });

  it('a column without its field: not settled, also when it was before', async () => {
    const { projectId, plan } = await proposed();
    const email = { table: 'people', column: 'Email' };
    await save(projectId, 1, plan, { checked: [email] });
    expect(await settledOf(projectId)).toEqual(['people.Email']);
    const less = changed(plan, (next) => drop(next, 'people', 'Email'));
    const open = [unmatched('people', 'Email')];
    // Also when it is said to be looked at: to leave it to the model is the later word.
    const saved = await save(projectId, 2, less, { open, checked: [email] });
    expect(saved.open).toContainEqual(open[0]);
    expect(await settledOf(projectId)).toEqual([]);
    turns = [answer(about('people', [item('Email', 'email', { transform: 'email' })]))];
    const answered = await goOn(projectId, 3);
    expect(answered.taken).toEqual([email]);
  });

  it('entries of the list keep their place and begin anew, and the notes stay on the first', async () => {
    const { projectId, plan } = await proposed();
    const done = { ai: true, dates: [{ table: 'people', columns: [JOINED, 0] }] };
    await setList(projectId, [
      { table: 'odd', from: 1, done },
      { table: 'people', from: 5 },
    ]);
    const next = changed(retyped(plan, 'odd', 'lead'), (now) => {
      drop(now, 'people', 'Email');
      drop(now, 'sales', 'Name');
    });
    const open = [unmatched('sales', 'Name'), unmatched('people', 'Email')];
    const saved = await save(projectId, 1, next, { open: [...open, unmatched('odd', 'Zork')] });
    expect(saved.stillToAsk).toEqual([
      { table: 'odd', from: 0, done },
      { table: 'people', from: 0 },
      { table: 'sales', from: 0 },
    ]);
  });

  it('nothing of a table that the same save leaves out on purpose goes to the model', async () => {
    const { projectId, plan } = await proposed();
    const saved = await save(projectId, 1, without(plan, 'sales'), {
      open: [typeless('sales')],
      checked: [{ table: 'sales', column: null }],
    });
    expect(saved.open).toContainEqual(typeless('sales'));
    expect(JSON.stringify(saved.stillToAsk)).not.toContain('sales');
    expect(await settledOf(projectId)).toContain('sales');
  });
});

describe('an order of day and month nobody answered', () => {
  const people = (plan: IntakePlan, format?: string) =>
    retyped(plan, 'people', 'lead', text('Last name', 'name'), joined(format));
  const open = [order('people', 'Joined')];

  it('is open and not settled, and the model may turn it round', async () => {
    const { projectId, plan } = await askedOut();
    const saved = await save(projectId, 1, people(plan), { open });
    expect(saved.open.filter(({ kind }: OpenItem) => kind === 'date_order')).toEqual(open);
    expect(await settledOf(projectId)).not.toContain('people.Joined');
    expect(await settledOf(projectId)).toContain('people.Last name');
    const turned = { to: 'newField', transform: 'date', format: 'MM/dd/yyyy' } as const;
    turns = [answer(about('people', [item('Joined', '', turned)]))];
    const answered = await goOn(projectId, 2);
    expect(answered.taken).toEqual([{ table: 'people', column: 'Joined' }]);
    expect(answered.open).not.toContainEqual(open[0]);
  });

  it('without `open` it is settled with the type, and with `checked` it is agreed to', async () => {
    const plain = await proposed();
    await save(plain.projectId, 1, people(plain.plan));
    expect(await settledOf(plain.projectId)).toContain('people.Joined');

    const { projectId, plan } = await askedOut();
    const checked = [{ table: 'people', column: 'Joined' }];
    const saved = await save(projectId, 1, people(plan), { open, checked });
    expect(saved.open).not.toContainEqual(open[0]);
    expect(saved.stillToAsk).toEqual([]);
    expect(await settledOf(projectId)).toContain('people.Joined');
  });

  it('is asked again although the model answered it before', async () => {
    const { projectId, plan } = await proposed();
    const dates = (...columns: number[]) => ({
      done: { ai: true, dates: [{ table: 'people', columns }] },
    });
    await setList(projectId, [{ table: 'sales', from: 3, ...dates(0, JOINED) }]);
    const saved = await save(projectId, 1, people(plan), { open });
    expect(saved.stillToAsk).toEqual([
      { table: 'sales', from: 3, ...dates(0) },
      { table: 'people', from: 0 },
    ]);
    await goOn(projectId, 2);
    expect(askedOf(sent).join()).toMatch(/people known: .*Joined/);
    // With no other note the entry has none.
    const other = await proposed();
    const list = [{ table: 'sales', from: 3, done: { dates: dates(JOINED).done.dates } }];
    await setList(other.projectId, list);
    const again = await save(other.projectId, 1, people(other.plan), { open });
    expect(again.stillToAsk[0]).toEqual({ table: 'sales', from: 3 });
  });
});

// ---------- another try ----------

describe('another try of what is open already', () => {
  it('a table: it is asked about again, the item stands once and nothing is settled', async () => {
    const { projectId, plan } = await askedOut();
    const before = await get(projectId);
    expect(before.open).toContainEqual(typeless('odd'));
    const saved = await save(projectId, 1, plan, { open: [typeless('odd'), typeless('odd')] });
    const stillToAsk = [{ table: 'odd', from: 0, type: true }];
    expect(saved).toEqual({ ...before, planVersion: 2, stillToAsk });
    expect(await settledOf(projectId)).toEqual([]);
    turns = [answer(about('odd', [item('Zork', 'name')], 'lead'))];
    const answered = await goOn(projectId, 2);
    expect(askedOf(sent)).toEqual(['odd open: Zork, Quux']);
    expect(answered.taken).toContainEqual({ table: 'odd', column: null });
  });

  it('one left out on purpose, and a column agreed to: the model may answer them now', async () => {
    const { projectId, plan } = await askedOut();
    const weight = { table: 'people', column: 'Weight' };
    await save(projectId, 1, plan, { checked: [{ table: 'odd', column: null }, weight] });
    expect(await settledOf(projectId)).toEqual(['odd', 'people.Weight']);
    const open = [typeless('odd'), unmatched('people', 'Weight')];
    await save(projectId, 2, plan, { open });
    expect(await settledOf(projectId)).toEqual([]);
    turns = [answer(about('people', [item('Weight', 'job_title')]), about('odd', [], 'lead'))];
    const answered = await goOn(projectId, 3);
    expect(answered.dropped).toEqual([]);
    expect(answered.taken).toEqual(
      expect.arrayContaining([weight, { table: 'odd', column: null }]),
    );
  });
});

describe('another try of a table that was left out whole', () => {
  it('its columns are not settled any more either, but for one left out by itself', async () => {
    const { projectId, plan } = await askedOut();
    const blip = { table: 'sales', column: 'Blip' };
    await save(projectId, 1, plan, { checked: [blip] });
    const out = without(plan, 'sales');
    const open = [typeless('sales')];
    await save(projectId, 2, out, { open, checked: [{ table: 'sales', column: null }] });
    expect(await settledOf(projectId)).toEqual([
      'sales',
      'sales.Amount',
      'sales.Blip',
      'sales.Currency',
      'sales.Name',
      'sales.Stage',
    ]);
    await save(projectId, 3, out, { open });
    expect(await settledOf(projectId)).toEqual(['sales.Blip']);

    turns = [answer(about('sales', [], 'deal'))];
    const answered = await goOn(projectId, 4);
    expect(answered.taken).toContainEqual({ table: 'sales', column: null });
    expect(tableOf(answered.plan, 'sales').fields.length).toBeGreaterThan(0);
    const back = answered.dropped.filter(({ code }: { code: string }) =>
      ['settled_by_person', 'table_kept'].includes(code),
    );
    expect(back.filter(({ column }: { column: string | null }) => column !== 'Blip')).toEqual([]);
  });
});

// ---------- new fields nobody settled ----------

describe('new fields nobody settled', () => {
  /** The rules leave nothing open here; of `Shoe size` and `Locker` they make new fields. */
  const NEW: Tables = {
    people: {
      Id: ['p1', 'p2', 'p3'],
      'First name': ['Ada', 'Bo', 'Cy'],
      'Last name': ['Ek', 'Lund', 'Berg'],
      Email: ['ada@example.com', 'bo@example.com', 'cy@example.com'],
      'Shoe size': ['41.5', '42.5', '43.5'],
      Locker: ['by the door', 'upstairs', 'none'],
    },
  };
  const LIST = [{ table: 'people', from: 0 }];
  /** The table is on the list, as it is beside another one that left something open. */
  const listed = async (tables = NEW) => {
    const made = await proposed(tables);
    expect((await rowOf(made.projectId)).open).toEqual([]);
    await setList(made.projectId, LIST);
    return made;
  };
  const again = { open: [unmatched('people', 'Locker')] };
  const at = (column: string) => ({ table: 'people', column });
  const tableAsked = ['people known: Shoe size, Locker'];
  const NO = 'VALIDATION open.0:unknown_open';

  it('another try after a failed turn: the model is asked, and nothing is open or settled', async () => {
    const { projectId, plan } = await listed();
    turns = [{ refusal: true }];
    const failed = await goOn(projectId, 1);
    expect(failed.dropped).toEqual([{ table: 'people', column: null, code: 'not_finished' }]);
    expect(failed.stillToAsk).toEqual([]);

    const saved = await save(projectId, 1, plan, again);
    expect(saved).toMatchObject({ open: [], stillToAsk: LIST, settled: [] });
    expect(await rowOf(projectId)).toMatchObject({ plan, open: [], toAsk: LIST, settled: [] });
    sent = [];
    turns = [answer(about('people', [item('Locker', 'job_title')]))];
    const answered = await goOn(projectId, 2);
    expect(askedOf(sent)).toEqual(tableAsked);
    expect(answered).toMatchObject({ taken: [at('Locker')], dropped: [], open: [] });
  });

  it('beside a change of another column, which alone is settled', async () => {
    const { projectId, plan } = await askedOut(NEW);
    const less = changed(plan, (next) => drop(next, 'people', 'Email'));
    const saved = await save(projectId, 1, less, again);
    expect(saved).toMatchObject({ open: [], stillToAsk: LIST });
    expect(await settledOf(projectId)).toEqual(['people.Email']);
  });

  it('no other try of one that is settled, by itself or with a type', async () => {
    const { projectId, plan } = await askedOut(NEW);
    await save(projectId, 1, plan, { checked: [at('Locker')] });
    const before = await rowOf(projectId);
    expect(refusalOf(await saving(projectId, 2, plan, again))).toBe(NO);
    expect(await rowOf(projectId)).toEqual(before);
    // The other one nobody settled.
    const other = { open: [unmatched('people', 'Shoe size')] };
    expect(await save(projectId, 2, plan, other)).toMatchObject({ stillToAsk: LIST });

    const typed = await askedOut(NEW);
    const fields = tableOf(typed.plan, 'people').fields.filter(({ to }) => 'newField' in to);
    const lead = retyped(typed.plan, 'people', 'lead', ...fields);
    await save(typed.projectId, 1, lead);
    expect((await get(typed.projectId)).settled).toContainEqual(
      expect.objectContaining({ ...at('Locker'), withType: true }),
    );
    expect(refusalOf(await saving(typed.projectId, 2, lead, again))).toBe(NO);
  });

  it('nor of a column that a field of the type reads, or that the save changes', async () => {
    const { projectId, plan } = await askedOut(NEW);
    const before = await rowOf(projectId);
    const of = (column: string) => ({ open: [unmatched('people', column)] });
    expect(refusalOf(await saving(projectId, 1, plan, of('Email')))).toBe(NO);
    // Another new field of the same column, and one more field that reads it.
    const named = changed(plan, (next) => {
      for (const { to, from } of tableOf(next, 'people').fields) {
        const isLocker = 'column' in from && from.column === 'Locker';
        if (isLocker && 'newField' in to) to.newField.label = 'Cupboard';
      }
    });
    expect(refusalOf(await saving(projectId, 1, named, again))).toBe(NO);
    const twice = changed(plan, (next) => {
      tableOf(next, 'people').fields.push(text('Locker', 'job_title'));
    });
    expect(refusalOf(await saving(projectId, 1, twice, again))).toBe(NO);
    expect(refusalOf(await saving(projectId, 1, plan, { open: [order('people', 'Locker')] }))).toBe(
      NO,
    );
    expect(await rowOf(projectId)).toEqual(before);
  });

  it('a change of another column keeps the list; the last of them settled empties it', async () => {
    const { projectId, plan } = await listed();
    const less = changed(plan, (next) => drop(next, 'people', 'Email'));
    expect(await save(projectId, 1, less)).toMatchObject({ open: [], stillToAsk: LIST });
    const one = await save(projectId, 2, less, { checked: [at('Shoe size')] });
    expect(one.stillToAsk).toEqual(LIST);
    turns = [answer(about('people', []))];
    await goOn(projectId, 3);
    // The question goes by the plan; an answer about what is settled is put back (`settled.test.ts`).
    expect(askedOf(sent)).toEqual(['people known: Email, Shoe size, Locker']);

    await setList(projectId, LIST);
    const last = await save(projectId, 3, less, { checked: [at('Locker')] });
    expect(last).toMatchObject({ open: [], stillToAsk: [] });
  });

  it('one that gets a field of the type is new no more', async () => {
    const { projectId, plan } = await listed();
    const mapped = changed(plan, (next) => {
      drop(next, 'people', 'Shoe size');
      drop(next, 'people', 'Locker');
      tableOf(next, 'people').fields.push(text('Locker', 'job_title'));
    });
    expect((await save(projectId, 1, mapped)).stillToAsk).toEqual([]);
  });

  it('a table that is stale, gone or taken out keeps nothing, nor does an entry of another form', async () => {
    const { projectId, plan } = await listed();
    const other = async (version: number, ...entries: unknown[]) => {
      await setList(projectId, entries as object[]);
      return (await save(projectId, version, plan)).stillToAsk;
    };
    expect(await other(1, { table: 'gone', from: 0 }, ...LIST)).toHaveLength(2);
    expect(await other(2, { table: 'gone', from: 0 })).toEqual([]);
    expect(await other(3, { table: 5, from: 0 }, { table: 'people' }, 'people', null)).toEqual([]);
    await sql(
      ws,
      `update tenant.intake_objects set state = 'stale'
        where tenant_id = $1::uuid and project_id = $2::uuid and object_key = 'people'`,
      [projectId],
    );
    await setList(projectId, LIST);
    expect((await save(projectId, 4, without(plan, 'people'))).stillToAsk).toEqual([]);
  });

  it('the save that answers the last question empties the list, as it always did', async () => {
    const { 'Shoe size': _, ...others } = NEW.people ?? {};
    const tables = { people: { ...others, Joined: TABLES.people?.Joined ?? [] } };
    const { projectId, plan } = await proposed(tables);
    const joinedOpen = [order('people', 'Joined')];
    expect(await rowOf(projectId)).toMatchObject({ open: joinedOpen, toAsk: LIST });
    const checked = [at('Joined')];
    // Named for another try in the same save, the list stays all the same.
    const kept = await save(projectId, 1, plan, { checked, ...again });
    expect(kept).toMatchObject({ open: [], stillToAsk: LIST });
    const plain = await proposed(tables);
    const answered = await save(plain.projectId, 1, plain.plan, { checked });
    expect(answered).toMatchObject({ open: [], stillToAsk: [] });
  });
});

// ---------- refusals ----------

describe('refuses what is no question of the save, and saves nothing', () => {
  const NO = 'VALIDATION open.0:unknown_open';
  const mine = (plan: IntakePlan) =>
    changed(plan, (next) => {
      drop(next, 'people', 'Email');
      tableOf(next, 'people').fields.push(joinedAgain);
      delete tableOf(next, 'people').sourceId;
    });
  const joinedAgain: PlanField = { ...text('Weight', 'job_title') };

  it.each<[string, object]>([
    ['a table the project does not have', typeless('gone')],
    ['a column of a table it does not have', unmatched('gone', 'Email')],
    ['a column the table does not have', unmatched('people', 'Gone')],
    ['a column that keeps its field', unmatched('people', 'First name')],
    ['an order of a column that is only the own id', order('people', 'Id')],
    ['a column that gives a currency', unmatched('sales', 'Currency')],
    ['a table that has a type', typeless('people')],
    ['a column that a field reads now', unmatched('people', 'Weight')],
    [
      'a reference in a column that a field reads',
      { ...unmatched('people', 'Weight'), kind: 'reference_unresolved' },
    ],
    ['an order of a column no date field reads', order('people', 'Email')],
    ['an order of a text', order('people', 'Weight')],
    ['another kind', { kind: 'signs', table: 'people', column: 'Email' }],
    ['a kind of every object', { kind: 'constructor', table: 'people', column: 'Email' }],
    ['a column without its name', { kind: 'column_unmatched', table: 'people' }],
  ])('%s', async (_, one) => {
    const { projectId, plan } = await shared();
    const before = await rowOf(projectId);
    expect(refusalOf(await saving(projectId, 1, mine(plan), { open: [one] }))).toBe(NO);
    expect(await rowOf(projectId)).toEqual(before);
  });

  let made: ReturnType<typeof proposed> | undefined;
  const shared = () => {
    made ??= proposed();
    return made;
  };

  it('each by its place, beside one that is right, which alone is saved', async () => {
    const { projectId, plan } = await shared();
    const right = unmatched('people', 'Email');
    const open = [typeless('gone'), right, unmatched('sales', 'Name')];
    expect(refusalOf(await saving(projectId, 1, mine(plan), { open }))).toBe(
      'VALIDATION open.0:unknown_open open.2:unknown_open',
    );
    expect((await save(projectId, 1, mine(plan), { open: [right] })).open).toContainEqual(right);
  });

  it('a column that is the own id, though no field reads it', async () => {
    const { projectId, plan } = await proposed();
    const next = changed(retyped(plan, 'odd', 'lead'), (now) => {
      tableOf(now, 'odd').sourceId = 'Zork';
    });
    const open = [unmatched('odd', 'Zork')];
    expect(refusalOf(await saving(projectId, 1, next, { open }))).toBe(NO);
  });

  it('what is true of the plan, but not changed by this save nor open any more', async () => {
    const { projectId, plan } = await proposed();
    const out = changed(plan, (next) => drop(next, 'people', 'Email'));
    const checked = [{ table: 'people', column: 'Joined' }];
    const { open } = await save(projectId, 1, out, { checked });
    const gone = [order('people', 'Joined'), unmatched('people', 'Email')];
    for (const one of gone) expect(open).not.toContainEqual(one);
    const before = await rowOf(projectId);
    // Also beside a change of another column and of another table.
    const next = changed(retyped(out, 'odd', 'lead'), (now) => drop(now, 'people', 'First name'));
    for (const now of [out, next]) {
      expect(refusalOf(await saving(projectId, 2, now, { open: gone }))).toBe(
        'VALIDATION open.0:unknown_open open.1:unknown_open',
      );
    }
    expect(await rowOf(projectId)).toEqual(before);
  });

  it('a table that cannot be imported now, and one read since that was never open', async () => {
    const { projectId, plan } = await proposed();
    await sql(
      ws,
      `update tenant.intake_objects set state = 'stale'
        where tenant_id = $1::uuid and project_id = $2::uuid and object_key = 'odd'`,
      [projectId],
    );
    expect(refusalOf(await saving(projectId, 1, plan, { open: [typeless('odd')] }))).toBe(NO);
    await sql(
      ws,
      `update tenant.intake_objects set state = 'ready'
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    );
    await sql(
      ws,
      `update tenant.intake_projects set plan_open = '[]'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    expect(refusalOf(await saving(projectId, 1, plan, { open: [typeless('odd')] }))).toBe(NO);
  });

  it('more of them than a plan has columns', async () => {
    const { projectId, plan } = await proposed();
    const open = Array.from({ length: 10_001 }, () => typeless('odd'));
    expect((await saving(projectId, 1, plan, { open })).status).not.toBe(200);
    expect((await get(projectId)).planVersion).toBe(1);
  });
});

// ---------- without `open` ----------

describe('a save without `open`', () => {
  it('writes what it always wrote: the list, the questions and what is settled', async () => {
    const list = [
      { table: 'people', from: 2, done: { ai: true, dates: [{ table: 'people', columns: [4] }] } },
      { table: 'gone', from: 1 },
      { table: 'odd', from: 0, type: true },
    ];
    for (const more of [{}, { open: [] }]) {
      const { projectId, plan } = await proposed();
      const before = await rowOf(projectId);
      expect(before.open).toEqual([
        order('people', 'Joined'),
        unmatched('people', 'Weight'),
        unmatched('sales', 'Blip'),
        typeless('odd'),
      ]);
      await setList(projectId, list);
      // Its order, another field, a column left out, a table given a type.
      const next = changed(retyped(plan, 'odd', 'lead', text('Zork', 'name')), (now) => {
        drop(now, 'people', 'Email');
        tableOf(now, 'people').fields.push(text('Weight', 'job_title'));
      });
      const checked = [{ table: 'people', column: 'Joined' }];
      await save(projectId, 1, next, { checked, ...more });
      const { settled, ...row } = await rowOf(projectId);
      expect(row).toEqual({
        plan: next,
        open: [unmatched('sales', 'Blip')],
        toAsk: list,
        checks: [],
        version: 2,
      });
      expect(settled.map(({ table, column }) => [table, column])).toEqual([
        ['people', 'Email'],
        ['people', 'Weight'],
        ['odd', null],
        ['odd', 'Zork'],
        ['people', 'Joined'],
      ]);
      // With nothing open the list is emptied.
      const all = changed(next, (now) => {
        tableOf(now, 'sales').fields.push(text('Blip', 'description'));
      });
      await save(projectId, 2, all, more);
      expect(await rowOf(projectId)).toMatchObject({ open: [], toAsk: [] });
    }
  });
});
