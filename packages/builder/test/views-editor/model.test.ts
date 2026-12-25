// The pure part of the tab "Views": the operations, the pages that use a view, the fields without
// an index, and the problems of a body, held against `stackIssues` of `@erp/config`.
import {
  applyOps,
  ConfigFormatError,
  type ConfigObject,
  type ConfigStack,
  effectiveConfig,
  stackIssues,
  toSchemaView,
  type ViewBody,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { defaultSections } from '../../src/index.tsx';
import type { PageObject } from '../../src/store.ts';
import { viewFilterFields, viewFilterNames } from '../../src/views-editor/condition.ts';
import {
  addViewOps,
  issueWords,
  realChanges,
  removeViewOps,
  sameBody,
  unindexed,
  updateViewOps,
  VIEWS_FEATURE,
  viewIssues,
  viewsOf,
  viewUses,
  withChanges,
} from '../../src/views-editor/model.ts';

const id = (n: number) => `0190f516-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const OTHER_TYPE = id(2);
const TEXT = id(11);
const NUMBER = id(12);
const LONG = id(13);
const DATE = id(14);
const MONEY = id(15);
const FOREIGN = id(19);
const ROLE = id(21);
const GONE = id(99);
const VIEW = id(301);

const recordType = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
});
const field = (objectId: string, typeId: string, key: string, type: string, more = {}) =>
  ({
    id: objectId,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, type, name: { en: key }, order: 1, ...more },
  }) as ConfigObject;

const below: ConfigObject[] = [
  recordType(TYPE, 'ticket'),
  recordType(OTHER_TYPE, 'task'),
  field(TEXT, TYPE, 'subject', 'text', { indexed: true }),
  field(NUMBER, TYPE, 'priority', 'number'),
  field(LONG, TYPE, 'notes', 'longText'),
  field(DATE, TYPE, 'due', 'date'),
  field(MONEY, TYPE, 'price', 'money'),
  field(FOREIGN, OTHER_TYPE, 'hours', 'number'),
  {
    id: ROLE,
    kind: 'role',
    key: 'agent',
    rev: 1,
    body: { name: { en: 'A' }, grants: {}, rules: {} },
  },
];
const stackOf = (body: unknown): ConfigStack => ({
  layers: [{ templateId: id(9000), version: 1, doc: { schemaVersion: 2, objects: below } }],
  doc: {
    schemaVersion: 2,
    objects: [{ id: VIEW, kind: 'view', key: 'x_v', rev: 1, body: body as ViewBody }],
  },
});

const schema = toSchemaView(
  effectiveConfig({ layers: stackOf({}).layers, doc: { schemaVersion: 2, objects: [] } }),
);
const known = {
  fields: new Set([TEXT, NUMBER, LONG, DATE, MONEY, FOREIGN]),
  roles: new Set([ROLE]),
};
const simple = (over: Record<string, unknown> = {}): ViewBody =>
  ({ name: { en: 'Simple' }, typeId: TYPE, ...over }) as ViewBody;
const where = (op: string, fieldId: string, value: unknown) => ({
  v: 1,
  root: { op, left: { field: fieldId }, right: { value } },
});
const issuesOf = (body: ViewBody) =>
  viewIssues(
    body,
    schema.types.find((t) => t.id === body.typeId),
    known,
  );

/** What both say about a body whose shape is sound: the codes, each once. */
const fromStack = (body: ViewBody) =>
  [
    ...new Set(
      stackIssues(stackOf(body))
        .filter((i) => i.path === `objects.${VIEW}`)
        .map((i) => (i.code === 'invalid_view' ? (i.message ?? i.code) : i.code)),
    ),
  ].sort();
const fromEditor = (body: ViewBody) =>
  [...new Set(issuesOf(body).map((p) => (p.code === 'type' ? 'missing_ref' : p.code)))].sort();

const SOUND_SHAPE: [string, ViewBody][] = [
  ['the smallest', simple()],
  [
    'every member',
    simple({
      filter: where('eq', TEXT, 'a'),
      sort: [
        { field: NUMBER, dir: 'desc' },
        { field: 'createdAt', dir: 'asc' },
        { field: 'id', dir: 'asc' },
      ],
      columns: [TEXT, LONG, 'ownerId'],
      groupBy: { field: TEXT },
      thenBy: { field: DATE, period: 'month' },
      measures: [{ fn: 'count' }, { fn: 'sum', field: NUMBER }, { fn: 'avg', field: MONEY }],
      roles: [ROLE],
    }),
  ],
  ['a column that is gone', simple({ columns: [GONE] })],
  ['a column of another type', simple({ columns: [FOREIGN] })],
  ['a sort by long text', simple({ sort: [{ field: LONG, dir: 'asc' }] })],
  ['a sort by a field that is gone', simple({ sort: [{ field: GONE, dir: 'asc' }] })],
  ['a filter on a field that is gone', simple({ filter: where('eq', GONE, 'a') })],
  ['a filter of the wrong value', simple({ filter: where('eq', NUMBER, 'a') })],
  ['a group by long text', simple({ groupBy: { field: LONG }, measures: [{ fn: 'count' }] })],
  [
    'a period on a text',
    simple({ groupBy: { field: TEXT, period: 'month' }, measures: [{ fn: 'count' }] }),
  ],
  ['a sum of a text', simple({ measures: [{ fn: 'sum', field: TEXT }] })],
  ['a group without a measure', simple({ groupBy: { field: TEXT } })],
  ['a role that is gone', simple({ roles: [GONE] })],
  ['a record type that is gone', simple({ typeId: GONE })],
];

describe('viewIssues and stackIssues (QU05.63, .64)', () => {
  it.each(SOUND_SHAPE)('agree on %s', (_name, body) => {
    expect(fromEditor(body)).toEqual(fromStack(body));
  });

  it.each([
    ['no name', simple({ name: {} }), 'name'],
    ['a filter that is no expression', simple({ filter: { nonsense: true } }), 'filter'],
    ['a column twice', simple({ columns: [TEXT, TEXT] }), 'columns'],
    ['no column in the list', simple({ columns: [] }), 'columns'],
    ['an unchosen column', simple({ columns: [''] }), 'columns'],
    [
      'four sort keys',
      simple({
        sort: ['createdAt', 'updatedAt', 'ownerId', TEXT].map((f) => ({ field: f, dir: 'asc' })),
      }),
      'sort',
    ],
    ['then by without group by', simple({ thenBy: { field: TEXT } }), 'groupBy'],
  ])('both refuse %s, the editor at its part', (_name, body, part) => {
    // A document with a body of a wrong shape may be refused as a whole.
    let refused: number;
    try {
      refused = stackIssues(stackOf(body)).length;
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigFormatError);
      refused = 1;
    }
    expect(refused).toBeGreaterThan(0);
    expect(issuesOf(body).map((p) => p.part)).toContain(part);
  });

  it('does not break on a field of a type this build does not know', () => {
    const type = {
      ...(schema.types.find((t) => t.id === TYPE) as (typeof schema.types)[number]),
      fields: [{ id: id(70), key: 'x', type: 'hologram' as never, required: false }],
    };
    const body = simple({
      columns: [id(70)],
      sort: [{ field: id(70), dir: 'asc' }],
      filter: where('eq', id(70), 'a'),
    });
    expect(() => viewIssues(body, type, known)).not.toThrow();
    expect(viewIssues(body, type, known).filter((p) => p.part !== 'filter')).toEqual([]);
  });

  it('offers a filter no field of an unknown type, and keeps its name for the words', () => {
    const type = {
      id: TYPE,
      name: { en: 'T' },
      fields: [{ id: id(70), type: 'hologram' as never, name: { en: 'Odd' } }],
    };
    const t = (key: string) => key;
    expect(viewFilterFields(type, t, 'en').map((f) => f.id)).not.toContain(id(70));
    expect(viewFilterNames(type, [], t, 'en').fields[id(70)]?.name).toBe('Odd');
  });

  it('has words for every code, and a general line for one it does not know', () => {
    expect(issueWords('invalid_view', 'not_sortable')).toBe('not_sortable');
    expect(issueWords('duplicate_key')).toBe('keyTaken');
    expect(issueWords('invalid_view', 'something_new')).toBe('other');
    expect(issueWords('invalid_shape')).toBe('other');
  });
});

describe('unindexed (QU05.56)', () => {
  it('names the custom fields of filter, sort and grouping without an index', () => {
    const type = schema.types.find((t) => t.id === TYPE) as (typeof schema.types)[number];
    const body = simple({
      columns: [LONG],
      filter: where('eq', NUMBER, 1),
      sort: [
        { field: TEXT, dir: 'asc' },
        { field: 'createdAt', dir: 'asc' },
      ],
      groupBy: { field: DATE, period: 'day' },
      measures: [{ fn: 'sum', field: MONEY }],
    });
    expect(unindexed(body, type).sort()).toEqual([NUMBER, DATE].sort());
  });
});

describe('the operations and the uses', () => {
  it('adds, changes and removes a view, each as one operation the draft takes', () => {
    const add = addViewOps({ id: VIEW, shortKey: 'open', name: { en: 'Open' }, typeId: TYPE });
    expect(add).toEqual([
      {
        op: 'add',
        object: {
          id: VIEW,
          kind: 'view',
          key: 'x_open',
          body: { name: { en: 'Open' }, typeId: TYPE },
        },
      },
    ]);
    const context = {
      owner: 'tenant' as const,
      layers: stackOf({}).layers,
      base: { schemaVersion: 2, objects: [] },
    };
    const added = applyOps({ ...context, doc: { schemaVersion: 2, objects: [] } }, add);
    const changed = applyOps(
      { ...context, doc: added },
      updateViewOps(VIEW, simple({ columns: [TEXT] })),
    );
    const views = (doc: typeof added) =>
      viewsOf(effectiveConfig({ layers: context.layers, doc }).objects);
    expect(views(changed)[0]?.body).toEqual(simple({ columns: [TEXT] }));
    expect(views(applyOps({ ...context, doc: changed }, removeViewOps(VIEW)))).toEqual([]);
  });

  it('keeps the stored members and deletes the cleared ones', () => {
    const stored = simple({ columns: [TEXT], roles: [ROLE] });
    const next = withChanges(stored, { columns: undefined, name: { en: 'New' } });
    expect(next).toEqual({ name: { en: 'New' }, typeId: TYPE, roles: [ROLE] });
    expect('columns' in next).toBe(false);
    expect(sameBody(stored, withChanges(stored, {}))).toBe(true);
    expect(sameBody(stored, next)).toBe(false);
  });

  it('drops a change that was put back, and keeps a cleared member as a change', () => {
    const stored = simple({ columns: [TEXT] });
    expect(
      realChanges(stored, { name: { en: 'Simple' }, sort: undefined, columns: undefined }),
    ).toEqual({ columns: undefined });
    expect('columns' in realChanges(stored, { columns: undefined })).toBe(true);
    expect(realChanges(stored, { columns: [TEXT, NUMBER] })).toEqual({ columns: [TEXT, NUMBER] });
  });

  it('finds the pages that use a view, at any depth and in slots (QU05.52)', () => {
    const node = (n: number, more = {}) => ({
      id: id(n),
      type: 'list',
      v: 2,
      settings: {},
      ...more,
    });
    const page = (n: number, title: string, root: unknown) =>
      ({
        id: id(n),
        key: title,
        body: { title: { en: title }, params: [], vars: [], root },
      }) as PageObject;
    const pages = [
      page(
        1,
        'deep',
        node(2, { children: [node(3, { children: [node(4, { settings: { viewId: VIEW } })] })] }),
      ),
      page(5, 'slot', node(6, { slots: { a: [node(7, { settings: { viewId: VIEW } })] } })),
      page(8, 'other', node(9, { settings: { viewId: GONE } })),
    ];
    expect(viewUses(pages, VIEW).map((u) => u.title.en)).toEqual(['deep', 'slot']);
  });

  it('is shown by the feature views.core and the grant config.edit.pages (QU05.50)', () => {
    const section = defaultSections.find((s) => s.key === 'views');
    expect(section?.feature).toBe(VIEWS_FEATURE);
    expect(section?.grant).toBe('config.edit.pages');
    expect(defaultSections.map((s) => s.key).slice(0, 3)).toEqual(['pages', 'navigation', 'views']);
  });
});
