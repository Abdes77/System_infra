// `intake.plan.suggest` (TIMPSCS02; autobuild/SPEC.md Q40.729): how a table is read as records of
// another type, and a column for another field. First that what the rules proposed comes back the same
// (KIMP60), then the call on real rows: its answers can be saved as they are, it writes nothing, and it
// reads no more than it must. What it refuses is `suggest-refusals.test.ts`; who may not learn what,
// `isolation/intake-cases/suggest.ts`; the time, `suggest.slow.test.ts`.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  detectColumns,
  loadDictionary,
  type PlanObject,
  proposePlan,
  type TargetType,
} from '@erp/intake';
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXTURES, toTable } from '../../../intake/test/fixtures/index.ts';
import { TARGETS } from '../../../intake/test/fixtures/targets.ts';
import { checkPlan, TURN_BYTES_MAX } from '../../src/intake/plan.ts';
import type { RowsRead } from '../../src/intake/store.ts';
import {
  type SuggestInput,
  suggest,
  suggestColumn,
  suggestTable,
} from '../../src/intake/suggest.ts';
import { loadIntakeMapCases } from '../ai-eval/case.ts';
import { intakeMapInput } from '../ai-eval/intake-map-checks.ts';
import type { Workspace } from '../procedures/support.ts';
import {
  caller,
  FIRM_NAMES,
  field,
  object,
  planOf,
  projectRow,
  stageMany,
  suggestWorkspace,
  TABLES,
} from './suggest-support.ts';
import { logOf, sql, type Tables } from './support.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await suggestWorkspace();
}, 120_000);
const { as, project, save, suggest: ask } = caller(() => ws);

// ---------- KIMP60 ----------

type Case = Pick<
  ReturnType<typeof intakeMapInput>,
  'tables' | 'targets' | 'dictionary' | 'hints'
> & { id: string };

/** Asks every field of the rules' plan again; how many there were, and how many came back the same. */
function askedAgain({ id, tables, targets, dictionary, hints }: Case) {
  const { plan, open } = proposePlan({ tables, targets, dictionary, hints });
  let same = 0;
  const objects = plan.objects.map((of): PlanObject => {
    const own = tables.find(({ table }) => table.name === of.source) as Case['tables'][number];
    const others = tables.filter((one) => one !== own);
    const target = targets.find(({ key }) => 'typeKey' in of.target && key === of.target.typeKey);
    const fields = of.fields.map((made) => {
      const column = 'column' in made.from ? made.from.column : '';
      const isOpen = open.some(
        (item) => item.kind === 'date_order' && item.table === of.source && item.column === column,
      );
      const { transform } = made;
      const pattern = 'format' in transform ? transform.format : '';
      const answer = suggestColumn(
        { own, others, isWhole: true },
        target as TargetType,
        { column, to: made.to, ...(isOpen && { answers: { dateFormat: pattern } }) },
        plan,
        { dictionary, hints },
      );
      expect(answer, `${id}: ${of.source}, ${column}`).toEqual({ field: made, open: [] });
      same += 1;
      return 'field' in answer ? answer.field : made;
    });
    return { ...of, fields };
  });
  const checked = checkPlan({
    plan: { version: 1, objects },
    objects: tables.map(({ table }) => ({ key: table.name, columns: table.columns })),
    targets,
  });
  expect(
    checked.issues.filter(({ level }) => level === 'error'),
    id,
  ).toEqual([]);
  return { fields: plan.objects.reduce((sum, of) => sum + of.fields.length, 0), same };
}

describe('KIMP60', () => {
  it('each field the rules proposed, asked for again, is the same', () => {
    const cases = loadIntakeMapCases();
    const folder = join(import.meta.dirname, '../ai-eval/cases/intake-map');
    expect(cases).toHaveLength(readdirSync(folder).filter((name) => /\.json$/.test(name)).length);
    let [fields, same] = [0, 0];
    for (const one of cases) {
      const counted = askedAgain({ id: one.id, ...intakeMapInput(one) });
      fields += counted.fields;
      same += counted.same;
    }
    process.stdout.write(`KIMP60 fields=${fields} same=${same}\n`);
    expect(same).toBe(fields);
    expect(fields).toBeGreaterThan(300);
  });

  it('and so is a whole table, of the fixtures too', () => {
    const dictionary = loadDictionary(['en', 'sv']);
    const cases: Case[] = [
      ...loadIntakeMapCases().map((one) => ({ id: one.id, ...intakeMapInput(one) })),
      ...FIXTURES.map((fixture) => {
        const table = toTable(fixture);
        const hints = { defaultCountry: 'SE', defaultCurrency: 'SEK', zone: 'Europe/Stockholm' };
        const tables = [{ table, profiles: detectColumns(table) }];
        return { id: fixture.id, tables, targets: TARGETS, dictionary, hints };
      }),
    ];
    let asked = 0;
    for (const { id, tables, targets, dictionary: words, hints } of cases) {
      const { plan, open } = proposePlan({ tables, targets, dictionary: words, hints });
      for (const of of plan.objects) {
        const own = tables.find(({ table }) => table.name === of.source) as Case['tables'][number];
        const target = targets.find(
          ({ key }) => 'typeKey' in of.target && key === of.target.typeKey,
        );
        const answer = suggestTable(
          { own, others: tables.filter((one) => one !== own), isWhole: true },
          target as TargetType,
          { targets, plan },
          { dictionary: words, hints },
        );
        const left = open.filter(({ table }) => table === of.source);
        expect(answer, `${id}: ${of.source}`).toEqual({ object: of, open: left });
        asked += 1;
      }
    }
    expect(asked).toBeGreaterThan(30);
  });
});

// ---------- a whole table ----------

const PEOPLE = 'people';
const FIRMS = 'firms';
const BY_NAME = { kind: 'reference', object: FIRMS, by: { column: 'Name' } } as const;
const BY_EMAIL = { kind: 'reference', object: PEOPLE, by: { column: 'Email' } } as const;
/** Firms by their name, and nothing of their main contact. */
const firms = (...more: PlanObject['fields']) =>
  object(FIRMS, 'company', [field('name', 'Name'), ...more], 'Id');
const people = (...more: PlanObject['fields']) =>
  object(PEOPLE, 'contact', [field('last_name', 'Last name'), ...more], 'Id');
const fieldOf = (of: PlanObject, column: string) =>
  of.fields.find(({ from }) => 'column' in from && from.column === column);

describe('a whole table', () => {
  it('without a plan, and then beside it: each answer is saved as it is', async () => {
    const projectId = await project();
    const first = await ask(projectId, { expectedVersion: 0, table: FIRMS, typeKey: 'company' });
    expect(first).toMatchObject({
      planVersion: 0,
      isWhole: true,
      // No table of people is in a plan yet, so nothing can lead to one.
      open: [{ kind: 'reference_unresolved', table: FIRMS, column: 'Main contact' }],
      object: { source: FIRMS, target: { typeKey: 'company' }, sourceId: 'Id' },
    });
    await save(projectId, 0, planOf(first.object));

    const second = await ask(projectId, { expectedVersion: 1, table: PEOPLE, typeKey: 'contact' });
    expect(second.planVersion).toBe(1);
    expect(second.open).toEqual([{ kind: 'date_order', table: PEOPLE, column: 'Joined' }]);
    expect(fieldOf(second.object, 'Company')).toEqual(field('company', 'Company', BY_NAME));
    const saved = await as('plan.save', {
      projectId,
      expectedVersion: 1,
      plan: planOf(first.object, second.object),
      open: second.open,
    });
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    expect(saved.data.open).toEqual(second.open);
  });

  it('is what the proposal of the project makes of it, held against the other type', async () => {
    const projectId = await project(TABLES, planOf(firms(), people()));
    const { object: lead } = await ask(projectId, {
      expectedVersion: 1,
      table: PEOPLE,
      typeKey: 'lead',
    });
    expect(lead.target).toEqual({ typeKey: 'lead' });
    expect(fieldOf(lead, 'Email')).toEqual(field('email', 'Email', { kind: 'email' }));
    // A lead has no company: that becomes a new field.
    expect(fieldOf(lead, 'Company')?.to).toMatchObject({ newField: { type: 'text' } });
  });

  it('the key of a new field is shared with the same one of the type, and else the next free', async () => {
    const more = { Id: ['x1', 'x2', 'x3'], 'Shoe size': ['big', 'small', 'big'] };
    const same = { Id: ['y1', 'y2', 'y3'], 'Shoe size': ['36.5', '37.5', '38.5'] };
    const tables = { ...TABLES, more, same };
    const made = await project(tables, planOf(firms()));
    const input = { expectedVersion: 1, table: PEOPLE, typeKey: 'contact' };
    const { object: own } = await ask(made, input);
    const size = (of: PlanObject) => fieldOf(of, 'Shoe size')?.to;
    expect(size(own)).toEqual({
      newField: { key: 'shoe_size', type: 'number', label: 'Shoe size' },
    });
    await save(made, 1, planOf(firms(), own));
    const other = await ask(made, { expectedVersion: 2, table: 'more', typeKey: 'contact' });
    expect(size(other.object)).toMatchObject({ newField: { key: 'shoe_size_2' } });
    const again = await ask(made, { expectedVersion: 2, table: 'same', typeKey: 'contact' });
    expect(size(again.object)).toEqual(size(own));
    // Its own field of before is in nobody's way.
    const self = await ask(made, { ...input, expectedVersion: 2 });
    expect(self.object).toEqual(own);
    await save(made, 2, planOf(firms(), own, other.object, again.object));
  });
});

describe('a circle of references', () => {
  const leads = field('x_main_contact', 'Main contact', BY_EMAIL);
  const OPEN = [{ kind: 'reference_unresolved', table: PEOPLE, column: 'Company' }];
  const column = { table: PEOPLE, column: 'Company', to: { fieldKey: 'company' } };

  it('is left out of a table and stands open; without the other half it is a field', async () => {
    const closed = await project(TABLES, planOf(firms(leads), people()));
    const table = { expectedVersion: 1, table: PEOPLE, typeKey: 'contact' };
    const answer = await ask(closed, table);
    expect(fieldOf(answer.object, 'Company')).toBeUndefined();
    expect(answer.open).toEqual([...OPEN, { ...OPEN[0], kind: 'date_order', column: 'Joined' }]);
    await save(closed, 1, planOf(firms(leads), answer.object));

    const free = await project(TABLES, planOf(firms(), people()));
    expect(fieldOf((await ask(free, table)).object, 'Company')).toMatchObject({
      transform: BY_NAME,
    });
  });

  it('is asked for a column, also when the person named the table', async () => {
    const closed = await project(TABLES, planOf(firms(leads), people()));
    const reference = { table: FIRMS, by: { column: 'Name' } };
    const wanted = { ask: 'reference', planVersion: 1, isWhole: true, open: OPEN };
    expect(await ask(closed, { expectedVersion: 1, ...column })).toEqual(wanted);
    expect(await ask(closed, { expectedVersion: 1, ...column, answers: { reference } })).toEqual(
      wanted,
    );
    const free = await project(TABLES, planOf(firms(), people()));
    for (const answers of [undefined, { reference }]) {
      expect(await ask(free, { expectedVersion: 1, ...column, answers })).toEqual({
        field: field('company', 'Company', BY_NAME),
        planVersion: 1,
        isWhole: true,
        open: [],
      });
    }
  });
});

// ---------- one column ----------

describe('one column', () => {
  const joined = {
    expectedVersion: 1,
    table: PEOPLE,
    column: 'Joined',
    to: { newField: { key: 'wish_77', type: 'date', label: 'Member since' } },
  } as const;
  let made: Promise<string> | undefined;
  const planned = () => {
    made ??= project(TABLES, planOf(firms(), people()));
    return made;
  };

  it('dates with two readings are a question until the order is said', async () => {
    const projectId = await planned();
    const open = [{ kind: 'column_unmatched', table: PEOPLE, column: 'Joined' }];
    expect(await ask(projectId, joined)).toEqual({
      ask: 'date_order',
      planVersion: 1,
      isWhole: true,
      open,
    });
    for (const format of ['dd/MM/yyyy', 'MM/dd/yyyy']) {
      const { field: read } = await ask(projectId, { ...joined, answers: { dateFormat: format } });
      // The key is the caller's: the page knows its wish by it.
      expect(read).toEqual(field(joined.to, 'Joined', { kind: 'date', format }));
    }
    expect(
      await ask(projectId, { ...joined, answers: { dateFormat: 'yyyy-MM-dd' } }),
    ).toMatchObject({ ask: 'date_order', open });
  });

  it('what cannot be read says so, and the owner is found by an address', async () => {
    const projectId = await planned();
    const at = { expectedVersion: 1, table: PEOPLE };
    const to = { system: 'ownerId' } as const;
    const user = { kind: 'user', by: 'email' } as const;
    expect(await ask(projectId, { ...at, column: 'Email', to })).toMatchObject({
      field: field(to, 'Email', user),
    });
    expect(await ask(projectId, { ...at, column: 'Last name', to })).toMatchObject({
      cannot: 'not_readable',
      open: [{ kind: 'column_unmatched', table: PEOPLE, column: 'Last name' }],
    });
    const file = { newField: { key: 'files', type: 'attachment' as const, label: 'Files' } };
    expect(await ask(projectId, { ...at, column: 'Email', to: file })).toMatchObject({
      cannot: 'type_not_supported',
    });
  });

  it('that a field reads together with another is answered like any other', async () => {
    const name = {
      ...field('first_name', 'First name'),
      from: { columns: ['First name', 'Last name'], join: ' ' },
    };
    const projectId = await project(TABLES, planOf(object(PEOPLE, 'contact', [name], 'Id')));
    const at = { expectedVersion: 1, table: PEOPLE, column: 'Last name' };
    expect(await ask(projectId, { ...at, to: { fieldKey: 'last_name' } })).toMatchObject({
      field: field('last_name', 'Last name'),
    });
  });

  it('of a table of a new type: a new field and the owner are answered', async () => {
    const target = { newType: { key: 'member', label: 'Member' } };
    const own = object(PEOPLE, target, [], 'Id');
    const projectId = await project(TABLES, planOf(own));
    const at = { expectedVersion: 1, table: PEOPLE };
    const size = { newField: { key: 'size', type: 'number' as const, label: 'Size' } };
    const asked = [
      await ask(projectId, { ...at, column: 'Shoe size', to: size }),
      await ask(projectId, { ...at, column: 'Email', to: { system: 'ownerId' } }),
    ];
    expect(asked.map((one) => one.field)).toEqual([
      field(size, 'Shoe size', { kind: 'number', decimal: '.' }),
      field({ system: 'ownerId' }, 'Email', { kind: 'user', by: 'email' }),
    ]);
    await save(projectId, 1, planOf({ ...own, fields: asked.map((one) => one.field) }));
  });
});

// ---------- what is read ----------

/** Asks as the administrator does, past the procedure: with another cap, and told what was read. */
async function counted(input: SuggestInput, workMax?: number) {
  const { targets } = (await as('plan.get', { projectId: input.projectId })).data;
  const read: RowsRead[] = [];
  const answer = await suggest(
    { db: ws.db, userId: ws.members.admin.userId, targets, config: { recordTypes: [] } },
    input,
    { ...(workMax !== undefined && { workMax }), count: (one) => read.push(one) },
  ).catch((error: { issues?: unknown }) => ({ issues: error.issues ?? error }));
  return { answer, read };
}

describe('what is read', () => {
  it('nothing is written: no row of the project, no entry and no event', async () => {
    const projectId = await project(TABLES, planOf(firms(), people()));
    await sql(
      ws,
      `update tenant.intake_projects set touched_at = now() - interval '3 days'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    const before = [await projectRow(ws, projectId), await logOf(ws)];
    await ask(projectId, { expectedVersion: 1, table: PEOPLE, typeKey: 'lead' });
    const column = { expectedVersion: 1, table: PEOPLE, column: 'Company' };
    await ask(projectId, { ...column, to: { fieldKey: 'company' } });
    await ask(projectId, { ...column, to: { system: 'ownerId' } });
    expect([await projectRow(ws, projectId), await logOf(ws)]).toEqual(before);
  });

  it('only the table and, for a reference, the tables of its type that can be imported', async () => {
    const one = { Name: FIRM_NAMES };
    const tables: Tables = { ...TABLES, stale: one, shops: one, deals: one, nobody: one };
    const company = (source: string) => object(source, 'company', [field('name', 'Name')]);
    const projectId = await project(
      tables,
      planOf(
        firms(),
        people(),
        company('stale'),
        company('shops'),
        object('deals', 'deal', [field('name', 'Name')]),
      ),
    );
    await sql(
      ws,
      `update tenant.intake_objects set state = 'stale'
        where tenant_id = $1::uuid and project_id = $2::uuid and object_key = 'stale'`,
      [projectId],
    );
    const at = { projectId, expectedVersion: 1, table: PEOPLE };
    const tablesOf = async (input: SuggestInput) =>
      (await counted(input)).read.map((read) => read.tables);
    const toField = (column: string, fieldKey: string) => ({ ...at, column, to: { fieldKey } });
    expect(await tablesOf(toField('Last name', 'last_name'))).toEqual([[PEOPLE]]);
    expect(await tablesOf(toField('Company', 'company'))).toEqual([[PEOPLE, FIRMS, 'shops']]);
    expect(await tablesOf({ ...at, typeKey: 'contact' })).toEqual([[PEOPLE, FIRMS, 'shops']]);
    // A type of which no column is a reference.
    expect(await tablesOf({ ...at, typeKey: 'lead' })).toEqual([[PEOPLE]]);
  });

  it('more work than a request may do is refused before a row is read', async () => {
    const projectId = await project(TABLES, planOf(firms(), people()));
    const at = { projectId, expectedVersion: 1, table: PEOPLE };
    const refused = { answer: { issues: [{ path: 'table', code: 'too_wide' }] }, read: [] };
    const table = { ...at, typeKey: 'contact' };
    expect(await counted(table, 100)).toEqual(refused);
    expect((await counted(table)).answer).toHaveProperty('object');
    // A column costs its table's headers, and those of the tables a reference may lead to.
    const column = { ...at, column: 'Company', to: { fieldKey: 'company' } };
    expect(await counted(column, 9)).toEqual(refused);
    expect((await counted(column, 10)).answer).toHaveProperty('field');
  });
});

describe('a table of which not every row is read', () => {
  const ROWS = 5200;
  const wide = [
    { name: 'Id', cell: "'p' || n" },
    { name: 'Last name', cell: "'Name ' || n" },
    { name: 'Company', cell: "'Firm ' || (1 + n % 50)" },
    // 2,000 bytes a cell: 5,000 rows of it are more than a call may read.
    { name: 'Notes', cell: "repeat('x', 2000)" },
  ];
  const narrow = [
    { name: 'Id', cell: "'f' || n" },
    { name: 'Name', cell: "'Firm ' || n" },
  ];
  /** The profiles as a collect makes them, from the first rows. */
  const profilesOf = (columns: string[], row: (n: number) => string[]) =>
    detectColumns({
      name: '',
      columns,
      rows: Array.from({ length: 200 }, (_, n) => row(n + 1)),
    });
  let projectId: string;
  beforeAll(async () => {
    projectId = await project({});
    const ofPeople = profilesOf(
      wide.map(({ name }) => name),
      (n) => [`p${n}`, `Name ${n}`, `Firm ${1 + (n % 50)}`, 'x'.repeat(80)],
    );
    const ofFirms = profilesOf(
      narrow.map(({ name }) => name),
      (n) => [`f${n}`, `Firm ${n}`],
    );
    await stageMany(ws, projectId, 1, PEOPLE, wide, ROWS, ofPeople);
    await stageMany(ws, projectId, 2, FIRMS, narrow, 60, ofFirms);
    const contacts = object(PEOPLE, 'contact', [field('last_name', 'Last name')]);
    await save(projectId, 0, planOf(contacts, firms()));
  });

  it('claims no own id but the one the plan has, and leaves references open', async () => {
    const input = { expectedVersion: 1, table: PEOPLE, typeKey: 'contact' };
    const unresolved = { kind: 'reference_unresolved', table: PEOPLE, column: 'Company' };
    const answer = await ask(projectId, input);
    expect(answer.isWhole).toBe(false);
    expect(answer.object).not.toHaveProperty('sourceId');
    expect(answer.open).toContainEqual(unresolved);
    expect(fieldOf(answer.object, 'Company')).toBeUndefined();
    expect(fieldOf(answer.object, 'Last name')?.to).toEqual({ fieldKey: 'last_name' });

    const contacts = object(PEOPLE, 'contact', [field('last_name', 'Last name')], 'Id');
    await save(projectId, 1, planOf(contacts, firms()));
    const kept = await ask(projectId, { ...input, expectedVersion: 2 });
    expect(kept).toMatchObject({ isWhole: false, object: { sourceId: 'Id' } });
    await save(projectId, 2, planOf(kept.object, firms()));
    // The table of firms is read whole beside nothing else.
    const other = await ask(projectId, { expectedVersion: 3, table: FIRMS, typeKey: 'company' });
    expect(other).toMatchObject({ isWhole: true, object: { sourceId: 'Id' } });
  });

  it('a reference is asked; the one the person names is taken as said', async () => {
    const { planVersion } = (await as('plan.get', { projectId })).data;
    const column = { table: PEOPLE, column: 'Company', to: { fieldKey: 'company' } };
    const at = { expectedVersion: planVersion, ...column };
    expect(await ask(projectId, at)).toMatchObject({ ask: 'reference', isWhole: false });
    const said = (by: 'sourceId' | { column: string }) =>
      ask(projectId, { ...at, answers: { reference: { table: FIRMS, by } } });
    expect(await said({ column: 'Name' })).toMatchObject({
      field: field('company', 'Company', BY_NAME),
      isWhole: false,
    });
    // Nothing of the rows read is among the keys: they do not judge it.
    expect(await said('sourceId')).toMatchObject({
      field: { transform: { kind: 'reference', object: FIRMS, by: 'sourceId' } },
    });
  });

  it('is read up to the bytes of a turn, both tables together', async () => {
    const { planVersion } = (await as('plan.get', { projectId })).data;
    const { read } = await counted({
      projectId,
      expectedVersion: planVersion,
      table: PEOPLE,
      column: 'Company',
      to: { fieldKey: 'company' },
    });
    const [only] = read;
    expect(read).toHaveLength(1);
    expect(only?.tables).toEqual([PEOPLE, FIRMS]);
    expect(only?.bytes).toBeLessThanOrEqual(TURN_BYTES_MAX);
    expect(only?.bytes).toBeGreaterThan(TURN_BYTES_MAX / 2);
    expect(only?.rows).toBeLessThan(5000);
  });
});
