// Screens of the assistant. `screen references`: the table of what every setting of a screen's
// blocks refers to is complete, by comparison with the block catalogue. `filter literals`: every
// literal of a filter is found, with the field it is compared with. `screen world`: the workspace
// and the fixture files the other tests of a screen stand on are what they say they are.
// `checkScreen`: a screen is refused for whatever this person may not see or draw, and a hidden
// thing is answered exactly as one that never existed. `trimScreen`: a screen cut to what another
// person may see, one test for each rule. `generated screens`: 5,000 screens made from a seed, in
// which nothing hidden is left; `the judge notices`: that proof fails for a wrong cut.
// `probeScreen`: the calls of each block, the limits and what each error of the store becomes, on a
// recording store and on the real one. `screen tools`: what a language model is told and answered.
// `time of check and probe`: a reading on 200 deals, judged only with `SCREENS_KPI=1`.
import { performance } from 'node:perf_hooks';
import {
  SCREEN_BLOCKS,
  type ScreenBlockType,
  type ScreenDoc,
  screenSchema,
} from '@erp/api-contract/screen';
import {
  type ConfigObject,
  conditionFields,
  type ResolvedRecordType,
  stackIssues,
} from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { ForbiddenError, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import {
  ExprError,
  GET_MANY_IDS_MAX,
  NotFoundError,
  QueryLimitError,
  ValidationError,
} from '@erp/records';
import { type Expr, type ExprNode, type Operand, parseExpr } from '@erp/records/expr';
import { FIELD_TYPE_KEYS, type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';
import { asSchema, tool } from 'ai';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { deepFreeze } from '../../../config/test/gen.ts';
import catalogue from '../../src/ai/block-catalogue.json' with { type: 'json' };
import { type CatalogueEntry, settingsSchema } from '../../src/ai/builder-help.ts';
import { filterLiterals, SCREEN_REFS, type ScreenRef } from '../../src/assistant/screen-refs.ts';
import { blocksAnswer, newScreenRun, screenTools } from '../../src/assistant/screen-tools.ts';
import {
  checkScreen,
  checkScreenWith,
  probeScreen,
  type ScreenBlocks,
  type ScreenContext,
  screenBlocks,
  trimScreen,
} from '../../src/assistant/screens.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import everyBlock from './fixtures/screens/every-block.json' with { type: 'json' };
import settingsRules from './fixtures/screens/settings-rules.json' with { type: 'json' };
import {
  BLOCK_VERSIONS,
  generateScreens,
  judge,
  MARKER_PLACES,
  REFERENCE_PATHS,
  type Verdict,
  withoutMade,
} from './screens-gen.ts';
import {
  type AskedCall,
  BIKE,
  contextOf,
  JOB,
  memberContext,
  OPTION,
  OWN_JOBS,
  PART,
  p95,
  probeContext,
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

  it('refuses a saved view, a page variable, a delete button and the feature of a tab, and nothing else', () => {
    expect(all.filter((l) => l.ref.is === 'refused').map((l) => l.name)).toEqual([
      'figure viewId',
      'chart viewId',
      'list viewId',
      'board viewId',
      'detail recordId.var',
      'detail showDelete',
      'tabs tabs[].feature',
    ]);
  });

  it('leaves the ids of tabs to the server', () => {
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

  it('settings-rules.json: the catalogue agrees with every case but the six cross-checks', () => {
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
      'list: no column',
    ]);
    expect(differs.every((c) => !c.ok)).toBe(true);
  });
});

// ---------- screens made by hand, for `checkScreen` and `trimScreen` ----------

type Settings = Record<string, unknown>;
type Answer = ReturnType<typeof checkScreen>;
const check = (input: unknown, role: WorldRole = 'full') => checkScreen(contextOf(role), input);
/** The issues as `[path, code]`; none for a screen that is accepted. */
const said = (answer: Answer) =>
  'issues' in answer ? answer.issues.map((i) => [i.path, i.code]) : [];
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

describe('checkScreen', () => {
  const full = contextOf('full');
  const issues = (input: unknown, role?: WorldRole) => said(check(input, role));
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
  // ---------- 1. the shape ----------

  it('takes a draft without ids, format and version, and a stored screen', () => {
    const screen = accepted(check(figure()));
    expect(screen).toMatchObject({ format: 1, title: 'x', root: { type: 'figure', v: 2 } });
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
    // A text has no older version.
    const text = () => draft('text', { text: { en: 'a' } });
    expect(accepted(check(text())).root.v).toBe(1);
    const versioned = (v: unknown) => ({ title: 'x', root: { ...text().root, v } });
    accepted(check(versioned(1)));
    expect(issues(versioned(2))).toEqual([['root.v', 'settings']]);
    expect(issues(versioned(0))).toEqual([['root.v', 'shape']]);
    expect(issues(versioned('1'))).toEqual([['root.v', 'shape']]);
  });

  it('refuses the older version of a block the catalogue has raised', () => {
    const blocks = new Map(screenBlocks(full.features));
    const { entry, refs } = blocks.get('text') as NonNullable<ReturnType<ScreenBlocks['get']>>;
    blocks.set('text', { entry: { ...entry, version: 2 }, refs });
    const root = draft('text', { text: { en: 'a' } }).root;
    const versioned = (v?: number) =>
      checkScreenWith(full, { title: 'x', root: { ...root, v } }, blocks);
    expect(said(versioned(1))).toEqual([['root.v', 'settings']]);
    expect(said(versioned(3))).toEqual([['root.v', 'settings']]);
    expect(accepted(versioned(2)).root.v).toBe(2);
    expect(accepted(versioned()).root.v).toBe(2);
  });

  it('takes no saved view: a list needs columns of its own, and a list with a view goes', async () => {
    for (const viewId of [VIEW.openJobs, newId()]) {
      expect(issues(list({ viewId }))).toEqual([['root.settings.viewId', 'settings']]);
      expect(issues(draft('list', { typeId: TYPE.job, viewId }))).toEqual([
        ['root.settings.columns', 'settings'],
        ['root.settings.viewId', 'settings'],
      ]);
      const stored = { ...list({ viewId }), format: 1 } as unknown as ScreenDoc;
      expect((await trimScreen(full, stored)).screen).toBeNull();
    }
    for (const settings of [{ typeId: TYPE.job }, { typeId: TYPE.job, columns: [] }]) {
      expect(issues(draft('list', settings))).toEqual([['root.settings.columns', 'settings']]);
    }
  });

  it('takes no saved view in a board, a chart or a figure either', async () => {
    for (const type of ['board', 'chart', 'figure']) {
      for (const viewId of [VIEW.openJobs, newId()]) {
        const planted = draft(type, { ...example(type), viewId });
        expect(issues(planted)).toEqual([['root.settings.viewId', 'settings']]);
        const stored = { ...planted, format: 1 } as unknown as ScreenDoc;
        expect((await trimScreen(full, stored)).screen).toBeNull();
      }
    }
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

  it('refuses a delete button, switched on or off, for whoever may delete', () => {
    for (const value of [true, false, 'my secret']) {
      expect(issues(plant('detail', 'showDelete', value))).toEqual([
        ['root.settings.showDelete', 'settings'],
      ]);
    }
    // Below another block as well, and beside the other switch of the block, which stays allowed.
    const below = plant('detail', 'showDelete', true).root;
    expect(issues(draft('text', { text: {} }, { children: [below] }))).toEqual([
      ['root.children.0.settings.showDelete', 'settings'],
    ]);
    accepted(check(plant('detail', 'showPdf', true)));
  });

  it('refuses the feature of a tab, one that is on too, without repeating it', () => {
    for (const value of [WORLD.features[0], 'my secret', '']) {
      const input = plant('tabs', 'tabs[].feature', value);
      expect(issues(input)).toEqual([['root.settings.tabs.0.feature', 'settings']]);
    }
    const tabs = [
      { id: 'a', label: { en: 'A' } },
      { id: 'b', label: { en: 'B' }, feature: 'core' },
    ];
    accepted(check(draft('tabs', { tabs: tabs.slice(0, 1) })));
    expect(issues(draft('tabs', { tabs }))).toEqual([['root.settings.tabs.1.feature', 'settings']]);
  });

  it('takes the conversion of amounts as a switch, and it opens no field', () => {
    for (const type of ['figure', 'chart', 'list', 'board'] as const) {
      for (const value of [true, false]) accepted(check(plant(type, 'convertMoney', value)));
      for (const value of ['my secret', 1, null, { en: 'x' }]) {
        expect(issues(plant(type, 'convertMoney', value)), type).toEqual([
          ['root.settings.convertMoney', 'settings'],
        ]);
      }
    }
    // A hidden amount is refused with the switch as without it, in the same words.
    const price = (over: Settings) =>
      issues(figure({ measure: { fn: 'sum', field: JOB.price }, ...over }), 'hidden');
    expect(price({ convertMoney: true })).toHaveLength(1);
    expect(price({ convertMoney: true })).toEqual(price({}));
    expect(issues(draft('calendar', { ...example('calendar'), convertMoney: true }))).toEqual([
      ['root.settings', 'settings'],
    ]);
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
  const GROUPABLE: FieldTypeKey[] = [
    ...PLAIN,
    ...WRITTEN,
    'reference',
    'user',
    'orgUnit',
    'legalEntity',
  ];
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

describe('trimScreen', () => {
  type Options = Parameters<typeof trimScreen>[2];
  const BARE = { dropText: true };
  const BOTH = [undefined, BARE];
  const PRICE = { op: 'empty', arg: { field: JOB.price } };
  const filter = (root: unknown) => ({ v: 1, root });
  /** The cut for a role; what it gives always passes `checkScreen` for that role. */
  const trim = async (input: unknown, role: WorldRole = 'full', options?: Options) => {
    const context = contextOf(role);
    const answer = await trimScreen(context, deepFreeze(input) as ScreenDoc, options);
    if (answer.screen) accepted(check(answer.screen, role));
    return { ...answer, calls: context.store.calls };
  };
  /** Fails unless the cut gives `expected`, made by hand, and says that `removed` went. */
  const gives = async (
    [input, role, options]: [unknown, WorldRole?, Options?],
    expected: { title: string; root: unknown } | null,
    removed: number,
  ) => {
    const answer = await trim(input, role, options);
    const title = options?.dropText ? '' : expected?.title;
    const wanted = expected && accepted(check({ ...expected, title }, role));
    expect(withoutMade(answer.screen)).toBe(withoutMade(wanted));
    expect(answer.removed).toBe(removed);
    return answer;
  };
  /** Another text block. */
  const shut = () => draft('text', { text: { en: 'The shop is shut.' } });
  /** A heading, which stays, over some blocks. */
  const over = (...blocks: { root: object }[]) =>
    draft('text', { text: { en: 'Heading' } }, { children: blocks.map((b) => b.root) });
  /** The container a block that goes leaves behind. */
  const container = (...blocks: { root: object }[]) =>
    draft('text', { text: {} }, { children: blocks.map((b) => b.root) });

  // ---------- nothing to cut ----------

  it('gives an untouched screen back whole, with new ids, and does not change the input', async () => {
    for (const input of [whole(), ...everyBlock.screens]) {
      const before = JSON.stringify(input);
      const { screen } = await gives([input], input, 0);
      expect(JSON.stringify(input)).toBe(before);
      const ids = [...before.matchAll(/"id":"(01a2a0ec[^"]+)"/g)].map(([, id]) => id as string);
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) expect(JSON.stringify(screen)).not.toContain(id);
    }
  });

  it('cuts one screen of all eight blocks for a person with hidden fields', async () => {
    const input = whole();
    const kept = input.root.children.filter((n) => n.type === 'detail' || n.type === 'tabs');
    const [detail] = structuredClone(kept);
    const sections = detail?.settings.sections as { fields: string[] }[];
    // The hours are hidden, so `effort`, which is computed from them, is too.
    sections[0]?.fields.splice(2, 1);
    const children = [{ ...kept[0], settings: detail?.settings }, kept[1]];
    // Five blocks sort, group, measure, place or filter by a hidden field.
    await gives([input, 'hidden'], { ...input, root: { ...input.root, children } as object }, 6);
  });

  // ---------- columns ----------

  it('a hidden column of a list goes alone, with its total', async () => {
    const columns = [
      { field: JOB.price, total: 'sum' },
      { field: JOB.title },
      { field: JOB.state },
      { field: 'id' },
    ];
    const expected = list({ columns: [{ field: JOB.title }, { field: 'id' }], pageSize: 5 });
    await gives([list({ columns, pageSize: 5 }), 'hidden'], expected, 2);
  });

  it('a list without a column left goes, and counts one', async () => {
    const columns = [{ field: JOB.price }, { field: JOB.state }];
    await gives([list({ columns }), 'hidden'], null, 1);
    await gives([over(list({ columns }), shut()), 'hidden'], over(shut()), 1);
  });

  it('hidden fields of a card go alone, and a board without any stays', async () => {
    const board = (cardFieldIds: string[]) =>
      draft('board', {
        typeId: TYPE.part,
        columnFieldId: PART.colour,
        titleFieldId: PART.name,
        cardFieldIds,
      });
    // A field of another type is as little available as a hidden one.
    await gives([board([JOB.price, PART.stock, JOB.due])], board([PART.stock]), 2);
    await gives([board([JOB.price]), 'hidden'], board([]), 1);
  });

  it.each(['endFieldId', 'titleFieldId', 'colorFieldId'])(
    'the optional %s of a calendar goes alone',
    async (name) => {
      const source = { typeId: TYPE.job, startFieldId: JOB.startsAt };
      const hidden = { endFieldId: JOB.due, titleFieldId: JOB.price, colorFieldId: JOB.state };
      const id = hidden[name as keyof typeof hidden];
      const input = draft('calendar', { sources: [{ ...source, [name]: id }] });
      await gives([input, 'hidden'], draft('calendar', { sources: [source] }), 1);
    },
  );

  it('a section without a field left goes and counts one, a detail without a section goes', async () => {
    const detail = (...sections: object[]) =>
      draft('detail', { typeId: TYPE.job, recordId: { value: RECORD.jobOwn }, sections });
    const title = { en: 'Money' };
    const hidden = { title, fields: [JOB.price, JOB.hours, JOB.effort] };
    const some = { title: { en: 'Work' }, fields: [JOB.due, JOB.title, JOB.state, JOB.note] };
    const kept = { ...some, fields: [JOB.title, JOB.note] };
    await gives([detail(hidden, some), 'hidden'], detail(kept), 3);
    await gives([detail(some, hidden), 'hidden'], detail(kept), 3);
    await gives([detail(hidden), 'hidden'], null, 1);
  });

  // ---------- the whole unit ----------

  it('a list sorted by a hidden field goes: its order tells the value', async () => {
    const sort = [
      { field: JOB.title, dir: 'asc' },
      { field: JOB.price, dir: 'desc' },
    ];
    const columns = [{ field: JOB.title }, { field: JOB.price }];
    await gives([over(list({ columns, sort }), shut()), 'hidden'], over(shut()), 1);
    await gives([list({ sort: sort.slice(0, 1) }), 'hidden'], list({ sort: sort.slice(0, 1) }), 0);
  });

  it.each<[string, string, string, Settings]>([
    ['grouped by', 'chart', JOB.state, { groupBy: { field: JOB.state } }],
    ['adding up', 'chart', JOB.price, { measure: { fn: 'sum', field: JOB.price } }],
    ['counting', 'chart', JOB.due, { measure: { fn: 'count', field: JOB.due } }],
    ['filtered by', 'chart', JOB.price, { filter: filter(PRICE) }],
    ['measuring', 'figure', JOB.hours, { measure: { fn: 'avg', field: JOB.hours } }],
    ['with columns of', 'board', PART.colour, {}],
  ])('a block %s a field that is not available goes: %s', async (_, type, field, settings) => {
    const base: Record<string, Settings> = {
      chart: {
        typeId: TYPE.job,
        groupBy: { field: JOB.urgent },
        measure: { fn: 'count' },
      },
      figure: { typeId: TYPE.job },
      board: { typeId: TYPE.job, columnFieldId: PART.colour, titleFieldId: JOB.title },
    };
    const input = over(draft(type, { ...base[type], ...settings }), shut());
    expect(JSON.stringify(input)).toContain(field);
    await gives([input, 'hidden'], over(shut()), 1);
  });

  it.each(['titleFieldId', 'sumFieldId'])('a board goes with its hidden %s', async (name) => {
    const board = { typeId: TYPE.part, columnFieldId: PART.colour, titleFieldId: PART.name };
    await gives([draft('board', { ...board, [name]: JOB.price }), 'hidden'], null, 1);
  });

  it('a filter that names a hidden field anywhere takes its block', async () => {
    const field = { field: JOB.price };
    for (const root of [
      PRICE,
      { op: 'not', arg: { op: 'or', args: [is(JOB.title), { op: 'and', args: [PRICE] }] } },
      { op: 'eq', left: { field: JOB.title }, right: field },
      { op: 'in', left: { field: JOB.title }, right: [{ value: 'a' }, field] },
    ]) {
      await gives([over(filtered(root), figure()), 'hidden'], over(figure()), 1);
    }
  });

  it('a block over a type that is hidden, only created or unknown goes', async () => {
    for (const [role, typeId] of [
      ['noRider', TYPE.rider],
      ['createOnly', TYPE.part],
      ['none', TYPE.job],
      ['full', newId()],
    ] as const) {
      await gives([over(figure({ typeId }), shut()), role], over(shut()), 1);
      await gives([figure({ typeId }), role], null, 1);
    }
  });

  // ---------- the entries of a calendar ----------

  const colour = { startFieldId: JOB.startsAt, titleFieldId: JOB.title };
  const source = (more: Settings = {}): Settings => ({ typeId: TYPE.job, ...colour, ...more });
  const calendar = (...sources: Settings[]) =>
    draft('calendar', { sources, view: 'week', label: { en: 'Shop' } });

  it('a calendar loses only the entry that is not available, and nothing of it is left', async () => {
    const cut = source({
      titleFieldId: JOB.note,
      colorFieldId: JOB.state,
      filter: filter({
        op: 'and',
        args: [is(JOB.state, OPTION.done), is(JOB.mechanic, RECORD.riderAnn)],
      }),
    });
    const input = calendar(source(), cut, source({ endFieldId: JOB.endsAt }));
    const without = calendar(source(), source({ endFieldId: JOB.endsAt }));
    const { screen } = await gives([input, 'hidden'], without, 1);
    const json = JSON.stringify(screen);
    for (const id of [JOB.note, JOB.state, OPTION.done, JOB.mechanic, RECORD.riderAnn]) {
      expect(JSON.stringify(input)).toContain(id);
      expect(json).not.toContain(id);
    }
  });

  it('an entry goes with its type, its start and its record too, each counts one', async () => {
    const other = source({ filter: filter(is('id', RECORD.jobOther)) });
    const gone = source({ typeId: newId() });
    const start = source({ startFieldId: BIKE.name });
    const input = calendar(start, other, source());
    await gives([input, 'conditional'], calendar(source()), 2);
    await gives([calendar(source(), gone, other), 'conditional'], calendar(source()), 2);
    // Two for the same reason: the positions of the others stay right.
    await gives([calendar(gone, start, source())], calendar(source()), 2);
    await gives([calendar(other, source(), other), 'conditional'], calendar(source()), 2);
  });

  it('an entry that loses a column and then goes for a value counts one', async () => {
    const lost = { titleFieldId: JOB.price, colorFieldId: JOB.state };
    const text = source({ ...lost, filter: filter(is(JOB.title, 'secret')) });
    const bare = draft('calendar', { sources: [source()], view: 'week' });
    await gives([calendar(text, source()), 'hidden', BARE], bare, 1);
    // What another entry lost still counts.
    await gives([calendar(source({ colorFieldId: JOB.state }), text), 'hidden', BARE], bare, 2);
    const unread = source({ colorFieldId: newId(), filter: filter(is('id', RECORD.jobOther)) });
    await gives([calendar(unread, source()), 'conditional'], calendar(source()), 1);
  });

  it('a calendar goes with the last of its entries, and counts one', async () => {
    const other = source({ filter: filter(is('id', RECORD.jobOther)) });
    const gone = source({ typeId: newId() });
    await gives([calendar(gone, gone)], null, 1);
    await gives([calendar(other, other), 'conditional'], null, 1);
    await gives([over(calendar(gone, other), shut()), 'conditional'], over(shut()), 1);
  });

  // ---------- records ----------

  const oneJob = (value: string) =>
    draft('detail', {
      typeId: TYPE.job,
      recordId: { value },
      sections: [{ fields: [JOB.title] }],
    });
  const bikes = (root: unknown) => figure({ typeId: TYPE.bike, filter: filter(root) });
  const inList = (field: string, ...ids: string[]) => ({
    op: 'in',
    left: { field },
    right: ids.map((value) => ({ value })),
  });
  const jobOfBike = (id: string) => filtered(is(JOB.bike, id));

  it.each<[string, (id: string) => { root: object }, string, string]>([
    ['a detail', oneJob, RECORD.jobOwn, RECORD.jobOther],
    ['an id filter', (id) => filtered(is('id', id)), RECORD.jobOwn, RECORD.jobUnowned],
    [
      'an id filter, on the left, under not',
      (id) =>
        filtered({ op: 'not', arg: { op: 'ne', left: { value: id }, right: { field: 'id' } } }),
      RECORD.jobOwn,
      RECORD.jobOther,
    ],
    ['a reference filter', jobOfBike, RECORD.bikeRed, RECORD.jobOwn],
    [
      'a list in a reference filter',
      (id) => filtered(inList(JOB.bike, RECORD.bikeBlue, id)),
      RECORD.bikeRed,
      newId(),
    ],
    [
      'a multiReference filter',
      (id) => bikes({ ...inList(BIKE.parts, RECORD.partBell, id), op: 'hasAny' }),
      RECORD.partChain,
      RECORD.riderAnn,
    ],
  ])('a record that is not read, in %s, takes the block', async (_, make, read, unread) => {
    for (const options of BOTH) {
      await gives([container(make(read)), 'conditional', options], container(make(read)), 0);
      const { calls } = await gives([make(unread), 'conditional', options], null, 1);
      expect(calls).toHaveLength(1);
      // One that never existed is answered the same way.
      await gives([make(newId()), 'conditional', options], null, 1);
      const beside = await gives(
        [container(make(unread), figure()), 'conditional', options],
        container(figure()),
        1,
      );
      expect(JSON.stringify(beside.screen)).not.toContain(unread);
    }
  });

  it('a record of a type the person does not read goes without a question', async () => {
    const input = bikes(is(BIKE.rider, RECORD.riderAnn));
    for (const options of BOTH) {
      const { calls } = await gives([input, 'noRider', options], null, 1);
      expect(calls).toEqual([]);
      await gives([input, 'full', options], input, 0);
    }
  });

  it('asks the store once per type, each id once, and not for what goes anyway', async () => {
    const input = over(
      oneJob(RECORD.jobOwn),
      oneJob(RECORD.jobOther),
      jobOfBike(RECORD.bikeRed),
      filtered({ op: 'or', args: [is('id', RECORD.jobOwn), is(JOB.bike, RECORD.bikeBlue)] }),
      // Grouped or filtered by a hidden field: its record is not asked for.
      filtered({ op: 'and', args: [PRICE, is('id', RECORD.jobUnowned)] }),
    );
    const { calls } = await trim(input, 'hidden');
    const byType = new Map(calls.map((c) => [c.typeId, c.ids.toSorted()]));
    expect(calls).toHaveLength(2);
    expect(byType.get(TYPE.job)).toEqual([RECORD.jobOwn, RECORD.jobOther].toSorted());
    expect(byType.get(TYPE.bike)).toEqual([RECORD.bikeRed, RECORD.bikeBlue].toSorted());
  });

  it('asks nothing when no record is named', async () => {
    const input = over(figure(), list(), filtered(is(JOB.mechanic, newId())), calendar(source()));
    for (const options of BOTH) expect((await trim(input, 'full', options)).calls).toEqual([]);
    // What has not the form of an id names nothing, and below a form nothing can stay.
    const word = bikes({ ...inList(BIKE.parts, 'secret'), op: 'hasAny' });
    const form = draft('form', {}, { children: [oneJob(RECORD.jobOwn).root] });
    for (const none of [word, form]) {
      const { calls } = await gives([over(none, figure())], over(figure()), 1);
      expect(calls).toEqual([]);
    }
  });

  it('asks for more ids than one call takes in parts', async () => {
    const ids = Array.from({ length: GET_MANY_IDS_MAX + 30 }, () => newId());
    const parts = [ids.slice(0, 120), ids.slice(120)].map((part) => inList('id', ...part));
    const { calls } = await gives([filtered({ op: 'or', args: parts })], null, 1);
    expect(calls.map((c) => c.ids.length)).toEqual([GET_MANY_IDS_MAX, 30]);
    expect(calls.flatMap((c) => c.ids).toSorted()).toEqual(ids.toSorted());
  });

  it('an id compared with no field goes: nobody can say whether it may be read', async () => {
    const nowhere = (value: string) => ({
      op: 'in',
      left: { value: RECORD.bikeRed },
      right: [{ field: JOB.bike }, { value }],
    });
    accepted(check(filtered(nowhere(RECORD.jobOther)), 'conditional'));
    await gives([filtered(nowhere(RECORD.jobOther)), 'conditional'], null, 1);
    const words = filtered({ op: 'eq', left: { value: 'a' }, right: { value: 'b' } });
    await gives([words], words, 0);
    await gives([words, 'full', BARE], null, 1);
  });

  it('does not hide a failure of the store', async () => {
    const context = contextOf('full');
    context.store.getMany = async () => {
      throw new Error('no database');
    };
    const input = oneJob(RECORD.jobOwn) as unknown as ScreenDoc;
    await expect(trimScreen(context, input)).rejects.toThrow('no database');
  });

  // ---------- the whole block ----------

  it('a block that would not pass for another reason goes whole', async () => {
    const wrong = [
      draft('form', { typeId: TYPE.job }),
      draft('invented', {}),
      draft('figure', figure().root.settings, { v: 3 }),
      figure({ hack: 1 }),
      figure({ measure: { fn: 'sum' } }),
      figure({ filter: filter({ op: 'eq', left: { field: 'id' }, right: { var: 'page.x' } }) }),
      figure({ typeId: 'jobs' }),
      list({ columns: [{ field: JOB.title, total: 'sum' }, { field: JOB.note }] }),
      list({ sort: [{ field: 'ownerId', dir: 'asc' }] }),
      calendar(source(), source({ filter: 5 })),
      draft('list', list().root.settings, { children: [note()] }),
      draft('detail', { ...example('detail'), recordId: { var: 'page.id' } }),
      draft('tabs', { tabs: [{ id: 'a', label: {} }] }, { slots: { b: [note()] } }),
    ];
    for (const input of wrong) {
      expect(said(check(input)).length).toBeGreaterThan(0);
      await gives([over(input, figure())], over(figure()), 1);
    }
  });

  it('a block whose feature is off goes', async () => {
    const context = { ...contextOf('full'), features: ['core', 'views.core', 'ai.chat'] };
    const input = over(calendar(source()), figure()) as unknown as ScreenDoc;
    const { screen, removed } = await trimScreen(context, input);
    expect(removed).toBe(1);
    expect(withoutMade(screen)).toBe(withoutMade(accepted(check(over(figure())))));
    // Without `text` nothing can hold what is left of a heading.
    const bare = { ...context, features: ['calendar.view'] };
    const all = over(calendar(source())) as unknown as ScreenDoc;
    expect(await trimScreen(bare, all)).toEqual({ screen: null, removed: 1 });
  });

  // ---------- containers ----------

  const hiddenFigure = (...children: { root: object }[]) =>
    draft('figure', figure({ filter: filter(PRICE) }).root.settings, {
      children: children.map((c) => c.root),
    });

  it('a root that goes leaves an empty text block with the children that stay', async () => {
    const input = hiddenFigure(figure(), list({ sort: [{ field: JOB.due, dir: 'asc' }] }), shut());
    await gives([input, 'hidden'], container(figure(), shut()), 2);
    // Of another version, though nothing is hidden: the same.
    const old = draft('figure', figure().root.settings, { v: 9, children: [figure().root] });
    await gives([old], container(figure()), 1);
  });

  it('a container without a child that stays goes, and counts one with all it held', async () => {
    const hidden = figure({ filter: filter(PRICE) });
    await gives([hiddenFigure(hidden, hiddenFigure(hidden)), 'hidden'], null, 1);
    await gives([over(hiddenFigure(hidden), figure()), 'hidden'], over(figure()), 1);
    // A heading that may stay does, also without children.
    await gives([over(hidden), 'hidden'], over(), 1);
  });

  it('containers are replaced at every level', async () => {
    const input = hiddenFigure(hiddenFigure(figure()), over(hiddenFigure(shut())));
    const expected = container(container(figure()), over(container(shut())));
    await gives([input, 'hidden'], expected, 3);
  });

  it('a block that is no container takes along what stands below it', async () => {
    const form = draft('form', {}, { children: [figure().root] });
    await gives([over(form, figure())], over(figure()), 1);
    await gives([form], null, 1);
  });

  // ---------- tabs ----------

  const tabs = (slots: Record<string, { root: object }[]>, names = Object.keys(slots)) =>
    draft(
      'tabs',
      { tabs: names.map((id) => ({ id, label: { en: `Tab ${id}` } })) },
      {
        slots: Object.fromEntries(
          Object.entries(slots).map(([name, blocks]) => [name, blocks.map((b) => b.root)]),
        ),
      },
    );
  const gone = figure({ filter: filter(PRICE) });
  /** Tabs without their labels. */
  const bareTabs = (...ids: string[]) =>
    draft(
      'tabs',
      { tabs: ids.map((id) => ({ id, label: {} })) },
      { slots: { [ids[0] as string]: [] } },
    );

  it('a tab whose content is cut away goes with it, one that was empty before stays', async () => {
    const names = ['a', 'b', 'c', 'd'];
    const input = tabs({ d: [gone, shut()], a: [gone, gone], c: [] }, names);
    // `b` has no slot at all. The tabs that went only because they are empty count nothing.
    await gives([input, 'hidden'], tabs({ d: [shut()], c: [] }, ['b', 'c', 'd']), 3);
  });

  it('tabs without a tab left go, up to the root', async () => {
    const input = tabs({ a: [gone, gone], b: [gone] });
    await gives([input, 'hidden'], null, 3);
    await gives(
      [tabs({ a: [tabs({ x: [gone] })], b: [shut()] }), 'hidden'],
      tabs({ b: [shut()] }),
      1,
    );
    await gives([over(input, shut()), 'hidden'], over(shut()), 3);
  });

  // ---------- again ----------

  it('a second cut changes nothing', async () => {
    const inputs = [
      whole(),
      hiddenFigure(figure(), over(gone, shut())),
      tabs({ a: [gone, figure()], b: [gone], c: [] }),
      over(oneJob(RECORD.jobOther), calendar(source({ colorFieldId: JOB.state }))),
    ];
    for (const input of inputs) {
      for (const role of WORLD_ROLES) {
        for (const options of BOTH) {
          const { screen } = await trim(input, role, options);
          if (!screen) continue;
          const again = await trim(screen, role, options);
          expect(again.removed).toBe(0);
          expect(withoutMade(again.screen)).toBe(withoutMade(screen));
        }
      }
    }
  });

  it('answers what is no screen with nothing, and does not throw', async () => {
    const deep = JSON.parse(`${'{"a":'.repeat(1500)}1${'}'.repeat(1500)}`) as unknown;
    for (const input of [null, 'x', {}, [], figure().root, { ...figure(), hack: 1 }, 1n]) {
      expect(await trimScreen(contextOf('full'), input as unknown as ScreenDoc)).toEqual({
        screen: null,
        removed: 1,
      });
    }
    await gives([figure({ filter: deep })], null, 1);
    await gives([over(figure({ hack: deep }), figure())], over(figure()), 1);
  });

  it('a screen the made ids would push over the size limit is not given', async () => {
    const input = draft('text', { text: { en: 'a'.repeat(18_000), nl: '' } });
    const { text } = input.root.settings as { text: Record<string, string> };
    text.nl = 'a'.repeat(32_768 - JSON.stringify(input).length);
    await gives([input], null, 1);
  });

  // ---------- without the text of the sender ----------

  it('dropText takes the title and every caption, which count nothing', async () => {
    const label = { en: 'My secret', nl: 'Geheim' };
    const { label: _c, ...plainCalendar } = calendar(source()).root.settings as Settings;
    const detail = oneJob(RECORD.jobOwn).root.settings as Settings;
    const chart = {
      typeId: TYPE.job,
      groupBy: { field: JOB.state },
      measure: { fn: 'count' },
    };
    const input = {
      ...container(
        figure({ label }),
        draft('chart', { ...chart, label }),
        draft('calendar', { ...plainCalendar, label }),
        draft('detail', { ...detail, sections: [{ title: label, fields: [JOB.title] }] }),
        tabs({ secret: [figure()] }),
      ),
      title: 'My secret',
    };
    const tab = tabs({ secret: [figure()] });
    (tab.root.settings as { tabs: Settings[] }).tabs[0] = { id: 'secret', label: {} };
    const expected = container(
      figure(),
      draft('chart', chart),
      draft('calendar', plainCalendar),
      oneJob(RECORD.jobOwn),
      tab,
    );
    const { screen } = await gives([input, 'full', BARE], expected, 0);
    expect(screen?.title).toBe('');
    expect(JSON.stringify(screen)).not.toMatch(/secret|geheim/i);
    await gives([input], input, 0);
  });

  it('the text of the create button is free text: dropText takes it, a cut without it does not', async () => {
    const createLabel = { en: 'My secret', nl: 'Geheim' };
    const { screen } = await gives([list({ createLabel }), 'full', BARE], list(), 0);
    expect(screen?.root.settings).not.toHaveProperty('createLabel');
    expect(JSON.stringify(screen)).not.toMatch(/secret|geheim/i);
    await gives([list({ createLabel })], list({ createLabel }), 0);
  });

  it('a stored block with a delete button, and tabs with a feature, go', async () => {
    const detail = oneJob(RECORD.jobOwn);
    Object.assign(detail.root.settings as Settings, { showDelete: true });
    const [first] = (tabs({ a: [figure()] }).root.settings as { tabs: Settings[] }).tabs;
    const featured = tabs({ a: [figure()] });
    Object.assign(featured.root.settings as Settings, { tabs: [{ ...first, feature: 'core' }] });
    for (const options of BOTH) {
      await gives([detail, 'full', options], null, 1);
      await gives([featured, 'full', options], null, 1);
    }
  });

  it('dropText takes a text block, by the rule of containers when it holds something', async () => {
    await gives([shut(), 'full', BARE], null, 1);
    await gives([over(figure()), 'full', BARE], container(figure()), 1);
    await gives([over(shut(), over(shut())), 'full', BARE], null, 1);
    await gives([tabs({ a: [shut()], b: [] }), 'full', BARE], bareTabs('b'), 1);
    // An empty text has nothing to take, one that only names a language has.
    await gives([container(), 'full', BARE], container(), 0);
    await gives([draft('text', { text: { 'en-secret': '' } }), 'full', BARE], null, 1);
  });

  it.each<[string, { root: object }]>([
    ['a boolean', filtered(is(JOB.urgent, true))],
    ['a date', filtered(is(JOB.due, '2026-03-02'))],
    ['a time', filtered(is(JOB.startsAt, '2026-03-02T08:00:00.000Z'))],
    ['a time of a system field', filtered(is('createdAt', '2026-03-02T08:00:00.000Z'))],
    ['an option', filtered(is(JOB.state, OPTION.open))],
    ['options', filtered({ ...inList(JOB.tags, OPTION.rush, OPTION.warranty), op: 'hasAll' })],
    ['a record', jobOfBike(RECORD.bikeRed)],
    ['records', bikes({ ...inList(BIKE.parts, RECORD.partBell), op: 'hasAny' })],
    ['the id of a record', filtered(is('id', RECORD.jobOwn))],
    ['the user', filtered({ op: 'eq', left: { field: JOB.mechanic }, right: { var: 'user.id' } })],
    ['now', filtered({ op: 'lt', left: { field: JOB.startsAt }, right: { var: 'now' } })],
    ['today', filtered({ op: 'lt', left: { field: JOB.due }, right: { var: 'today' } })],
    ['no value at all', filtered(PRICE)],
  ])('dropText keeps a filter with %s', async (_, input) => {
    await gives([input, 'full', BARE], { title: '', ...input }, 0);
  });

  it.each<[string, { root: object }]>([
    ['a text', filtered(is(JOB.title, 'a'))],
    ['a number', filtered(is(JOB.hours, 5))],
    ['the number of a system field', filtered(is('version', 5))],
    ['money', filtered({ ...is(JOB.price, { amount: 5, currency: 'EUR' }), op: 'gt' })],
    ['a user', filtered(is(JOB.mechanic, newId()))],
    ['an owner', filtered(is('ownerId', newId()))],
    ['a unit', filtered(is(JOB.unit, newId()))],
    ['a company of the workspace', filtered(is(JOB.company, newId()))],
    ['a file', filtered({ ...inList(JOB.papers, newId()), op: 'hasAny' })],
    ['an address', bikes(is(BIKE.manual, 'https://example.com'))],
    ['a text as a choice', filtered(is(JOB.state, 'secret'))],
    ['the option of another field', filtered(is(JOB.state, OPTION.rush))],
    ['a text as an option of many', filtered({ ...inList(JOB.tags, 'secret'), op: 'hasAny' })],
    ['a value compared with no field', filtered({ op: 'empty', arg: { value: 'secret' } })],
    [
      'one free value among others, under not',
      filtered({ op: 'not', arg: { op: 'and', args: [is(JOB.urgent, true), is(JOB.title)] } }),
    ],
  ])('dropText takes a block whose filter has %s', async (_, input) => {
    await gives([container(input, figure()), 'full', BARE], container(figure()), 1);
    // Without `dropText` the same person keeps it.
    await gives([container(input, figure())], container(input, figure()), 0);
  });

  it('dropText takes only the entry of a calendar that has a free value', async () => {
    const input = calendar(source({ filter: filter(is(JOB.title, 'secret')) }), source());
    const expected = draft('calendar', { sources: [source()], view: 'week' });
    const { screen } = await gives([input, 'full', BARE], expected, 1);
    expect(JSON.stringify(screen)).not.toContain('secret');
  });
});

// ---------- 5,000 screens ----------

const REAL = { check: checkScreen, trim: trimScreen };

describe('generated screens', () => {
  const SEEDS = [1001, 1002, 1003, 1004, 1005];
  const PART_SIZE = 200;
  const parts = SEEDS.flatMap((seed) =>
    [0, 1, 2, 3, 4].map((part) => ({
      seed,
      from: part * PART_SIZE + 1,
      to: (part + 1) * PART_SIZE,
    })),
  );
  const verdicts: Verdict[] = [];

  it.each(parts)('seed $seed, screens $from to $to: nothing hidden is left', async (part) => {
    const verdict = await judge(generateScreens(part.seed, part.from, PART_SIZE), REAL);
    verdicts.push(verdict);
    // First the screens at fault, each with its seed and number.
    expect(verdict.failures.slice(0, 10)).toEqual([]);
    expect(verdict.screens).toBe(PART_SIZE);
  });

  it('adds up, and the proof was not empty', () => {
    const total = (key: 'screens' | 'leaks' | 'differences' | 'hiddenSorts' | 'freeTexts') =>
      verdicts.reduce((sum, v) => sum + v[key], 0);
    const roles = new Set(verdicts.flatMap((v) => [...v.roles])).size;
    process.stdout.write(
      `TAS10 KPI hidden: screens=${total('screens')} roles=${roles} leaks=${total('leaks')} ` +
        `differences=${total('differences')} hidden_sorts=${total('hiddenSorts')} ` +
        `free_texts=${total('freeTexts')}\n`,
    );
    expect(verdicts).toHaveLength(25);
    expect([total('screens'), roles]).toEqual([5000, 6]);
    expect(verdicts.flatMap((v) => v.failures)).toEqual([]);

    const sum = (pick: (v: Verdict) => number) => verdicts.reduce((n, v) => n + pick(v), 0);
    const rare = (names: readonly string[], counts: (v: Verdict) => Map<string, number>) =>
      names.filter((name) => sum((v) => counts(v).get(name) ?? 0) < 20);
    expect(REFERENCE_PATHS.length).toBeGreaterThanOrEqual(26);
    expect(rare(REFERENCE_PATHS, (v) => v.paths)).toEqual([]);
    expect(rare([...MARKER_PLACES, 'variable name'], (v) => v.places)).toEqual([]);
    expect(BLOCK_VERSIONS).toEqual(
      expect.arrayContaining(
        ['list', 'board', 'chart', 'figure'].flatMap((type) => [`${type} 1`, `${type} 2`]),
      ),
    );
    expect(rare(BLOCK_VERSIONS, (v) => v.versions)).toEqual([]);
    expect(sum((v) => v.accepted)).toBeGreaterThanOrEqual(1000);
    expect(sum((v) => v.clean)).toBeGreaterThanOrEqual(1000);
  });
});

describe('the judge notices', () => {
  type Trim = typeof trimScreen;
  type Swap = (key: string, value: unknown) => unknown;
  const mixed = generateScreens(1001, 1, 200);
  /** 200 screens made for one role: one of the six takes every sixth. */
  const screensOf = (role: WorldRole) =>
    Array.from({ length: 200 }, (_, i) =>
      generateScreens(1001, i * WORLD_ROLES.length + WORLD_ROLES.indexOf(role), 1),
    ).flat();
  const judged = (trim: Trim, screens = mixed) => judge(screens, { ...REAL, trim });

  /**
   * The real cut, given a screen in which `hide` has put something harmless in the place of what
   * has to go, and what it hid put back into the result: as if the cut had overlooked it.
   */
  const overlooking =
    (make: () => { hide: Swap; putBack: Swap }): Trim =>
    async (context, screen, options) => {
      const { hide, putBack } = make();
      const harmless = JSON.parse(JSON.stringify(screen), hide) as ScreenDoc;
      const { screen: cut, removed } = await trimScreen(context, harmless, options);
      return { screen: JSON.parse(JSON.stringify(cut), putBack) as ScreenDoc | null, removed };
    };
  /** Overlooks the filters for which `wrong` is true: a time of its own stands for each. */
  const overlookingFilters = (wrong: (json: string) => boolean) =>
    overlooking(() => {
      const taken = new Map<string, unknown>();
      return {
        hide: (key, value) => {
          if (key !== 'filter' || !wrong(JSON.stringify(value))) return value;
          const time = new Date(Date.UTC(2001, 0, 1) + taken.size).toISOString();
          taken.set(time, value);
          return filterOf({ op: 'eq', left: { field: 'updatedAt' }, right: { value: time } });
        },
        putBack: (key, value) => {
          const time = /"value":"(2001-[^"]+)"/.exec(JSON.stringify(value) ?? '')?.[1];
          return key === 'filter' && time ? taken.get(time) : value;
        },
      };
    });
  const filterOf = (root: unknown) => ({ v: 1, root });
  const hiddenJobFields: string[] = [JOB.price, JOB.state, JOB.due, JOB.hours, JOB.effort];
  const names = (json: string, ids: string[]) => ids.some((id) => json.includes(id));

  it('nothing when the cut is the real one', async () => {
    expect((await judged(trimScreen)).failures).toEqual([]);
  });

  it('nothing when the helper of these tests hides nothing', async () => {
    const same: Swap = (_, value) => value;
    const trim = overlooking(() => ({ hide: same, putBack: same }));
    expect((await judged(trim)).failures).toEqual([]);
  });

  it('a list left sorted by a hidden field', async () => {
    const trim = overlooking(() => {
      let taken: unknown;
      return {
        hide: (key, value) => {
          if (key !== 'sort' || !names(JSON.stringify(value), hiddenJobFields)) return value;
          taken = value;
          return [{ field: 'version', dir: 'asc' }];
        },
        putBack: (key, value) =>
          key === 'sort' && JSON.stringify(value).includes('"version"') ? taken : value,
      };
    });
    const { screens, roles, hiddenSorts, failures } = await judged(trim, screensOf('hidden'));
    expect(screens).toBe(200);
    expect([...roles]).toEqual(['hidden']);
    expect(hiddenSorts).toBeGreaterThan(0);
    expect(failures[0]).toMatch(/^seed 1001 number \d+ \(hidden\): /);
  });

  it('a hidden field left under not in a filter', async () => {
    const trim = overlookingFilters(
      (json) => json.includes('"op":"not"') && names(json, hiddenJobFields),
    );
    const { screens, leaks } = await judged(trim);
    expect(screens).toBe(200);
    expect(leaks).toBeGreaterThan(0);
  });

  it('a type that may only be created, taken for one that is read', async () => {
    const trim: Trim = (context, screen, options) => {
      const types = structuredClone(context.policy.types);
      const part = types[TYPE.part];
      if (part) part.read = { ...part.read, allow: true };
      return trimScreen({ ...context, policy: { ...context.policy, types } }, screen, options);
    };
    const { screens, leaks, failures } = await judged(trim);
    expect(screens).toBe(200);
    expect(leaks).toBeGreaterThan(0);
    expect(failures.join()).toContain(`${TYPE.part} in trimScreen`);
  });

  it('a number the sender typed, left in a filter of a shared screen', async () => {
    const { freeTexts, leaks } = await judged(
      overlookingFilters((json) => /"value":\d/.test(json)),
    );
    expect(freeTexts).toBeGreaterThan(0);
    // Nothing else is wrong with this cut.
    expect(leaks).toBe(0);
  });

  it('a record that is not read, taken for one that is', async () => {
    const trim: Trim = (context, screen, options) => {
      const getMany = async (typeId: string, ids: string[]) =>
        ids.map((id) => ({ id, typeId })) as Awaited<ReturnType<typeof context.store.getMany>>;
      return trimScreen({ ...context, store: { ...context.store, getMany } }, screen, options);
    };
    expect((await judged(trim)).leaks).toBeGreaterThan(0);
  });

  it('a block lost without need', async () => {
    const nothing: Trim = async () => ({ screen: null, removed: 1 });
    expect((await judged(nothing)).missing).toBeGreaterThan(100);
  });

  it('a number that says nothing went', async () => {
    const silent: Trim = async (...args) => ({ ...(await trimScreen(...args)), removed: 0 });
    expect((await judged(silent)).missing).toBeGreaterThan(0);
  });

  it('an answer that differs between a hidden thing and one that never existed', async () => {
    const telling: Trim = async (context, screen, options) => {
      const { screen: cut, removed } = await trimScreen(context, screen, options);
      const known = names(JSON.stringify(screen), hiddenJobFields);
      return { screen: cut, removed: known && removed > 0 ? removed + 1 : removed };
    };
    expect((await judged(telling, screensOf('hidden'))).differences).toBeGreaterThan(0);
  });
});

/** A screen of these blocks under a text, with ids; `probeScreen` is given it unchecked. */
const screenOf = (...children: object[]): ScreenDoc =>
  ({
    format: 1,
    title: 'x',
    root: {
      ...note(),
      id: newId(),
      v: 1,
      children: children.map((node) => ({ id: newId(), v: 1, ...node })),
    },
  }) as unknown as ScreenDoc;
const block = (type: string, settings: Settings) => ({ type, settings });
const COUNT = { fn: 'count' };
const OPEN_JOBS = {
  v: 1,
  root: {
    op: 'and',
    args: [
      { op: 'eq', left: { field: JOB.mechanic }, right: { var: 'user.id' } },
      { op: 'gte', left: { field: JOB.due }, right: { var: 'today' } },
    ],
  },
};
const jobFigure = (settings: Settings = {}) =>
  block('figure', { typeId: TYPE.job, measure: COUNT, ...settings });
const jobList = (settings: Settings = {}) =>
  block('list', { typeId: TYPE.job, columns: [{ field: JOB.title }], ...settings });
const jobDetail = (id: string) =>
  block('detail', {
    typeId: TYPE.job,
    recordId: { value: id },
    sections: [{ fields: [JOB.title] }],
  });
const calendarOf = (...typeIds: string[]) =>
  block('calendar', { sources: typeIds.map((typeId) => ({ typeId, startFieldId: JOB.due })) });

/** A promise that answers when the test says so. */
function gate() {
  let open = () => {};
  let fail = (_: unknown) => {};
  const wait = new Promise<void>((resolve, reject) => {
    open = resolve;
    fail = reject;
  });
  return { wait, open, fail };
}
const never = () => new Promise<void>(() => {});
/** After everything that could go on has gone on. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('probeScreen', () => {
  afterEach(() => vi.useRealTimers());

  /** The calls a block makes, on a store that refuses nothing. */
  const callsOf = async (node: object): Promise<AskedCall[]> => {
    const ctx = probeContext();
    expect(await probeScreen(ctx, screenOf(node))).toEqual({ issues: [] });
    return ctx.store.asked;
  };

  it('a figure and a chart ask one total, with the filter as it is', async () => {
    const filter = OPEN_JOBS;
    expect(await callsOf(jobFigure({ filter, label: { en: 'Open' }, format: 'compact' }))).toEqual([
      { totals: { typeId: TYPE.job, filter, measures: [COUNT] } },
    ]);
    const measure = { fn: 'avg', field: JOB.hours };
    expect(await callsOf(jobFigure({ measure }))).toEqual([
      { totals: { typeId: TYPE.job, measures: [measure] } },
    ]);
    // As the block sends it: a count has no field.
    expect(await callsOf(jobFigure({ measure: { fn: 'count', field: JOB.hours } }))).toEqual([
      { totals: { typeId: TYPE.job, measures: [COUNT] } },
    ]);
    const groupBy = { field: JOB.due, period: 'month' };
    expect(await callsOf(block('chart', { typeId: TYPE.job, filter, groupBy, measure }))).toEqual([
      { totals: { typeId: TYPE.job, filter, groupBy, measures: [measure] } },
    ]);
  });

  it('a list asks one row, and one total for all its columns with a total', async () => {
    const sort = [{ field: JOB.due, dir: 'desc' }];
    const list = { typeId: TYPE.job, filter: OPEN_JOBS, sort, limit: 1 };
    const columns = [
      { field: JOB.title, total: 'count' },
      { field: JOB.note },
      { field: JOB.hours, total: 'sum' },
      { field: JOB.price, total: 'avg' },
    ];
    const settings = { filter: OPEN_JOBS, sort, pageSize: 200 };
    expect(await callsOf(jobList(settings))).toEqual([{ list }]);
    const measures = [COUNT, { fn: 'sum', field: JOB.hours }, { fn: 'avg', field: JOB.price }];
    expect(await callsOf(jobList({ ...settings, columns }))).toEqual([
      { list },
      { totals: { typeId: TYPE.job, filter: OPEN_JOBS, measures } },
    ]);
    expect(await callsOf(jobList())).toEqual([{ list: { typeId: TYPE.job, limit: 1 } }]);
  });

  it('a board asks one row, and the sum of each column when it shows one', async () => {
    const board = { typeId: TYPE.job, columnFieldId: JOB.state, titleFieldId: JOB.title };
    const list = { typeId: TYPE.job, limit: 1 };
    expect(await callsOf(block('board', board))).toEqual([{ list }]);
    expect(await callsOf(block('board', { ...board, sumFieldId: JOB.price }))).toEqual([
      { list },
      {
        totals: {
          typeId: TYPE.job,
          groupBy: { field: JOB.state },
          measures: [{ fn: 'sum', field: JOB.price }],
        },
      },
    ]);
  });

  it('a calendar asks one row a source, a detail its record, a text and tabs nothing', async () => {
    const sources = [
      { typeId: TYPE.job, startFieldId: JOB.due, filter: OPEN_JOBS },
      { typeId: TYPE.job, startFieldId: JOB.startsAt, endFieldId: JOB.endsAt },
    ];
    const by = (field: string) => ({ sort: [{ field, dir: 'asc' }], limit: 1 });
    expect(await callsOf(block('calendar', { sources }))).toEqual([
      { list: { typeId: TYPE.job, filter: OPEN_JOBS, ...by(JOB.due) } },
      { list: { typeId: TYPE.job, ...by(JOB.startsAt) } },
    ]);
    expect(await callsOf(jobDetail(RECORD.jobOwn))).toEqual([
      { getMany: { typeId: TYPE.job, ids: [RECORD.jobOwn] } },
    ]);
    const tabs = [{ id: 'tab1', label: { en: 'One' } }];
    expect(await callsOf(note())).toEqual([]);
    expect(await callsOf(block('tabs', { tabs, variable: 't' }))).toEqual([]);
  });

  it('knows every block a screen may hold: the checked example of each makes its calls', async () => {
    const ctx = probeContext();
    const screen = accepted(checkScreen(ctx, whole()));
    expect(await probeScreen(ctx, screen)).toEqual({ issues: [] });
    const kinds = new Set(ctx.store.asked.map((call) => Object.keys(call)[0]));
    expect(kinds).toEqual(new Set(['list', 'totals', 'getMany']));
  });

  it('12 blocks with calendars make 12 calls, the first of every block first', async () => {
    const calendars = Array.from({ length: 10 }, () => calendarOf(TYPE.job, TYPE.bike, TYPE.part));
    const ctx = probeContext();
    const screen = screenOf(...calendars, jobDetail(RECORD.jobOwn));
    // The text at the top becomes a block with a call of its own: 12 blocks that all ask.
    Object.assign(screen.root, jobFigure());
    expect(await probeScreen(ctx, screen)).toEqual({ issues: [] });
    const asked = ctx.store.asked.map((call) => {
      if ('list' in call) return call.list.typeId;
      return 'totals' in call ? 'figure' : 'detail';
    });
    expect(asked).toEqual(['figure', ...Array(10).fill(TYPE.job), 'detail']);

    // With room left the others follow, in document order.
    const fewer = probeContext();
    await probeScreen(fewer, screenOf(...calendars.slice(0, 5)));
    const types = fewer.store.asked.map((call) => 'list' in call && call.list.typeId);
    const rest = [TYPE.bike, TYPE.part, TYPE.bike, TYPE.part, TYPE.bike, TYPE.part, TYPE.bike];
    expect(types).toEqual([...Array(5).fill(TYPE.job), ...rest]);
  });

  it('has never more than 4 calls open, and starts the next when one is done', async () => {
    const gates = Array.from({ length: 9 }, gate);
    const ctx = probeContext((_, i) => gates[i]?.wait);
    const probe = probeScreen(ctx, screenOf(...gates.map(() => jobFigure())));
    await settled();
    expect(ctx.store.open).toBe(4);
    gates[2]?.open();
    await settled();
    expect(ctx.store.asked).toHaveLength(5);
    expect(ctx.store.open).toBe(4);
    for (const { open } of gates) open();
    expect(await probe).toEqual({ issues: [] });
    expect(ctx.store.asked).toHaveLength(9);
    expect(ctx.store.mostOpen).toBe(4);
  });

  it('at the deadline what is open is too slow, what was not tried is no issue', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const end = gate();
      const gates = Array.from({ length: 8 }, gate);
      const ctx = probeContext((_, i) => gates[i]?.wait);
      const probe = probeScreen(ctx, screenOf(...gates.map(() => jobFigure())), {
        deadline: () => end.wait,
      });
      gates[1]?.open();
      gates[3]?.fail(new ValidationError([{ path: 'filter', code: 'x' }]));
      await settled();
      end.open();
      const answer = await probe;
      const expected = [
        { path: 'root.children.0', code: 'too_slow' },
        { path: 'root.children.2', code: 'too_slow' },
        { path: 'root.children.3', code: 'query_refused' },
        { path: 'root.children.4', code: 'too_slow' },
        { path: 'root.children.5', code: 'too_slow' },
      ];
      expect(answer).toEqual({ issues: expected });

      // What comes later changes nothing, is quiet and starts no other call.
      gates[0]?.fail(new Error('the database is gone'));
      gates[2]?.fail(new TenantBusyError());
      gates[4]?.fail(new ValidationError());
      gates[5]?.open();
      await settled();
      await settled();
      expect(ctx.store.open).toBe(0);
      expect(ctx.store.asked).toHaveLength(6);
      expect(answer).toEqual({ issues: expected });
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('gives all calls 3 seconds together and leaves no timer behind', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    expect(await probeScreen(probeContext(), screenOf(jobFigure()))).toEqual({ issues: [] });
    expect(vi.getTimerCount()).toBe(0);

    const answered = vi.fn();
    const probe = probeScreen(probeContext(never), screenOf(jobFigure())).then(answered);
    await vi.advanceTimersByTimeAsync(2999);
    expect(answered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await probe;
    expect(answered).toHaveBeenCalledWith({
      issues: [{ path: 'root.children.0', code: 'too_slow' }],
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['ValidationError', new ValidationError([{ path: 'secret', code: 'secret' }]), 'query_refused'],
    ['ExprError', new ExprError('unknown_field', 'secret'), 'query_refused'],
    ['ForbiddenError', new ForbiddenError('secret'), 'query_refused'],
    [
      'a missing index',
      new QueryLimitError('FILTER_NOT_INDEXED', TYPE.job, 'secret'),
      'query_refused',
    ],
    [
      'an index that fills',
      new QueryLimitError('FILTER_INDEX_FILLING', TYPE.job, 'secret'),
      'query_refused',
    ],
    ['the time limit', new QueryLimitError('QUERY_TOO_SLOW', TYPE.job, 'secret'), 'too_slow'],
  ])('%s is the fault of the block, and nothing of it is told', async (_, error, code) => {
    const ctx = probeContext((__, i) => {
      if (i > 0) throw error;
    });
    const answer = await probeScreen(
      ctx,
      screenOf(jobFigure(), jobList(), jobDetail(RECORD.jobOwn)),
    );
    expect(answer).toEqual({
      issues: [
        { path: 'root.children.1', code },
        { path: 'root.children.2', code },
      ],
    });
  });

  it('NotFoundError is the fault of the block, and of a detail its record is not available', async () => {
    // The store refuses a type that does not exist and gives no record of a type the person may
    // not read: a detail answers the same for both.
    const ctx = probeContext((_, i) => {
      if (i > 0) throw new NotFoundError('secret');
    });
    const screen = screenOf(jobFigure(), jobList(), jobDetail(RECORD.jobOwn));
    expect(await probeScreen(ctx, screen)).toEqual({
      issues: [
        { path: 'root.children.1', code: 'query_refused' },
        { path: 'root.children.2.settings.recordId', code: 'not_available' },
      ],
    });
  });

  it('the total of a list that takes too long is too slow, and a block has one issue', async () => {
    const columns = [{ field: JOB.hours, total: 'sum' }];
    const slow = new QueryLimitError('QUERY_TOO_SLOW', TYPE.job);
    const ctx = probeContext((call) => {
      if ('totals' in call) throw slow;
    });
    const screen = screenOf(jobList({ columns }));
    expect(await probeScreen(ctx, screen)).toEqual({
      issues: [{ path: 'root.children.0', code: 'too_slow' }],
    });
    expect(ctx.store.asked).toHaveLength(2);

    // Both calls fail, the second one first: the first call of the block decides.
    const first = gate();
    const both = probeContext((call) => {
      if ('totals' in call) throw slow;
      return first.wait;
    });
    const probe = probeScreen(both, screen);
    await settled();
    first.fail(new ValidationError());
    expect(await probe).toEqual({ issues: [{ path: 'root.children.0', code: 'query_refused' }] });
  });

  it('names a block in a tab by the place of its tab', async () => {
    const tabs = [
      { id: 'first', label: { en: 'One' } },
      { id: 'secret', label: { en: 'Two' } },
    ];
    const slots = { first: [note()], secret: [note(), jobFigure()] };
    const ctx = probeContext(() => {
      throw new ValidationError();
    });
    const screen = accepted(checkScreen(ctx, draft('tabs', { tabs }, { slots })));
    expect(await probeScreen(ctx, screen)).toEqual({
      issues: [{ path: 'root.slots.tab2.1', code: 'query_refused' }],
    });
  });

  it.each([
    ['TenantBusyError', new TenantBusyError()],
    ['a lost database', new Error('connection terminated')],
    ['a stopped database', Object.assign(new Error('terminating connection'), { code: '57P01' })],
  ])('%s is thrown on, and no further call is made', async (_, error) => {
    const others = gate();
    const ctx = probeContext((__, i) => (i === 1 ? Promise.reject(error) : others.wait));
    const probe = probeScreen(ctx, screenOf(...Array.from({ length: 8 }, () => jobFigure())));
    await expect(probe).rejects.toBe(error);
    others.open();
    await settled();
    expect(ctx.store.asked).toHaveLength(4);
  });

  describe('on the real record store', () => {
    const OWN_ROLE = newId();
    /** Reads only the deals the member owns, which are those the member made. */
    const ownRole = {
      id: OWN_ROLE,
      kind: 'role',
      key: 'x_own_deals',
      rev: 1,
      body: {
        name: { en: 'Own deals' },
        grants: {},
        rules: { [DEAL]: { read: { allow: true, when: OWN_JOBS }, create: { allow: true } } },
      },
    } as unknown as ConfigObject;
    let ws: Workspace;
    let admin: ScreenContext;
    let mover: ScreenContext;

    beforeAll(async () => {
      ws = await crmWorkspace('standard', [ownRole]);
      const actor = { userId: null, staffId: null, requestId: 'screens-test-seed' };
      await setUserRoles(ws.db, actor, ws.mover.userId, [OWN_ROLE]);
      resetLoaderCaches();
      admin = await memberContext(ws, ws.members.admin.userId);
      mover = await memberContext(ws, ws.mover.userId);
    }, 60_000);

    const deal = (by: ScreenContext) =>
      by.store.create(DEAL, { values: { [NAME]: 'Probe deal', [STAGE]: 'lead' } });
    const detail = (typeId: string, id: string, field: string) =>
      block('detail', { typeId, recordId: { value: id }, sections: [{ fields: [field] }] });

    it('a detail answers alike for an unreadable, a deleted and an invented record', async () => {
      const own = await deal(mover);
      const other = await deal(admin);
      const deleted = await deal(mover);
      await admin.store.remove(DEAL, deleted.id, { expectedVersion: deleted.version });
      const probe = (ctx: ScreenContext, typeId: string, id: string) =>
        probeScreen(ctx, screenOf(detail(typeId, id, NAME)));
      expect(await probe(mover, DEAL, own.id)).toEqual({ issues: [] });
      const gone = {
        issues: [{ path: 'root.children.0.settings.recordId', code: 'not_available' }],
      };
      for (const id of [other.id, deleted.id, newId()]) {
        expect(await probe(mover, DEAL, id)).toEqual(gone);
      }

      // The same as `limited`, who reads no company at all but every deal that is not deleted.
      const limited = await memberContext(ws, ws.members.limited.userId);
      const company = await admin.store.create(COMPANY, {
        values: { [objectOf('field', 'name', COMPANY).id]: 'Probe company' },
      });
      expect(await probe(limited, DEAL, other.id)).toEqual({ issues: [] });
      expect(await probe(limited, DEAL, deleted.id)).toEqual(gone);
      expect(await probe(limited, DEAL, newId())).toEqual(gone);
      expect(await probe(limited, COMPANY, company.id)).toEqual(gone);
      expect(await probe(limited, COMPANY, newId())).toEqual(gone);
    });

    it('refuses what the store refuses, and lets what it can run pass', async () => {
      const viewer = await memberContext(ws, ws.members.viewer.userId);
      const figure = (settings: Settings) =>
        block('figure', { typeId: DEAL, measure: COUNT, ...settings });
      const filter = (field: string, right: Settings) => ({
        v: 1,
        root: { op: 'lte', left: { field }, right },
      });
      const answer = await probeScreen(
        viewer,
        screenOf(
          figure({ measure: { fn: 'sum', field: NAME } }),
          figure({ measure: { fn: 'sum', field: PROBABILITY } }),
          // The viewer does not see the amount.
          figure({ measure: { fn: 'sum', field: AMOUNT } }),
          figure({ filter: filter(newId(), { value: 1 }) }),
          figure({ filter: filter('createdAt', { var: 'now' }) }),
          figure({ filter: OWN_JOBS }),
          figure({
            filter: filter(objectOf('field', 'expected_close', DEAL).id, { var: 'today' }),
          }),
          figure({ typeId: newId() }),
        ),
      );
      expect(answer).toEqual({
        issues: [0, 2, 3, 7].map((i) => ({ path: `root.children.${i}`, code: 'query_refused' })),
      });
    });

    it('refuses a value the check lets pass and the database cannot take', async () => {
      const close = objectOf('field', 'expected_close', DEAL).id;
      const figure = (op: string, field: string, value: string) =>
        block('figure', {
          typeId: DEAL,
          measure: COUNT,
          filter: { v: 1, root: { op, left: { field }, right: { value } } },
        });
      const check = (...children: unknown[]) =>
        checkScreen(admin, { title: 'x', root: { ...note(), children } });
      const screen = accepted(
        check(figure('contains', NAME, 'a\u0000b'), figure('gte', close, '2026-01-01')),
      );
      expect(await probeScreen(admin, screen)).toEqual({
        issues: [{ path: 'root.children.0', code: 'query_refused' }],
      });
      // The year 0000, which the database does not have either, is refused by the check itself.
      expect(said(check(figure('gte', close, '0000-01-01')))).toEqual([
        ['root.children.0.settings.filter', 'filter'],
      ]);
    });
  });
});

describe('screen tools', () => {
  const { get_blocks, show_screen } = screenTools;
  type Told = ReturnType<typeof blocksAnswer>;
  const at = (ctx: ScreenContext = probeContext()) => ({ ctx, run: newScreenRun() });
  const told = async (types?: string[], ctx?: ScreenContext) =>
    (await get_blocks.execute({ types }, at(ctx))) as Told;
  const typesOf = ({ blocks }: Told) => blocks.map((b) => b.type);
  const size = (answer: unknown) => JSON.stringify(answer).length;

  it('tells every block whole in at most 12,000 characters', async () => {
    const answer = await told();
    expect(typesOf(answer)).toEqual(SCREEN_BLOCKS);
    expect(answer).not.toHaveProperty('more');
    expect(size(answer)).toBeLessThanOrEqual(12_000);
    expect(await told([])).toEqual(answer);
    expect(answer.limits).toEqual({ blocks: 12, depth: 4, bytes: 32_768, titleCharacters: 120 });
    expect(answer.filter).toHaveLength(3);
    const holding = answer.blocks.filter((b) => b.holds !== undefined);
    expect(holding.map((b) => [b.type, b.holds?.split(':')[0]])).toEqual([
      ['figure', 'children'],
      ['text', 'children'],
      ['tabs', 'slots'],
    ]);
  });

  it('tells the settings without what the model does not need, and all the others', async () => {
    const { blocks } = await told();
    for (const { type, settings } of blocks) {
      const names = new Set<string>();
      JSON.stringify(settings, (key, value) => {
        names.add(key);
        return value;
      });
      const noise = [...names].filter((n) => n.startsWith('x-') || n === '$schema');
      expect(noise, type).toEqual([]);
      const left = leavesOf(settings as Schema).map((l) => l.path);
      const untold = ['variable', 'recordId.var', 'viewId', 'showDelete', 'tabs[].feature'];
      const wanted = Object.keys(SCREEN_REFS[type]).filter((path) => !untold.includes(path));
      expect(new Set(left), type).toEqual(new Set(wanted));
    }
    const of = (type: string) => blocks.find((b) => b.type === type)?.settings as Schema;
    expect(of('tabs')).toMatchObject({ required: ['tabs'] });
    expect(of('list')).toMatchObject({ required: ['typeId', 'columns'] });
    expect(of('list').properties?.columns).toMatchObject({ minItems: 1 });
    expect(of('list').properties?.columns).not.toHaveProperty('default');
    expect(of('detail').properties?.recordId?.anyOf).toHaveLength(1);
    // A title that only repeats the name goes; the setting named `title` and a telling one stay.
    expect(of('list').properties?.columns).not.toHaveProperty('title');
    expect(of('board').properties?.columnFieldId).toMatchObject({
      title: 'Column field (single choice)',
    });
    expect(of('detail').properties?.sections?.items?.properties).toHaveProperty('title');
  });

  it('names the last blocks only when the catalogue grows', () => {
    const grown = (type: string, by: number): ScreenBlocks =>
      new Map(
        [...screenBlocks(WORLD.features)].map(([key, { entry, refs }]) => {
          const settings = key === type ? { ...entry.settings, note: 'a'.repeat(by) } : null;
          return [key, { entry: settings ? { ...entry, settings } : entry, refs }];
        }),
      );
    const answer = blocksAnswer(grown('calendar', 9000));
    expect(size(answer)).toBeLessThanOrEqual(12_000);
    expect(typesOf(answer)).toEqual(['figure', 'chart', 'list', 'board']);
    expect(answer.more?.types).toEqual(['calendar', 'detail', 'text', 'tabs']);
    expect(answer.more?.note).toContain('types');
    // Asked for alone each of them is told whole.
    expect(typesOf(blocksAnswer(grown('calendar', 9000), ['tabs']))).toEqual(['tabs']);
    expect(typesOf(blocksAnswer(grown('calendar', 9000), ['calendar']))).toEqual(['calendar']);
    // The limit holds for a block that alone is too long, and at every size around it.
    for (let by = 0; by < 14_000; by += 97) {
      for (const types of [[], ['figure'], ['figure', 'text']]) {
        expect(size(blocksAnswer(grown('figure', by), types))).toBeLessThanOrEqual(12_000);
      }
    }
    expect(blocksAnswer(grown('figure', 13_000), ['figure'])).toMatchObject({
      blocks: [],
      more: { types: ['figure'] },
    });
  });

  it('leaves out a block whose feature is off, one not offered and an invented one', async () => {
    const ctx = probeContext();
    const without = { ...ctx, features: ctx.features.filter((f) => f !== 'calendar.view') };
    const others = SCREEN_BLOCKS.filter((type) => type !== 'calendar');
    expect(typesOf(await told(undefined, without))).toEqual(others);
    const asked = ['form', 'calendar', 'invented', 'chat', '__proto__', 'chart'];
    const answer = await told(asked, without);
    expect(typesOf(answer)).toEqual(['chart']);
    expect(answer).not.toHaveProperty('more');
    expect(JSON.stringify(answer)).not.toMatch(/form"|calendar|invented|chat"/);
    // Nothing tells one that is switched off from one that never was.
    expect(await told(['calendar'], without)).toEqual(await told(['invented'], without));
    expect(typesOf(await told(['calendar']))).toEqual(['calendar']);
  });

  it('explains a filter with the ops and variables the store knows', async () => {
    const [form = '', ops = '', operands = ''] = (await told()).filter;
    const named = ops.match(/\b(eq|ne|lte?|gte?|contains|startsWith|in|hasAny|hasAll)\b/g) ?? [];
    expect(new Set(named).size).toBe(11);
    for (const op of new Set(named)) {
      const value = { value: 'a' };
      const right = ['in', 'hasAny', 'hasAll'].includes(op) ? [value] : value;
      expect(() => parseExpr({ v: 1, root: { op, left: { field: 'a' }, right } })).not.toThrow();
    }
    for (const op of ['and', 'or', 'not', 'empty']) expect(form).toContain(`"${op}"`);
    for (const name of ['user.id', 'now', 'today']) expect(operands).toContain(`"${name}"`);
  });

  it('are taken by the AI SDK as they are, and refuse no screen before the check', async () => {
    const execute = async () => null;
    const input = (t: typeof get_blocks | typeof show_screen) =>
      asSchema(
        tool({ description: t.description, inputSchema: t.inputSchema as never, execute })
          .inputSchema,
      );
    expect(await input(get_blocks).jsonSchema).toMatchObject({
      type: 'object',
      properties: { types: { type: 'array', maxItems: 8 } },
    });
    const shown = (await input(show_screen).jsonSchema) as Schema;
    expect(shown).toMatchObject({
      type: 'object',
      required: ['title', 'root'],
      properties: {
        title: { minLength: 1, maxLength: 120 },
        root: { type: 'object', required: ['type', 'settings'] },
      },
    });
    for (const wrong of [{}, { title: 1 }, { root: [] }, null, 'text', { title: 'x', extra: 1 }]) {
      expect(show_screen.inputSchema.safeParse(wrong)).toMatchObject({ success: true });
      const answer = await show_screen.execute(wrong, at());
      expect(answer).toMatchObject({ shown: false, triesLeft: 1 });
      expect((answer as { issues: unknown[] }).issues.length).toBeGreaterThan(0);
    }
  });

  /** A screen as a model writes it: no ids of blocks, no `v`, no `variable`. */
  const written = () => ({
    title: 'My week',
    root: {
      type: 'text',
      settings: { text: { en: 'Your open jobs' } },
      children: [
        jobFigure({ filter: OPEN_JOBS, label: { en: 'Open' } }),
        {
          type: 'tabs',
          settings: {
            tabs: [
              { id: 'jobs', label: { en: 'Jobs' } },
              { id: 'days', label: { en: 'Days' } },
            ],
          },
          slots: { jobs: [jobList({ filter: OPEN_JOBS })], days: [calendarOf(TYPE.job)] },
        },
      ],
    },
  });

  it('accept the screen a model would write, tried once', async () => {
    const ctx = probeContext();
    const run = newScreenRun();
    expect(await show_screen.execute(written(), { ctx, run })).toEqual({ shown: true });
    expect(run.tries).toBe(1);
    expect(screenSchema.safeParse(run.screen).success).toBe(true);
    expect(run.screen?.title).toBe('My week');
    expect(ctx.store.asked).toHaveLength(3);
  });

  it('give a failed screen back once: a repaired second try is shown', async () => {
    const ctx = probeContext();
    const run = newScreenRun();
    const wrong = { ...written(), root: jobFigure({ measure: { fn: 'sum', field: JOB.title } }) };
    expect(await show_screen.execute(wrong, { ctx, run })).toEqual({
      shown: false,
      issues: [{ path: 'root.settings.measure.field', code: 'field_type' }],
      triesLeft: 1,
    });
    expect(run.screen).toBeNull();
    // Nothing is tried of a screen the check refuses.
    expect(ctx.store.asked).toHaveLength(0);
    expect(await show_screen.execute(written(), { ctx, run })).toEqual({ shown: true });
    expect(run.screen?.title).toBe('My week');
  });

  it('say to answer in text after a second failure, and check nothing after it', async () => {
    const ctx = probeContext(() => {
      throw new QueryLimitError('QUERY_TOO_SLOW', TYPE.job, JOB.due);
    });
    const run = newScreenRun();
    const slow = { title: 'x', root: jobFigure() };
    const issues = [{ path: 'root', code: 'too_slow' }];
    expect(await show_screen.execute(slow, { ctx, run })).toEqual({
      shown: false,
      issues,
      triesLeft: 1,
    });
    const second = await show_screen.execute(slow, { ctx, run });
    const note = expect.stringContaining('Answer in text');
    expect(second).toEqual({ shown: false, issues, triesLeft: 0, note });
    expect(ctx.store.asked).toHaveLength(2);
    const third = await show_screen.execute(written(), { ctx, run });
    expect(third).toEqual({ ...(second as object), issues: [] });
    expect(ctx.store.asked).toHaveLength(2);
    expect(run).toEqual({ tries: 2, screen: null });
  });

  it('replace a screen by a later clean one, and keep it when a later one fails', async () => {
    const replaced = at();
    await show_screen.execute(written(), replaced);
    const other = { ...written(), title: 'Another' };
    expect(await show_screen.execute(other, replaced)).toEqual({ shown: true });
    expect(replaced.run.screen?.title).toBe('Another');

    const kept = at();
    await show_screen.execute(written(), kept);
    const answer = await show_screen.execute({ title: 'x', root: {} }, kept);
    expect(answer).toMatchObject({ shown: false, triesLeft: 0 });
    expect((answer as { note: string }).note).toContain('shown before');
    expect(kept.run.screen?.title).toBe('My week');
  });

  it('count the calls of one model step that run at the same time', async () => {
    const both = at();
    const answers = await Promise.all([1, 2, 3].map(() => show_screen.execute(written(), both)));
    expect(answers).toEqual([
      { shown: true },
      { shown: true },
      expect.objectContaining({ shown: false, triesLeft: 0 }),
    ]);
    expect(both.run.tries).toBe(2);
  });

  it('keep the later of two screens of one model step, whichever is tried faster', async () => {
    const first = gate();
    const ctx = probeContext((_, position) => (position === 0 ? first.wait : undefined));
    const run = newScreenRun();
    const slow = show_screen.execute({ title: 'First', root: jobFigure() }, { ctx, run });
    const fast = show_screen.execute({ title: 'Second', root: jobFigure() }, { ctx, run });
    expect(await fast).toEqual({ shown: true });
    first.open();
    expect(await slow).toEqual({ shown: true });
    expect(run.screen?.title).toBe('Second');
  });

  it('refuse a screen without a title or with too long a one', async () => {
    const titled = async (title: string, root: object = jobFigure()) => {
      const ctx = probeContext();
      const answer = await show_screen.execute({ title, root }, at(ctx));
      return { answer, asked: ctx.store.asked.length };
    };
    const refused = (...issues: object[]) => ({
      answer: { shown: false, issues, triesLeft: 1 },
      asked: 0,
    });
    const title = { path: 'title', code: 'shape' };
    expect(await titled('')).toEqual(refused(title));
    expect(await titled('a'.repeat(121))).toEqual(refused(title));
    expect(await titled('', { type: 'form', settings: {} })).toEqual(
      refused(title, { path: 'root', code: 'block' }),
    );
    expect(await titled('a'.repeat(120))).toEqual({ answer: { shown: true }, asked: 1 });
  });

  it('answer with a path and a code only: no id, name or value of the screen', async () => {
    const ctx = probeContext(undefined, 'hidden');
    const secret = 'Zebra';
    const screen = {
      title: secret,
      root: {
        type: 'text',
        settings: { text: { en: secret } },
        children: [
          jobFigure({ measure: { fn: 'sum', field: JOB.price }, label: { [secret]: secret } }),
          jobList({ filter: { v: 1, root: is(JOB.state, secret) }, [secret]: secret }),
          { type: secret.toLowerCase(), settings: {} },
        ],
      },
    };
    const hidden = await show_screen.execute(screen, at(ctx));
    const { issues } = hidden as { issues: object[] };
    expect(issues.length).toBeGreaterThanOrEqual(4);
    for (const issue of issues) expect(Object.keys(issue)).toEqual(['path', 'code']);
    expect(JSON.stringify(hidden)).not.toMatch(/zebra|[0-9a-f]{8}-[0-9a-f]{4}/i);
    // The same screen over things that never existed.
    const invented = JSON.parse(
      JSON.stringify(screen).replaceAll(JOB.price, newId()).replaceAll(JOB.state, newId()),
    );
    expect(await show_screen.execute(invented, at(ctx))).toEqual(hidden);
  });

  it('throw on what is no fault of the screen', async () => {
    const busy = new TenantBusyError();
    const ctx = probeContext(() => Promise.reject(busy));
    const run = newScreenRun();
    await expect(show_screen.execute(written(), { ctx, run })).rejects.toBe(busy);
    expect(run).toEqual({ tries: 1, screen: null });
  });
});

describe('time of check and probe', () => {
  const JUDGED = process.env.SCREENS_KPI === '1';
  const DEALS = 200;
  const WARMUP = 5;
  let viewer: ScreenContext;
  let input: object;

  beforeAll(async () => {
    const ws = await crmWorkspace();
    const admin = await memberContext(ws, ws.members.admin.userId);
    const stages = (objectOf('field', 'stage', DEAL).body as { options: { id: string }[] }).options;
    const close = objectOf('field', 'expected_close', DEAL).id;
    let last = '';
    for (let i = 0; i < DEALS; i++) {
      const row = await admin.store.create(DEAL, {
        values: {
          [NAME]: `Deal ${i}`,
          [STAGE]: stages[i % stages.length]?.id as string,
          [PROBABILITY]: i % 100,
          [close]: `2026-${String((i % 12) + 1).padStart(2, '0')}-15`,
        },
      });
      last = row.id;
    }
    viewer = await memberContext(ws, ws.members.viewer.userId);

    // Not the amount, which the viewer does not see.
    const sum = { fn: 'sum', field: PROBABILITY };
    const filter = {
      v: 1,
      root: {
        op: 'and',
        args: [
          { op: 'gte', left: { field: close }, right: { value: '2026-03-01' } },
          { op: 'lte', left: { field: 'createdAt' }, right: { var: 'now' } },
        ],
      },
    };
    const figureOf = (more: Settings) => block('figure', { typeId: DEAL, measure: COUNT, ...more });
    const chartOf = (groupBy: Settings, measure: Settings) =>
      block('chart', { typeId: DEAL, groupBy, measure });
    const columns = [
      { field: NAME, total: 'count' },
      { field: PROBABILITY, total: 'sum' },
    ];
    input = {
      title: 'Deals',
      root: {
        ...figureOf({}),
        children: [
          figureOf({ measure: sum }),
          figureOf({ filter }),
          figureOf({ filter, measure: { fn: 'avg', field: PROBABILITY } }),
          chartOf({ field: STAGE }, COUNT),
          chartOf({ field: STAGE }, sum),
          chartOf({ field: close, period: 'month' }, COUNT),
          chartOf({ field: close, period: 'quarter' }, sum),
          block('list', { typeId: DEAL, columns, filter, sort: [{ field: close, dir: 'desc' }] }),
          block('list', { typeId: DEAL, columns, sort: [{ field: NAME, dir: 'asc' }] }),
          block('board', {
            typeId: DEAL,
            columnFieldId: STAGE,
            titleFieldId: NAME,
          }),
          block('detail', {
            typeId: DEAL,
            recordId: { value: last },
            sections: [{ fields: [NAME, PROBABILITY, STAGE] }],
          }),
        ],
      },
    };
  }, 120_000);

  it('the measured screen has 12 blocks and is clean for the viewer, who may read it', async () => {
    const screen = accepted(checkScreen(viewer, input));
    expect(screen.root.children).toHaveLength(11);
    expect(await probeScreen(viewer, screen)).toEqual({ issues: [] });
    const { groups } = await viewer.store.totals({ typeId: DEAL, measures: [{ fn: 'count' }] });
    expect(groups[0]?.values).toEqual([DEALS]);
  });

  it('prints its reading, judged only when it runs alone', async () => {
    const readings = async (calls: number, run: () => unknown): Promise<number> => {
      const samples: number[] = [];
      for (let i = 0; i < WARMUP + calls; i++) {
        const start = performance.now();
        await run();
        if (i >= WARMUP) samples.push(performance.now() - start);
      }
      expect(samples).toHaveLength(calls);
      return p95(samples);
    };
    const screen = accepted(checkScreen(viewer, input));
    const check = await readings(200, () => checkScreen(viewer, input));
    const probe = await readings(40, () => probeScreen(viewer, screen));
    process.stdout.write(
      `TAS10 KPI time: check_p95=${check.toFixed(1)}ms probe_p95=${probe.toFixed(1)}ms blocks=12\n`,
    );
    if (JUDGED) {
      expect(check, 'checkScreen over its target').toBeLessThanOrEqual(20);
      expect(probe, 'probeScreen over its target').toBeLessThanOrEqual(300);
    }
  }, 120_000);
});
