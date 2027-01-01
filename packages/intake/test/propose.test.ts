// `proposePlan`, rules O1 to O10 and a type given by the caller: which plan the rules make of some
// tables, and what they leave open. The figures of the whole (KIMP2b) are in kpi-mapping.test.ts.
import { describe, expect, it } from 'vitest';
import {
  applyPlan,
  type ColumnProfile,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type ProposeHints,
  planIssues,
  planSchema,
  proposePlan,
  type SourceTable,
  type TargetField,
  type TargetType,
  type Transform,
} from '../src/index.ts';
import { TARGETS } from './fixtures/targets.ts';

const dictionary = loadDictionary(['en', 'sv']);
const HINTS: ProposeHints = {
  defaultCountry: 'SE',
  defaultCurrency: 'SEK',
  zone: 'Europe/Stockholm',
};

type Columns = Record<string, (string | null)[]>;

/** A table from its columns; a short column is filled up with empty cells. */
function table(name: string, columns: Columns): SourceTable {
  const cells = Object.values(columns);
  const length = Math.max(0, ...cells.map((column) => column.length));
  return {
    name,
    columns: Object.keys(columns),
    rows: Array.from({ length }, (_, r) => cells.map((column) => column[r] ?? null)),
  };
}

function field(
  key: string,
  type: TargetField['type'],
  extra: Partial<TargetField> = {},
): TargetField {
  return { key, labels: [], type, required: false, writable: true, indexed: false, ...extra };
}
const target = (key: string, fields: TargetField[]): TargetType => ({ key, labels: [], fields });

/** The answer for some tables; every plan of this file is also held against O10. */
function propose(
  tables: SourceTable[],
  targets: TargetType[],
  hints: ProposeHints = HINTS,
  types?: Record<string, string>,
): { plan: IntakePlan; open: OpenItem[] } {
  const input = tables.map((one) => ({ table: one, profiles: detectColumns(one) }));
  const answer = proposePlan({
    tables: input,
    targets,
    dictionary,
    hints,
    ...(types && { types }),
  });
  expect(problems(answer.plan, tables, targets)).toEqual([]);
  return answer;
}

function problems(plan: IntakePlan, tables: SourceTable[], targets: TargetType[]): unknown[] {
  const read = planSchema.safeParse(plan);
  if (!read.success) return read.error.issues;
  expect(read.data).toEqual(plan);
  return planIssues(plan, { tables, targets }).filter(({ level }) => level === 'error');
}

/** One column whose header is the key of a field of this type, and the answer for it. */
function one(
  type: TargetField['type'],
  cells: (string | null)[],
  { hints = HINTS, extra = {}, beside = {} as Columns } = {},
): { transform: Transform | undefined; open: OpenItem[]; fields: PlanField[] } {
  const { plan, open } = propose(
    [table('things', { Gizmo: cells, ...beside })],
    [target('thing', [field('gizmo', type, extra)])],
    hints,
  );
  const fields = plan.objects[0]?.fields ?? [];
  const found = fields.find(({ from }) => 'column' in from && from.column === 'Gizmo');
  return { transform: found?.transform, open, fields };
}

const unmatched = (column: string, name = 'things'): OpenItem => ({
  kind: 'column_unmatched',
  table: name,
  column,
});
const typesOf = ({ objects }: IntakePlan) =>
  objects.map(({ target: to }) => ('typeKey' in to ? to.typeKey : null));
const keysOf = (plan: IntakePlan, object = 0) =>
  (plan.objects[object]?.fields ?? []).map(({ to }) => {
    if ('fieldKey' in to) return to.fieldKey;
    return 'newField' in to ? to.newField.key : to.system;
  });

const goodField = {
  to: { fieldKey: 'f' },
  from: { column: 'F' },
  onError: 'skip_value' as const,
};

/** `count` different texts. */
const many = (count: number, text = (n: number) => `value ${n}`) =>
  Array.from({ length: count }, (_, n) => text(n));

describe('O1, the type', () => {
  const english: Columns = {
    Name: ['Anna Berg', 'Bo Ek', 'Cia Lund'],
    Email: ['anna@example.com', 'bo@example.com', 'cia@example.com'],
    Phone: ['+46 8 123 456 78', '+46 8 123 456 79', '+46 8 123 456 80'],
    City: ['Lund', 'Umeå', 'Malmö'],
  };
  const swedish: Columns = {
    Namn: english.Name ?? [],
    'E-post': english.Email ?? [],
    Telefon: english.Phone ?? [],
    Ort: english.City ?? [],
  };
  const companies = ['Ek AB', 'Lund AB', 'Berg AB'];
  const unknown = {
    plan: { version: 1, objects: [] },
    open: [{ kind: 'type_unknown', table: 'a' }],
  };

  it('O1: Name, Email, Phone and City are a question, never a list of organisations', () => {
    expect(propose([table('a', english)], TARGETS)).toEqual(unknown);
  });

  it('O1: Namn, E-post, Telefon and Ort are a question', () => {
    expect(propose([table('a', swedish)], TARGETS)).toEqual(unknown);
  });

  it('O1: Name, Company, Email, Phone and City are a question', () => {
    expect(propose([table('a', { ...english, Company: companies })], TARGETS)).toEqual(unknown);
  });

  it('O1: Namn, Företag, E-post, Telefon and Ort are a question', () => {
    expect(propose([table('a', { ...swedish, Företag: companies })], TARGETS)).toEqual(unknown);
  });

  it('O1: columns that only one type has settle it', () => {
    const { Name: _, ...rest } = english;
    const people = { 'First name': ['Anna', 'Bo'], 'Last name': ['Berg', 'Ek'], ...rest };
    const firms = { ...english, Website: ['https://ek.se'], Employees: ['12', '7', '7'] };
    const { plan } = propose([table('a', people), table('b', firms)], TARGETS);
    expect(typesOf(plan)).toEqual(['person', 'organisation']);
  });

  it('O1: a table with nothing but a bare name has no type', () => {
    expect(propose([table('a', { Name: companies })], TARGETS)).toEqual(unknown);
    expect(propose([table('a', { Namn: companies })], TARGETS)).toEqual(unknown);
  });

  it('O1: the type must hold without the bare name, not without a name that says what it is', () => {
    const targets = [target('job', [field('name', 'text', { concepts: ['record.name'] })])];
    const typed = (header: string) =>
      typesOf(propose([table('a', { [header]: companies })], targets).plan);
    expect(typed('Name')).toEqual([]);
    expect(typed('NAMN ')).toEqual([]);
    expect(typed('Project name')).toEqual(['job']);
    expect(typed('Affär')).toEqual(['job']);
  });

  /** `count` headers that mean nothing to a dictionary. */
  const words = (count: number) => many(count, (n) => `word${String.fromCharCode(97 + n)}`);
  /** A table of `columns` such headers; `fields` makes fields of the first of them. */
  const wordTable = (columns: number) =>
    table('t', Object.fromEntries(words(columns).map((name) => [name, ['x']])));
  const wordFields = (count: number) => words(count).map((key) => field(key, 'text'));

  it('O1: a score of exactly 0.45 is enough, 0.44 is not', () => {
    const typed = (matched: number, columns: number) =>
      typesOf(propose([wordTable(columns)], [target('job', wordFields(matched))]).plan);
    expect(typed(9, 20)).toEqual(['job']);
    expect(typed(11, 25)).toEqual([]);
  });

  it('O1: a margin of exactly 0.05 is enough, whatever the last bit of the scores, 0.04 is not', () => {
    const typed = (first: number, second: number, columns: number) => {
      const targets = [target('a', wordFields(first)), target('b', wordFields(second))];
      return typesOf(propose([wordTable(columns)], targets).plan);
    };
    for (let first = 9; first <= 20; first++) {
      expect(typed(first, first - 1, 20)).toEqual(['a']);
      expect(typed(first, first, 20)).toEqual([]);
    }
    for (let first = 12; first <= 25; first++) expect(typed(first, first - 1, 25)).toEqual([]);
  });

  it('O1: the second table of a name and every table after the fiftieth object are open', () => {
    const targets = [target('job', [field('gizmo', 'text')])];
    const names = [...many(3), 'value 1', ...many(60).slice(3)];
    const { plan, open } = propose(
      names.map((name) => table(name, { Gizmo: ['x'] })),
      targets,
    );
    expect(plan.objects.map(({ source }) => source)).toEqual(many(50));
    expect(open).toEqual(
      ['value 1', ...many(60).slice(50)].map((name) => ({ kind: 'type_unknown', table: name })),
    );
  });
});

describe('O2, the transforms', () => {
  it('O2: texts, addresses and pages', () => {
    expect(one('text', ['a']).transform).toEqual({ kind: 'text' });
    expect(one('longText', ['a\nb']).transform).toEqual({ kind: 'text' });
    expect(one('email', ['a@example.com']).transform).toEqual({ kind: 'email' });
    expect(one('url', ['https://example.com']).transform).toEqual({ kind: 'url' });
    expect(one('text', ['a']).fields[0]?.onError).toBe('skip_value');
  });

  it('O2: a number takes the signs of the profile', () => {
    const cells = ['1 250,50', '3 000,75'];
    expect(one('number', cells).transform).toEqual({
      kind: 'number',
      decimal: ',',
      thousands: ' ',
    });
  });

  it('O2: a number whose decimal sign is open is a question', () => {
    const { transform, open } = one('number', ['1,250', '3,500']);
    expect(transform).toBeUndefined();
    expect(open).toEqual([unmatched('Gizmo')]);
  });

  it('O2: a date takes the format, an instant the zone too', () => {
    const cells = ['2024-05-31 14:30', '2024-06-01 09:00'];
    expect(one('date', cells).transform).toEqual({ kind: 'date', format: 'yyyy-MM-dd HH:mm' });
    expect(one('dateTime', cells).transform).toEqual({
      kind: 'dateTime',
      format: 'yyyy-MM-dd HH:mm',
      zone: 'Europe/Stockholm',
    });
  });

  it('O2: an instant without a valid zone is a question', () => {
    for (const zone of [undefined, '', 'Europe/Nowhere']) {
      const { transform, open } = one('dateTime', ['2024-05-31 14:30'], { hints: { zone } });
      expect(transform).toBeUndefined();
      expect(open).toEqual([unmatched('Gizmo')]);
    }
  });

  it('O2: yes and no take the lists of the profile, a user the address', () => {
    expect(one('boolean', ['Ja', 'Nej']).transform).toEqual({
      kind: 'boolean',
      trueValues: ['ja'],
      falseValues: ['nej'],
    });
    expect(one('user', ['a@example.com']).transform).toEqual({ kind: 'user', by: 'email' });
  });

  it('O2: a telephone number takes a country the library knows', () => {
    const cells = ['08-123 456 78', '08-123 456 79'];
    expect(one('phone', cells).transform).toEqual({ kind: 'phone', defaultCountry: 'SE' });
    for (const defaultCountry of [undefined, 'se', 'ZZ', 'Sweden']) {
      const { transform, open } = one('phone', cells, { hints: { defaultCountry } });
      expect(transform).toBeUndefined();
      expect(open).toEqual([unmatched('Gizmo')]);
    }
  });

  it('O2: without a country half the numbers without a code are too many, fewer are not', () => {
    const abroad = ['+46 8 123 456 78', '0046 8 123 456 79'];
    const half = one('phone', [...abroad, '08-123 456 80', '08-123 456 81'], { hints: {} });
    expect(half.transform).toBeUndefined();
    const fewer = one('phone', [...abroad, '08-123 456 80', null], { hints: {} });
    expect(fewer.transform).toEqual({ kind: 'phone' });
  });
});

describe('O3, the currency', () => {
  const currency = (result: ReturnType<typeof one>) =>
    result.transform?.kind === 'money' ? result.transform.currency : undefined;
  const plain = ['100', '100', '250'];

  it('O3: a column of ISO codes comes first and counts as used', () => {
    const result = one('money', ['100 kr', '100 kr', '250 kr'], {
      beside: { Valuta: ['SEK', 'eur', null] },
    });
    expect(currency(result)).toEqual({ column: 'Valuta' });
    expect(result.open).toEqual([]);
  });

  it('O3: a mark that disagrees with the column is an issue of its row', () => {
    const source = table('things', { Gizmo: ['€100', '€200'], Currency: ['EUR', 'SEK'] });
    const { plan } = propose([source], [target('thing', [field('gizmo', 'money')])]);
    const [object] = plan.objects;
    if (object === undefined) throw new Error('no object');
    const rows = source.rows.map((row) => applyPlan(object, source.columns, row));
    expect(rows[0]?.values.gizmo).toEqual({ amount: 10_000, currency: 'EUR' });
    expect(rows[1]?.issues.map(({ code }) => code)).toEqual(['unknown_currency']);
  });

  it('O3: then the ISO code of the profile, then the default', () => {
    expect(currency(one('money', ['€100', '€250']))).toEqual({ fixed: 'EUR' });
    expect(currency(one('money', plain))).toEqual({ fixed: 'SEK' });
  });

  it('O3: a sign must allow the default', () => {
    expect(currency(one('money', ['100 kr', '250 kr']))).toEqual({ fixed: 'SEK' });
    for (const cells of [
      ['$100', '$250'],
      ['¥100', '¥250'],
    ]) {
      const result = one('money', cells);
      expect(result.transform).toBeUndefined();
      expect(result.open).toEqual([unmatched('Gizmo')]);
    }
    const dollars = one('money', ['$100', '$250'], { hints: { defaultCurrency: 'CAD' } });
    expect(currency(dollars)).toEqual({ fixed: 'CAD' });
  });

  it('O3: a mix of marks, no default and an invalid one are questions', () => {
    expect(one('money', ['€100', '£250']).transform).toBeUndefined();
    expect(one('money', plain, { hints: {} }).transform).toBeUndefined();
    expect(one('money', plain, { hints: { defaultCurrency: 'KRONA' } }).transform).toBeUndefined();
  });

  it('O3: the default never overrules currency columns that cannot be used', () => {
    const words = one('money', plain, { beside: { Valuta: ['Euro', 'kronor', 'Euro'] } });
    expect(words.transform).toBeUndefined();
    const two = one('money', plain, {
      beside: { Valuta: ['SEK', 'SEK', 'EUR'], 'Currency code': ['EUR', 'EUR', 'EUR'] },
    });
    expect(two.transform).toBeUndefined();
  });

  it('O3: a currency column no amount uses stays open', () => {
    const { open } = one('text', ['a', 'b'], { beside: { Valuta: ['SEK', 'EUR'] } });
    expect(open).toEqual([unmatched('Valuta')]);
  });
});

describe('O4, the choices', () => {
  const options = [
    { id: 'won', labels: ['Won', 'Vunnen'] },
    { id: 'lost', labels: ['Lost', 'Förlorad'] },
  ];

  it('O4: a value is the option whose label it equals, else a new one', () => {
    expect(one('choice', ['VUNNEN ', 'lost', 'Paused'], { extra: { options } }).transform).toEqual({
      kind: 'choice',
      map: {
        VUNNEN: { optionId: 'won' },
        lost: { optionId: 'lost' },
        Paused: { newOption: 'Paused' },
      },
      other: 'new',
    });
  });

  it('O4: values equal in lower case share the key of the first', () => {
    const { transform } = one('choice', ['Paused', 'PAUSED', 'paused'], { extra: { options } });
    expect(transform).toMatchObject({ map: { Paused: { newOption: 'Paused' } } });
    expect(Object.keys((transform as { map: object }).map)).toEqual(['Paused']);
  });

  it('O4: a value only later rows have gets a key', () => {
    const cells = [...many(1500, () => 'Won'), 'Paused', ...many(1500, () => 'Won')];
    const { transform } = one('choice', cells, { extra: { options } });
    expect(transform).toMatchObject({ map: { Paused: { newOption: 'Paused' } } });
  });

  it('O4: a label that two options share names neither', () => {
    const twice = [
      { id: 'a', labels: ['Open'] },
      { id: 'b', labels: ['Open'] },
    ];
    const { transform } = one('choice', ['Open', 'open!'], { extra: { options: twice } });
    expect(transform).toMatchObject({
      map: { Open: { newOption: 'Open' }, 'open!': { newOption: 'open!' } },
    });
  });

  it('O4: several choices are split by the separator of the profile', () => {
    const cells = ['Won|Paused', 'Won', 'Paused', 'Won|Paused', 'Won', 'Won|Paused', 'Won'];
    expect(one('multiChoice', cells, { extra: { options } }).transform).toEqual({
      kind: 'multiChoice',
      separator: '|',
      map: { Won: { optionId: 'won' }, Paused: { newOption: 'Paused' } },
      other: 'new',
    });
  });

  it('O4: a column of single choices is split by a semicolon', () => {
    const cells = many(10, (n) => (n % 2 ? 'Won' : 'Lost'));
    expect(one('multiChoice', cells, { extra: { options } }).transform).toMatchObject({
      separator: ';',
    });
  });

  it('O4: over 2,000 values, or one over 200 characters, are a question', () => {
    /** The answer when the sample saw only `Won`: the whole column decides. */
    const answerFor = (cells: string[]) => {
      const source = table('things', { Gizmo: cells });
      const profiles = detectColumns(table('things', { Gizmo: many(20, () => 'Won') }));
      return proposePlan({
        tables: [{ table: source, profiles }],
        targets: [target('thing', [field('gizmo', 'choice')])],
        dictionary,
      });
    };
    expect(answerFor(['Won', ...many(1999)]).open).toEqual([]);
    expect(answerFor(['Won', ...many(2000)]).open).toEqual([unmatched('Gizmo')]);
    expect(answerFor(['Won', 'x'.repeat(200)]).open).toEqual([]);
    expect(answerFor(['Won', 'x'.repeat(201)]).open).toEqual([unmatched('Gizmo')]);
  });
});

describe('O5, the source id', () => {
  const targets = [target('thing', [field('gizmo', 'text'), field('doodad', 'text')])];
  const ids = (cells: (string | null)[], more: Columns = {}) =>
    propose([table('things', { ID: cells, Gizmo: ['x'], Doodad: ['y'], ...more })], targets);

  it('O5: the one column of ids is the source id, matched by link, and is not open', () => {
    const { plan, open } = ids(['A-1', 'A-2', null]);
    expect(plan.objects[0]).toMatchObject({ sourceId: 'ID', match: { by: 'link' } });
    expect(open).toEqual([]);
  });

  it('O5: a repeat outside the sample of 1,000 leaves it unset and open', () => {
    const cells = many(5000, (n) => `A-${n}`);
    expect(ids(cells).plan.objects[0]?.sourceId).toBe('ID');
    // The sample takes the rows 0, 5, 10 and so on; 1 and 3 are not in it.
    cells[3] = ` ${cells[1]} `;
    const profile = detectColumns(table('things', { ID: cells }))[0];
    expect(profile).toMatchObject({ kind: 'identifier', distinct: 1000 });
    const { plan, open } = ids(cells);
    expect(plan.objects[0]).not.toHaveProperty('sourceId');
    expect(plan.objects[0]?.match).toEqual({ by: 'link' });
    expect(open).toEqual([unmatched('ID')]);
  });

  it('O5: two columns of ids are two questions', () => {
    const { plan, open } = ids(['A-1', 'A-2'], { 'External ID': ['X-1', 'X-2'] });
    expect(plan.objects[0]).not.toHaveProperty('sourceId');
    expect(open).toEqual([unmatched('ID'), unmatched('External ID')]);
  });

  it('O5: an identifier under another header is no source id', () => {
    const source = table('things', { Gizmo: ['A-1', 'A-2'], Rack: ['R-1', 'R-2'] });
    const { plan, open } = propose([source], targets);
    expect(plan.objects[0]).not.toHaveProperty('sourceId');
    expect(open).toEqual([unmatched('Rack')]);
  });
});

describe('O6, the owner', () => {
  const targets = [target('thing', [field('gizmo', 'text')])];
  const addresses = ['a@example.com', 'a@example.com', 'b@example.com'];

  it('O6: addresses under an owner header fill the owner of the record', () => {
    for (const header of ['Owner', 'Ansvarig', 'Owner email']) {
      const source = table('things', { Gizmo: ['x', 'y', 'z'], [header]: addresses });
      const { plan, open } = propose([source], targets);
      expect(plan.objects[0]?.fields[1]).toEqual({
        to: { system: 'ownerId' },
        from: { column: header },
        transform: { kind: 'user', by: 'email' },
        onError: 'skip_value',
      });
      expect(open).toEqual([]);
    }
  });

  it('O6: one column only, and never one of names', () => {
    const source = table('things', {
      Gizmo: ['x', 'y', 'z'],
      Doodad: ['x', 'y', 'z'],
      'Sales rep': ['Anna', 'Bo', 'Cia'],
      Owner: addresses,
      'Owner email': addresses,
    });
    const both = [target('thing', [field('gizmo', 'text'), field('doodad', 'text')])];
    const none = propose([source], both);
    expect(none.plan.objects).toEqual([]); // two of five columns
    const { plan, open } = propose(
      [source],
      [target('thing', [...(both[0]?.fields ?? []), field('sales_rep', 'text')])],
    );
    expect(keysOf(plan)).toEqual(['gizmo', 'doodad', 'sales_rep', 'ownerId']);
    expect(open).toEqual([unmatched('Owner email')]);
  });

  it('O6: a column that a field took or contested is not the owner', () => {
    const owner = field('owner', 'user', { concepts: ['record.owner'] });
    const source = table('things', { Gizmo: ['x', 'y', 'z'], Owner: addresses });
    const taken = propose([source], [target('thing', [field('gizmo', 'text'), owner])]);
    expect(keysOf(taken.plan)).toEqual(['gizmo', 'owner']);
    const two = table('things', { Gizmo: ['x', 'y', 'z'], Owner: addresses, Säljare: addresses });
    const lost = propose([two], [target('thing', [field('gizmo', 'text'), owner])]);
    expect(keysOf(lost.plan)).toEqual(['gizmo', 'owner']);
    expect(lost.open).toEqual([unmatched('Säljare')]);
  });
});

describe('O7, the references', () => {
  const firm = target('firm', [
    field('title', 'text'),
    field('code', 'text'),
    field('parent', 'reference', { referenceTo: 'firm' }),
  ]);
  const human = target('human', [
    field('nick', 'text'),
    field('works_at', 'reference', { referenceTo: 'firm' }),
    field('boss', 'reference', { referenceTo: 'human' }),
  ]);
  const firms = (columns: Columns = {}) =>
    table('firms', { ID: ['F-1', 'F-2', 'F-3'], Title: ['Ek', 'Lund', 'Berg'], ...columns });
  const humans = (worksAt: string[]) =>
    table('humans', { Nick: many(worksAt.length), 'Works at': worksAt });
  const referenceOf = ({ plan }: { plan: IntakePlan }, source: string, key: string) =>
    plan.objects
      .find((object) => object.source === source)
      ?.fields.find(({ to }) => 'fieldKey' in to && to.fieldKey === key)?.transform;
  const unresolved = (column: string, name: string): OpenItem => ({
    kind: 'reference_unresolved',
    table: name,
    column,
  });

  it('O7: values that are ids of the other table refer by its source id', () => {
    const answer = propose([humans(['F-2', 'F-2', 'F-1']), firms()], [firm, human]);
    expect(referenceOf(answer, 'humans', 'works_at')).toEqual({
      kind: 'reference',
      object: 'firms',
      by: 'sourceId',
    });
    expect(answer.open).toEqual([]);
  });

  it('O7: else by the one column whose cells are all distinct and hold every value', () => {
    const answer = propose([firms(), humans(['Lund', 'Ek', 'Lund'])], [firm, human]);
    expect(referenceOf(answer, 'humans', 'works_at')).toEqual({
      kind: 'reference',
      object: 'firms',
      by: { column: 'Title' },
    });
  });

  it('O7: a missing value, a repeat in the other table and two such columns are questions', () => {
    const cases: [SourceTable, string[]][] = [
      [firms(), ['Lund', 'Ek', 'Nowhere']],
      [firms({ Title: ['Ek', 'Lund', 'Lund'] }), ['Lund', 'Ek', 'Ek']],
      [firms({ Code: ['Ek', 'Lund', 'Berg'] }), ['Lund', 'Ek', 'Ek']],
    ];
    for (const [there, values] of cases) {
      const answer = propose([there, humans(values)], [firm, human]);
      expect(referenceOf(answer, 'humans', 'works_at')).toBeUndefined();
      expect(answer.open).toEqual([unresolved('Works at', 'humans')]);
    }
  });

  it('O7: no table, or two tables that fit, are questions', () => {
    const alone = propose([humans(['F-1', 'F-2', 'F-2'])], [firm, human]);
    expect(alone.open).toEqual([unresolved('Works at', 'humans')]);
    const copy = { ...firms(), name: 'more firms' };
    const twice = propose([firms(), copy, humans(['F-1', 'F-2', 'F-2'])], [firm, human]);
    expect(twice.open).toEqual([unresolved('Works at', 'humans')]);
  });

  it('O7: a table may point at itself, never through the column itself', () => {
    const own = firms({ Parent: ['', 'F-1', 'F-2'] });
    expect(referenceOf(propose([own], [firm]), 'firms', 'parent')).toEqual({
      kind: 'reference',
      object: 'firms',
      by: 'sourceId',
    });
    const outside = propose([firms({ Parent: ['', 'X-1', 'X-2'] })], [firm]);
    expect(outside.open).toEqual([unresolved('Parent', 'firms')]);
  });

  it('O7: a reference that closes a cycle is a question', () => {
    const left = target('left', [
      field('title', 'text'),
      field('right', 'reference', { referenceTo: 'right' }),
    ]);
    const right = target('right', [
      field('label', 'text'),
      field('left', 'reference', { referenceTo: 'left' }),
    ]);
    const answer = propose(
      [
        table('lefts', { ID: ['L-1', 'L-2'], Title: ['a', 'b'], Right: ['R-1', 'R-2'] }),
        table('rights', { ID: ['R-1', 'R-2'], Label: ['c', 'd'], Left: ['L-1', 'L-2'] }),
      ],
      [left, right],
    );
    expect(referenceOf(answer, 'lefts', 'right')).toBeDefined();
    expect(answer.open).toEqual([unresolved('Left', 'rights')]);
  });
});

describe('O8, the new fields', () => {
  const targets = [target('thing', [field('gizmo', 'text'), field('shoe_size', 'number')])];
  const hints = { ...HINTS, allowNewFields: true };
  /** The new fields of a table; exact headers of enough fields keep the type clear. */
  const added = (columns: Columns, allow: ProposeHints = hints) => {
    const count = Object.keys(columns).length;
    const known = many(count, (n) => `known ${n}`);
    const wide = target('thing', [
      ...(targets[0]?.fields ?? []),
      ...known.map((key) => field(key, 'text')),
    ]);
    const cells = Object.fromEntries(known.map((name) => [name, ['x', 'y']]));
    const { plan, open } = propose([table('things', { ...cells, ...columns })], [wide], allow);
    const fields = plan.objects[0]?.fields ?? [];
    return { open, fields: fields.flatMap(({ to }) => ('newField' in to ? [to.newField] : [])) };
  };

  it('O8: a column without a field becomes one of its kind, an identifier a text', () => {
    const { fields, open } = added({
      ' Favourite Colour ': ['red', 'blue'],
      Fax: ['+46 8 123 456 78', '+46 8 123 456 79'],
      Rack: ['R-1', 'R-2'],
    });
    expect(fields).toEqual([
      { key: 'favourite_colour', type: 'text', label: 'Favourite Colour' },
      { key: 'fax', type: 'phone', label: 'Fax' },
      { key: 'rack', type: 'text', label: 'Rack' },
    ]);
    expect(open).toEqual([]);
  });

  it('O8: without allowNewFields the columns are open', () => {
    const { fields, open } = added({ Rack: ['R-1', 'R-2'] }, HINTS);
    expect(fields).toEqual([]);
    expect(open).toEqual([unmatched('Rack')]);
  });

  it('O8: keys are Latin, start with a letter, and are free', () => {
    const { fields } = added({
      'Shoe size': ['a b', 'c d'],
      'Över-ålder': ['a', 'b'],
      '2nd rack': ['a', 'b'],
      年齢: ['a', 'b'],
      'over alder': ['a', 'b'],
      '#': ['a', 'b'],
      [`x${'y'.repeat(250)}`]: ['a', 'b'],
      [`x${'y'.repeat(251)}`]: ['a', 'b'],
    });
    // `Shoe size` names a field that cannot take texts: it is contested and stays open.
    expect(fields.map(({ key }) => key)).toEqual([
      'over_alder',
      'nd_rack',
      'field_12',
      'over_alder_2',
      'field_14',
      `x${'y'.repeat(39)}`,
      `x${'y'.repeat(37)}_2`,
    ]);
    expect(fields.at(-1)?.label).toHaveLength(200);
  });

  it('O8: a placeholder, a contested column and one that lacks something stay open', () => {
    const { fields, open } = added({
      column_7: ['a', 'b'],
      'Shoe size': ['a', 'b'],
      Fee: ['€10', '£12'],
      Empty: [null, null],
    });
    expect(fields).toEqual([]);
    expect(open).toEqual([unmatched('column_7'), unmatched('Shoe size'), unmatched('Fee')]);
  });

  it('O8: the source id and a currency that is used become no field', () => {
    const { fields, open } = added({
      Valuta: ['SEK', 'EUR'],
      ID: ['A-1', 'A-2'],
      Fee: ['10', '10'],
      Bonus: ['10 kr', '12 kr'],
    });
    expect(fields.map(({ key, type }) => [key, type])).toEqual([
      ['fee', 'number'],
      ['bonus', 'money'],
    ]);
    expect(open).toEqual([]);
  });

  it('O8: tables of one type share a new field, unless its kind differs', () => {
    const rack = (name: string, cells: string[]) => table(name, { Gizmo: ['x', 'y'], Rack: cells });
    const { plan } = propose(
      [rack('a', ['x', 'y']), rack('b', ['z', 'w']), rack('c', ['2024-05-31', '2024-06-30'])],
      targets,
      hints,
    );
    expect([0, 1, 2].map((object) => keysOf(plan, object)[1])).toEqual(['rack', 'rack', 'rack_2']);
  });
});

describe('O9, what is open', () => {
  it('O9: in table order, then column order, empty columns never', () => {
    const targets = [target('thing', [field('gizmo', 'text'), field('day', 'date')])];
    const { open } = propose(
      [
        table('b', { Rack: ['q', 'r'], Day: ['05/06/2024', '07/08/2024'], Gizmo: ['x', 'y'] }),
        table('a', { Rack: ['q', 'r'], Shelf: ['s', 't'] }),
        table('c', { Gizmo: ['x', 'y'], Zone: ['q', 'r'], Nothing: [null, ' '] }),
      ],
      targets,
    );
    expect(open).toEqual([
      unmatched('Rack', 'b'),
      { kind: 'date_order', table: 'b', column: 'Day' },
      { kind: 'type_unknown', table: 'a' },
      unmatched('Zone', 'c'),
    ]);
  });

  it('O9: a date with two readings is mapped with the first and listed', () => {
    const { transform, open } = one('date', ['05/06/2024', '07/08/2024']);
    expect(transform).toEqual({ kind: 'date', format: 'dd/MM/yyyy' });
    expect(open).toEqual([{ kind: 'date_order', table: 'things', column: 'Gizmo' }]);
  });

  it('O9: a column about something else than the row takes no field and none away', () => {
    const { plan, open } = propose(
      [
        table('firms', {
          Företag: ['Ek AB', 'Lund AB', 'Berg AB'],
          'Org nr': ['556000-0001', '556000-0002', '556000-0003'],
          'E-post': ['info@ek.example', 'info@lund.example', 'info@berg.example'],
          Fakturamejl: ['faktura@ek.example', 'faktura@lund.example', 'faktura@berg.example'],
          Webbplats: ['https://ek.example', 'https://lund.example', 'https://berg.example'],
          Ort: ['Lund', 'Umeå', 'Malmö'],
          Återförsäljare: ['Nord AB', 'Syd AB', 'Nord AB'],
        }),
      ],
      TARGETS,
    );
    expect(typesOf(plan)).toEqual(['organisation']);
    expect(keysOf(plan)).toEqual(['name', 'number', 'email', 'website', 'city']);
    expect(open).toEqual([unmatched('Fakturamejl', 'firms'), unmatched('Återförsäljare', 'firms')]);
  });

  it('O9: a clear date, and a text of dates, ask nothing', () => {
    expect(one('date', ['31/05/2024', '07/08/2024']).open).toEqual([]);
    expect(one('text', ['05/06/2024', '07/08/2024']).open).toEqual([]);
  });
});

describe('a type given by the caller', () => {
  const contacts: Columns = {
    Name: ['Anna Berg', 'Bo Ek', 'Cia Lund'],
    Email: ['anna@example.com', 'bo@example.com', 'cia@example.com'],
    Phone: ['+46 8 123 456 78', '+46 8 123 456 79', '+46 8 123 456 80'],
    City: ['Lund', 'Umeå', 'Malmö'],
  };
  const known = [target('thing', [field('gizmo', 'text')]), target('other', [field('x', 'text')])];
  const gizmos = (name = 'a') => table(name, { Gizmo: ['x', 'y'], Rack: ['q', 'r'] });
  const fieldsOf = ({ plan }: { plan: IntakePlan }, source: string) =>
    plan.objects.find((object) => object.source === source)?.fields;

  it('types: a table the rules leave open gets the proposal of a recognized one', () => {
    const more = { 'Org nr': ['556000-0001', '556000-0002', '556000-0003'], Employees: ['12'] };
    const recognized = propose([table('a', { ...contacts, ...more })], TARGETS);
    expect(typesOf(recognized.plan)).toEqual(['organisation']);
    expect(typesOf(propose([table('a', contacts)], TARGETS).plan)).toEqual([]);

    const given = propose([table('a', contacts)], TARGETS, HINTS, { a: 'organisation' });
    const isShared = ({ from }: PlanField) => 'column' in from && from.column in contacts;
    expect(given.plan.objects).toEqual([
      {
        ...recognized.plan.objects[0],
        fields: recognized.plan.objects[0]?.fields.filter(isShared),
      },
    ]);
    expect(keysOf(given.plan)).toEqual(['name', 'email', 'phone', 'city']);
    expect(given.open).toEqual([]);
  });

  it('types: the given type wins over the one the rules take', () => {
    const source = table('a', {
      'First name': ['Anna', 'Bo', 'Cia'],
      'Last name': ['Berg', 'Ek', 'Lund'],
      Email: contacts.Email ?? [],
    });
    expect(typesOf(propose([source], TARGETS).plan)).toEqual(['person']);
    const { plan, open } = propose([source], TARGETS, HINTS, { a: 'organisation' });
    expect(typesOf(plan)).toEqual(['organisation']);
    expect(keysOf(plan)).toEqual(['email']);
    expect(open).toEqual([unmatched('First name', 'a'), unmatched('Last name', 'a')]);
  });

  it('types: a table without one matching column is an object of the given type', () => {
    const source = table('a', { ID: ['A-1', 'A-2'], Rack: ['q', 'r'] });
    const { plan, open } = propose([source, table('b', {})], known, HINTS, {
      a: 'thing',
      b: 'other',
    });
    expect(typesOf(plan)).toEqual(['thing', 'other']);
    expect(plan.objects[0]).toMatchObject({ sourceId: 'ID', match: { by: 'link' }, fields: [] });
    expect(open).toEqual([unmatched('Rack', 'a')]);
    const added = propose([source], known, { ...HINTS, allowNewFields: true }, { a: 'thing' });
    expect(keysOf(added.plan)).toEqual(['rack']);
    expect(added.open).toEqual([]);
  });

  it('types: an unknown typeKey is open with what was given, never a ranked type', () => {
    const long = 'x'.repeat(300);
    for (const given of ['nothing', '', 'Thing', 'constructor', '__proto__', long]) {
      const { plan, open } = propose([gizmos(), gizmos('b')], known, HINTS, { a: given });
      expect(plan.objects.map(({ source }) => source)).toEqual(['b']);
      expect(open).toEqual([{ kind: 'type_unknown', table: 'a', given }, unmatched('Rack', 'b')]);
    }
  });

  it('types: a value that is no text is an unknown type and never throws', () => {
    const refuses = {
      toString() {
        throw new Error('no text');
      },
    };
    const cases: [unknown, string][] = [
      [undefined, 'undefined'],
      [null, 'null'],
      [7, '7'],
      [['thing'], 'thing'], // reads like a target, and is still no text
      [Symbol('s'), 'Symbol(s)'],
      [many(100), many(100).join(',').slice(0, 80)],
      [[`${'x'.repeat(79)}😀`], 'x'.repeat(79)], // never half of a sign
      [Object.create(null), 'object'],
      [refuses, 'object'],
    ];
    for (const [value, given] of cases) {
      const types = { a: value } as Record<string, string>;
      const { plan, open } = propose([gizmos()], known, HINTS, types);
      expect(plan.objects).toEqual([]);
      expect(open).toEqual([{ kind: 'type_unknown', table: 'a', given }]);
    }
  });

  it('types: a reference finds the table with a given type', () => {
    const firm = target('firm', [field('title', 'text'), field('code', 'text')]);
    const human = target('human', [
      field('nick', 'text'),
      field('works_at', 'reference', { referenceTo: 'firm' }),
    ]);
    const tables = [
      table('humans', { Nick: many(3), 'Works at': ['F-2', 'F-2', 'F-1'] }),
      table('firms', { ID: ['F-1', 'F-2'], Rack: ['q', 'r'], Shelf: ['s', 't'] }),
    ];
    const without = propose(tables, [firm, human]);
    expect(without.open).toEqual([
      { kind: 'reference_unresolved', table: 'humans', column: 'Works at' },
      { kind: 'type_unknown', table: 'firms' },
    ]);
    const answer = propose(tables, [firm, human], HINTS, { firms: 'firm' });
    expect(fieldsOf(answer, 'humans')?.[1]).toEqual({
      to: { fieldKey: 'works_at' },
      from: { column: 'Works at' },
      transform: { kind: 'reference', object: 'firms', by: 'sourceId' },
      onError: 'skip_value',
    });
    expect(answer.open).toEqual([unmatched('Rack', 'firms'), unmatched('Shelf', 'firms')]);
  });

  it('types: only an own property names a table, also __proto__ and constructor', () => {
    const names = ['__proto__', 'constructor', 'toString'];
    const targets = [...known, ...names.map((key) => target(key, [field('y', 'text')]))];
    const tables = names.map(gizmos);
    // Inherited properties give nothing: neither those of every object nor of a prototype.
    const inherited = Object.create({ constructor: 'other' }) as Record<string, string>;
    for (const types of [{}, inherited]) {
      expect(propose(tables, targets, HINTS, types)).toEqual(propose(tables, targets));
    }
    const own = JSON.parse('{"__proto__":"other","constructor":"__proto__","toString":"nothing"}');
    const { plan, open } = propose(tables, targets, HINTS, own);
    expect(plan.objects.map(({ source }) => source)).toEqual(['__proto__', 'constructor']);
    expect(typesOf(plan)).toEqual(['other', '__proto__']);
    expect(open.at(-1)).toEqual({ kind: 'type_unknown', table: 'toString', given: 'nothing' });
  });

  it('types: one object a name and fifty objects hold for given types too', () => {
    const names = ['', 'value 0', ...many(52)];
    const types = Object.fromEntries(names.map((name) => [name, 'thing']));
    const { plan, open } = propose(names.map(gizmos), known, HINTS, {
      ...types,
      'value 51': 'nothing',
    });
    expect(plan.objects.map(({ source }) => source)).toEqual(many(50));
    expect(open.filter(({ kind }) => kind === 'type_unknown')).toEqual([
      { kind: 'type_unknown', table: '' },
      { kind: 'type_unknown', table: 'value 0' },
      { kind: 'type_unknown', table: 'value 50' },
      { kind: 'type_unknown', table: 'value 51', given: 'nothing' },
    ]);
  });

  it('types: absent, empty or naming no table, the answers are the same', () => {
    const tables = [table('a', contacts), gizmos('b'), table('c', { Odd: ['x'] })];
    const targets = [...TARGETS, ...known];
    const without = propose(tables, targets);
    expect(typesOf(without.plan)).toEqual(['thing']);
    expect(without.open.some((item) => 'given' in item)).toBe(false);
    const input = {
      tables: tables.map((one) => ({ table: one, profiles: detectColumns(one) })),
      targets,
      dictionary,
      hints: HINTS,
    };
    const useless: Record<string, string>[] = [
      {},
      { A: 'thing', 'b ': 'other', nowhere: 'nothing' },
    ];
    for (const types of useless) {
      const before = structuredClone(types);
      expect(proposePlan({ ...input, types })).toEqual(without);
      expect(types).toEqual(before);
    }
  });
});

describe('O10, always valid', () => {
  const text = (key: string) => field(key, 'text');

  it('O10: a table of 250 columns fills the first 200', () => {
    const names = many(250, (n) => `known ${n}`);
    const source = table('wide', Object.fromEntries(names.map((name) => [name, ['x']])));
    const { plan, open } = propose([source], [target('thing', names.map(text))]);
    expect(keysOf(plan)).toEqual(names.slice(0, 200));
    expect(open).toEqual(names.slice(200).map((name) => unmatched(name, 'wide')));
  });

  it('O10: a plan that is too large loses its largest maps first', () => {
    const cells = (length: number, count: number) =>
      many(2000, (n) => `${n % count} ${'x'.repeat(length)}`);
    const columns: Columns = { Small: cells(20, 2000), Large: cells(150, 2000), Rest: ['x'] };
    const source = table('things', columns);
    const profiles = detectColumns(source).map(
      (profile): ColumnProfile => ({ ...profile, kind: 'choice' }),
    );
    const targets = [
      target('thing', [field('small', 'choice'), field('large', 'choice'), field('rest', 'text')]),
    ];
    const { plan, open } = proposePlan({
      tables: [{ table: source, profiles }],
      targets,
      dictionary,
    });
    expect(problems(plan, [source], targets)).toEqual([]);
    expect(keysOf(plan)).toEqual(['small', 'rest']);
    expect(open).toEqual([unmatched('Large')]);
  });

  it('O10: then its last fields, and only as many as needed', () => {
    const names = many(200, (n) => `${n} ${'n'.repeat(3000)}`);
    const source = table('things', Object.fromEntries(names.map((name) => [name, ['x']])));
    const { plan, open } = propose([source], [target('thing', names.map(text))]);
    const kept = keysOf(plan).length;
    expect(kept).toBeGreaterThan(70);
    expect(kept).toBeLessThan(100);
    expect(keysOf(plan)).toEqual(names.slice(0, kept));
    expect(open).toHaveLength(200 - kept);
    const more = structuredClone(plan);
    const last = more.objects[0]?.fields.at(-1);
    if (last !== undefined) more.objects[0]?.fields.push(last);
    expect(planSchema.safeParse(more).success).toBe(false);
  });

  it('O10: a table whose name alone is too long has no object', () => {
    const source = table('n'.repeat(600_000), { Gizmo: ['x'] });
    const { plan, open } = propose([source], [target('thing', [text('gizmo')])]);
    expect(plan.objects).toEqual([]);
    expect(open).toEqual([{ kind: 'type_unknown', table: source.name }]);
  });

  it('O10: names of the prototype, repeated keys and odd tables make a valid plan', () => {
    const names = ['constructor', '__proto__', 'toString', 'ownerId'];
    const fields = [...names, ...names].map((key) => field(key, 'choice'));
    const cells = ['__proto__', 'constructor', 'x'];
    const twice = [target('thing', fields), target('thing', [text('x')]), target('', fields)];
    for (const blank of ['', ' ']) {
      const source: SourceTable = {
        name: '__proto__',
        columns: [...names, 'toString', blank],
        rows: cells.map((cell) => many(6, () => cell)),
      };
      const { plan } = propose([source, table('', { x: ['y'] })], twice, {
        ...HINTS,
        allowNewFields: true,
      });
      expect(keysOf(plan)).toEqual(['constructor', '__proto__', 'ownerId']);
    }
    expect(propose([], []).plan.objects).toEqual([]);
    expect(propose([table('none', {})], twice).open).toHaveLength(1);
  });

  it('O10: a text no answer can carry gets what it means all the same, or the column stays open', () => {
    const source = table('things', { Gizmo: ['__proto__', 'proto', 'x', 'x'] });
    const labelled = (...labels: string[]) => {
      const options = labels.map((label) => ({ id: `id ${label}`, labels: [label] }));
      return propose([source], [target('thing', [field('gizmo', 'choice', { options })])]);
    };
    const valueFrom = ({ plan }: ReturnType<typeof labelled>) =>
      applyPlan(plan.objects[0] as PlanObject, source.columns, ['__proto__']).values.gizmo;
    expect(valueFrom(labelled('x', 'proto'))).toEqual({ option: { optionId: 'id proto' } });
    // An option of its own, which the plan could only name by the text.
    const { plan, open } = labelled('x', 'proto', '__proto__');
    expect([plan.objects[0]?.fields, open]).toEqual([[], [unmatched('Gizmo')]]);

    const { transform } = one('choice', ['__proto__', '__proto__', 'x', 'x']);
    expect(transform).toEqual({ kind: 'choice', map: { x: { newOption: 'x' } }, other: 'new' });
    const fields = [{ ...goodField, transform: transform as Transform }];
    const made = { source: 's', target: { typeKey: 't' }, match: { by: 'link' as const }, fields };
    expect(applyPlan(made, ['F'], ['__proto__']).values.f).toEqual({
      option: { newOption: '__proto__' },
    });
  });

  it('O10: invalid hints count as absent and the input is not changed', () => {
    const source = table('things', { Gizmo: ['10', '10'], Rack: ['a', 'b'] });
    const input = {
      tables: [{ table: source, profiles: detectColumns(source) }],
      targets: [target('thing', [field('gizmo', 'money')])],
      dictionary,
      hints: { defaultCountry: 'xx', defaultCurrency: 'xx', zone: 'xx' },
    };
    const before = structuredClone(input);
    const wrong = proposePlan(input);
    expect(input).toEqual(before);
    const { hints: _, ...rest } = input;
    expect(wrong).toEqual(proposePlan(rest));
    expect(wrong.open).toEqual([unmatched('Gizmo'), unmatched('Rack')]);
  });
});
