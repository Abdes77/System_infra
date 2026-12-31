// From a profile and a recognised export to a plan (rules 1 to 8 of the step that wrote
// `planFromProfile`): nothing unseen, nothing guessed, and always a plan that can be applied.
import { describe, expect, it } from 'vitest';
import {
  applyPlan,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  matchProfile,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type Profile,
  type ProposeHints,
  planFromProfile,
  planIssues,
  planSchema,
  profileSchema,
  type SourceTable,
  type TargetType,
} from '../src/index.ts';
import {
  fieldbookProfile,
  fieldbookTables,
  fill,
  ledgerProfile,
  ledgerTables,
  profileOf,
  profileTargets,
  type RecordTable,
} from './profile-samples.ts';

const DICTIONARY = loadDictionary(['en', 'sv']);
const HINTS: ProposeHints = {
  defaultCountry: 'SE',
  defaultCurrency: 'SEK',
  zone: 'Europe/Stockholm',
  allowNewFields: true,
};
const NO_NEW: ProposeHints = { ...HINTS, allowNewFields: false };

interface Run {
  tables?: SourceTable[];
  targets?: TargetType[];
  hints?: ProposeHints;
}

function run(profile: Profile, how: Run = {}) {
  const { tables = ledgerTables(), targets = profileTargets(), hints = HINTS } = how;
  const match = matchProfile(tables, [profile]) ?? { profileId: profile.id, score: 0, tables: [] };
  const entries = tables.map((table) => ({ table, profiles: detectColumns(table) }));
  const { plan, open } = planFromProfile(profile, match, entries, targets, {
    dictionary: DICTIONARY,
    hints,
  });
  return { plan, open, tables, targets };
}

function errorsOf(plan: IntakePlan, tables: SourceTable[], targets: TargetType[]) {
  expect(() => planSchema.parse(plan)).not.toThrow();
  return planIssues(plan, { tables, targets }).filter(({ level }) => level === 'error');
}

function objectOf(plan: IntakePlan, source: string): PlanObject {
  const object = plan.objects.find((one) => one.source === source);
  if (!object) throw new Error(`no object for ${source}`);
  return object;
}

const keyOf = ({ to }: PlanField) =>
  'fieldKey' in to ? to.fieldKey : 'newField' in to ? to.newField.key : 'ownerId';

function fieldOf(plan: IntakePlan, source: string, key: string): PlanField | undefined {
  return objectOf(plan, source).fields.find((field) => keyOf(field) === key);
}

const openOf = (open: OpenItem[], table: string) =>
  open.flatMap((item) =>
    item.table !== table
      ? []
      : [item.kind === 'type_unknown' ? item.kind : `${item.kind} ${item.column}`],
  );

function tableOf(tables: SourceTable[], name: string): SourceTable {
  const table = tables.find((one) => one.name === name);
  if (!table) throw new Error(`no table ${name}`);
  return table;
}

/** Takes a column out of a table, or puts other cells in it. */
function without(table: SourceTable, header: string): void {
  const at = table.columns.indexOf(header);
  table.columns.splice(at, 1);
  for (const row of table.rows) row.splice(at, 1);
}
function setCells(table: SourceTable, header: string, cells: (string | null)[]): void {
  const at = table.columns.indexOf(header);
  table.rows.forEach((row, r) => {
    row[at] = cells[r % cells.length] ?? null;
  });
}
function addColumn(table: SourceTable, header: string, cells: (string | null)[]): void {
  table.columns.push(header);
  table.rows.forEach((row, r) => {
    row.push(cells[r % cells.length] ?? null);
  });
}

function recordTable(profile: Profile, id: string): RecordTable {
  const table = profile.tables.find((one) => one.id === id);
  if (!table || !('object' in table)) throw new Error(`no object ${id}`);
  return table;
}

function typeOf(targets: TargetType[], key: string): TargetType {
  const type = targets.find((one) => one.key === key);
  if (!type) throw new Error(`no type ${key}`);
  return type;
}

/** The value `applyPlan` gives a field in each row of a table. */
function valuesOf(plan: IntakePlan, table: SourceTable, key: string) {
  const object = objectOf(plan, table.name);
  return table.rows.map((row) => applyPlan(object, table.columns, row).values[key]);
}
const option = (optionId: string) => ({ option: { optionId } });
const word = (newOption: string) => ({ option: { newOption } });

/** A sales export with a stage and the two columns that decide it. */
function sales(rows: [stage: string | null, won: string | null, closed: string | null][]) {
  return {
    name: 'sales',
    columns: ['Sale ID', 'Title', 'Stage', 'Is won', 'Is closed'],
    rows: rows.map(([stage, won, closed], r) => [`s${r}`, `Sale ${r}`, stage, won, closed]),
  };
}

describe('planFromProfile', () => {
  it('plan: the source is the table and every column the header as written', () => {
    const tables = ledgerTables();
    tableOf(tables, 'people').name = 'export/people';
    const { plan, targets } = run(ledgerProfile(), { tables });
    const people = objectOf(plan, 'export/people');
    expect(people.sourceId).toBe('Person ID');
    expect(fieldOf(plan, 'export/people', 'email')?.from).toEqual({ column: 'E-mail' });
    expect(fieldOf(plan, 'export/people', 'mobile_phone')?.from).toEqual({ column: 'Mobile' });
    expect(fieldOf(plan, 'sales', 'name')?.from).toEqual({
      columns: ['Title', 'Reference code'],
      join: ' - ',
    });
    expect(fieldOf(plan, 'sales', 'person')?.transform).toMatchObject({ object: 'export/people' });
    expect(fieldOf(plan, 'sales', 'amount')?.transform).toMatchObject({
      currency: { column: 'Currency' },
    });
    expect(errorsOf(plan, tables, targets)).toEqual([]);
  });

  it('plan: a table left out gets no object, is type_unknown and never goes to the rules', () => {
    const tables = ledgerTables();
    addColumn(tableOf(tables, 'staff'), 'Email', ['mia@example.org']);
    const { plan, open } = run(ledgerProfile(), { tables });
    expect(plan.objects.map(({ source }) => source)).toEqual(['people', 'organisations', 'sales']);
    expect(openOf(open, 'staff')).toEqual(['type_unknown']);
  });

  it('plan: a column not in the file is no item and an absent currency is the workspace one', () => {
    const tables = ledgerTables();
    const table = tableOf(tables, 'sales');
    without(table, 'Currency');
    without(table, 'Reference code');
    const { plan, open } = run(ledgerProfile(), { tables });
    expect(fieldOf(plan, 'sales', 'amount')?.transform).toMatchObject({
      currency: { fixed: 'SEK' },
    });
    expect(fieldOf(plan, 'sales', 'name')?.from).toEqual({ columns: ['Title'], join: ' - ' });
    expect(openOf(open, 'sales')).toEqual([]);
  });

  it('plan: of two usable alternatives the first is used and the other column is open', () => {
    const { plan, open } = run(ledgerProfile());
    expect(fieldOf(plan, 'people', 'organisation')?.from).toEqual({ column: 'Organisation ID' });
    expect(openOf(open, 'people')).toEqual([
      'column_unmatched Organisation',
      'column_unmatched Last changed',
    ]);
  });

  it('plan: the second alternative is used when the first has no column', () => {
    const tables = ledgerTables();
    without(tableOf(tables, 'people'), 'Organisation ID');
    const { plan, targets } = run(ledgerProfile(), { tables });
    expect(fieldOf(plan, 'people', 'organisation')?.transform).toEqual({
      kind: 'reference',
      object: 'organisations',
      by: { column: 'Name' },
    });
    expect(errorsOf(plan, tables, targets)).toEqual([]);
  });

  it('plan: a parent in two parts resolves no reference to it', () => {
    const tables = ledgerTables();
    const first = tableOf(tables, 'organisations');
    tables.push({ ...structuredClone(first), name: 'organisations 2' });
    const { plan, open } = run(ledgerProfile(), { tables });
    expect(plan.objects.map(({ source }) => source)).toContain('organisations 2');
    expect(fieldOf(plan, 'people', 'organisation')).toBeUndefined();
    expect(fieldOf(plan, 'organisations', 'parent')).toBeUndefined();
    expect(openOf(open, 'people')).toContain('reference_unresolved Organisation ID');
    expect(openOf(open, 'people')).toContain('reference_unresolved Organisation');
    expect(openOf(open, 'organisations 2')).toContain(
      'reference_unresolved Parent organisation ID',
    );
  });

  it('plan: a parent whose second part is cut off resolves no reference either', () => {
    const [people, organisations] = ledgerTables() as [SourceTable, SourceTable];
    const others = Array.from({ length: 48 }, (_, n) => ({
      ...sales([['New', null, null]]),
      name: `sales ${n}`,
    }));
    const second = { ...structuredClone(organisations), name: 'organisations 2' };
    const { plan, open } = run(ledgerProfile(), {
      tables: [people, organisations, ...others, second],
    });
    expect(openOf(open, 'organisations 2')).toEqual(['type_unknown']);
    expect(fieldOf(plan, 'people', 'organisation')).toBeUndefined();
    expect(openOf(open, 'people')).toContain('reference_unresolved Organisation ID');
  });

  it('plan: a reference by id needs the id column of the table it points at', () => {
    const tables = ledgerTables();
    const profile = ledgerProfile();
    const people = profile.tables[0] as RecordTable;
    people.recognise.required = people.recognise.required.slice(1);
    people.recognise.optional?.push(['person id']);
    without(tableOf(tables, 'people'), 'Person ID');
    const { plan, open, targets } = run(profile, { tables });
    expect(objectOf(plan, 'people').sourceId).toBeUndefined();
    expect(fieldOf(plan, 'sales', 'person')).toBeUndefined();
    expect(openOf(open, 'sales')).toContain('reference_unresolved Person ID');
    expect(errorsOf(plan, tables, targets)).toEqual([]);
  });

  it('plan: a user by e-mail needs a column of addresses', () => {
    const tables = ledgerTables();
    setCells(tableOf(tables, 'sales'), 'Owner email', ['Mia Test']);
    const { plan, open } = run(ledgerProfile(), { tables });
    expect(fieldOf(plan, 'sales', 'owner')).toBeUndefined();
    expect(fieldOf(plan, 'sales', 'ownerId')).toBeUndefined();
    expect(openOf(open, 'sales')).toEqual(['column_unmatched Owner email']);
  });

  it('plan: an override wins over the word of the field and the first entry is read first', () => {
    const table = sales([
      ['New', 'yes', 'yes'],
      ['New', 'no', 'yes'],
      ['New', 'no', 'no'],
    ]);
    const { plan } = run(ledgerProfile(), { tables: [table] });
    expect(fieldOf(plan, 'sales', 'stage')?.from).toEqual({
      columns: ['Stage', 'Is won', 'Is closed'],
      join: ' | ',
    });
    expect(valuesOf(plan, table, 'stage')).toEqual([option('won'), option('lost'), option('new')]);
  });

  it('plan: without an overriding word the own word decides, and a new one stays alone', () => {
    const table = sales([
      ['WON', 'no', 'no'],
      ['Offer sent', 'no', 'no'],
      ['Offer sent', 'yes', null],
      [null, 'yes', null],
    ]);
    const { plan } = run(ledgerProfile(), { tables: [table] });
    expect(valuesOf(plan, table, 'stage')).toEqual([
      option('won'),
      word('Offer sent'),
      option('won'),
      option('won'),
    ]);
    expect(fieldOf(plan, 'sales', 'stage')?.transform).toMatchObject({ other: 'error' });
  });

  it('plan: a blank own word that nothing overrides is no value and no issue', () => {
    const issuesOf = (table: ReturnType<typeof sales>) => {
      const { plan } = run(ledgerProfile(), { tables: [table] });
      const object = objectOf(plan, 'sales');
      return table.rows.map((row) =>
        applyPlan(object, table.columns, row).issues.map(({ code }) => code),
      );
    };
    const table = sales([
      [null, 'no', 'no'],
      [' ', 'no', null],
      [null, null, null],
      [null, 'no', 'yes'],
      ['Offer sent', 'no', 'no'],
    ]);
    const { plan } = run(ledgerProfile(), { tables: [table] });
    expect(valuesOf(plan, table, 'stage')).toEqual([
      undefined,
      undefined,
      undefined,
      option('lost'),
      word('Offer sent'),
    ]);
    expect(issuesOf(table)).toEqual([[], [], [], [], []]);
    // Beside a combination that means two options every key without an entry stays an issue.
    const lost = sales([
      [null, 'no', 'no'],
      ['New', 'yes', null],
      ['New', null, 'yes'],
    ]);
    expect(issuesOf(lost)).toEqual([['unknown_option'], ['unknown_option'], ['unknown_option']]);
    // So does one whose overriding option the workspace no longer has: it said something.
    const targets = profileTargets();
    const stage = targets.flatMap(({ fields }) => fields).find(({ key }) => key === 'stage');
    if (stage?.options) stage.options = stage.options.filter(({ id }) => id !== 'won');
    const gone = sales([[null, 'yes', null]]);
    const object = objectOf(run(ledgerProfile(), { tables: [gone], targets }).plan, 'sales');
    expect(applyPlan(object, gone.columns, gone.rows[0] ?? []).issues).toMatchObject([
      { to: 'stage', code: 'unknown_option' },
    ]);
  });

  it('plan: without the deciding columns the field is alone', () => {
    const table = sales([['New', null, null]]);
    without(table, 'Is won');
    without(table, 'Is closed');
    const { plan } = run(ledgerProfile(), { tables: [table] });
    expect(fieldOf(plan, 'sales', 'stage')).toMatchObject({
      from: { column: 'Stage' },
      transform: { kind: 'choice', other: 'new' },
    });
    // With one of them the override reads that one alone.
    const one = sales([['New', null, 'yes']]);
    without(one, 'Is won');
    expect(valuesOf(run(ledgerProfile(), { tables: [one] }).plan, one, 'stage')).toEqual([
      option('lost'),
    ]);
  });

  it('plan: two combinations with one key and two answers get no entry', () => {
    const table = sales([
      ['New', 'yes', null],
      ['New', null, 'yes'],
      ['New', 'no', 'no'],
    ]);
    const { plan } = run(ledgerProfile(), { tables: [table] });
    const object = objectOf(plan, 'sales');
    const issues = table.rows.map((row) => applyPlan(object, table.columns, row).issues);
    expect(issues.map((list) => list.map(({ code }) => code))).toEqual([
      ['unknown_option'],
      ['unknown_option'],
      [],
    ]);
  });

  it('plan: override words that are equal and mean two options decide nothing', () => {
    const profile = ledgerProfile();
    recordTable(profile, 'sales').override = [
      { to: 'stage', by: 'is won', map: { yes: 'won', 'YES!': 'lost' } },
    ];
    const table = sales([['New', 'yes', null]]);
    expect(valuesOf(run(profile, { tables: [table] }).plan, table, 'stage')).toEqual([
      option('new'),
    ]);
  });

  it('plan: more than 500 combinations leave the field out', () => {
    const rows = (n: number) =>
      sales(
        Array.from({ length: n }, (_, r) => [`Step ${r}`, 'no', 'no'] as [string, string, string]),
      );
    const most = run(ledgerProfile(), { tables: [rows(500)] });
    expect(fieldOf(most.plan, 'sales', 'stage')).toBeDefined();
    const over = run(ledgerProfile(), { tables: [rows(501)] });
    expect(fieldOf(over.plan, 'sales', 'stage')).toBeUndefined();
    expect(openOf(over.open, 'sales')).toEqual([
      'column_unmatched Stage',
      'column_unmatched Is won',
      'column_unmatched Is closed',
    ]);
  });

  it('plan: the format of the cells wins over the profile one, as do the signs', () => {
    const tables = ledgerTables();
    const table = tableOf(tables, 'sales');
    setCells(table, 'Close date', ['28.02.2026', '14.03.2026']);
    setCells(table, 'Amount', ['1 200,50', '900,25', '10,00']);
    const { plan, open } = run(ledgerProfile(), { tables });
    expect(fieldOf(plan, 'sales', 'close_date')?.transform).toEqual({
      kind: 'date',
      format: 'dd.MM.yyyy',
    });
    expect(fieldOf(plan, 'sales', 'amount')?.transform).toMatchObject({ decimal: ',' });
    expect(openOf(open, 'sales')).toEqual([]);
  });

  it('plan: whole numbers do not overrule the signs of the profile', () => {
    const profile = ledgerProfile();
    const { fields } = recordTable(profile, 'sales').object;
    const amount = fields.find((field) => keyOf(field) === 'amount') as PlanField;
    const swedish = { kind: 'money', decimal: ',', thousands: '.' } as const;
    amount.transform = { ...swedish, currency: { column: 'currency' } };
    // Of 3,000 cells `detectColumns` looks at every third: it never sees the one in thousands.
    const table: SourceTable = {
      name: 'sales',
      columns: ['Sale ID', 'Title', 'Stage', 'Amount'],
      rows: Array.from({ length: 3000 }, (_, r) => [
        `s${r}`,
        `Sale ${r}`,
        'New',
        r === 1 ? '1.200' : `${100 * (r % 7)}`,
      ]),
    };
    expect(detectColumns(table)[3]).toMatchObject({ kind: 'number', format: { decimal: '.' } });
    const { plan } = run(profile, { tables: [table] });
    expect(fieldOf(plan, 'sales', 'amount')?.transform).toMatchObject(swedish);
    expect(valuesOf(plan, table, 'amount')[1]).toEqual({ amount: 120_000, currency: 'SEK' });
  });

  it('plan: of several date formats the profile one is taken and the order is asked', () => {
    for (const format of ['dd/MM/yyyy', 'MM/dd/yyyy']) {
      const profile = ledgerProfile();
      const object = recordTable(profile, 'sales').object;
      const date = object.fields.find((field) => keyOf(field) === 'close_date') as PlanField;
      date.transform = { kind: 'date', format };
      const tables = ledgerTables();
      setCells(tableOf(tables, 'sales'), 'Close date', ['01/02/2026', '03/04/2026']);
      const { plan, open } = run(profile, { tables });
      expect(fieldOf(plan, 'sales', 'close_date')?.transform).toEqual({ kind: 'date', format });
      expect(openOf(open, 'sales')).toEqual(['date_order Close date']);
    }
  });

  it('plan: with no usable alternative the first one is taken and the order is asked', () => {
    const tables = ledgerTables();
    setCells(tableOf(tables, 'sales'), 'Close date', ['01/02/2026', '03/04/2026']);
    const { plan, open } = run(ledgerProfile(), { tables });
    expect(fieldOf(plan, 'sales', 'close_date')?.transform).toEqual({
      kind: 'date',
      format: 'dd/MM/yyyy',
    });
    expect(openOf(open, 'sales')).toEqual(['date_order Close date']);
  });

  it('plan: without a zone or a currency the fields that need one are left out', () => {
    const tables = fieldbookTables();
    const hints: ProposeHints = {
      allowNewFields: true,
      zone: 'Nowhere/Here',
      defaultCurrency: 'x',
    };
    const { plan, open, targets } = run(fieldbookProfile(), { tables, hints });
    expect(fieldOf(plan, 'jobs', 'amount')).toBeUndefined();
    expect(fieldOf(plan, 'jobs', 'starts')).toBeUndefined();
    expect(openOf(open, 'jobs')).toEqual(['column_unmatched Total', 'column_unmatched Starts']);
    expect(errorsOf(plan, tables, targets)).toEqual([]);
    const hinted = run(fieldbookProfile(), { tables: fieldbookTables() }).plan;
    expect(fieldOf(hinted, 'jobs', 'amount')?.transform).toMatchObject({
      currency: { fixed: 'SEK' },
    });
    expect(fieldOf(hinted, 'jobs', 'starts')?.transform).toMatchObject({
      zone: 'Europe/Stockholm',
    });
    expect(fieldOf(hinted, 'sites', 'phone')?.transform).toMatchObject({ defaultCountry: 'SE' });
  });

  it('plan: a type the workspace does not have gives no object', () => {
    const targets = profileTargets().filter(({ key }) => key !== 'organisation');
    const { plan, open, tables } = run(ledgerProfile(), { targets });
    expect(plan.objects.map(({ source }) => source)).toEqual(['people', 'sales']);
    expect(openOf(open, 'organisations')).toEqual(['type_unknown']);
    expect(openOf(open, 'people')).toContain('reference_unresolved Organisation ID');
    expect(errorsOf(plan, tables, targets)).toEqual([]);
  });

  it('plan: a missing or read-only field is left out and a missing option is a new one', () => {
    const targets = profileTargets();
    const organisation = typeOf(targets, 'organisation');
    organisation.fields = organisation.fields.filter(({ key }) => key !== 'website');
    for (const field of organisation.fields) if (field.key === 'phone') field.writable = false;
    for (const field of organisation.fields) if (field.key === 'tags') field.options = [];
    const stage = typeOf(targets, 'sale').fields.find(({ key }) => key === 'stage');
    if (stage) stage.options = [{ id: 'new', labels: ['new'] }];
    const tables = ledgerTables();
    setCells(tableOf(tables, 'sales'), 'Stage', ['Won', 'Offer sent', 'Offer sent']);
    const { plan, open } = run(ledgerProfile(), { tables, targets });
    expect(openOf(open, 'organisations')).toEqual([
      'column_unmatched Website',
      'column_unmatched Phone',
    ]);
    expect(valuesOf(plan, tableOf(tables, 'organisations'), 'tags')[0]).toEqual({
      options: [{ newOption: 'Partner' }, { newOption: 'North' }],
    });
    // An overriding option that is gone leaves the row its own word.
    expect(valuesOf(plan, tableOf(tables, 'sales'), 'stage')).toEqual([
      word('Won'),
      word('Offer sent'),
      word('Offer sent'),
    ]);
    expect(errorsOf(plan, tables, targets)).toEqual([]);
  });

  it('plan: a reference without a field to fill is unmatched, not unresolved', () => {
    const targets = profileTargets();
    const person = typeOf(targets, 'person');
    person.fields = person.fields.filter(({ key }) => key !== 'organisation');
    for (const field of typeOf(targets, 'sale').fields) {
      if (field.key === 'person') field.writable = false;
    }
    const { open } = run(ledgerProfile(), { targets });
    expect(openOf(open, 'people')).toContain('column_unmatched Organisation ID');
    expect(openOf(open, 'sales')).toEqual(['column_unmatched Person ID']);
  });

  it('plan: a blank word whose option is missing makes no option without a name', () => {
    const profile = ledgerProfile();
    const tags = recordTable(profile, 'organisations').object.fields.find(
      (field) => keyOf(field) === 'tags',
    ) as PlanField;
    const map = { '': { optionId: 'partner' }, north: { optionId: 'partner' } };
    tags.transform = { kind: 'multiChoice', separator: ';', map, other: 'new' };
    expect(() => profileSchema.parse(profile)).not.toThrow();
    const targets = profileTargets();
    for (const field of typeOf(targets, 'organisation').fields) {
      if (field.key === 'tags') field.options = [];
    }
    const { plan, tables } = run(profile, { targets });
    expect(errorsOf(plan, tables, targets)).toEqual([]);
    expect(fieldOf(plan, 'organisations', 'tags')?.transform).toMatchObject({
      map: { north: { newOption: 'North' } },
    });
  });

  it('plan: a new field is made only when new fields are allowed', () => {
    const allowed = run(ledgerProfile()).plan;
    expect(fieldOf(allowed, 'people', 'mobile_phone')?.to).toEqual({
      newField: { key: 'mobile_phone', type: 'phone', label: 'Mobile phone' },
    });
    const { plan, open } = run(ledgerProfile(), { hints: NO_NEW });
    expect(fieldOf(plan, 'people', 'mobile_phone')).toBeUndefined();
    expect(openOf(open, 'people')).toContain('column_unmatched Mobile');
  });

  it('plan: a new field whose key is taken fills that field or gets the next key', () => {
    const extra = (type: 'phone' | 'number') => {
      const targets = profileTargets();
      typeOf(targets, 'person').fields.push({
        key: 'mobile_phone',
        labels: ['Cell'],
        type,
        required: false,
        writable: true,
        indexed: false,
      });
      return targets;
    };
    const same = run(ledgerProfile(), { targets: extra('phone'), hints: NO_NEW });
    expect(fieldOf(same.plan, 'people', 'mobile_phone')?.to).toEqual({ fieldKey: 'mobile_phone' });
    const other = run(ledgerProfile(), { targets: extra('number') });
    expect(fieldOf(other.plan, 'people', 'mobile_phone_2')?.to).toEqual({
      newField: { key: 'mobile_phone_2', type: 'phone', label: 'Mobile phone' },
    });
    expect(errorsOf(other.plan, other.tables, other.targets)).toEqual([]);
  });

  it('plan: a new field with only empty columns is left out, a field of the workspace is not', () => {
    const tables = ledgerTables();
    setCells(tableOf(tables, 'people'), 'Mobile', [null]);
    setCells(tableOf(tables, 'people'), 'E-mail', [null]);
    for (const hints of [HINTS, NO_NEW]) {
      const { plan, open } = run(ledgerProfile(), { tables, hints });
      expect(fieldOf(plan, 'people', 'mobile_phone')).toBeUndefined();
      expect(fieldOf(plan, 'people', 'email')).toBeDefined();
      expect(openOf(open, 'people').join()).not.toMatch(/Mobile|E-mail/);
    }
  });

  it('plan: a known group without a field is open and unknown columns go to the rules', () => {
    const tables = ledgerTables();
    const table = tableOf(tables, 'people');
    addColumn(table, 'Birthday', ['1990-05-13', '1985-11-30', '2001-02-14']);
    addColumn(table, 'Home page', ['mia@example.org']);
    addColumn(table, 'Nothing here', [null]);
    const { plan, open, targets } = run(ledgerProfile(), { tables });
    expect(fieldOf(plan, 'people', 'birthday')?.from).toEqual({ column: 'Birthday' });
    // `E-mail` of the profile keeps the field; the unknown addresses do not take it.
    expect(fieldOf(plan, 'people', 'email')?.from).toEqual({ column: 'E-mail' });
    expect(openOf(open, 'people')).toContain('column_unmatched Last changed');
    expect(fieldOf(plan, 'people', 'last_changed')).toBeUndefined();
    expect(openOf(open, 'people').join()).not.toMatch(/Nothing here|Birthday/);
    expect(errorsOf(plan, tables, targets)).toEqual([]);
    const strict = run(ledgerProfile(), { tables, hints: NO_NEW });
    expect(openOf(strict.open, 'people')).toContain('column_unmatched Home page');
  });

  it('plan: however many columns are unknown, the rules see them as those of the type', () => {
    for (const count of [1, 5, 150]) {
      const table = sales([
        ['New', null, null],
        ['Won', null, null],
      ]);
      const headers = Array.from({ length: count }, (_, n) => `Zig zag ${n}`);
      for (const header of headers) addColumn(table, header, [`${header} blue`, 'green']);
      const { plan, open, targets } = run(ledgerProfile(), { tables: [table] });
      const read = objectOf(plan, 'sales').fields.flatMap(({ from }) =>
        'column' in from ? [from.column] : [],
      );
      expect(read).toEqual(expect.arrayContaining(headers));
      expect(open).toEqual([]);
      expect(errorsOf(plan, [table], targets)).toEqual([]);
    }
  });

  it('plan: an unknown amount takes the currency column though no known amount does', () => {
    const table = sales([
      ['New', null, null],
      ['Won', null, null],
    ]);
    addColumn(table, 'Currency', ['CAD', 'USD']);
    addColumn(table, 'Insurance', ['$10.50', '$20.50']);
    const targets = profileTargets();
    const sale = typeOf(targets, 'sale');
    sale.fields = sale.fields.filter(({ key }) => key !== 'amount');
    const hints = { ...HINTS, defaultCurrency: 'USD' };
    const { plan, open } = run(ledgerProfile(), { tables: [table], targets, hints });
    expect(valuesOf(plan, table, 'insurance')).toEqual([
      { amount: 1050, currency: 'CAD' },
      { amount: 2050, currency: 'USD' },
    ]);
    expect(open).toEqual([]);
  });

  it('plan: an unknown column whose key the new field of the profile has stays apart', () => {
    const tables = fieldbookTables();
    addColumn(tableOf(tables, 'clients'), 'Address', ['Box 1', 'Box 2']);
    const { plan, open, targets } = run(fieldbookProfile(), { tables });
    expect(fieldOf(plan, 'clients', 'address')?.from).toMatchObject({
      columns: ['Street', 'City'],
    });
    const keys = objectOf(plan, 'clients').fields.map(keyOf);
    expect(new Set(keys).size).toBe(keys.length);
    expect(openOf(open, 'clients')).toContain('column_unmatched Address');
    expect(errorsOf(plan, tables, targets)).toEqual([]);
  });

  it('plan: an unknown date-time column is read in the zone the export itself has', () => {
    const profile = fieldbookProfile();
    const jobs = recordTable(profile, 'jobs').object;
    const starts = jobs.fields.find((field) => keyOf(field) === 'starts') as PlanField;
    starts.transform = { kind: 'dateTime', format: 'yyyy-MM-dd HH:mm', zone: 'UTC' };
    const tables = fieldbookTables();
    addColumn(tableOf(tables, 'jobs'), 'Signed off', ['2026-03-04 16:30', '2026-03-05 17:45']);
    const { plan } = run(profile, { tables });
    expect(fieldOf(plan, 'jobs', 'signed_off')?.transform).toMatchObject({ zone: 'UTC' });
    const own = run(fieldbookProfile(), { tables }).plan;
    expect(fieldOf(own, 'jobs', 'signed_off')?.transform).toMatchObject({
      zone: 'Europe/Stockholm',
    });
  });

  it('plan: a table of no profile goes to the rules and comes after those of the profile', () => {
    const tables = ledgerTables();
    tables.unshift({
      name: 'mine',
      columns: ['First name', 'Last name', 'Zig'],
      rows: [['Eva', 'Test', 'blue']],
    });
    tables.push({ name: 'numbers', columns: ['Zig', 'Zag'], rows: [['1', '2']] });
    const { plan, open } = run(ledgerProfile(), { tables, hints: NO_NEW });
    expect(plan.objects.map(({ source }) => source)).toEqual([
      'people',
      'organisations',
      'sales',
      'mine',
    ]);
    // What is open stays in the order of the tables.
    expect(open[0]).toEqual({ kind: 'column_unmatched', table: 'mine', column: 'Zig' });
    expect(open.at(-1)).toEqual({ kind: 'type_unknown', table: 'numbers' });
  });

  it('plan: of 51 tables the last one is cut off', () => {
    const part = (n: number): SourceTable => ({
      name: `organisations ${n}`,
      columns: ['Organisation ID', 'Name'],
      rows: [[`o${n}`, `Place ${n}`]],
    });
    const parts = Array.from({ length: 51 }, (_, n) => part(n));
    const { plan, open, targets } = run(ledgerProfile(), { tables: parts });
    expect(plan.objects).toHaveLength(50);
    expect(openOf(open, 'organisations 50')).toEqual(['type_unknown']);
    expect(errorsOf(plan, parts, targets)).toEqual([]);
    const mixed = [
      ...parts.slice(0, 50),
      { name: 'mine', columns: ['First name', 'Last name'], rows: [['Eva', 'Test']] },
    ];
    expect(openOf(run(ledgerProfile(), { tables: mixed }).open, 'mine')).toEqual(['type_unknown']);
  });

  it('plan: two references that would form a circle keep the first one', () => {
    const profile = ledgerProfile();
    recordTable(profile, 'organisations').object.fields.push(
      fill('main_person', 'website', { kind: 'reference', object: 'people', by: 'sourceId' }),
    );
    const targets = profileTargets();
    typeOf(targets, 'organisation').fields.push({
      key: 'main_person',
      labels: ['Main person'],
      type: 'reference',
      referenceTo: 'person',
      required: false,
      writable: true,
      indexed: false,
    });
    const { plan, tables } = run(profile, { targets });
    expect(fieldOf(plan, 'people', 'organisation')).toBeDefined();
    expect(fieldOf(plan, 'organisations', 'main_person')).toBeUndefined();
    expect(errorsOf(plan, tables, targets)).toEqual([]);
    // Without the first link there is no circle, and the second is taken.
    const alone = ledgerTables();
    without(tableOf(alone, 'people'), 'Organisation ID');
    without(tableOf(alone, 'people'), 'Organisation');
    const other = run(profile, { tables: alone, targets }).plan;
    expect(fieldOf(other, 'organisations', 'main_person')).toBeDefined();
  });

  it('plan: a plan over its size leaves out the largest field', () => {
    const fields = Array.from({ length: 5 }, (_, n) =>
      fill({ newField: { key: `kind_${n}`, type: 'choice', label: `Kind ${n}` } }, `kind ${n}`, {
        kind: 'choice',
        map: {},
        other: 'new',
      }),
    );
    for (const [n, field] of fields.entries()) {
      const long = 'x'.repeat(n === 0 ? 190 : 150);
      const map = Object.fromEntries(
        Array.from({ length: 700 }, (_, w) => [`${long} ${w}`, { newOption: `${long} ${w}` }]),
      );
      field.transform = { kind: 'choice', map, other: 'new' };
    }
    const groups = fields.map((_, n) => [`kind ${n}`]);
    const profile = profileOf('big', {
      id: 'things',
      recognise: { required: groups },
      object: {
        source: 'things',
        target: { typeKey: 'person' },
        match: { by: 'field', fieldKey: 'email' },
        fields,
      },
    });
    const columns = fields.map((_, n) => `Kind ${n}`);
    const tables = [{ name: 'things', columns, rows: [columns.map(() => 'a')] }];
    const { plan, open, targets } = run(profile, { tables });
    expect(objectOf(plan, 'things').match).toEqual({ by: 'link' });
    expect(fieldOf(plan, 'things', 'kind_0')).toBeUndefined();
    expect(openOf(open, 'things')).toContain('column_unmatched Kind 0');
    expect(errorsOf(plan, tables, targets)).toEqual([]);
  });

  it('plan: no input is changed', () => {
    const profile = ledgerProfile();
    const tables = ledgerTables();
    const targets = profileTargets();
    targets.forEach((type) => {
      for (const field of type.fields) if (field.options) field.options = [];
    });
    const before = structuredClone({ profile, tables, targets });
    run(profile, { tables, targets });
    expect({ profile, tables, targets }).toEqual(before);
  });

  it('plan: the answer shares no object with the profile or an earlier answer', () => {
    const profile = ledgerProfile();
    const tables = ledgerTables();
    const parts = (value: unknown, out: object[] = []): object[] => {
      if (typeof value !== 'object' || value === null) return out;
      out.push(value);
      for (const member of Object.values(value)) parts(member, out);
      return out;
    };
    const first = run(profile, { tables }).plan;
    const taken = new Set(parts(profile));
    expect(parts(first).filter((part) => taken.has(part))).toEqual([]);
    for (const part of parts(first)) taken.add(part);
    const second = run(profile, { tables }).plan;
    expect(parts(second).filter((part) => taken.has(part))).toEqual([]);
    expect(second).toEqual(first);
  });

  it('applied: every row of the override sample has the expected option', () => {
    const table = sales([
      ['New', 'no', 'no'],
      ['Won', 'no', 'no'],
      ['Offer sent', 'yes', 'yes'],
      ['Offer sent', 'no', 'yes'],
      ['Offer sent', 'no', 'no'],
      ['New', 'yes', 'no'],
      [null, 'no', 'yes'],
    ]);
    const { plan } = run(ledgerProfile(), { tables: [table] });
    expect(valuesOf(plan, table, 'stage')).toEqual([
      option('new'),
      option('won'),
      option('won'),
      option('lost'),
      word('Offer sent'),
      option('won'),
      option('lost'),
    ]);
    const object = objectOf(plan, 'sales');
    expect(table.rows.flatMap((row) => applyPlan(object, table.columns, row).issues)).toEqual([]);
  });
});

const SAMPLES = [
  { profile: ledgerProfile, tables: ledgerTables },
  { profile: fieldbookProfile, tables: fieldbookTables },
];

/** The targets, and every copy of them with one type, field or option taken away. */
function reduced(): TargetType[][] {
  const out = [profileTargets()];
  const change = (apply: (targets: TargetType[]) => void) => {
    const targets = profileTargets();
    apply(targets);
    out.push(targets);
  };
  profileTargets().forEach((type, t) => {
    change((targets) => targets.splice(t, 1));
    type.fields.forEach((field, f) => {
      change((targets) => targets[t]?.fields.splice(f, 1));
      field.options?.forEach((_, o) => {
        change((targets) => targets[t]?.fields[f]?.options?.splice(o, 1));
      });
    });
  });
  return out;
}

describe('planFromProfile, whatever the workspace holds', () => {
  it('valid: every sample passes with every single type, field or option removed', () => {
    for (const { profile, tables } of SAMPLES) {
      expect(() => profileSchema.parse(profile())).not.toThrow();
      for (const targets of reduced()) {
        for (const hints of [HINTS, NO_NEW]) {
          const made = run(profile(), { tables: tables(), targets, hints });
          expect(errorsOf(made.plan, made.tables, targets)).toEqual([]);
        }
      }
    }
  });

  it('valid: every sample passes without any hint and with empty targets', () => {
    for (const { profile, tables } of SAMPLES) {
      for (const targets of [profileTargets(), []]) {
        const made = run(profile(), { tables: tables(), targets, hints: {} });
        expect(errorsOf(made.plan, made.tables, targets)).toEqual([]);
      }
    }
  });

  it('nothing lost: each column with data is used or open and each other table is open', () => {
    for (const { profile, tables } of SAMPLES) {
      for (const targets of reduced()) {
        for (const hints of [HINTS, NO_NEW, {}]) {
          const made = tables();
          for (const table of made) addColumn(table, 'Remark of ours', ['blue', 'green']);
          const { plan, open } = run(profile(), { tables: made, targets, hints });
          const used = new Set<string>();
          for (const object of plan.objects) {
            if (object.sourceId !== undefined) used.add(`${object.source}/${object.sourceId}`);
            for (const { from, transform } of object.fields) {
              const columns =
                'column' in from ? [from.column] : 'columns' in from ? from.columns : [];
              if (transform.kind === 'money' && 'column' in transform.currency) {
                columns.push(transform.currency.column);
              }
              for (const column of columns) used.add(`${object.source}/${column}`);
              if (transform.kind === 'reference' && transform.by !== 'sourceId') {
                used.add(`${transform.object}/${transform.by.column}`);
              }
            }
          }
          for (const table of made) {
            if (!plan.objects.some(({ source }) => source === table.name)) {
              expect(open).toContainEqual({ kind: 'type_unknown', table: table.name });
              continue;
            }
            for (const { name, kind } of detectColumns(table)) {
              if (kind === 'empty') continue;
              const listed = open.filter(
                (item) => item.table === table.name && 'column' in item && item.column === name,
              );
              expect(listed.length, `${table.name}/${name}`).toBeLessThanOrEqual(1);
              expect(used.has(`${table.name}/${name}`) || listed.length === 1).toBe(true);
            }
          }
        }
      }
    }
  });
});
