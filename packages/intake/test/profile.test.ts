// The profile of a system: its shape, the agreement of its parts, and its sizes (Q40.40). Each
// refusal is asked alone and answers with its own place, so that no test passes by another fault.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import {
  normalizeHeader,
  type PlanField,
  type Profile,
  type ProfileTable,
  profileSchema,
} from '../src/index.ts';
import {
  fieldbookProfile,
  fieldbookTables,
  fill,
  ledgerProfile,
  ledgerTables,
  profileTargets,
  type RecordTable,
} from './profile-samples.ts';

const PEOPLE = 0;
const SALES = 2;
const STAFF = 3;

/** What the schema says against a value: the place, and our words or the code of zod. */
function faults(value: unknown): string[] {
  const { error } = profileSchema.safeParse(value);
  return (error?.issues ?? []).map(
    (issue) => `${issue.path.join('.')}: ${issue.code === 'custom' ? issue.message : issue.code}`,
  );
}

function recordTable(profile: Profile, t: number): RecordTable {
  const table = profile.tables[t];
  if (!table || !('object' in table)) throw new Error(`table ${t} has no object`);
  return table;
}
function fieldAt(profile: Profile, t: number, f: number): PlanField {
  const field = recordTable(profile, t).object.fields[f];
  if (!field) throw new Error(`no field ${t}.${f}`);
  return field;
}
/** The faults of the ledger after a change. */
function after(change: (profile: Profile) => void): string[] {
  const profile = ledgerProfile();
  change(profile);
  return faults(profile);
}
/** The faults of the ledger with members of its JSON set by path, whatever their type. */
function withMember(path: (string | number)[], value: unknown): string[] {
  const profile: unknown = ledgerProfile();
  let at = profile as Record<string | number, unknown>;
  for (const step of path.slice(0, -1)) at = at[step] as Record<string | number, unknown>;
  at[path.at(-1) as string | number] = value;
  return faults(profile);
}

/** The smallest table that becomes records. */
const smallTable = (id: string): RecordTable => ({
  id,
  recognise: { required: [['id']] },
  object: { source: id, target: { typeKey: 'person' }, match: { by: 'link' }, fields: [] },
});
const small = (...tables: ProfileTable[]): Profile => ({
  id: 'small',
  version: 1,
  system: { name: 'Small', kind: 'sheet' },
  tables,
});
const times = <T>(n: number, make: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => make(i));

describe('profileSchema', () => {
  it('schema: the good samples pass and come out as they went in', () => {
    expectTypeOf<z.infer<typeof profileSchema>>().toExtend<Profile>();
    expectTypeOf<Profile>().toExtend<z.input<typeof profileSchema>>();
    for (const profile of [ledgerProfile(), fieldbookProfile(), small(smallTable('a'))]) {
      expect(profileSchema.parse(profile)).toEqual(profile);
      expect(profileSchema.parse(JSON.parse(JSON.stringify(profile)))).toEqual(profile);
    }
  });

  it('schema: the sample tables and types have what the good samples name', () => {
    const types = new Map(profileTargets().map((type) => [type.key, type.fields]));
    for (const [profile, tables] of [
      [ledgerProfile(), ledgerTables()],
      [fieldbookProfile(), fieldbookTables()],
    ] as const) {
      expect(tables.map((table) => table.name)).toEqual(profile.tables.map((table) => table.id));
      profile.tables.forEach((table, t) => {
        const headers = tables[t]?.columns.map(normalizeHeader) ?? [];
        const { required, optional = [] } = table.recognise;
        for (const group of [...required, ...optional]) {
          expect(headers.filter((header) => group.includes(header))).toHaveLength(1);
        }
        for (const row of tables[t]?.rows ?? []) expect(row).toHaveLength(headers.length);
        if (!('object' in table) || !('typeKey' in table.object.target)) return;
        const fields = types.get(table.object.target.typeKey);
        for (const { to } of table.object.fields) {
          const known = 'fieldKey' in to && fields?.some((field) => field.key === to.fieldKey);
          expect(known).toBe('fieldKey' in to);
        }
        for (const { to, map } of table.override ?? []) {
          const ids = fields?.find((field) => field.key === to)?.options?.map(({ id }) => id);
          for (const option of Object.values(map)) expect(ids).toContain(option);
        }
      });
    }
  });

  it.each(['First name', 'first  name', ' first name', 'first_name', 'prénom', '-', ''])(
    'schema: an alias not in the form of normalizeHeader is refused: "%s"',
    (alias) => {
      for (const member of ['required', 'optional']) {
        const path = ['tables', PEOPLE, 'recognise', member, 1, 1];
        expect(new Set(withMember(path, alias).map((fault) => fault.split(':')[0]))).toEqual(
          new Set([path.join('.')]),
        );
      }
      const path = ['tables', PEOPLE, 'recognise', 'fileNames', 1];
      expect(withMember(path, alias)).not.toEqual([]);
    },
  );

  it('schema: an alias twice in one table is refused, in one group or in two', () => {
    const add = (member: 'required' | 'optional', g: number, alias: string) =>
      after((profile) => recordTable(profile, PEOPLE).recognise[member]?.[g]?.push(alias));
    expect(add('required', 1, 'given name')).toEqual([
      'tables.0.recognise.required.1.2: alias used twice',
    ]);
    expect(add('required', 2, 'first name')).toEqual([
      'tables.0.recognise.required.2.3: alias used twice',
    ]);
    expect(add('optional', 0, 'surname')).toEqual([
      'tables.0.recognise.optional.0.3: alias used twice',
    ]);
    const leftOut = after((profile) => profile.tables[STAFF]?.recognise.required[1]?.push('role'));
    expect(leftOut).toEqual(['tables.3.recognise.optional.0.0: alias used twice']);
  });

  it('schema: a table id twice is refused, also beside a table left out', () => {
    expect(faults(small(smallTable('a'), smallTable('b'), smallTable('a')))).toEqual([
      'tables.2.id: table id used twice',
    ]);
    const twice = after((profile) => {
      const staff = profile.tables[STAFF];
      if (staff) staff.id = 'sales';
    });
    expect(twice).toEqual(['tables.3.id: table id used twice']);
  });

  // An alias that is not the first of its group is no id either.
  it.each<[place: string, path: (string | number)[], table: string]>([
    ['sourceId', [PEOPLE, 'object', 'sourceId'], 'people'],
    ['a column', [PEOPLE, 'object', 'fields', 0, 'from', 'column'], 'people'],
    ['a joined column', [SALES, 'object', 'fields', 0, 'from', 'columns', 1], 'sales'],
    ['a currency', [SALES, 'object', 'fields', 1, 'transform', 'currency', 'column'], 'sales'],
    ['a reference', [PEOPLE, 'object', 'fields', 5, 'transform', 'by', 'column'], 'organisations'],
    ['an override', [SALES, 'override', 1, 'by'], 'sales'],
  ])('schema: a group id that is not in recognise is refused: %s', (_, path, table) => {
    for (const group of ['nothing', 'organisation name', 'sale name', 'constructor']) {
      expect(withMember(['tables', ...path], group)).toEqual([
        `tables.${path.join('.')}: no alias group ${group} in ${table}`,
      ]);
    }
  });

  it('schema: a reference to a table that is not there is refused', () => {
    const path = ['tables', SALES, 'object', 'fields', 3, 'transform', 'object'];
    expect(withMember(path, 'persons')).toEqual([`${path.join('.')}: no such table`]);
    expect(withMember(path, 'sales')).toEqual([]);
  });

  it('schema: a reference to a table left out is refused, by id and by column', () => {
    const path = 'tables.2.object.fields.3.transform.object';
    for (const by of ['sourceId', { column: 'staff id' }] as const) {
      const change = (profile: Profile) => {
        fieldAt(profile, SALES, 3).transform = { kind: 'reference', object: 'staff', by };
      };
      expect(after(change)).toEqual([`${path}: a table left out`]);
    }
  });

  it('schema: an object whose source is not the id of its table is refused', () => {
    const path = ['tables', PEOPLE, 'object', 'source'];
    expect(withMember(path, 'organisations')).toEqual([
      'tables.0.object.source: not the id of the table',
    ]);
  });

  it('schema: an object that planSchema refuses is refused, alternatives included', () => {
    const at = (...path: (string | number)[]) => ['tables', PEOPLE, 'object', ...path];
    for (const [path, value] of [
      [at('match'), { by: 'name' }],
      [at('fields', 0, 'onError'), 'stop'],
      [at('fields', 3, 'to', 'newField', 'key'), 'Mobile phone'],
      [at('fields', 4, 'transform', 'by'), 'name'],
      [at('fields', 5, 'transform', 'kind'), 'link'],
    ] as const) {
      const found = withMember(path, value);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(new RegExp(`^${path.slice(0, 5).join('\\.')}`));
      expect(found[0]).not.toContain('no alias group');
    }
  });

  it('schema: both object and leaveOut are refused, on either kind of table', () => {
    expect(withMember(['tables', PEOPLE, 'leaveOut'], true)).toContain(
      'tables.0: unrecognized_keys',
    );
    const both = after((profile) => {
      const { object } = recordTable(profile, PEOPLE);
      Object.assign(profile.tables[STAFF] ?? {}, { object });
    });
    expect(both).toEqual(['tables.3: unrecognized_keys']);
    expect(withMember(['tables', STAFF, 'override'], [])).toEqual(['tables.3: unrecognized_keys']);
    expect(withMember(['tables', PEOPLE, 'reason'], 'x')).toEqual(['tables.0: unrecognized_keys']);
  });

  it('schema: neither object nor leaveOut is refused, and leaveOut is true or absent', () => {
    const neither = { id: 'a', recognise: { required: [['id']] } };
    expect(faults({ ...small(), tables: [neither] })).toEqual(['tables.0.object: invalid_type']);
    for (const leaveOut of [false, 'yes', null]) {
      expect(withMember(['tables', STAFF, 'leaveOut'], leaveOut)).toEqual([
        'tables.3.leaveOut: invalid_union',
      ]);
    }
  });

  it('schema: a table left out needs a reason', () => {
    expect(withMember(['tables', STAFF, 'reason'], undefined)).toEqual([
      'tables.3.reason: invalid_type',
    ]);
    expect(withMember(['tables', STAFF, 'reason'], '')).toEqual(['tables.3.reason: too_small']);
  });

  it('schema: an override on a field that is no choice of one column is refused', () => {
    const fault = 'tables.2.override.0.to: not a choice field of one column';
    const to = ['tables', SALES, 'override', 0, 'to'];
    for (const key of ['name', 'nothing', 'ownerId', 'constructor']) {
      expect(withMember(to, key)).toEqual([fault]);
    }
    const choice = { kind: 'choice', map: {}, other: 'new' } as const;
    const withStage = (field: PlanField) =>
      after((profile) => {
        const table = recordTable(profile, SALES);
        table.object.fields.push(field);
        table.override = table.override?.slice(0, 1);
      });
    // An alternative counts as much as the first field of the key.
    expect(withStage(fill('stage', 'title', { kind: 'text' }))).toEqual([fault]);
    expect(withStage(fill('stage', { columns: ['title'], join: '' }, choice))).toEqual([fault]);
    expect(withStage({ ...fill('stage', 'title', choice), from: { constant: 'x' } })).toEqual([
      fault,
    ]);
    expect(withStage(fill('stage', 'title', choice))).toEqual([]);
  });

  it('schema: an override may decide a new choice field', () => {
    const change = (key: string) => (profile: Profile) => {
      const table = recordTable(profile, SALES);
      const to = { newField: { key: 'result', type: 'choice', label: 'Result' } } as const;
      table.object.fields.push(fill(to, 'is closed', { kind: 'choice', map: {}, other: 'new' }));
      table.override = [{ to: key, by: 'is won', map: { yes: 'won' } }];
    };
    expect(after(change('result'))).toEqual([]);
    expect(after(change('results'))).toHaveLength(1);
  });

  it('schema: alternatives for one field are accepted and keep their order', () => {
    const profile = profileSchema.parse(ledgerProfile());
    const to = recordTable(profile, PEOPLE).object.fields.map((field) => field.to);
    expect(to.slice(4, 6)).toEqual([{ fieldKey: 'organisation' }, { fieldKey: 'organisation' }]);
    expect(fieldAt(profile, PEOPLE, 4).from).toEqual({ column: 'organisation id' });
    expect(fieldAt(profile, PEOPLE, 5).from).toEqual({ column: 'organisation' });
  });

  it('schema: a group no field uses is accepted', () => {
    const used = JSON.stringify(recordTable(ledgerProfile(), PEOPLE).object);
    expect(used).not.toContain('last changed');
    expect(faults(ledgerProfile())).toEqual([]);
  });

  it.each<[depth: string, path: (string | number)[]]>([
    ['the profile', []],
    ['the system', ['system']],
    ['a table', ['tables', PEOPLE]],
    ['what a table is known by', ['tables', PEOPLE, 'recognise']],
    ['an override', ['tables', SALES, 'override', 0]],
    ['an object', ['tables', PEOPLE, 'object']],
    ['a field', ['tables', PEOPLE, 'object', 'fields', 0]],
    ['a transform', ['tables', PEOPLE, 'object', 'fields', 0, 'transform']],
  ])('schema: an unknown member is refused: in %s', (_, path) => {
    expect(withMember([...path, 'more'], 1)).toEqual([`${path.join('.')}: unrecognized_keys`]);
  });

  it('schema: a version, a kind of system or a language code of another form is refused', () => {
    expect(withMember(['version'], 2)).toEqual(['version: invalid_value']);
    expect(withMember(['system', 'kind'], 'shop')).toEqual(['system.kind: invalid_value']);
    for (const code of ['EN', 'eng', 'en-GB', '', 'constructor']) {
      expect(withMember(['notes', code], 'x')).toEqual([`notes.${code}: invalid_key`]);
    }
  });

  it('schema: names of prototype members are names like any other, or refused', () => {
    // `__proto__` as an own key, as JSON.parse makes it.
    const read = (json: string) => faults(JSON.parse(json));
    const table = {
      id: '__proto__',
      recognise: { required: [['constructor']] },
      object: {
        source: '__proto__',
        target: { typeKey: 'constructor' },
        sourceId: 'constructor',
        match: { by: 'link' as const },
        fields: [
          fill('constructor', 'constructor', { kind: 'choice', map: {}, other: 'new' }),
          fill('toString', 'constructor', {
            kind: 'reference',
            object: '__proto__',
            by: { column: 'constructor' },
          }),
        ],
      },
      override: [{ to: 'constructor', by: 'constructor', map: { constructor: 'toString' } }],
    };
    const profile = { ...small(table), id: '__proto__' };
    expect(profileSchema.parse(profile)).toEqual(profile);

    const json = JSON.stringify(profile);
    const inMap = json.replace('{"constructor":"toString"}', '{"__proto__":"x"}');
    expect(read(inMap)).toEqual(['tables.0.override.0.map: the key __proto__']);
    const inChoice = json.replace('"map":{}', '"map":{"__proto__":{"optionId":"x"}}');
    expect(read(inChoice)).toEqual(['tables.0.object.fields.0.transform.map: the key __proto__']);
    const inNotes = json.replace(/\}$/, ',"notes":{"__proto__":"x"}}');
    expect(read(inNotes)).toEqual(['notes: the key __proto__']);
    const inTable = json.replace('"recognise"', '"__proto__":{"leaveOut":true},"recognise"');
    expect(read(inTable)).toEqual(['tables.0: unrecognized_keys']);
    const asReference = json.replace('"object":"__proto__"', '"object":"toString"');
    expect(read(asReference)).toEqual(['tables.0.object.fields.1.transform.object: no such table']);
    expect(({} as Record<string, unknown>).leaveOut).toBeUndefined();
  });
});

describe('sizes of a profile', () => {
  it('limit: 1 to 40 tables', () => {
    const tables = (n: number) => faults(small(...times(n, (t) => smallTable(`t${t}`))));
    expect(tables(40)).toEqual([]);
    expect(tables(41)).toEqual(['tables: too_big']);
    expect(tables(0)).toEqual(['tables: too_small']);
  });

  it('limit: 300 groups a table, required and optional together, at least one required', () => {
    const groups = (required: number, optional: number) => {
      const make = (word: string) => (g: number) => [
        g === 0 && word === 'r' ? 'id' : `${word}${g}`,
      ];
      const recognise = {
        required: times(required, make('r')),
        optional: times(optional, make('o')),
      };
      return faults(small({ ...smallTable('a'), recognise }));
    };
    const over = ['tables.0.recognise: more than 300 groups'];
    expect(groups(300, 0)).toEqual([]);
    expect(groups(1, 299)).toEqual([]);
    expect(groups(301, 0)).toEqual(over);
    expect(groups(1, 300)).toEqual(over);
    expect(groups(0, 1)).toEqual(['tables.0.recognise.required: too_small']);
  });

  it('limit: 1 to 40 aliases a group', () => {
    const aliases = (n: number) => {
      const recognise = { required: [['id']], optional: [times(n, (a) => `a${a}`)] };
      return faults(small({ ...smallTable('a'), recognise }));
    };
    expect(aliases(40)).toEqual([]);
    expect(aliases(41)).toEqual(['tables.0.recognise.optional.0: too_big']);
    expect(aliases(0)).toEqual(['tables.0.recognise.optional.0: too_small']);
  });

  it('limit: 5 overrides a table with 100 entries each', () => {
    const overrides = (n: number, entries: number) =>
      after((profile) => {
        const map = Object.fromEntries(times(entries, (e) => [`word ${e}`, 'won']));
        const override = times(n, () => ({ to: 'stage', by: 'is won', map }));
        Object.assign(recordTable(profile, SALES), { override });
      });
    expect(overrides(5, 100)).toEqual([]);
    expect(overrides(6, 1)).toEqual(['tables.2.override: too_big']);
    expect(overrides(1, 101)).toEqual(['tables.2.override.0.map: more than 100 entries']);
  });

  it('limit: 200 characters for a reason, 2,000 for a note', () => {
    const reason = ['tables', STAFF, 'reason'];
    expect(withMember(reason, 'x'.repeat(200))).toEqual([]);
    expect(withMember(reason, 'x'.repeat(201))).toEqual(['tables.3.reason: too_big']);
    expect(withMember(['notes', 'de'], 'x'.repeat(2000))).toEqual([]);
    expect(withMember(['notes', 'de'], 'x'.repeat(2001))).toEqual(['notes.de: too_big']);
  });

  it('limit: 262,144 bytes as JSON in UTF-8', () => {
    const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
    const profile = ledgerProfile();
    // Two bytes a letter: counted as characters it would be half as large.
    const room = 262_144 - bytes(profile);
    profile.system.name += 'ö'.repeat(Math.floor(room / 2)) + 'x'.repeat(room % 2);
    expect(bytes(profile)).toBe(262_144);
    expect(faults(profile)).toEqual([]);
    profile.system.name += 'x';
    expect(faults(profile)).toEqual([': the profile is over 262144 bytes']);
  });
});
