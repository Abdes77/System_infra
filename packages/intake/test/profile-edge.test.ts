// The worst a file, a stored profile or a workspace can hold, against `profileSchema`,
// `matchProfile` and `planFromProfile`: nothing throws, nothing is lost unseen, no row gets an
// option it does not say, and the plan is always one that can be applied.
import { describe, expect, it } from 'vitest';
import {
  applyPlan,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  loadOrder,
  matchProfile,
  normalizeHeader,
  type OpenItem,
  type OptionRef,
  type PlanField,
  type PlanObject,
  type Profile,
  type ProfileTable,
  type ProposeHints,
  planFromProfile,
  planIssues,
  planSchema,
  profileSchema,
  type SourceTable,
  type TargetField,
  type TargetType,
  type Transform,
} from '../src/index.ts';
import {
  fieldbookProfile,
  fieldbookTables,
  fill,
  ledgerProfile,
  ledgerTables,
  leftOut,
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
/** One sign that stands for 18 letters. */
const LIGATURE = '\uFDFA';
const PLAN_BYTES = 524_288;

const times = <T>(n: number, make: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => make(i));
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const accepts = (profile: unknown) => profileSchema.safeParse(profile).success;

interface Run {
  tables?: SourceTable[];
  targets?: TargetType[];
  hints?: unknown;
}

/** The answer for an export; every one is held against what holds whatever the input. */
function run(profile: Profile, how: Run = {}) {
  const { tables = ledgerTables(), targets = profileTargets(), hints = HINTS } = how;
  const match = matchProfile(tables, [profile]) ?? { profileId: profile.id, score: 0, tables: [] };
  const entries = tables.map((table) => ({ table, profiles: detectColumns(table) }));
  const { plan, open } = planFromProfile(profile, match, entries, targets, {
    dictionary: DICTIONARY,
    hints: hints as ProposeHints,
  });
  expect(planSchema.safeParse(plan).data).toEqual(plan);
  expect(planIssues(plan, { tables, targets }).filter(({ level }) => level === 'error')).toEqual(
    [],
  );
  const planned = new Set(plan.objects.map(({ source }) => source));
  for (const { name } of tables) {
    const isOpen = open.some((item) => item.kind === 'type_unknown' && item.table === name);
    expect(planned.has(name) || isOpen).toBe(true);
  }
  return { plan, open, match, tables, targets };
}

function objectOf(plan: IntakePlan, source: string): PlanObject {
  const object = plan.objects.find((one) => one.source === source);
  if (!object) throw new Error(`no object for ${source}`);
  return object;
}
const keyOf = ({ to }: PlanField) =>
  'fieldKey' in to ? to.fieldKey : 'newField' in to ? to.newField.key : 'ownerId';
const keysOf = (plan: IntakePlan, source: string) => objectOf(plan, source).fields.map(keyOf);
const fieldOf = (plan: IntakePlan, source: string, key: string) =>
  objectOf(plan, source).fields.find((field) => keyOf(field) === key);
const openOf = (open: OpenItem[], table: string) =>
  open.flatMap((item) =>
    item.table !== table
      ? []
      : [item.kind === 'type_unknown' ? item.kind : `${item.kind} ${item.column}`],
  );

function recordTable(profile: Profile, id: string): RecordTable {
  const table = profile.tables.find((one) => one.id === id);
  if (!table || !('object' in table)) throw new Error(`no object ${id}`);
  return table;
}
const applied = (plan: IntakePlan, table: SourceTable) =>
  table.rows.map((row) => applyPlan(objectOf(plan, table.name), table.columns, row));

/** A field of the workspace that text, or the options named, can fill. */
function field(key: string, type: TargetField['type'], more: Partial<TargetField> = {}) {
  return { key, labels: [key], type, required: false, writable: true, indexed: false, ...more };
}
const choice = (map: Record<string, OptionRef>): Transform => ({
  kind: 'choice',
  map,
  other: 'new',
});
const text = (): Transform => ({ kind: 'text' });

/** A sales export with a stage and the two columns that decide it. */
const sales = (rows: (string | null)[][]): SourceTable => ({
  name: 'sales',
  columns: ['Sale ID', 'Title', 'Stage', 'Is won', 'Is closed'],
  rows: rows.map((cells, r) => [`s${r}`, `Sale ${r}`, ...cells]),
});

function freeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const member of Object.values(value)) freeze(member);
  return value;
}

describe('a profile at its limits', () => {
  /** 40 tables; one with 300 groups, 40 aliases and five overrides of 100 words each. */
  function largest(): Profile {
    const words = Object.fromEntries(times(100, (w) => [`word ${w}`, 'won']));
    const table: RecordTable = {
      id: 'things',
      recognise: {
        required: [times(40, (a) => `id ${a}`)],
        optional: times(299, (g) => [`g${g}`]),
      },
      object: {
        source: 'things',
        target: { typeKey: 'thing' },
        sourceId: 'id 0',
        match: { by: 'link' },
        fields: [
          fill('stage', 'g0', choice({})),
          ...times(199, (n) => fill(`f${n}`, `g${n + 1}`, text())),
        ],
      },
      override: times(5, (o) => ({ to: 'stage', by: `g${290 + o}`, map: words })),
    };
    return profileOf('largest', table, ...times(39, (t) => leftOut(`t${t}`, [[`only ${t}`]])));
  }

  it('edge: every size of a profile at its limit is accepted and used to its last entry', () => {
    const profile = largest();
    expect(accepts(profile)).toBe(true);
    const columns = ['ID 39', ...times(299, (g) => `G${g}`)];
    const rows = times(3, (r) =>
      columns.map((_, c) => (c === 295 && r === 1 ? 'Word 99' : `v${r}`)),
    );
    const tables = [
      { name: 'things', columns, rows },
      { name: 'last', columns: ['Only 38'], rows: [['x']] },
    ];
    const fields = [
      field('stage', 'choice', { options: [{ id: 'won', labels: ['Won'] }] }),
      ...times(199, (n) => field(`f${n}`, 'text')),
    ];
    const { plan, open } = run(profile, {
      tables,
      targets: [{ key: 'thing', labels: ['Thing'], fields }],
    });
    expect(objectOf(plan, 'things').fields).toHaveLength(200);
    expect(objectOf(plan, 'things').sourceId).toBe('ID 39');
    expect(applied(plan, tables[0] as SourceTable).map(({ values }) => values.stage)).toEqual([
      { option: { newOption: 'v0' } },
      { option: { optionId: 'won' } },
      { option: { newOption: 'v2' } },
    ]);
    expect(openOf(open, 'last')).toEqual(['type_unknown']);
  });

  it('edge: every size of a profile over its limit is refused', () => {
    const over: ((table: RecordTable, profile: Profile) => void)[] = [
      (_, { tables }) => tables.push(leftOut('one more', [['x']])),
      ({ recognise }) => recognise.optional?.push(['g299']),
      ({ recognise }) => recognise.required[0]?.push('id 40'),
      ({ recognise }) => recognise.required.splice(0),
      ({ override = [] }) => override.push({ to: 'stage', by: 'g1', map: {} }),
      ({ override = [] }) => Object.assign(override[4]?.map ?? {}, { 'word 100': 'won' }),
      ({ object }) => object.fields.push(fill('f199', 'g200', text())),
      (_, profile) => {
        profile.system.name = 'x'.repeat(262_144);
      },
    ];
    for (const change of over) {
      const profile = largest();
      change(recordTable(profile, 'things'), profile);
      expect(accepts(profile)).toBe(false);
    }
  });

  it('edge: an alias or a header of more than 10,000 signs is no name and costs no time', () => {
    const withAlias = (alias: string) => profileOf('p', leftOut('t', [[alias]]));
    expect(accepts(withAlias('x'.repeat(10_000)))).toBe(true);
    expect(accepts(withAlias('x'.repeat(10_001)))).toBe(false);
    // Written out it would be longer than a text can be: `normalize` throws.
    expect(accepts(withAlias(LIGATURE.repeat(32_000_000)))).toBe(false);
    const header = (signs: string) => [{ name: 't', columns: [`Name${signs}`] }];
    const profile = withAlias('name');
    expect(matchProfile(header('!'.repeat(9_996)), [profile])).not.toBeNull();
    expect(matchProfile(header('!'.repeat(9_997)), [profile])).toBeNull();
    expect(matchProfile(header(LIGATURE.repeat(32_000_000)), [profile])).toBeNull();
  });

  it('edge: a file name of 65,000 signs decides between two tables like any other', () => {
    const named = (id: string, ...fileNames: string[]): ProfileTable => {
      const table = leftOut(id, [['name']]);
      return { ...table, recognise: { ...table.recognise, fileNames } };
    };
    const profile = profileOf('p', named('a', 'list'), named('b', 'other'));
    const found = (name: string) =>
      matchProfile([{ name, columns: ['Name'] }], [profile])?.tables.map((one) => one.profileTable);
    expect(found('dir/List a')).toEqual(['a']);
    expect(found(`List ${'a '.repeat(4_900)}`)).toEqual(['a']);
    expect(found('Lists')).toBeUndefined();
    expect(found(`List ${'a '.repeat(32_000)}`)).toBeUndefined();
  });
});

describe('names', () => {
  it('edge: names of prototype members are names like any other, everywhere', () => {
    const names = ['__proto__', 'constructor', 'toString'];
    const next = (n: number) => names[(n + 1) % 3] as string;
    const profile = profileOf(
      '__proto__',
      ...names.map(
        (name, n): ProfileTable => ({
          id: name,
          recognise: { required: [[normalizeHeader(name)], [`x${n}`]], fileNames: ['constructor'] },
          object: {
            source: name,
            target: { typeKey: name },
            sourceId: normalizeHeader(name),
            match: { by: 'link' },
            fields: [
              fill(name, normalizeHeader(name), choice({ constructor: { optionId: name } })),
              fill('ref', `x${n}`, { kind: 'reference', object: next(n), by: 'sourceId' }),
            ],
          },
          override: [{ to: name, by: `x${n}`, map: { toString: name } }],
        }),
      ),
    );
    expect(accepts(profile)).toBe(true);
    const tables = names.map((name, n) => ({
      name,
      columns: [name, `X${n}`],
      rows: [
        ['constructor', 'constructor'],
        ['valueOf', 'toString'],
        ['__proto__', '__proto__'],
        ['valueOf', null],
      ],
    }));
    const targets = names.map((name, n) => ({
      key: name,
      labels: [name],
      fields: [
        field(name, 'choice', { options: [{ id: name, labels: [] }] }),
        field('ref', 'reference', { referenceTo: next(n) }),
      ],
    }));
    const { plan, open } = run(profile, { tables, targets });
    expect(open).toEqual([]);
    for (const table of tables) {
      const { name } = table;
      expect(applied(plan, table).map(({ values }) => Object.entries(values)[0])).toEqual([
        [name, { option: { optionId: name } }],
        [name, { option: { optionId: name } }],
        [name, { option: { newOption: '__proto__' } }],
        [name, { option: { newOption: 'valueOf' } }],
      ]);
    }
    const map = (word: string) => {
      const copy = ledgerProfile();
      const [first] = recordTable(copy, 'sales').override ?? [];
      Object.defineProperty(first?.map, word, { value: 'won', enumerable: true });
      return copy;
    };
    expect(accepts(map('constructor'))).toBe(true);
    expect(accepts(map('__proto__'))).toBe(false);
  });

  it('edge: of 500 headers that are one the first is used and none is lost', () => {
    const alike = times(498, (n) => `First name${'!'.repeat(n)}`);
    const columns = ['Person ID', 'Surname', ...alike];
    const rows = times(20, (r) => columns.map((_, c) => `v ${r} ${c}`));
    const { plan, open } = run(ledgerProfile(), { tables: [{ name: 'people', columns, rows }] });
    expect(fieldOf(plan, 'people', 'first_name')?.from).toEqual({ column: 'First name' });
    const used = new Set(
      objectOf(plan, 'people').fields.flatMap(({ from }) => ('column' in from ? from.column : [])),
    );
    const unused = columns.filter((column) => column !== 'Person ID' && !used.has(column));
    expect(openOf(open, 'people')).toEqual(unused.map((column) => `column_unmatched ${column}`));
  });

  it('edge: headers of signs alone name no group and none is lost', () => {
    const signs = times(300, (n) => '?'.repeat(n + 1));
    const columns = ['Person ID', 'First name', 'Surname', ...signs];
    const rows = times(5, (r) => columns.map((_, c) => `v ${r} ${c}`));
    const { plan, open } = run(ledgerProfile(), { tables: [{ name: 'people', columns, rows }] });
    const used = objectOf(plan, 'people').fields.flatMap(({ from }) =>
      'column' in from ? from.column : [],
    );
    const seen = [...used, ...open.flatMap((item) => ('column' in item ? item.column : []))];
    expect(seen.filter((column) => signs.includes(column)).sort()).toEqual([...signs].sort());
    expect(matchProfile([{ name: 'people', columns: signs }], [ledgerProfile()])).toBeNull();
  });

  it('edge: two tables of one name are both asked for and take no other table with them', () => {
    const [people, ...others] = ledgerTables() as [SourceTable, ...SourceTable[]];
    const { plan, open } = run(ledgerProfile(), { tables: [people, ...others, people] });
    expect(plan.objects.map(({ source }) => source)).toEqual(['organisations', 'sales']);
    expect(openOf(open, 'people')).toEqual(['type_unknown', 'type_unknown']);
  });

  it('edge: a table name of 600,000 signs does not take the room of the others', () => {
    const tables = ledgerTables();
    const [people] = tables;
    if (people) people.name = 'x'.repeat(600_000);
    const { plan, open } = run(ledgerProfile(), { tables });
    expect(plan.objects.map(({ source }) => source)).toEqual(['organisations', 'sales']);
    expect(keysOf(plan, 'sales')).toContain('stage');
    expect(openOf(open, 'sales')).toEqual(['reference_unresolved Person ID']);
  });
});

describe('headers as long as a reader gives them', () => {
  /** The readers cut a header at 100,000 signs and keep its blanks. */
  const padded = (header: string) => header.padEnd(100_000);
  const others = ['organisations', 'sales'];
  const fieldsOf = (plan: IntakePlan) =>
    others.map((source) => keysOf(plan, source).filter((key) => key !== 'person'));

  it('edge: known headers padded to 100,000 signs take no room from the other tables', () => {
    const whole = fieldsOf(run(ledgerProfile()).plan);
    const optional = ledgerTables();
    const [people] = optional as [SourceTable];
    people.columns = people.columns.map((column, c) => (c < 3 ? column : padded(column)));
    const some = run(ledgerProfile(), { tables: optional });
    expect(keysOf(some.plan, 'people')).toEqual(['first_name', 'last_name']);
    expect(openOf(some.open, 'people')).toEqual(
      people.columns.slice(3).map((column) => `column_unmatched ${column}`),
    );
    expect(fieldsOf(some.plan)).toEqual(whole);

    const all = ledgerTables();
    const [first] = all as [SourceTable];
    first.columns = first.columns.map(padded);
    const none = run(ledgerProfile(), { tables: all });
    expect(openOf(none.open, 'people')).toEqual(['type_unknown']);
    expect(fieldsOf(none.plan)).toEqual(whole);
  });

  it('edge: unknown headers padded to 100,000 signs are asked for and take no room', () => {
    const whole = fieldsOf(run(ledgerProfile()).plan);
    const own = times(8, (n) => padded(`Shoe size ${n}`));
    const tables = ledgerTables();
    const [people] = tables as [SourceTable];
    people.columns.push(...own);
    people.rows = people.rows.map((row, r) => [...row, ...own.map((_, n) => `${30 + r + n}`)]);
    // A table of the customer's own, which goes to the rules whole.
    tables.push({
      name: 'members',
      columns: ['First name', 'Last name', 'Email', ...own],
      rows: people.rows.map((row) => [row[1] ?? '', row[2] ?? '', row[3] ?? '', ...own]),
    });
    const { plan, open } = run(ledgerProfile(), { tables });
    expect(fieldsOf(plan)).toEqual(whole);
    const asked = own.map((column) => `column_unmatched ${column}`);
    expect(openOf(open, 'people')).toEqual(expect.arrayContaining(asked));
    expect(openOf(open, 'members')).toEqual(expect.arrayContaining(asked));
  });
});

describe('profiles and workspaces that make no sense', () => {
  const linked = (id: string, to: string, sourceId?: string): RecordTable => ({
    id,
    recognise: { required: [[`${id} id`], [`${id} link`]] },
    object: {
      source: id,
      target: { typeKey: id },
      ...(sourceId !== undefined && { sourceId }),
      match: { by: 'link' },
      fields: [fill('link', `${id} link`, { kind: 'reference', object: to, by: 'sourceId' })],
    },
  });
  const ring = ['a', 'b', 'c'];
  const ringTables = ring.map((id) => ({
    name: id,
    columns: [`${id} id`, `${id} link`],
    rows: [['1', '1']],
  }));
  const ringTargets = ring.map((id, n) => ({
    key: id,
    labels: [id],
    fields: [field('link', 'reference', { referenceTo: ring[(n + 1) % 3] as string })],
  }));

  it('edge: references that form a circle are cut once and the cut one is asked for', () => {
    const profile = profileOf('ring', linked('a', 'b', 'a id'), linked('b', 'c', 'b id'), {
      ...linked('c', 'a', 'c id'),
    });
    expect(accepts(profile)).toBe(true);
    const { plan, open } = run(profile, { tables: ringTables, targets: ringTargets });
    expect(loadOrder(plan).levels).toEqual([['c'], ['b'], ['a']]);
    expect(open).toEqual([{ kind: 'reference_unresolved', table: 'c', column: 'c link' }]);
  });

  it('edge: a reference by the id of a table that has none is asked for', () => {
    const profile = profileOf('ring', linked('a', 'b', 'a id'), linked('b', 'c'));
    recordTable(profile, 'b').object.fields = [];
    expect(accepts(profile)).toBe(true);
    const { plan, open } = run(profile, { tables: ringTables.slice(0, 2), targets: ringTargets });
    expect(plan.objects.map(({ fields }) => fields.length)).toEqual([0, 0]);
    expect(openOf(open, 'a')).toEqual(['reference_unresolved a link']);
  });

  it('edge: a profile that leaves out all its tables gives an empty plan', () => {
    const profile = profileOf(
      'none',
      ...ledgerProfile().tables.map(({ id, recognise }) => leftOut(id, recognise.required)),
    );
    expect(accepts(profile)).toBe(true);
    const { plan, open, match } = run(profile);
    expect(match.score).toBe(1);
    expect(plan).toEqual({ version: 1, objects: [] });
    expect(open.map(({ kind }) => kind)).toEqual(times(4, () => 'type_unknown'));
  });

  it('edge: an override map without words, or with two that are one, decides nothing wrongly', () => {
    const table = sales([
      ['New', 'yes', null],
      ['New', 'YES!', 'done'],
      ['New', 'no', 'done'],
    ]);
    const stages = (map: Record<string, string>) => {
      const profile = ledgerProfile();
      recordTable(profile, 'sales').override = [
        { to: 'stage', by: 'is won', map },
        { to: 'stage', by: 'is closed', map: { DONE: 'lost' } },
      ];
      expect(accepts(profile)).toBe(true);
      return applied(run(profile, { tables: [table] }).plan, table).map(({ values }) => {
        return JSON.stringify(values.stage).replace(/\W+|option(Id)?/g, '');
      });
    };
    expect(stages({})).toEqual(['new', 'lost', 'lost']);
    expect(stages({ '': 'won' })).toEqual(['new', 'lost', 'lost']);
    expect(stages({ yes: 'won', 'YES!': 'lost' })).toEqual(['new', 'lost', 'lost']);
    expect(stages({ yes: 'won', 'YES!': 'won' })).toEqual(['won', 'won', 'lost']);
  });

  it('edge: targets and hints of any kind give a plan that can be applied', () => {
    const good = profileTargets();
    const targets: TargetType[][] = [
      [],
      good.map((type) => ({ ...type, fields: [] })),
      [...good, ...good.map((type) => ({ ...type, fields: [] }))],
      good.map((type) => ({
        ...type,
        fields: [
          ...type.fields,
          ...type.fields.map((one) => ({ ...one, type: 'orgUnit' as const })),
        ],
      })),
      good.map((type) => ({ ...type, fields: type.fields.map((one) => ({ ...one, key: '' })) })),
      good.map((type) => ({
        ...type,
        fields: type.fields.map(({ options: _, referenceTo: __, ...one }) => ({
          ...one,
          type: 'choice' as const,
        })),
      })),
    ];
    const hints: unknown[] = [
      undefined,
      null,
      {},
      { zone: 5, defaultCurrency: {}, defaultCountry: [], allowNewFields: 'yes' },
      { zone: 'Mars/One', defaultCurrency: 'XXXX', defaultCountry: 'zz', allowNewFields: true },
      { zone: '__proto__', defaultCurrency: 'constructor', defaultCountry: 'toString' },
    ];
    for (const types of targets) {
      for (const hint of hints) {
        run(ledgerProfile(), { targets: types, hints: hint });
        run(fieldbookProfile(), { tables: fieldbookTables(), targets: types, hints: hint });
      }
    }
    // The first type and field of a key count, as in `planIssues`.
    expect(run(ledgerProfile(), { targets: targets[2] ?? [] }).plan).toEqual(
      run(ledgerProfile()).plan,
    );
  });

  it('edge: two new keys of 40 signs that are cut to one stay two fields', () => {
    const keys = ['x', 'y'].map((last) => `${'a'.repeat(39)}${last}`);
    const profile = profileOf('p', {
      id: 't',
      recognise: { required: [['one'], ['two']] },
      object: {
        source: 't',
        target: { typeKey: 'thing' },
        match: { by: 'link' },
        fields: keys.map((key, n) =>
          fill({ newField: { key, type: 'text', label: 'Same' } }, ['one', 'two'][n] ?? '', text()),
        ),
      },
    });
    expect(accepts(profile)).toBe(true);
    const targets = [{ key: 'thing', labels: [], fields: keys.map((key) => field(key, 'number')) }];
    const tables = [{ name: 't', columns: ['One', 'Two'], rows: [['p', 'q']] }];
    const { plan } = run(profile, { tables, targets });
    const cut = 'a'.repeat(38);
    expect(keysOf(plan, 't')).toEqual([`${cut}_2`, `${cut}_3`]);
  });

  it('edge: the owner of a record is not the field `ownerId` that a match names', () => {
    const profile = ledgerProfile();
    const { object } = recordTable(profile, 'people');
    object.match = { by: 'field', fieldKey: 'ownerId' };
    const targets = profileTargets().map((type) => ({
      ...type,
      fields: [...type.fields, field('ownerId', 'text', { indexed: true })],
    }));
    const { plan } = run(profile, { targets });
    expect(keysOf(plan, 'people')).toContain('ownerId');
    expect(objectOf(plan, 'people').match).toEqual({ by: 'link' });
  });

  it('edge: 2,000 options the workspace no longer has keep the word of the file, in time', () => {
    const profile = ledgerProfile();
    const tags = recordTable(profile, 'organisations').object.fields.find(
      (one) => keyOf(one) === 'tags',
    );
    if (tags?.transform.kind !== 'multiChoice') throw new Error('no tags');
    tags.transform.map = Object.fromEntries(times(2_000, (w) => [`tag ${w}`, { optionId: 'x' }]));
    const [, organisations] = ledgerTables() as [SourceTable, SourceTable];
    const labels = organisations.columns.indexOf('Labels');
    organisations.rows = times(1_000, (r) => {
      const row: (string | null)[] = [`o${r}`, `Name ${r}`, null, null, null, null, null];
      row[labels] = `Other ${r};TAG ${r % 50}`;
      return row;
    });
    const start = performance.now();
    const { plan } = run(profile, { tables: [organisations] });
    expect(performance.now() - start).toBeLessThan(4_000); // before: every word against every cell
    const planned = fieldOf(plan, 'organisations', 'tags')?.transform;
    expect(planned?.kind === 'multiChoice' && planned.map['tag 7']).toEqual({ newOption: 'TAG 7' });
    expect(planned?.kind === 'multiChoice' && planned.map['tag 70']).toEqual({
      newOption: 'tag 70',
    });
  });
});

describe('an option the workspace no longer has', () => {
  it('edge: cells of 100,000 signs are no spelling of it and cost no time', () => {
    const targets = profileTargets().map((type) => ({
      ...type,
      fields: type.fields.map((one) => (one.key === 'stage' ? { ...one, options: [] } : one)),
    }));
    const long = times(500, (r) => [`s${r}`, 'x', `${LIGATURE.repeat(100_000)}${r}`]);
    const table: SourceTable = {
      name: 'sales',
      columns: ['Sale ID', 'Title', 'Stage'],
      rows: [...long, ['s', 'x', 'NEW'], ['t', 'x', `Won${'!'.repeat(300)}`]],
    };
    const profiles = detectColumns(table);
    const match = matchProfile([table], [ledgerProfile()]);
    if (!match) throw new Error('not recognised');
    const start = performance.now();
    const { plan } = planFromProfile(ledgerProfile(), match, [{ table, profiles }], targets, {
      dictionary: DICTIONARY,
      hints: HINTS,
    });
    expect(performance.now() - start).toBeLessThan(4_000); // before: 44 s
    expect(fieldOf(plan, 'sales', 'stage')?.transform).toEqual(
      choice({ new: { newOption: 'NEW' }, won: { newOption: 'won' } }),
    );
    // A longer spelling took the option out of the map, and its rows were without a stage.
    const [row] = applied(plan, { ...table, rows: table.rows.slice(-1) });
    expect(row?.values.stage).toEqual({ option: { newOption: 'won' } });
  });
});

describe('a choice that further columns decide', () => {
  /** The rule read plainly: won, else lost, else the row's own word. */
  function meant([stage, won, closed]: (string | null)[]): OptionRef | null {
    const word = (cell: string | null | undefined) => (cell ?? '').trim();
    const isYes = (cell: string | null | undefined) => ['yes', 'YES!'].includes(word(cell));
    if (isYes(won)) return { optionId: 'won' };
    if (isYes(closed)) return { optionId: 'lost' };
    const own = word(stage);
    if (own === '') return null;
    // An option is the same word with other signs: `New |` is `New`.
    const option = new Map([
      ['New', 'new'],
      ['New |', 'new'],
      ['WON', 'won'],
    ]).get(own);
    return option === undefined ? { newOption: own } : { optionId: option };
  }

  it('edge: of 2,000 rows with hostile cells none is won or lost wrongly', () => {
    // 10 x 7 x 7 combinations: the join text inside a cell and at its ends, blank cells, keys that
    // two combinations share, names of prototype members.
    const stages = ['New', 'WON', 'Offer', 'Won | yes', '| yes', 'New |', 'yes', 'constructor'];
    const cells = [
      [...stages, null, '__proto__'],
      ['yes', ' YES! ', 'no', '', '|', 'New', 'toString'],
      ['yes', 'no', null, '| ', 'no | yes', 'constructor', 'Won'],
    ];
    let seed = 20_261_224;
    const next = (n: number) => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return Math.floor((seed / 2 ** 32) * n);
    };
    const rows = times(2_000, () => cells.map((list) => list[next(list.length)] ?? null));
    const table = sales(rows);
    const { plan } = run(ledgerProfile(), { tables: [table] });
    expect(fieldOf(plan, 'sales', 'stage')?.from).toMatchObject({ join: ' | ' });

    // What the rows of one key mean; a key of which two forms are one is read as that one.
    const meanings = new Map<string, Set<string>>();
    const keys = rows.map((row) =>
      normalizeHeader(
        row
          .map((cell) => (cell ?? '').trim())
          .filter((cell) => cell !== '')
          .join(' | '),
      ),
    );
    rows.forEach((row, r) => {
      const key = keys[r] ?? '';
      meanings.set(key, (meanings.get(key) ?? new Set()).add(JSON.stringify(meant(row))));
    });
    let right = 0;
    applied(plan, table).forEach(({ values, issues }, r) => {
      const wanted = meant(rows[r] ?? []);
      const value = values.stage;
      const issue = issues.find(({ to }) => to === 'stage')?.code;
      if (value !== undefined) {
        expect({ row: rows[r], value }).toEqual({ row: rows[r], value: { option: wanted } });
        right += 1;
        return;
      }
      if (wanted === null) return;
      // No value is only for a row whose key means several things, and then it is said.
      expect(issue).toBe('unknown_option');
      const key = keys[r] ?? '';
      expect({
        row: rows[r],
        isShared: (meanings.get(key)?.size ?? 0) > 1 || key === 'proto',
      }).toEqual({ row: rows[r], isShared: true });
    });
    expect(right).toBeGreaterThan(1_000);
  });

  it('edge: the word `__proto__` beside a row without a word is an issue, not silence', () => {
    const table = sales([
      ['__proto__', null, null],
      [null, 'no', null],
    ]);
    const { plan } = run(ledgerProfile(), { tables: [table] });
    expect(applied(plan, table)[0]?.issues).toMatchObject([
      { to: 'stage', code: 'unknown_option' },
    ]);
  });

  it('edge: a cell of 100,000 signs decides nothing wrongly and costs no time', () => {
    const long = 'x'.repeat(100_000);
    const table = sales([
      ['New', long, null],
      ['New', long, 'yes'],
      ['New', 'yes', null],
      [long, 'yes', null],
      [long, 'no', null],
    ]);
    const { plan } = run(ledgerProfile(), { tables: [table] });
    expect(applied(plan, table).map(({ values }) => values.stage)).toEqual([
      { option: { optionId: 'new' } },
      { option: { optionId: 'lost' } },
      { option: { optionId: 'won' } },
      { option: { optionId: 'won' } },
      undefined, // too long for an option of its own
    ]);
    // More text than a plan holds: nobody could settle it, so the field is asked for at once.
    const many = sales(times(500, (r) => ['New', `${LIGATURE.repeat(100_000)}${r}`, null]));
    const profiles = detectColumns(many);
    const profile = ledgerProfile();
    const match = {
      profileId: 'ledger',
      score: 1,
      tables: [{ table: 'sales', profileTable: 'sales' }],
    };
    const start = performance.now();
    const { open } = planFromProfile(
      profile,
      match,
      [{ table: many, profiles }],
      profileTargets(),
      { dictionary: DICTIONARY, hints: HINTS },
    );
    expect(performance.now() - start).toBeLessThan(4_000); // before: three minutes
    expect(openOf(open, 'sales')).toEqual(['column_unmatched Stage', 'column_unmatched Is won']);
    // Written out it would be longer than a text can be: `normalize` throws.
    const one = sales([['New', LIGATURE.repeat(32_000_000), null]]);
    expect(openOf(run(ledgerProfile(), { tables: [one] }).open, 'sales')).toEqual([
      'column_unmatched Stage',
      'column_unmatched Is won',
    ]);
  });

  it('edge: 500 combinations up to the last byte of a plan are kept, one more of either is not', () => {
    const table = (length: number, combinations = 500) =>
      sales(
        times(combinations, (r) => ['New', `${r}`.padStart(3, '0').padEnd(length, 'x'), 'yes']),
      );
    const planOf = (one: SourceTable) => run(ledgerProfile(), { tables: [one] });
    const room = PLAN_BYTES - bytes(planOf(table(10)).plan);
    const length = 10 + Math.floor(room / 500);
    const full = table(length);
    const { plan } = planOf(full);
    expect(bytes(plan)).toBeGreaterThan(PLAN_BYTES - 500);
    expect(bytes(plan)).toBeLessThanOrEqual(PLAN_BYTES);
    expect(
      applied(plan, full).every(({ values }) => JSON.stringify(values.stage).includes('lost')),
    ).toBe(true);
    for (const over of [table(length + 1), table(10, 501)]) {
      const answer = planOf(over);
      expect(keysOf(answer.plan, 'sales')).toEqual(['name']);
      expect(openOf(answer.open, 'sales')).toEqual([
        'column_unmatched Stage',
        'column_unmatched Is won',
        'column_unmatched Is closed',
      ]);
    }
  });
});

describe('what goes in and what comes out', () => {
  it('edge: frozen input is enough', () => {
    const samples: [Profile, SourceTable[]][] = [
      [ledgerProfile(), ledgerTables()],
      [fieldbookProfile(), fieldbookTables()],
    ];
    for (const [profile, tables] of samples) {
      expect(accepts(freeze(profile))).toBe(true);
      const { plan, open } = run(profile, {
        tables: freeze(tables),
        targets: freeze(profileTargets()),
        hints: freeze({ ...HINTS }),
      });
      expect(plan.objects).toHaveLength(3);
      expect(open.length).toBeGreaterThan(0);
    }
  });

  it('edge: whoever changes an answer changes neither the profile nor the next answer', () => {
    const profile = ledgerProfile();
    const before = structuredClone(profile);
    const first = run(profile);
    const kept = structuredClone({ plan: first.plan, open: first.open, match: first.match });
    const wreck = (value: unknown) => {
      if (typeof value !== 'object' || value === null) return;
      for (const member of Object.values(value)) wreck(member);
      if (Array.isArray(value)) value.splice(0);
      else for (const key of Object.keys(value)) Reflect.deleteProperty(value, key);
    };
    wreck(first.plan);
    wreck(first.open);
    wreck(first.match);
    wreck(profileSchema.parse(profile));
    expect(profile).toEqual(before);
    const { plan, open, match } = run(profile);
    expect({ plan, open, match }).toEqual(kept);
  });

  it('edge: no open item, issue or exception carries the text of a cell', () => {
    const secret = 'geheim';
    const rows = [
      [`${secret} 1`, 'yes', 'yes'],
      [`${secret} 2`, null, 'yes'],
      [`${secret} 2`, 'yes', null],
      [null, `${secret} 3`, `${secret} 4`],
      [secret.repeat(40), 'no', 'no'],
    ];
    const { plan, open } = run(ledgerProfile(), { tables: [sales(rows)] });
    expect(JSON.stringify(plan)).toContain(secret); // the plan does: its map is made of words
    expect(JSON.stringify(open)).not.toContain(secret);
    // Held against a workspace that has changed since, the plan has every kind of fault.
    for (const targets of [[], profileTargets().map((type) => ({ ...type, fields: [] }))]) {
      const issues = planIssues(plan, { tables: [], targets });
      expect(issues.length).toBeGreaterThan(0);
      expect(JSON.stringify(issues)).not.toContain(secret);
    }
    // A table nobody checked: short and long rows, and cells that are no text.
    const unchecked = sales(rows);
    const cells = [[], [1, {}, [secret], secret, null, secret], [secret, true, 7]] as unknown;
    unchecked.rows = [...unchecked.rows, ...(cells as SourceTable['rows'])];
    expect(() => run(ledgerProfile(), { tables: [unchecked] })).not.toThrow();
  });

  it('edge: 50 tables of 500 columns and 1,000 rows are planned within 10 s', () => {
    const kinds = [
      'text',
      'number',
      'choice',
      'dateTime',
      'money',
      'email',
      'phone',
      'url',
    ] as const;
    const kindOf = (n: number) => kinds[n % kinds.length] ?? 'text';
    const transforms: Record<(typeof kinds)[number], Transform> = {
      text: text(),
      number: { kind: 'number', decimal: ',' },
      choice: choice({ 'word 1': { optionId: 'gone' }, 'word 2': { optionId: 'x' } }),
      dateTime: { kind: 'dateTime', format: 'yyyy-MM-dd HH:mm', zone: '' },
      money: { kind: 'money', decimal: '.', currency: { fixed: '' } },
      email: { kind: 'email' },
      phone: { kind: 'phone' },
      url: { kind: 'url' },
    };
    const cell: Record<(typeof kinds)[number], (r: number) => string> = {
      text: (r) => `text ${r % 7}`,
      number: (r) => `${r * 3}.5`,
      choice: (r) => `Word ${r % 15}`,
      dateTime: (r) => `2026-0${1 + (r % 9)}-1${r % 9} 08:00`,
      money: (r) => `${r}.20`,
      email: (r) => `a${r}@example.com`,
      phone: (r) => `070-174 06 0${5 + (r % 5)}`,
      url: (r) => `https://example.com/${r}`,
    };
    const profile = profileOf('wide', {
      id: 'wide',
      recognise: { required: [['id']], optional: times(299, (g) => [`c${g}`]) },
      object: {
        source: 'wide',
        target: { typeKey: 't0' },
        match: { by: 'link' },
        fields: times(200, (g) => fill(`f${g}`, `c${g}`, transforms[kindOf(g)])),
      },
      override: times(5, (o) => ({ to: 'f2', by: `c${10 + o * 8}`, map: { 'word 1': 'x' } })),
    });
    expect(accepts(profile)).toBe(true);
    const targets = times(40, (t) => ({
      key: `t${t}`,
      labels: [`Type ${t}`],
      fields: times(200, (f) =>
        field(
          `f${f}`,
          kindOf(f),
          kindOf(f) === 'choice' ? { options: [{ id: 'x', labels: [] }] } : {},
        ),
      ),
    }));
    const columns = ['ID', ...times(499, (c) => (c < 299 ? `C${c}` : `Own thing ${c}`))];
    const rows = times(1_000, (r) => [`${r}`, ...times(499, (c) => cell[kindOf(c)](r))]);
    // One table read once: `detectColumns` is not what is measured.
    const profiles = detectColumns({ name: 'wide', columns, rows });
    const entries = times(50, (t) => ({ table: { name: `wide ${t}`, columns, rows }, profiles }));
    const match = matchProfile(
      entries.map(({ table }) => table),
      [profile],
    );
    expect(match?.tables).toHaveLength(50);
    if (!match) return;
    const measure = () => {
      const start = performance.now();
      const { plan } = planFromProfile(profile, match, entries, targets, {
        dictionary: DICTIONARY,
        hints: HINTS,
      });
      expect(plan.objects).toHaveLength(50);
      return performance.now() - start;
    };
    const time = Math.min(measure(), measure()); // the first run is the warm-up
    console.log(`planFromProfile at its largest: ${Math.round(time)} ms`);
    expect(time).toBeLessThan(10_000);
  }, 120_000);
});
