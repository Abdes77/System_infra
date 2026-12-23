// Screens of the assistant. `screen references`: the table of what every setting of a screen's
// blocks refers to is complete, by comparison with the block catalogue. `filter literals`: every
// literal of a filter is found, with the field it is compared with. `screen world`: the workspace
// and the fixture files the other tests of a screen stand on are what they say they are.
// `checkScreen`: a screen is refused for whatever this person may not see or draw, and a hidden
// thing is answered exactly as one that never existed.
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
import { deepFreeze } from '../../../config/test/gen.ts';
import catalogue from '../../src/ai/block-catalogue.json' with { type: 'json' };
import { type CatalogueEntry, settingsSchema } from '../../src/ai/builder-help.ts';
import { filterLiterals, SCREEN_REFS, type ScreenRef } from '../../src/assistant/screen-refs.ts';
import {
  checkScreen,
  checkScreenWith,
  type ScreenBlocks,
  screenBlocks,
} from '../../src/assistant/screens.ts';
import everyBlock from './fixtures/screens/every-block.json' with { type: 'json' };
import settingsRules from './fixtures/screens/settings-rules.json' with { type: 'json' };
import {
  BIKE,
  contextOf,
  JOB,
  OPTION,
  OWN_JOBS,
  READABLE,
  RECORD,
  RIDER,
  SEEN,
  SEEN_VIEWS,
  TYPE,
  VIEW,
  WORLD,
  WORLD_ROLES,
  type WorldRole,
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

describe('checkScreen', () => {
  type Settings = Record<string, unknown>;
  type Answer = ReturnType<typeof checkScreen>;
  const full = contextOf('full');
  const check = (input: unknown, role: WorldRole = 'full') => checkScreen(contextOf(role), input);
  /** The issues as `[path, code]`; none for a screen that is accepted. */
  const said = (answer: Answer) =>
    'issues' in answer ? answer.issues.map((i) => [i.path, i.code]) : [];
  const issues = (input: unknown, role?: WorldRole) => said(check(input, role));
  const accepted = (answer: Answer): ScreenDoc => {
    expect(said(answer)).toEqual([]);
    return (answer as { screen: ScreenDoc }).screen;
  };
  const draft = (type: string, settings: unknown, more: object = {}) => ({
    title: 'x',
    root: { type, settings, ...more },
  });
  const note = (more: object = {}) => ({ type: 'text', settings: { text: { en: 'a' } }, ...more });
  const figure = (settings: Settings = {}) =>
    draft('figure', { typeId: TYPE.job, measure: { fn: 'count' }, ...settings });
  const list = (settings: Settings = {}) =>
    draft('list', { typeId: TYPE.job, columns: [{ field: JOB.title }], ...settings });
  const filtered = (root: unknown) => figure({ filter: { v: 1, root } });
  const is = (field: string, value: unknown = 'a') => ({
    op: 'eq',
    left: { field },
    right: { value },
  });
  /** The settings of `every-block.json`, which set every path that a screen may set. */
  const example = (type: string): Settings => {
    const screen = everyBlock.screens.find((s) => s.root.type === type);
    return structuredClone(screen?.root.settings) as Settings;
  };
  /** `value` at the first place of a path of the table. */
  const plant = (type: string, path: string, value: unknown) => {
    const settings = example(type);
    const steps = path.replaceAll('[]', '.0').split('.');
    const last = steps.pop() as string;
    // biome-ignore lint/suspicious/noExplicitAny: walks settings of any block
    let at: any = settings;
    for (const step of steps) at = at[step];
    at[last] = value;
    return draft(type, settings);
  };
  const placeOf = (path: string) => `root.settings.${path.replaceAll('[]', '.0')}`;
  const pathsOf = (kind: ScreenRef['is']) =>
    SCREEN_BLOCKS.flatMap((type) =>
      Object.entries(SCREEN_REFS[type])
        .filter(([, ref]) => ref.is === kind)
        .map(([path]) => [type, path] as const),
    );
  /** The same document with an id that never existed in every place of `id`. */
  const twin = (input: unknown, id: string) =>
    JSON.parse(JSON.stringify(input).replaceAll(id, newId())) as unknown;
  /** One screen of all eight block types. */
  const whole = () => {
    const roots = structuredClone(everyBlock.screens).map((s) => s.root);
    const { id: _, ...text } = roots.find((r) => r.type === 'text') as (typeof roots)[number];
    const children = roots.filter((r) => r.type !== 'text');
    return { title: 'Everything', root: { ...text, children } };
  };
  /** The JSON of a screen without the ids made for its nodes. */
  const withoutIds = (screen: ScreenDoc) => {
    const nodes = JSON.stringify(screen, (key, value) => (key === 'id' ? 'id' : value));
    return nodes.replace(/"variable":"t[0-9a-f]{32}"/g, '"variable":"t"');
  };

  // ---------- 1. the shape ----------

  it('takes a draft without ids, format and version, and a stored screen', () => {
    const screen = accepted(check(figure()));
    expect(screen).toMatchObject({ format: 1, title: 'x', root: { type: 'figure', v: 1 } });
    for (const stored of everyBlock.screens) accepted(check(stored));
  });

  it('says of the shape only the place, never the member or its value', () => {
    const secret = { mySecretName: 'mySecretValue' };
    expect(issues({ ...figure(), ...secret })).toEqual([['', 'shape']]);
    expect(issues(draft('text', { text: {} }, secret))).toEqual([['root', 'shape']]);
    const on = { children: [note(), note({ on: { click: [] } })] };
    expect(issues(draft('text', { text: {} }, on))).toEqual([['root.children.1', 'shape']]);
    expect(issues(draft('text', 'x'))).toEqual([['root.settings', 'shape']]);
  });

  it('hands on the limits of the tree', () => {
    const many = Array.from({ length: 12 }, () => note());
    expect(issues(draft('text', { text: {} }, { children: many }))).toEqual([
      ['', 'too_many_blocks'],
    ]);
    accepted(check(draft('text', { text: {} }, { children: many.slice(1) })));
    const nested = (depth: number): object =>
      note(depth > 1 ? { children: [nested(depth - 1)] } : {});
    accepted(check({ title: 'x', root: nested(4) }));
    expect(issues({ title: 'x', root: nested(5) }).map(([, code]) => code)).toEqual(['too_deep']);
    expect(issues(draft('text', { text: { en: 'a'.repeat(33_000) } }))).toEqual([
      ['', 'too_large'],
    ]);
  });

  it('answers garbage with issues and never throws', () => {
    const cyclic: Settings = figure();
    cyclic.root = cyclic;
    let deep: object = note();
    for (let i = 0; i < 100_000; i++) deep = note({ children: [deep] });
    const values = [undefined, null, 'x', '', 7, true, [], [figure()], {}, 1n, () => 1, cyclic];
    for (const input of [...values, { title: 'x', root: deep }, figure({ filter: 1n })]) {
      const found = issues(input);
      expect(found.length).toBeGreaterThan(0);
      for (const [, code] of found) {
        expect(['shape', 'too_deep', 'too_large', 'too_many_blocks']).toContain(code);
      }
    }
  });

  it('answers settings nested thousands of levels deep, wherever they are', () => {
    const nest = (open: string, inner: string, close: string) =>
      JSON.parse(open.repeat(1500) + inner + close.repeat(1500)) as unknown;
    const deep = nest('{"a":', '1', '}');
    expect(issues(figure({ filter: deep }))).toEqual([['root.settings.filter', 'filter']]);
    const nots = nest('{"op":"not","arg":', '1', '}');
    expect(issues(filtered(nots))).toEqual([['root.settings.filter', 'filter']]);
    expect(issues(figure({ label: { en: deep } }))).toEqual([['root.settings.label', 'settings']]);
    expect(issues(figure({ hack: deep }))).toEqual([['root.settings', 'settings']]);
    expect(issues(list({ columns: nest('[', '', ']') }))[0]?.[1]).toBe('settings');
  });

  // ---------- 2. the block ----------

  it('says the same of an invented block, one no screen holds and one whose feature is off', () => {
    const settings = example('calendar');
    accepted(check(draft('calendar', settings)));
    const off = { ...full, features: ['core', 'views.core', 'ai.chat'] };
    expect(said(checkScreen(off, draft('calendar', settings)))).toEqual([['root', 'block']]);
    for (const type of ['invented', 'form', 'button', 'chat', 'constructor']) {
      expect(issues(draft(type, settings)), type).toEqual([['root', 'block']]);
    }
  });

  it('says nothing of the settings of a refused block, and still checks what is below it', () => {
    const child = figure({ typeId: newId() }).root;
    const more = { v: 7, children: [note(), child], slots: { mySecretSlot: [child] } };
    expect(issues(draft('form', { typeId: newId(), hack: 1 }, more))).toEqual([
      ['root', 'block'],
      ['root.children.1.settings.typeId', 'not_available'],
      ['root.slots.0.0.settings.typeId', 'not_available'],
    ]);
  });

  // ---------- 3. the version ----------

  it('fills in a missing version and refuses any other than that of the catalogue', () => {
    expect(accepted(check(figure())).root.v).toBe(1);
    const versioned = (v: unknown) => ({ title: 'x', root: { ...figure().root, v } });
    accepted(check(versioned(1)));
    expect(issues(versioned(2))).toEqual([['root.v', 'settings']]);
    expect(issues(versioned(0))).toEqual([['root.v', 'shape']]);
    expect(issues(versioned('1'))).toEqual([['root.v', 'shape']]);
  });

  it('refuses the older version of a block the catalogue has raised', () => {
    const blocks = new Map(screenBlocks(full.features));
    const { entry, refs } = blocks.get('figure') as NonNullable<ReturnType<ScreenBlocks['get']>>;
    blocks.set('figure', { entry: { ...entry, version: 2 }, refs });
    const versioned = (v?: number) =>
      checkScreenWith(full, { title: 'x', root: { ...figure().root, v } }, blocks);
    expect(said(versioned(1))).toEqual([['root.v', 'settings']]);
    expect(said(versioned(3))).toEqual([['root.v', 'settings']]);
    expect(accepted(versioned(2)).root.v).toBe(2);
    expect(accepted(versioned()).root.v).toBe(2);
  });

  // ---------- 4. children and slots ----------

  it('takes children only below a figure and a text', () => {
    const children = [note()];
    for (const type of SCREEN_BLOCKS) {
      const found = issues(draft(type, example(type), { children }));
      const holds = type === 'figure' || type === 'text';
      expect(found, type).toEqual(holds ? [] : [['root.children', 'slots']]);
    }
  });

  it('takes slots only of tabs, each named after one of its tabs, and never says the name', () => {
    for (const type of SCREEN_BLOCKS.filter((t) => t !== 'tabs')) {
      const found = issues(draft(type, example(type), { slots: { first: [note()] } }));
      expect(found, type).toEqual([['root.slots', 'slots']]);
    }
    const tabs = (slots: object) => draft('tabs', example('tabs'), { slots });
    accepted(check(tabs({ second: [note()] })));
    expect(issues(tabs({ first: [note()], mySecretSlot: [note()] }))).toEqual([
      ['root.slots', 'slots'],
    ]);
  });

  it('names a slot by the place of its tab', () => {
    const wrong = figure({ typeId: newId() }).root;
    const slots = { second: [note(), wrong], first: [wrong] };
    expect(issues(draft('tabs', example('tabs'), { slots }))).toEqual([
      ['root.slots.tab2.1.settings.typeId', 'not_available'],
      ['root.slots.tab1.0.settings.typeId', 'not_available'],
    ]);
  });

  // ---------- 5. the settings ----------

  it.each(settingsRules)('settings-rules.json: $type, $why', ({ type, settings, ok }) => {
    const found = issues(draft(type, settings));
    if (ok) expect(found).toEqual([]);
    else {
      expect(found.length).toBeGreaterThan(0);
      expect(new Set(found.map(([, code]) => code))).toEqual(new Set(['settings']));
    }
  });

  it('says where a cross-check of a block fails', () => {
    const { title, state } = JOB;
    expect(issues(figure({ measure: { fn: 'sum' } }))).toEqual([
      ['root.settings.measure.field', 'settings'],
    ]);
    const columns = [{ field: title }, { field: state }, { field: title }];
    expect(issues(list({ columns }))).toEqual([['root.settings.columns.2.field', 'settings']]);
    const sections = [{ fields: [title] }, { fields: [state, title] }];
    expect(issues(draft('detail', { ...example('detail'), sections }))).toEqual([
      ['root.settings.sections.1.fields.1', 'settings'],
    ]);
  });

  it('refuses a member the table does not explain, at the object that holds it', () => {
    let tried = 0;
    for (const type of SCREEN_BLOCKS) {
      const leaves = Object.keys(SCREEN_REFS[type]);
      const objects = (value: unknown, path: string, table: string): string[] => {
        if (leaves.includes(table)) return [];
        if (Array.isArray(value)) {
          return value.flatMap((x, i) => objects(x, `${path}.${i}`, `${table}[]`));
        }
        const below = Object.entries(value as object).flatMap(([key, x]) =>
          objects(x, `${path}.${key}`, table === '' ? key : `${table}.${key}`),
        );
        return [path, ...below];
      };
      for (const path of objects(example(type), 'root.settings', '')) {
        for (const name of ['mySecretName', '__proto__', 'constructor']) {
          const input = JSON.parse(JSON.stringify(draft(type, example(type))));
          let at = input;
          for (const step of path.split('.')) at = at[step];
          Object.defineProperty(at, name, { value: 'x', enumerable: true });
          expect(issues(input), `${type} ${path} ${name}`).toEqual([[path, 'settings']]);
          tried++;
        }
      }
    }
    expect(tried).toBeGreaterThanOrEqual(3 * 14);
  });

  it('does not take a member named like a path of the table for that path', () => {
    for (const name of ['measure.fn', 'measure.field']) {
      expect(issues(figure({ [name]: 'count' }))).toEqual([['root.settings', 'settings']]);
    }
    for (const name of ['columns[].field', 'columns[]', '[]', '']) {
      expect(issues(list({ [name]: 'x' }))).toEqual([['root.settings', 'settings']]);
    }
  });

  it('refuses a language key that is none, in every language map, without repeating it', () => {
    expect(pathsOf('text').length).toBeGreaterThanOrEqual(6);
    for (const [type, path] of pathsOf('text')) {
      accepted(check(plant(type, path, { en: 'a', 'nl-BE': 'b' })));
      for (const key of ['EN', 'my secret', '', '__proto__']) {
        const map = JSON.parse(`{"en":"a",${JSON.stringify(key)}:"b"}`);
        expect(issues(plant(type, path, map)), `${type} ${path}`).toEqual([
          [placeOf(path), 'settings'],
        ]);
      }
      // The catalogue's own issue is at the key.
      expect(issues(plant(type, path, { secret: 5 }))).toEqual([[placeOf(path), 'settings']]);
    }
  });

  it('refuses a page variable as the record, and a record id that is none', () => {
    const detail = (recordId: unknown) => draft('detail', { ...example('detail'), recordId });
    expect(issues(detail({ var: 'page.id' }))).toEqual([
      ['root.settings.recordId.var', 'settings'],
    ]);
    for (const value of ['x', 5, true, null, RECORD.jobOwn.toUpperCase()]) {
      expect(issues(detail({ value }))).toEqual([['root.settings.recordId.value', 'settings']]);
    }
    const both = issues(detail({ value: RECORD.jobOwn, var: 'x' }));
    expect(both).toContainEqual(['root.settings.recordId', 'settings']);
    // Whether it can be read is not said here: an invented one passes like an unreadable one.
    accepted(check(detail({ value: newId() })));
    accepted(checkScreen(contextOf('conditional'), detail({ value: RECORD.jobOther })));
  });

  // ---------- 6. references ----------

  it('a hidden record type is answered as one that never existed', () => {
    expect(pathsOf('type')).toHaveLength(6);
    for (const [type, path] of pathsOf('type')) {
      for (const [role, id] of [
        ['noRider', TYPE.rider],
        ['none', TYPE.job],
        ['createOnly', TYPE.part],
      ] as const) {
        const input = plant(type, path, id);
        const found = check(input, role);
        // One issue for the unit: nothing is said of its fields, its filter and its record.
        expect(said(found), `${type} ${role}`).toEqual([[placeOf(path), 'not_available']]);
        expect(check(twin(input, id), role)).toEqual(found);
      }
    }
  });

  it('a type the person may only create is not available, though the configuration has it', () => {
    const { config } = contextOf('createOnly');
    expect(config.recordTypes.map((t) => t.id)).toContain(TYPE.part);
    const parts = figure({ typeId: TYPE.part });
    expect(issues(parts, 'createOnly')).toEqual([['root.settings.typeId', 'not_available']]);
    accepted(check(parts));
  });

  it.each(pathsOf('field'))('a hidden field is answered as an unknown one: %s %s', (type, path) => {
    const { price, state, due, hours, effort } = JOB;
    // `effort` is computed from a hidden field. A rider's name is a field of another type.
    for (const id of [price, state, due, hours, effort, RIDER.name]) {
      const input = plant(type, path, id);
      const found = check(input, 'hidden');
      expect(said(found)).toContainEqual([placeOf(path), 'not_available']);
      expect(check(twin(input, id), 'hidden')).toEqual(found);
    }
  });

  it.each(pathsOf('filter'))(
    'a filter with a hidden field, wherever it stands: %s %s',
    (type, path) => {
      const { price, title } = JOB;
      const wrongs = [
        is(price),
        { op: 'eq', left: { value: 1 }, right: { field: price } },
        { op: 'eq', left: { field: title }, right: { field: price } },
        { op: 'in', left: { field: title }, right: [{ value: 'a' }, { field: price }] },
        { op: 'empty', arg: { field: price } },
        { op: 'not', arg: { op: 'or', args: [is(title), { op: 'and', args: [is(price)] }] } },
        // A visible field misused before it, and two hidden fields: still one answer.
        { op: 'and', args: [is(JOB.urgent, 'x'), is(price), is(JOB.due)] },
      ];
      for (const root of wrongs) {
        const input = plant(type, path, { v: 1, root });
        const found = check(input, 'hidden');
        const here = said(found).filter(([at]) => at === placeOf(path));
        expect(here).toEqual([[placeOf(path), 'not_available']]);
        expect(check(twin(input, price), 'hidden')).toEqual(found);
      }
    },
  );

  it('a field of another type is not available, for whoever sees both', () => {
    expect(issues(list({ columns: [{ field: BIKE.name }] }))).toEqual([
      ['root.settings.columns.0.field', 'not_available'],
    ]);
    expect(issues(filtered(is(BIKE.name)))).toEqual([['root.settings.filter', 'not_available']]);
    expect(issues(list({ columns: [{ field: 'toString' }] }))).toEqual([
      ['root.settings.columns.0.field', 'not_available'],
    ]);
  });

  it('a field only a draft has is not available', () => {
    const config = structuredClone(full.config);
    const title = config.recordTypes.flatMap((t) => t.fields).find((f) => f.id === JOB.title);
    if (!title) throw new Error('the world has no title');
    title.unpublished = true;
    const preview = { ...full, config };
    expect(said(checkScreen(preview, list()))).toEqual([
      ['root.settings.columns.0.field', 'not_available'],
    ]);
    expect(said(checkScreen(preview, filtered(is(JOB.title))))).toEqual([
      ['root.settings.filter', 'not_available'],
    ]);
    accepted(checkScreen(preview, list({ columns: [{ field: JOB.state }] })));
  });

  // By hand, as the contract of the records lists them; the world has a field of every type.
  const TOTALABLE: FieldTypeKey[] = ['number', 'money'];
  const PERIODS: FieldTypeKey[] = ['date', 'dateTime'];
  const PLAIN: FieldTypeKey[] = ['text', 'number', 'date', 'boolean', 'choice'];
  const WRITTEN: FieldTypeKey[] = ['email', 'phone', 'url'];
  const SORTABLE: FieldTypeKey[] = [...PLAIN, ...WRITTEN, 'money', 'dateTime'];
  const GROUPABLE: FieldTypeKey[] = [...PLAIN, ...WRITTEN, 'reference', 'user', 'orgUnit'];
  const chart = (typeId: string, groupBy: object) =>
    draft('chart', { typeId, groupBy, measure: { fn: 'count' } });
  it.each<[string, FieldTypeKey[], string, (typeId: string, field: string) => unknown]>([
    [
      'a sum',
      TOTALABLE,
      'measure.field',
      (typeId, field) => figure({ typeId, measure: { fn: 'sum', field } }),
    ],
    [
      'an average',
      TOTALABLE,
      'measure.field',
      (typeId, field) => figure({ typeId, measure: { fn: 'avg', field } }),
    ],
    [
      'the sum of a column',
      TOTALABLE,
      'columns.0.field',
      (typeId, field) => list({ typeId, columns: [{ field, total: 'sum' }] }),
    ],
    [
      'the average of a column',
      TOTALABLE,
      'columns.0.field',
      (typeId, field) => list({ typeId, columns: [{ field, total: 'avg' }] }),
    ],
    [
      'a sort',
      SORTABLE,
      'sort.0.field',
      (typeId, field) =>
        list({ typeId, columns: [{ field: 'id' }], sort: [{ field, dir: 'asc' }] }),
    ],
    ['a grouping', GROUPABLE, 'groupBy.field', (typeId, field) => chart(typeId, { field })],
    [
      'a grouping by month',
      PERIODS,
      'groupBy.field',
      (typeId, field) => chart(typeId, { field, period: 'month' }),
    ],
  ])('%s takes only a field type that can do it', (_, types, path, make) => {
    const tried = new Set<FieldTypeKey>();
    for (const type of full.config.recordTypes) {
      for (const field of type.fields) {
        const expected = types.includes(field.type)
          ? []
          : [[`root.settings.${path}`, 'field_type']];
        expect(issues(make(type.id, field.id)), field.type).toEqual(expected);
        tried.add(field.type);
      }
    }
    expect(tried.size).toBe(FIELD_TYPE_KEYS.length);
  });

  it('a count needs nothing of the field', () => {
    accepted(check(figure({ measure: { fn: 'count', field: JOB.papers } })));
    accepted(check(list({ columns: [{ field: JOB.papers, total: 'count' }] })));
  });

  it('takes only the field types the table names', () => {
    const typed = pathsOf('field').filter(([type, path]) => {
      const ref = SCREEN_REFS[type][path];
      return ref?.is === 'field' && ref.types;
    });
    expect(typed).toHaveLength(5);
    for (const [type, path] of typed) {
      expect(issues(plant(type, path, JOB.urgent)), `${type} ${path}`).toEqual([
        [placeOf(path), 'field_type'],
      ]);
      expect(issues(draft(type, example(type)))).toEqual([]);
    }
  });

  it('takes a system field in every place the catalogue lets one stand', () => {
    const all = Object.keys(SYSTEM_FIELDS);
    accepted(check(list({ columns: all.map((field) => ({ field })) })));
    accepted(check(draft('detail', { ...example('detail'), sections: [{ fields: all }] })));
    for (const field of all) {
      accepted(check(plant('calendar', 'sources[].titleFieldId', field)));
      accepted(check(filtered({ op: 'not', arg: { op: 'empty', arg: { field } } })));
    }
    for (const field of ['id', 'createdAt', 'updatedAt', 'version']) {
      accepted(check(list({ sort: [{ field, dir: 'desc' }] })));
    }
    for (const field of ['ownerId', 'createdBy', 'updatedBy']) {
      accepted(check(chart(TYPE.job, { field })));
      expect(issues(list({ sort: [{ field, dir: 'desc' }] }))).toEqual([
        ['root.settings.sort.0.field', 'field_type'],
      ]);
    }
    accepted(check(chart(TYPE.job, { field: 'createdAt', period: 'week' })));
    expect(issues(chart(TYPE.job, { field: 'createdAt' }))).toEqual([
      ['root.settings.groupBy.field', 'field_type'],
    ]);
    accepted(check(figure({ measure: { fn: 'avg', field: 'version' } })));
    expect(issues(figure({ measure: { fn: 'sum', field: 'createdAt' } }))).toEqual([
      ['root.settings.measure.field', 'field_type'],
    ]);
    // Where the catalogue wants the id of a custom field, the catalogue says so.
    for (const path of ['titleFieldId', 'columnFieldId', 'sumFieldId']) {
      // One issue for a place: the first, though an owner is no choice and no money either.
      expect(issues(plant('board', path, 'ownerId'))).toEqual([[placeOf(path), 'settings']]);
    }
  });

  it('refuses a filter that is none or that the list would not take', () => {
    const at = [['root.settings.filter', 'filter']];
    for (const filter of [null, 'x', [], {}, { v: 2, root: is(JOB.title) }]) {
      expect(issues(figure({ filter }))).toEqual(at);
    }
    accepted(check(filtered(is(JOB.state, OPTION.open))));
    expect(issues(filtered({ ...is(JOB.hours, 1), op: 'contains' }))).toEqual(at);
    expect(issues(filtered(is(JOB.urgent, 'mySecretValue')))).toEqual(at);
    expect(issues(filtered({ ...is(JOB.title), mySecretName: 1 }))).toEqual(at);
  });

  it('a field the record store cannot filter by is not available in a filter', () => {
    const schema = structuredClone(full.schema);
    const job = schema.types.find((t) => t.id === TYPE.job);
    if (!job) throw new Error('the world has no job');
    job.fields = job.fields.filter((f) => f.id !== JOB.title);
    const behind = { ...full, schema };
    expect(said(checkScreen(behind, filtered(is(JOB.title))))).toEqual([
      ['root.settings.filter', 'not_available'],
    ]);
    accepted(checkScreen(behind, filtered(is(JOB.state, OPTION.open))));
    // A type it does not know at all is not available either.
    schema.types = schema.types.filter((t) => t.id !== TYPE.job);
    expect(said(checkScreen(behind, figure()))).toEqual([
      ['root.settings.typeId', 'not_available'],
    ]);
  });

  it('refuses the variables of a page in a filter, and takes the user and the time', () => {
    const compared = (field: string, name: string, op = 'eq') =>
      filtered({ op, left: { field }, right: { var: name } });
    accepted(check(compared(JOB.mechanic, 'user.id')));
    accepted(check(compared(JOB.startsAt, 'now', 'lt')));
    accepted(check(compared(JOB.due, 'today', 'gte')));
    const at = [['root.settings.filter', 'filter']];
    for (const name of ['page.x', 'vars.x', 'page.mySecretName', 'role.x', 'user.name']) {
      expect(issues(compared(JOB.title, name)), name).toEqual(at);
    }
    const inside = {
      op: 'in',
      left: { field: JOB.title },
      right: [{ value: 'a' }, { var: 'vars.x' }],
    };
    expect(issues(filtered({ op: 'not', arg: { op: 'or', args: [inside] } }))).toEqual(at);
    // The same with a field that is hidden and one that is not.
    expect(issues(compared(JOB.price, 'page.x'), 'hidden')).toEqual(at);
  });

  it('a saved view: one of this type that the person sees, by a block made for the test', () => {
    const uuid = { type: 'string', format: 'uuid' };
    const properties = { typeId: uuid, viewId: { type: 'string' } };
    const settings = { type: 'object', properties, required: ['typeId'] };
    const entry = { type: 'viewer', feature: 'core', version: 1, title: 'Viewer', settings };
    const refs = { typeId: { is: 'type' }, viewId: { is: 'view' } } as const;
    const blocks: ScreenBlocks = new Map([['viewer', { entry, refs }]]);
    const viewer = (role: WorldRole, typeId: string, viewId: unknown) =>
      said(checkScreenWith(contextOf(role), draft('viewer', { typeId, viewId }), blocks));
    const at = [['root.settings.viewId', 'not_available']];
    for (const role of WORLD_ROLES) {
      for (const [typeId, viewId] of [
        [TYPE.job, VIEW.openJobs],
        [TYPE.part, VIEW.partsByColour],
      ] as const) {
        const unknown = viewer(role, typeId, newId());
        const seen = SEEN_VIEWS[role].includes(viewId);
        expect(viewer(role, typeId, viewId), role).toEqual(seen ? [] : unknown);
        expect(unknown).toEqual(
          typeId in SEEN[role] ? at : [['root.settings.typeId', 'not_available']],
        );
      }
    }
    expect(viewer('full', TYPE.job, VIEW.partsByColour)).toEqual(at);
  });

  it('judges every source of a calendar by its own type', () => {
    const start = { startFieldId: JOB.startsAt };
    const sources = [
      { typeId: TYPE.job, ...start },
      { typeId: newId(), ...start, filter: 5 },
      { typeId: TYPE.bike, ...start },
    ];
    expect(issues(draft('calendar', { sources }))).toEqual([
      ['root.settings.sources.1.typeId', 'not_available'],
      ['root.settings.sources.2.startFieldId', 'not_available'],
    ]);
  });

  // ---------- 7. and 8. the result ----------

  it('makes every id, renames the slots with their tabs, and keeps the rest', () => {
    const tab = (id: string) => ({ id, label: { en: `Tab ${id}` } });
    const text = (en: string) => ({ type: 'text', id: newId(), settings: { text: { en } } });
    const input = {
      title: 'Kept',
      root: {
        type: 'tabs',
        id: RECORD.jobOwn,
        settings: { tabs: [tab('tab2'), tab('mySecretTab'), tab('tab1')], variable: 'mySecretVar' },
        slots: { tab1: [text('third')], tab2: [text('first')], mySecretTab: [text('second')] },
      },
    };
    const { title, root } = accepted(check(input));
    expect(title).toBe('Kept');
    expect(root.id).not.toBe(RECORD.jobOwn);
    expect(root.settings).toEqual({
      tabs: ['tab2', 'mySecretTab', 'tab1'].map((id, i) => ({ ...tab(id), id: `tab${i + 1}` })),
      variable: `t${root.id.replaceAll('-', '')}`,
    });
    const texts = Object.entries(root.slots ?? {}).map(([name, nodes]) => [
      name,
      nodes[0]?.settings,
    ]);
    expect(Object.fromEntries(texts)).toEqual({
      tab1: { text: { en: 'first' } },
      tab2: { text: { en: 'second' } },
      tab3: { text: { en: 'third' } },
    });
    const ids = Object.values(input.root.slots).map(([node]) => node?.id as string);
    for (const id of ids) expect(JSON.stringify(root)).not.toContain(id);
  });

  it('takes tabs without a variable, and refuses a variable the catalogue refuses', () => {
    const { tabs } = example('tabs');
    const { root } = accepted(check(draft('tabs', { tabs })));
    expect(root.settings.variable).toBe(`t${root.id.replaceAll('-', '')}`);
    expect(issues(draft('tabs', { tabs, variable: 'My Var' }))).toEqual([
      ['root.settings.variable', 'settings'],
    ]);
  });

  it('judges the size again when the ids are made', () => {
    const sized = (bytes: number) => {
      const input = draft('text', { text: { en: 'a'.repeat(18_000), nl: '' } });
      const { text } = input.root.settings as { text: Record<string, string> };
      text.nl = 'a'.repeat(bytes - JSON.stringify(input).length);
      return input;
    };
    expect(issues(sized(32_768))).toEqual([['', 'too_large']]);
    const screen = accepted(check(sized(32_600)));
    accepted(check(screen));
  });

  it('accepts one screen of all eight blocks for the role that sees everything', () => {
    const input = whole();
    const screen = accepted(check(input));
    const types = [screen.root, ...(screen.root.children ?? [])].map((n) => n.type);
    expect([...types].sort()).toEqual([...SCREEN_BLOCKS].sort());
    const [given, got] = [input.root.children, screen.root.children].map((nodes) =>
      (nodes ?? []).filter((n) => n.type !== 'tabs').map((n) => n.settings),
    );
    expect(got).toEqual(given);
  });

  it.each<[WorldRole, [string, string][]]>([
    [
      'hidden',
      [
        ['0.settings.filter', 'not_available'],
        ['0.settings.measure.field', 'not_available'],
        ['1.settings.measure.field', 'not_available'],
        ['2.settings.columns.1.field', 'not_available'],
        ['2.settings.filter', 'not_available'],
        ['2.settings.sort.0.field', 'not_available'],
        ['3.settings.columnFieldId', 'not_available'],
        ['3.settings.cardFieldIds.1', 'not_available'],
        ['3.settings.sumFieldId', 'not_available'],
        ['4.settings.sources.0.colorFieldId', 'not_available'],
        ['4.settings.sources.0.filter', 'not_available'],
        ['5.settings.sections.0.fields.2', 'not_available'],
      ],
    ],
    ['noRider', []],
    ['createOnly', []],
    ['conditional', []],
    [
      'none',
      [
        ['0.settings.typeId', 'not_available'],
        ['1.settings.typeId', 'not_available'],
        ['2.settings.typeId', 'not_available'],
        ['3.settings.typeId', 'not_available'],
        ['4.settings.sources.0.typeId', 'not_available'],
        ['5.settings.typeId', 'not_available'],
      ],
    ],
  ])('judges the same screen for the role %s', (role, expected) => {
    expect(issues(whole(), role)).toEqual(
      expected.map(([path, code]) => [`root.children.${path}`, code]),
    );
  });

  it('a result is clean when it is checked again, and the same apart from the made ids', () => {
    for (const input of [whole(), ...everyBlock.screens]) {
      const once = accepted(check(input));
      const again = accepted(check(once));
      expect(withoutIds(again)).toBe(withoutIds(once));
      expect(again.root.id).not.toBe(once.root.id);
      expect(screenSchema.safeParse(once).success).toBe(true);
    }
  });

  it('gives the same answer twice and changes neither the input nor the context', () => {
    const good = deepFreeze(whole());
    const before = JSON.stringify(good);
    expect(withoutIds(accepted(check(good)))).toBe(withoutIds(accepted(check(good))));
    expect(check(good, 'hidden')).toEqual(check(good, 'hidden'));
    expect(JSON.stringify(good)).toBe(before);
    // The result shares nothing with the input: a change of it does not reach the caller.
    const screen = accepted(check(good));
    expect(Object.isFrozen(screen.root.settings)).toBe(false);
  });

  it('gives at most 20 issues, in document order', () => {
    const columns = Array.from({ length: 25 }, () => ({ field: newId() }));
    const many = issues(list({ columns }));
    expect(many).toEqual(
      columns.slice(0, 20).map((_, i) => [`root.settings.columns.${i}.field`, 'not_available']),
    );
    const wrong = figure({ typeId: newId() }).root;
    const children = [draft('form', {}, { children: [wrong] }).root, wrong];
    expect(issues(draft('text', { text: {}, hack: 1 }, { children }))).toEqual([
      ['root.settings', 'settings'],
      ['root.children.0', 'block'],
      ['root.children.0.children.0.settings.typeId', 'not_available'],
      ['root.children.1.settings.typeId', 'not_available'],
    ]);
  });
});
