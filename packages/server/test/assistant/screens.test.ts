// Screens of the assistant. `screen references`: the table of what every setting of a screen's
// blocks refers to is complete, by comparison with the block catalogue. `filter literals`: every
// literal of a filter is found, with the field it is compared with. `screen world`: the workspace
// and the fixture files the other tests of a screen stand on are what they say they are.
import {
  SCREEN_BLOCKS,
  type ScreenBlockType,
  type ScreenDoc,
  screenSchema,
} from '@erp/api-contract/screen';
import { conditionFields, type ResolvedRecordType, stackIssues } from '@erp/config';
import { newId } from '@erp/db/id';
import { GET_MANY_IDS_MAX, NotFoundError, ValidationError } from '@erp/records';
import { type Expr, type ExprNode, type Operand, parseExpr } from '@erp/records/expr';
import { FIELD_TYPE_KEYS, type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import catalogue from '../../src/ai/block-catalogue.json' with { type: 'json' };
import { type CatalogueEntry, settingsSchema } from '../../src/ai/builder-help.ts';
import { filterLiterals, SCREEN_REFS, type ScreenRef } from '../../src/assistant/screen-refs.ts';
import everyBlock from './fixtures/screens/every-block.json' with { type: 'json' };
import settingsRules from './fixtures/screens/settings-rules.json' with { type: 'json' };
import {
  contextOf,
  JOB,
  OWN_JOBS,
  READABLE,
  RECORD,
  SEEN,
  SEEN_VIEWS,
  TYPE,
  VIEW,
  WORLD,
  WORLD_ROLES,
} from './screens-support.ts';

interface Schema {
  type?: string | string[];
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  items?: Schema;
  anyOf?: Schema[];
  'x-widget'?: string;
  'x-field-types'?: FieldTypeKey[];
}
interface Leaf {
  path: string;
  schema: Schema;
  /** Of the setting itself, else of the nearest list or object that holds it. */
  widget: string | undefined;
}

const isLanguageMap = (s: Schema) => !s.properties && typeof s.additionalProperties === 'object';

/** Every setting of a block's schema that holds a value; a language map is one. */
function leavesOf(schema: Schema, path = '', outer?: string): Leaf[] {
  const widget = schema['x-widget'] ?? outer;
  if (schema.anyOf) return schema.anyOf.flatMap((s) => leavesOf(s, path, widget));
  if (schema.items) return leavesOf(schema.items, `${path}[]`, widget);
  if (schema.properties) {
    return Object.entries(schema.properties).flatMap(([key, s]) =>
      leavesOf(s, path === '' ? key : `${path}.${key}`, widget),
    );
  }
  return [{ path, schema, widget }];
}

const settingsOf = (type: ScreenBlockType): Schema => {
  const entry = catalogue.find((e) => e.type === type);
  if (!entry) throw new Error(`${type} is not in the catalogue`);
  return structuredClone(entry.settings) as Schema;
};
/** What the table and a block's settings do not share. */
function differences(type: ScreenBlockType, settings: Schema) {
  const paths = leavesOf(settings).map((l) => l.path);
  const table = Object.keys(SCREEN_REFS[type]);
  return {
    unclassified: paths.filter((p) => !table.includes(p)),
    gone: table.filter((p) => !paths.includes(p)),
  };
}
const all = SCREEN_BLOCKS.flatMap((type) =>
  leavesOf(settingsOf(type)).map((leaf) => ({
    ...leaf,
    name: `${type} ${leaf.path}`,
    ref: SCREEN_REFS[type][leaf.path] as ScreenRef,
  })),
);

describe('screen references', () => {
  it.each(SCREEN_BLOCKS)('classifies every setting of %s, and nothing else', (type) => {
    expect(leavesOf(settingsOf(type)).length).toBeGreaterThan(0);
    expect(differences(type, settingsOf(type))).toEqual({ unclassified: [], gone: [] });
  });

  it('notices a setting more and a setting less, at every level', () => {
    const more = settingsOf('list');
    const column = more.properties?.columns?.items?.properties as Record<string, Schema>;
    column.note = { type: 'string' };
    expect(differences('list', more)).toEqual({ unclassified: ['columns[].note'], gone: [] });

    const less = settingsOf('figure');
    delete less.properties?.format;
    expect(differences('figure', less)).toEqual({ unclassified: [], gone: ['format'] });

    const choice = settingsOf('detail');
    choice.properties?.recordId?.anyOf?.push({ properties: { text: { type: 'string' } } });
    expect(differences('detail', choice)).toEqual({ unclassified: ['recordId.text'], gone: [] });
  });

  it('calls plain only an enum, a switch or a whole number of at most 200', () => {
    const plain = all.filter((l) => l.ref.is === 'plain');
    expect(plain.length).toBeGreaterThan(0);
    for (const { name, schema } of plain) {
      const bounded =
        schema.type === 'integer' &&
        typeof schema.minimum === 'number' &&
        typeof schema.maximum === 'number' &&
        schema.maximum <= 200;
      expect(Array.isArray(schema.enum) || schema.type === 'boolean' || bounded, name).toBe(true);
    }
  });

  it('never calls a reference plain or text', () => {
    const kinds: Record<string, ScreenRef['is'][]> = {
      field: ['field'],
      recordType: ['type'],
      expression: ['filter'],
      operand: ['record', 'refused'],
    };
    const references = all.filter((l) => l.widget !== undefined && l.widget in kinds);
    expect(new Set(references.map((l) => l.widget))).toEqual(new Set(Object.keys(kinds)));
    expect(references.map((l) => l.name)).toContain('board cardFieldIds[]');
    for (const { name, widget, ref } of references) {
      expect(kinds[widget as string], name).toContain(ref.is);
    }
  });

  it('calls every language map text, and nothing else', () => {
    const maps = all.filter((l) => isLanguageMap(l.schema)).map((l) => l.name);
    expect(maps.length).toBeGreaterThan(0);
    expect(all.filter((l) => l.ref.is === 'text').map((l) => l.name)).toEqual(maps);
  });

  it('holds the field types of the catalogue, and the two it does not hold', () => {
    const expected = Object.fromEntries(
      all.flatMap((l) => {
        const types = l.schema['x-field-types'];
        return types ? [[l.name, types]] : [];
      }),
    );
    expect(Object.keys(expected)).toHaveLength(3);
    const table = Object.fromEntries(
      all.flatMap((l) => (l.ref.is === 'field' && l.ref.types ? [[l.name, l.ref.types]] : [])),
    );
    expect(table).toEqual({
      ...expected,
      'board columnFieldId': ['choice'],
      'board sumFieldId': ['money'],
    });
  });

  it('has a record type in every unit that names a field, a filter or a record', () => {
    for (const type of SCREEN_BLOCKS) {
      const unit = type === 'calendar' ? 'sources[].' : '';
      const needsType = Object.entries(SCREEN_REFS[type]).filter(([, ref]) =>
        ['field', 'filter', 'view', 'record'].includes(ref.is),
      );
      for (const [path] of needsType) {
        expect(path.startsWith(unit), `${type} ${path}`).toBe(true);
        expect(SCREEN_REFS[type][`${unit}typeId`], `${type} ${path}`).toEqual({ is: 'type' });
      }
    }
  });

  it('refuses a page variable and leaves the ids of tabs to the server', () => {
    expect(SCREEN_REFS.detail['recordId.var']).toEqual({ is: 'refused' });
    expect(SCREEN_REFS.tabs['tabs[].id']).toEqual({ is: 'made', as: 'tab' });
    expect(SCREEN_REFS.tabs.variable).toEqual({ is: 'made', as: 'variable' });
  });
});

describe('filter literals', () => {
  const TYPES: Record<string, FieldTypeKey> = {
    name: 'text',
    total: 'money',
    stage: 'choice',
    tags: 'multiChoice',
    client: 'reference',
  };
  const literals = (root: ExprNode) => {
    const expr: Expr = parseExpr({ v: 1, root });
    return filterLiterals(expr, (ref) => TYPES[ref]).map(({ value, field }) => [value, field]);
  };
  const f = (ref: string): Operand => ({ field: ref });
  const val = (value: string | number | boolean): Operand => ({ value });
  const is = (ref: string, type: FieldTypeKey) => ({ ref, type });

  it.each(['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'contains', 'startsWith'] as const)(
    '%s: the literal on the right and on the left',
    (op) => {
      expect(literals({ op, left: f('name'), right: val('a') })).toEqual([
        ['a', is('name', 'text')],
      ]);
      expect(literals({ op, left: val('a'), right: f('name') })).toEqual([
        ['a', is('name', 'text')],
      ]);
    },
  );

  it.each(['in', 'hasAny', 'hasAll'] as const)('%s: every literal of the list', (op) => {
    const right = [val('a'), { var: 'user.id' } as Operand, val('b')];
    expect(literals({ op, left: f('tags'), right })).toEqual([
      ['a', is('tags', 'multiChoice')],
      ['b', is('tags', 'multiChoice')],
    ]);
  });

  it('a literal before a list: once for each field it is compared with', () => {
    const right = [f('client'), val('b'), f('ownerId'), f('client')];
    expect(literals({ op: 'in', left: val('a'), right })).toEqual([
      ['a', is('client', 'reference')],
      ['a', is('ownerId', 'user')],
      // Compared with the literal `a`, not with a field.
      ['b', null],
    ]);
  });

  it('walks and, or and nested not, in document order', () => {
    const eq = (ref: string, value: string): ExprNode => ({
      op: 'eq',
      left: f(ref),
      right: val(value),
    });
    const root: ExprNode = {
      op: 'and',
      args: [
        eq('name', '1'),
        {
          op: 'not',
          arg: { op: 'or', args: [eq('stage', '2'), { op: 'not', arg: eq('name', '3') }] },
        },
        eq('client', '4'),
      ],
    };
    expect(literals(root)).toEqual([
      ['1', is('name', 'text')],
      ['2', is('stage', 'choice')],
      ['3', is('name', 'text')],
      ['4', is('client', 'reference')],
    ]);
  });

  it('knows the type of a system field, whatever the caller says of it', () => {
    const root: ExprNode = {
      op: 'and',
      args: [
        { op: 'eq', left: f('id'), right: val('x') },
        { op: 'gt', left: f('createdAt'), right: val('2026-01-01T00:00:00Z') },
        { op: 'eq', left: val(3), right: f('version') },
      ],
    };
    const expected = [
      { value: 'x', field: is('id', 'reference') },
      { value: '2026-01-01T00:00:00Z', field: is('createdAt', 'dateTime') },
      { value: 3, field: is('version', 'number') },
    ];
    expect(filterLiterals({ v: 1, root }, () => undefined)).toEqual(expected);
    expect(filterLiterals({ v: 1, root }, () => 'text')).toEqual(expected);
  });

  it('gives null for a literal without a field', () => {
    expect(literals({ op: 'eq', left: val('a'), right: val('b') })).toEqual([
      ['a', null],
      ['b', null],
    ]);
    expect(literals({ op: 'eq', left: { var: 'today' }, right: val('c') })).toEqual([['c', null]]);
    expect(literals({ op: 'empty', arg: val('d') })).toEqual([['d', null]]);
    // A field nobody knows says nothing about the literal, nor does a name of `Object.prototype`.
    expect(literals({ op: 'eq', left: f('gone'), right: val('e') })).toEqual([['e', null]]);
    expect(
      filterLiterals(
        { v: 1, root: { op: 'eq', left: f('toString'), right: val('g') } },
        () => undefined,
      ),
    ).toEqual([{ value: 'g', field: null }]);
  });

  it('gives money whole, and nothing for a filter without a literal', () => {
    const money = { amount: 1050, currency: 'EUR' };
    expect(literals({ op: 'gte', left: f('total'), right: { value: money } })).toEqual([
      [money, is('total', 'money')],
    ]);
    expect(literals({ op: 'eq', left: val(false), right: f('name') })).toEqual([
      [false, is('name', 'text')],
    ]);
    expect(literals({ op: 'empty', arg: f('name') })).toEqual([]);
    expect(literals({ op: 'eq', left: f('client'), right: f('ownerId') })).toEqual([]);
    expect(literals({ op: 'and', args: [] })).toEqual([]);
  });
});

describe('screen world', () => {
  const sorted = (ids: Iterable<string>) => [...ids].sort();
  const TYPE_IDS = Object.values<string>(TYPE);
  const full = contextOf('full');

  it('is a configuration without an issue, of at least 4 types with every field type', () => {
    expect(stackIssues(WORLD)).toEqual([]);
    expect(full.schema.types.length).toBeGreaterThanOrEqual(4);
    const used = full.schema.types.flatMap((t) => t.fields.map((f) => f.type));
    expect(sorted(new Set(used))).toEqual(sorted(FIELD_TYPE_KEYS));
  });

  it.each(WORLD_ROLES)('SEEN is what the configuration and the policy give %s', (role) => {
    const { config, policy, schema } = contextOf(role);
    expect(config.heldRoleIds).toHaveLength(1);
    // The policy: the types it reads, and of each every field but the hidden ones.
    const readable = schema.types.filter((t) => policy.types[t.id]?.read.allow === true);
    expect(sorted(readable.map((t) => t.id))).toEqual(sorted(Object.keys(SEEN[role])));
    for (const type of readable) {
      const hidden = policy.types[type.id]?.hidden ?? [];
      const seen = type.fields.map((f) => f.id).filter((id) => !hidden.includes(id));
      expect(sorted(seen), type.key).toEqual(sorted(SEEN[role][type.id] ?? []));
    }
    // The configuration: the same types and fields, and nothing else but a type only created.
    const given = config.recordTypes.filter((t) => t.access.read.allow);
    expect(sorted(given.map((t) => t.id))).toEqual(sorted(Object.keys(SEEN[role])));
    for (const type of given) {
      const seen = type.fields.map((f) => f.id);
      expect(sorted(seen), type.key).toEqual(sorted(SEEN[role][type.id] ?? []));
    }
    expect(config.recordTypes.length - given.length).toBe(role === 'createOnly' ? 1 : 0);
    // Of a type only created the configuration gives the views too (configuration.md 5.11).
    const views = (config.views ?? []).filter((v) => given.some((t) => t.id === v.typeId));
    expect(sorted(views.map((v) => v.id))).toEqual(sorted(SEEN_VIEWS[role]));
    expect((config.views ?? []).length - views.length).toBe(role === 'createOnly' ? 1 : 0);
  });

  it('has the type that is only created in the configuration and not in SEEN', () => {
    const { config, policy } = contextOf('createOnly');
    const part = config.recordTypes.find((t) => t.id === TYPE.part);
    expect(part?.access).toMatchObject({ create: { allow: true }, read: { allow: false } });
    expect(part?.fields.length).toBeGreaterThan(0);
    expect(policy.types[TYPE.part]?.read.allow).toBe(false);
    expect(SEEN.createOnly).not.toHaveProperty(TYPE.part);
    expect(READABLE.createOnly).not.toHaveProperty(TYPE.part);
    // The same for the view over it.
    expect((config.views ?? []).map((v) => v.id)).toContain(VIEW.partsByColour);
    expect(SEEN_VIEWS.createOnly).not.toContain(VIEW.partsByColour);
  });

  it('hides the computed field that reads a hidden one, though no rule names it', () => {
    const { config, policy } = contextOf('hidden');
    expect(sorted(policy.types[TYPE.job]?.hidden ?? [])).toEqual(
      sorted([JOB.price, JOB.state, JOB.due, JOB.hours, JOB.effort]),
    );
    expect(JSON.stringify(config)).not.toContain(JOB.effort);
    const seen = full.config.recordTypes.flatMap((t) => t.fields).find((f) => f.id === JOB.effort);
    expect(seen?.computed).toEqual({ formula: 'hours * 2' });
  });

  it('reads jobs under a condition in one role, and there only some of them', () => {
    for (const role of WORLD_ROLES) {
      const conditions = Object.values(contextOf(role).policy.types).map((t) => t.read.when);
      const expected = role === 'conditional' ? [OWN_JOBS] : [];
      expect(conditions.filter((when) => when !== undefined)).toEqual(expected);
      expect(sorted(Object.keys(READABLE[role]))).toEqual(sorted(Object.keys(SEEN[role])));
    }
    expect(READABLE.conditional[TYPE.job]).toEqual([RECORD.jobOwn]);
    expect(READABLE.full[TYPE.job]).toHaveLength(3);
  });

  it('answers getMany like the store: only what the role reads, once, in the order asked', async () => {
    const { store } = contextOf('conditional');
    const ids = async (typeId: string, asked: string[]) =>
      (await store.getMany(typeId, asked)).map((r) => r.id);
    const { bikeBlue, bikeRed, jobOther, jobOwn, partBell } = RECORD;
    expect(await ids(TYPE.bike, [bikeBlue, bikeRed, bikeBlue])).toEqual([bikeBlue, bikeRed]);
    // Unreadable, unknown, of another type, and no id at all: the same silence.
    expect(await ids(TYPE.job, [jobOther, newId(), bikeRed, 'x', jobOwn])).toEqual([jobOwn]);
    expect(store.calls).toHaveLength(2);
    expect(store.calls[0]).toEqual({ typeId: TYPE.bike, ids: [bikeBlue, bikeRed, bikeBlue] });

    const creator = contextOf('createOnly').store;
    expect(await creator.getMany(TYPE.part, [partBell])).toEqual([]);
    expect(await contextOf('none').store.getMany(TYPE.job, [jobOwn])).toEqual([]);
    expect(creator.calls).toHaveLength(1);

    const many = Array.from({ length: GET_MANY_IDS_MAX + 1 }, () => newId());
    await expect(store.getMany(TYPE.job, many)).rejects.toBeInstanceOf(ValidationError);
    await expect(store.getMany(newId(), [])).rejects.toBeInstanceOf(NotFoundError);
    await expect(store.get(TYPE.job, jobOwn)).rejects.toThrow('getMany only');
  });

  // ---------- the fixture files ----------

  interface Setting {
    path: string;
    value: unknown;
    /** The record type of the unit that holds it. */
    typeId: string | undefined;
  }
  /** Every setting of a block by the paths of the table; what the table does not explain too. */
  function settingsIn(type: string, value: unknown, path = '', typeId?: string): Setting[] {
    if (Object.hasOwn(SCREEN_REFS[type as ScreenBlockType], path)) return [{ path, value, typeId }];
    if (Array.isArray(value)) {
      return value.flatMap((x) => settingsIn(type, x, `${path}[]`, typeId));
    }
    if (typeof value !== 'object' || value === null) return [{ path, value, typeId }];
    const unit = 'typeId' in value ? String(value.typeId) : typeId;
    return Object.entries(value).flatMap(([key, x]) =>
      settingsIn(type, x, path === '' ? key : `${path}.${key}`, unit),
    );
  }
  /** Fails when a setting names a type, field or record that is not in `types` and the world. */
  function namesOnly(types: readonly ResolvedRecordType[], type: string, settings: unknown) {
    for (const { path, value, typeId } of settingsIn(type, settings)) {
      const at = `${type} ${path}`;
      const ref = SCREEN_REFS[type as ScreenBlockType][path];
      expect(ref, at).toBeDefined();
      const unit = types.find((t) => t.id === typeId);
      const typeOf = (id: string): FieldTypeKey | undefined =>
        Object.hasOwn(SYSTEM_FIELDS, id)
          ? SYSTEM_FIELDS[id as keyof typeof SYSTEM_FIELDS].type
          : unit?.fields.find((f) => f.id === id)?.type;
      if (ref?.is === 'type') expect(unit, at).toBeDefined();
      if (ref?.is === 'record') expect(READABLE.full[typeId ?? ''], at).toContain(value);
      if (ref?.is === 'filter') {
        for (const id of conditionFields(parseExpr(value))) expect(typeOf(id), at).toBeDefined();
      }
      if (ref?.is === 'field') {
        expect(typeOf(value as string), at).toBeDefined();
        if (ref.types) expect(ref.types, at).toContain(typeOf(value as string));
      }
    }
  }
  const screens = everyBlock.screens as unknown as ScreenDoc[];
  const listed = everyBlock.recordTypes as unknown as ResolvedRecordType[];
  const entryOf = (type: string) => catalogue.find((e) => e.type === type) as CatalogueEntry;

  it('every-block.json lists the types of the world as the role that sees everything', () => {
    expect(listed).toEqual(full.config.recordTypes);
    expect(sorted(listed.map((t) => t.id))).toEqual(sorted(TYPE_IDS));
    expect(screens.map((s) => s.root.type)).toEqual([...SCREEN_BLOCKS]);
  });

  it.each(screens)('every-block.json: "$title" is a screen that sets every path', (screen) => {
    expect(screenSchema.safeParse(screen).error?.issues ?? []).toEqual([]);
    const { type, settings } = screen.root;
    const allowed = Object.entries(SCREEN_REFS[type as ScreenBlockType])
      .filter(([, ref]) => ref.is !== 'refused')
      .map(([path]) => path);
    const used = new Set(settingsIn(type, settings).map((s) => s.path));
    expect(sorted(used)).toEqual(sorted(allowed));
    namesOnly(listed, type, settings);
    expect(settingsSchema(entryOf(type)).safeParse(settings).success).toBe(true);
  });

  it('every-block.json: an entry of the calendar ends in a field of the type it starts in', () => {
    // The calendar block passes over an end of the other type without a word (`visibleSources`).
    const calendar = screens.find((s) => s.root.type === 'calendar');
    const sources = calendar?.root.settings.sources as Record<string, string>[];
    expect(sources.length).toBeGreaterThan(0);
    for (const { typeId, startFieldId, endFieldId } of sources) {
      const fields = listed.find((t) => t.id === typeId)?.fields ?? [];
      const typeOf = (id?: string) => fields.find((f) => f.id === id)?.type;
      expect(typeOf(startFieldId)).toBeDefined();
      expect(typeOf(endFieldId)).toBe(typeOf(startFieldId));
    }
  });

  it('settings-rules.json: the catalogue agrees with every case but the five cross-checks', () => {
    expect(settingsRules.length).toBeGreaterThanOrEqual(14);
    for (const { type, settings, ok, why } of settingsRules) {
      expect(SCREEN_BLOCKS, why).toContain(type);
      if (ok) namesOnly(listed, type, settings);
    }
    const differs = settingsRules.filter(
      (c) => settingsSchema(entryOf(c.type)).safeParse(c.settings).success !== c.ok,
    );
    // What a JSON Schema cannot say, so the server has to: always too much let through.
    expect(differs.map((c) => `${c.type}: ${c.why}`)).toEqual([
      'figure: a sum without a field',
      'figure: an average without a field',
      'chart: a sum without a field',
      'chart: an average without a field',
      'list: a field in two columns',
      'board: a field twice on the card',
      'detail: a field in two sections',
      'detail: a field twice in one section',
      'tabs: a tab id used twice',
    ]);
    expect(differs.every((c) => !c.ok)).toBe(true);
  });
});
