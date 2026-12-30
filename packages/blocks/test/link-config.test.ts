// What a public link is told of the blocks of its page (`packages/config/src/link-config.ts`;
// permissions.md §5.9) is a list in `@erp/config`, which cannot import the blocks. This keeps the two
// in step: a setting, a list a block needs or a portal block that the list does not know fails here by
// its name, until somebody decides whether a link may be told of it.
import type { BlockNode, ResolvedConfig, ResolvedView } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { LINK_BLOCKS, linkConfig } from '../../config/src/link-config.ts';
import {
  type AnyBlockDefinition,
  blockAudiences,
  createRegistry,
  registerStandardBlocks,
  settingsJsonSchema,
} from '../src';

const registry = createRegistry();
registerStandardBlocks(registry);
const blocks = registry.list().filter((b) => blockAudiences(b).includes('portal'));
const typesOf = (list: readonly { type: string }[]) => list.map((b) => b.type).sort();

// ---------- the paths of settings ----------

interface Schema {
  type?: string | string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  items?: Schema;
  minItems?: number;
  anyOf?: Schema[];
  'x-from-view'?: unknown;
  'x-widget'?: unknown;
}
/**
 * Whether one path holds it all (a language map, an expression), whether it may not be empty, the
 * member of a view that takes its place, and whether it names a view.
 */
interface Path {
  whole: boolean;
  needed: boolean;
  fromView: string | undefined;
  isView: boolean;
}
/** The keywords the walk below follows, and those that hold no setting. */
const FOLLOWED = [
  ...['properties', 'additionalProperties', 'items', 'minItems', 'anyOf', 'x-from-view'],
];
const HOLDS_NONE = [
  ...['$schema', 'type', 'title', 'default', 'required', 'enum', 'pattern', 'propertyNames'],
  ...['minimum', 'maximum', 'minLength', 'maxLength', 'maxItems', 'x-label', 'x-widget'],
];

/** The members of a view that may take the place of a setting. */
const FROM_VIEW = ['columns', 'sort', 'groupBy', 'measures'] satisfies (keyof ResolvedView)[];
function fromViewOf(schema: Schema, path: string): string | undefined {
  const { 'x-from-view': member } = schema;
  if (member === undefined) return undefined;
  if (typeof member !== 'string' || !(FROM_VIEW as string[]).includes(member)) {
    throw new Error(`${path}: "x-from-view" names no member of a view: ${JSON.stringify(member)}`);
  }
  return member;
}

/** The paths of a schema into `out`; throws for a form of schema it cannot follow. */
function walk(schema: Schema, path: string, out: Map<string, Path>): void {
  for (const keyword of Object.keys(schema)) {
    if (![...FOLLOWED, ...HOLDS_NONE].includes(keyword)) {
      throw new Error(`${path}: the paths under "${keyword}" are not followed`);
    }
  }
  for (const [name, member] of Object.entries(schema.properties ?? {})) {
    const at = path === '' ? name : `${path}.${name}`;
    const map = typeof member.additionalProperties === 'object';
    const untyped = member.type === undefined && member.anyOf === undefined;
    const whole = map || untyped;
    out.set(at, {
      whole,
      needed: (member.minItems ?? 0) > 0,
      fromView: fromViewOf(member, at),
      isView: member['x-widget'] === 'view',
    });
    if (!whole) walk(member, at, out);
  }
  for (const form of schema.anyOf ?? []) walk(form, path, out);
  if (schema.items !== undefined) {
    if (schema.items.items !== undefined) throw new Error(`${path}: a list of lists`);
    walk(schema.items, `${path}[]`, out);
  }
}
const pathsOf = (def: AnyBlockDefinition): Map<string, Path> => {
  const out = new Map<string, Path>();
  walk(settingsJsonSchema(def) as Schema, '', out);
  return out;
};
const listOf = (type: string) => {
  const list = LINK_BLOCKS[type];
  if (!list) throw new Error(`the list of a link has no block "${type}"`);
  return list;
};
/** The paths of the list that the block's version of today has. */
const listedOf = (type: string) => {
  const { settings, older = [] } = listOf(type);
  return Object.entries(settings).filter(([path]) => !older.includes(path));
};

// ---------- full settings ----------

/** The settings of a node that are lists of objects, or lists, at `path`, each with none in it. */
function emptiedAt(settings: unknown, path: string): unknown {
  const [step = '', ...rest] = path.split('.');
  const name = step.replace('[]', '');
  const holder = settings as Record<string, unknown>;
  const under = rest.join('.');
  const value = holder[name];
  const list = Array.isArray(value) ? value : [];
  if (rest.length === 0) return { ...holder, [name]: [] };
  const inner = step === name ? emptiedAt(value, under) : list.map((x) => emptiedAt(x, under));
  return { ...holder, [name]: inner };
}

/** The value at `path`, of the first element of each list on the way. */
const valueAt = (settings: unknown, path: string): unknown =>
  path.split('.').reduce((at: unknown, step) => {
    const name = step.replace('[]', '');
    const value = (at as Record<string, unknown> | undefined)?.[name];
    return step === name ? value : (value as unknown[] | undefined)?.[0];
  }, settings);

const id = (n: number) => `0190f520-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TYPE, A, B, C, OPTION, PAGE] = [id(1), id(2), id(3), id(4), id(5), id(6)];
const VIEW = id(7);
/** The features that are on. */
const ON = ['core', 'portal.x'];
const en = (text: string) => ({ en: text, nl: `${text} (nl)` });
const filter = {
  v: 1,
  root: {
    op: 'and',
    args: [
      { op: 'eq', left: { field: A }, right: { var: 'page.record' } },
      { op: 'in', left: { field: B }, right: [{ value: OPTION }] },
    ],
  },
};
const sections = [
  { title: en('First'), fields: [A, 'createdAt'] },
  { title: en('Second'), fields: [B] },
];
const text = (n: number): BlockNode => ({
  id: id(n),
  type: 'text',
  v: 1,
  settings: { text: en(`text ${n}`) },
});
/** Every setting of each block but `viewId`; `recordId` and `from` in the other form in `OTHER`. */
const FULL: Record<string, Partial<BlockNode> & { settings: Record<string, unknown> }> = {
  board: {
    settings: {
      typeId: TYPE,
      columnFieldId: B,
      titleFieldId: A,
      cardFieldIds: [A, C],
      filter,
      sumFieldId: C,
      pageSize: 50,
      convertMoney: true,
    },
  },
  button: {
    settings: { label: en('Show'), style: 'outline' },
    on: { click: { do: 'setVariable', name: 'tab', value: { value: 'two' } } },
  },
  chart: {
    settings: {
      typeId: TYPE,
      filter,
      groupBy: { field: 'createdAt', period: 'month' },
      measure: { fn: 'sum', field: C },
      kind: 'line',
      label: en('Per month'),
      convertMoney: true,
    },
  },
  detail: {
    settings: {
      ...{ typeId: TYPE, recordId: { var: 'page.record' }, sections },
      ...{ showPdf: true, showDelete: true },
    },
  },
  figure: {
    settings: {
      typeId: TYPE,
      filter,
      measure: { fn: 'avg', field: C },
      label: en('Mean'),
      format: 'compact',
      convertMoney: true,
    },
    children: [text(20), text(21)],
  },
  form: {
    settings: {
      typeId: TYPE,
      mode: 'edit',
      recordId: { var: 'page.record' },
      sections,
      defaults: [
        { field: A, from: { value: 'x' } },
        { field: B, from: { var: 'vars.tab' } },
        { field: C, from: { field: 'total' } },
      ],
      copyFrom: [
        { typeId: TYPE, recordId: { var: 'page.record' }, fields: [{ from: A, to: B }] },
        { typeId: TYPE, recordId: { value: 'Q-7' }, fields: [{ from: B, to: C }] },
      ],
    },
  },
  list: {
    settings: {
      typeId: TYPE,
      columns: [{ field: A, total: 'count' }, { field: 'updatedAt' }],
      filter,
      sort: [{ field: A, dir: 'desc' }],
      pageSize: 10,
      userFilter: false,
      createLabel: en('New'),
      convertMoney: true,
    },
  },
  tabs: {
    settings: {
      tabs: [
        { id: 'one', label: en('One') },
        { id: 'two', label: en('Two'), feature: 'portal.x' },
      ],
      variable: 'tab',
    },
    slots: { one: [text(22)], two: [text(23)] },
  },
  text: { settings: { text: en('**Bold**') }, children: [text(24)] },
};
/** The settings with the literal form of an operand. */
const OTHER: Record<string, Record<string, unknown>> = {
  detail: { recordId: { value: 'Q-7' } },
  form: { recordId: { value: 'Q-7' } },
};

/** The settings of a node as a link is told them; the node stands under a text, which stays. */
function toldOf(node: BlockNode): BlockNode | undefined {
  const field = (fieldId: string, key: string, type: string, more = {}) => ({
    ...{ id: fieldId, key, typeId: TYPE, type, name: en(key), order: 1, readonly: true },
    ...more,
  });
  const no = { allow: false };
  const config = {
    recordTypes: [
      {
        ...{ id: TYPE, key: 'x_type', name: en('Type'), pluralName: en('Types'), storage: 'json' },
        fields: [
          field(A, 'x_a', 'text'),
          field(B, 'x_b', 'choice', { options: [{ id: OPTION, label: en('Option') }] }),
          field(C, 'x_c', 'number'),
        ],
        access: { read: { allow: true, opaque: true }, create: no, update: no, delete: no },
      },
    ],
    pages: [
      {
        id: PAGE,
        key: 'x_page',
        title: en('Page'),
        params: [{ name: 'record', type: 'id', required: true }],
        vars: [{ name: 'tab', type: 'text', initial: 'one' }],
        root: { ...text(10), children: [text(11), node] },
      },
    ],
    ...{ navigation: [], roles: [], heldRoleIds: [], grants: {} },
  } as unknown as ResolvedConfig;
  const page = config.pages[0];
  if (!page) throw new Error('no page');
  return linkConfig(config, PAGE, {
    ...{ stored: page.root, features: ON },
    ...{ conditional: new Set<string>(), namesMember: () => false },
  })?.pages[0]?.root.children?.[1];
}

describe("the blocks of a public link's page", () => {
  it('are the blocks of the portal, and draw the blocks under them as their definitions say', () => {
    expect(Object.keys(LINK_BLOCKS).sort()).toEqual(typesOf(blocks));
    for (const { type, slots } of blocks) {
      // The slots of the tabs come from their settings, so their definition names none.
      const drawn = type === 'tabs' ? 'slots' : (slots ?? 'nothing');
      expect(listOf(type).draws, type).toBe(drawn);
    }
  });

  it('every setting of a portal block is named in the list of a link', () => {
    for (const def of blocks) {
      const paths = pathsOf(def);
      const listed = listedOf(def.type);
      const known = new Set(listed.map(([path]) => path));
      const views = [...paths].filter(([, { isView }]) => isView).map(([path]) => path);
      // What names a view closes the block; a setting a view may take the place of has one beside it.
      for (const path of views) expect(listOf(def.type).settings[path], path).toBe('not shown');
      if ([...paths.values()].some(({ fromView }) => fromView !== undefined)) {
        expect(views, def.type).toHaveLength(1);
      }
      expect(
        {
          notInTheList: [...paths.keys()].filter((path) => !known.has(path)),
          onlyInTheList: [...known].filter((path) => !paths.has(path)),
        },
        `the block "${def.type}": say in LINK_BLOCKS (packages/config/src/link-config.ts) whether a public link is told of each setting; a path the block no longer has goes into its \`older\``,
      ).toEqual({ notInTheList: [], onlyInTheList: [] });
      for (const [path, rule] of listed) {
        if (rule === 'left out') continue;
        // A setting called `feature` is a gate, and no other is.
        expect(rule === 'feature', `${def.type}: ${path}`).toBe(/(^|\.)feature$/.test(path));
        expect(rule === 'whole', `${def.type}: ${path}`).toBe(paths.get(path)?.whole);
      }
      const { settings, older = [] } = listOf(def.type);
      for (const path of older) expect(Object.keys(settings), def.type).toContain(path);
    }
  });

  it('every list a portal block needs is marked', () => {
    const marked = (test: (type: string, path: string) => boolean) =>
      blocks.flatMap(({ type }) =>
        listedOf(type).flatMap(([path]) => (test(type, path) ? [`${type}: ${path}`] : [])),
      );
    const needed = marked((type, path) => listOf(type).settings[path] === 'needed');
    const paths = new Map(blocks.map((def) => [def.type, pathsOf(def)]));
    // By the schema, or by the block itself, which may need a list only where no view gives it.
    const refusesEmpty = (type: string, path: string) =>
      Array.isArray(valueAt(FULL[type]?.settings, path)) &&
      registry.get(type)?.settings.safeParse(emptiedAt(FULL[type]?.settings, path)).success ===
        false;
    const isLeftOut = (type: string, path: string) => listOf(type).settings[path] === 'left out';
    expect(needed).toEqual(
      marked(
        (type, path) =>
          !isLeftOut(type, path) &&
          (paths.get(type)?.get(path)?.needed === true || refusesEmpty(type, path)),
      ),
    );
    expect(needed).toEqual([
      'detail: sections',
      'detail: sections[].fields',
      'form: sections',
      'form: sections[].fields',
      'list: columns',
      'tabs: tabs',
    ]);
  });

  it.each(typesOf(blocks))('full settings of the block %s stay as they are', (type) => {
    const def = registry.get(type);
    const full = FULL[type];
    if (!def || !full) throw new Error(`no full settings of the block "${type}"`);
    // The premise: they are full, and the block takes them.
    const held = new Set<string>();
    const collect = (value: unknown, path: string): void => {
      if (path !== '') held.add(path);
      if (pathsOf(def).get(path)?.whole === true) return;
      if (Array.isArray(value)) {
        for (const x of value) if (typeof x === 'object') collectMembers(x, `${path}[].`);
      } else if (typeof value === 'object' && value !== null) collectMembers(value, `${path}.`);
    };
    const collectMembers = (value: object, prefix: string) => {
      for (const [name, x] of Object.entries(value)) collect(x, `${prefix}${name}`);
    };
    for (const more of [{}, OTHER[type] ?? {}]) {
      const settings = { ...full.settings, ...more };
      collectMembers(settings, '');
      expect(def.settings.safeParse(settings).success).toBe(true);
      const node = { ...full, id: id(12), type, v: 1, settings } as BlockNode;
      // Left out for a link: what makes or deletes a record, totals the portal does not convert, and
      // the key of a feature that is on.
      const kept = Object.fromEntries(
        Object.entries(settings).filter(([name]) => listOf(type).settings[name] !== 'left out'),
      );
      if (type === 'tabs') {
        kept.tabs = [
          { id: 'one', label: en('One') },
          { id: 'two', label: en('Two') },
        ];
      }
      expect(toldOf(node)).toStrictEqual({ ...node, settings: kept });
    }
    const views = Object.entries(listOf(type).settings).filter(([, rule]) => rule === 'not shown');
    expect([...held, ...views.map(([path]) => path)].sort()).toEqual(
      [...pathsOf(def).keys()].sort(),
    );
  });

  it('goes alone, because the block shows no more without it: these settings and no other', () => {
    const alone = blocks.flatMap(({ type }) =>
      Object.entries(listOf(type).settings).flatMap(([path, rule]) =>
        rule === 'left out' && !/[.[]/.test(path) ? [`${type}: ${path}`] : [],
      ),
    );
    expect(alone.sort()).toEqual([
      'board: convertMoney',
      'chart: convertMoney',
      'detail: showDelete',
      'figure: convertMoney',
      'form: copyFrom',
      'form: defaults',
      'list: convertMoney',
      'list: createLabel',
    ]);
  });

  const nodeOf = (type: string, settings: Record<string, unknown>, more = {}) =>
    ({ ...FULL[type], id: id(12), type, v: 1, settings, ...more }) as unknown as BlockNode;

  it.each(['board', 'chart', 'figure', 'list'])('a %s that names a view goes', (type) => {
    const { settings = {} } = FULL[type] ?? {};
    // The premise: a block takes the view, and it stays without one.
    expect(registry.get(type)?.settings.safeParse({ ...settings, viewId: VIEW }).success).toBe(
      true,
    );
    expect(toldOf(nodeOf(type, settings))).toBeDefined();
    for (const viewId of [VIEW, VIEW.toUpperCase(), 'none', '', null, 0, [VIEW], { id: VIEW }]) {
      expect(toldOf(nodeOf(type, { ...settings, viewId })), JSON.stringify(viewId)).toBeUndefined();
    }
  });

  it('a setting no list names takes its block along, whatever its name or its place is', () => {
    const { settings } = FULL.list as { settings: Record<string, unknown> };
    const secret = 'secret';
    expect(toldOf(nodeOf('list', settings))).toBeDefined();
    const stored: Record<string, unknown>[] = [
      { extra: secret },
      { extra: null },
      // The name of a path, and names every object has.
      { 'columns[].field': secret },
      { constructor: secret },
      { columns: [{ field: A, note: secret }] },
      { columns: [{ field: A }, { field: C, 'sort[].dir': secret }] },
      { sort: [{ field: A, dir: 'desc', only: secret }] },
      // Another form than the path has.
      { columns: [{ field: A }, secret] },
      { columns: { field: A } },
      { pageSize: { note: secret } },
      { sort: secret },
    ];
    for (const more of stored) {
      expect(
        toldOf(nodeOf('list', { ...settings, ...more })),
        JSON.stringify(more),
      ).toBeUndefined();
    }
    const nested = [
      nodeOf('chart', { ...FULL.chart?.settings, groupBy: { field: 'createdAt', top: 3 } }),
      nodeOf('figure', { ...FULL.figure?.settings, measure: { fn: 'count', where: secret } }),
      nodeOf('detail', { ...FULL.detail?.settings, recordId: { var: 'page.record', of: secret } }),
      nodeOf('detail', { ...FULL.detail?.settings, sections: [{ fields: [A], when: secret }] }),
      nodeOf('tabs', { variable: 'tab', tabs: [{ id: 'one', label: en('One'), when: secret }] }),
    ];
    for (const node of nested) expect(toldOf(node), JSON.stringify(node.settings)).toBeUndefined();
  });

  it('a tab of a feature that is off, or not known, goes with its blocks; one that is on stays', () => {
    const one = { id: 'one', label: en('One') };
    const two = (feature: unknown) => ({ id: 'two', label: en('Two'), feature });
    const tabs = (...list: unknown[]) => nodeOf('tabs', { variable: 'tab', tabs: list });
    const { slots = {} } = FULL.tabs ?? {};
    const both = toldOf(tabs(one, two('portal.x')));
    expect(both?.settings.tabs).toStrictEqual([one, { id: 'two', label: en('Two') }]);
    expect(both?.slots).toStrictEqual(slots);
    for (const feature of ['portal.y', 'crm.deals', 'nothing', '', null, true, ['portal.x']]) {
      const left = toldOf(tabs(one, two(feature)));
      expect(left?.settings.tabs, JSON.stringify(feature)).toStrictEqual([one]);
      expect(left?.slots).toStrictEqual({ one: slots.one });
      expect(JSON.stringify(left)).not.toContain('text 23');
    }
    expect(toldOf(tabs(two('portal.y')))).toBeUndefined();
    // Of two tabs with one id nobody can say whose blocks the slot holds.
    expect(toldOf(tabs(two('portal.y'), { ...one, id: 'two' }))).toBeUndefined();
  });

  it('the walk refuses what it does not know of a view', () => {
    const at = (member: unknown) => ({
      properties: { a: { type: 'array', 'x-from-view': member } },
    });
    expect(() => walk(at('sort'), '', new Map())).not.toThrow();
    for (const member of ['filter', 'name', 3, null]) {
      expect(() => walk(at(member), '', new Map())).toThrow(/x-from-view/);
    }
    expect(() =>
      walk({ properties: { a: { type: 'array', 'x-of-view': 'sort' } } } as Schema, '', new Map()),
    ).toThrow(/x-of-view/);
  });
});
