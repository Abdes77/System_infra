// What a public link is told of the blocks of its page (`packages/config/src/link-config.ts`;
// permissions.md §5.8) is a list in `@erp/config`, which cannot import the blocks. This keeps the two
// in step: a setting, a list a block needs or a portal block that the list does not know fails here by
// its name, until somebody decides whether a link may be told of it.
import type { BlockNode, ResolvedConfig } from '@erp/config';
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
}
/** Whether one path holds it all (a language map, an expression), and whether it may not be empty. */
interface Path {
  whole: boolean;
  needed: boolean;
}
/** The keywords the walk below follows, and those that hold no setting. */
const FOLLOWED = ['properties', 'additionalProperties', 'items', 'minItems', 'anyOf'];
const HOLDS_NONE = [
  ...['$schema', 'type', 'title', 'default', 'required', 'enum', 'pattern', 'propertyNames'],
  ...['minimum', 'maximum', 'minLength', 'maxLength', 'maxItems', 'x-label', 'x-widget'],
];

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
    out.set(at, { whole, needed: (member.minItems ?? 0) > 0 });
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

const id = (n: number) => `0190f520-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TYPE, A, B, C, OPTION, PAGE] = [id(1), id(2), id(3), id(4), id(5), id(6)];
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
/** Every setting of each block; `recordId` and `from` in the other form in `OTHER`. */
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
  detail: { settings: { typeId: TYPE, recordId: { var: 'page.record' }, sections, showPdf: true } },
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
      convertMoney: true,
    },
  },
  tabs: {
    settings: {
      tabs: [
        { id: 'one', label: en('One') },
        { id: 'two', label: en('Two') },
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
  return linkConfig(config, PAGE, page.root, () => false)?.pages[0]?.root.children?.[1];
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
      expect(
        {
          notInTheList: [...paths.keys()].filter((path) => !known.has(path)),
          onlyInTheList: [...known].filter((path) => !paths.has(path)),
        },
        `the block "${def.type}": say in LINK_BLOCKS (packages/config/src/link-config.ts) whether a public link is told of each setting; a path the block no longer has goes into its \`older\``,
      ).toEqual({ notInTheList: [], onlyInTheList: [] });
      for (const [path, rule] of listed) {
        if (rule === 'left out') continue;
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
    expect(needed).toEqual(marked((type, path) => paths.get(type)?.get(path)?.needed === true));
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
      if (listOf(type).settings[path] === 'whole') return;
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
      // Left out for a link: the values of a new record, and totals the portal does not convert.
      const {
        defaults: _defaults,
        convertMoney: _convert,
        ...kept
      } = settings as Record<string, unknown>;
      expect(toldOf(node)).toStrictEqual({ ...node, settings: kept });
    }
    expect([...held].sort()).toEqual([...pathsOf(def).keys()].sort());
  });

  it('a setting no list names goes alone, whatever its name or its place is', () => {
    const { settings } = FULL.list as { settings: Record<string, unknown> };
    const secret = 'secret';
    const stored = {
      ...settings,
      extra: secret,
      // The name of a path, and names every object has.
      'columns[].field': secret,
      constructor: secret,
      pageSize: { note: secret },
      columns: [{ field: A, note: secret, 'sort[].dir': secret }, secret],
    };
    const { pageSize: _size, convertMoney: _convert, ...rest } = settings;
    const node = { id: id(12), type: 'list', v: 1, settings: stored } as unknown as BlockNode;
    expect(toldOf(node)?.settings).toStrictEqual({ ...rest, columns: [{ field: A }] });
  });
});
