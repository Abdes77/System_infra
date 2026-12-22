// The kind `view` (T09BS01, design part 9, 2.34 and 4.5; configuration.md §1.2, §2.11, §4.1 to
// §4.3): format 2 holds views without a new version. A body is checked by `viewBodySchema` (a bad
// one is `invalid_shape` at the entry), a filter `parseExpr` refuses is `invalid_condition`, a view
// names a record type, fields and roles, a live view is judged by the rules of the record store
// (`invalid_view` with a message), `resolveConfig` gives nothing of a view yet, and
// `effectiveConfig` lists views after every kind but `data_source` (T09FS01). Issues are asserted by code, never by a whole list.
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigLayer,
  type ConfigObject,
  type ConfigStack,
  diffBody,
  effectiveConfig,
  type FieldBody,
  OBJECT_KINDS,
  parseConfigDoc,
  referencedIds,
  resolveConfig,
  stackIssues,
  VIEW_ISSUE_MESSAGES,
  type ViewBody,
  viewFieldRefs,
  viewObjectBodySchema,
} from '../src/index.ts';
import { fixture } from './contract/helpers.ts';

const id = (n: number): string => `0190f109-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(9000);
const TYPE = id(1);
const OTHER_TYPE = id(2);
const TEXT = id(11);
const NUMBER = id(12);
const LONG = id(13);
const DATE = id(14);
const MONEY = id(15);
const OWNER = id(16);
const OTHER_FIELD = id(19);
const ROLE = id(21);
const OTHER_ROLE = id(22);
const VIEW = id(301);

const recordType = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
});
const field = (
  objectId: string,
  typeId: string,
  key: string,
  type: FieldBody['type'],
): ConfigObject => ({
  id: objectId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId, type, name: { en: key }, order: 1 },
});
const role = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: { en: key }, grants: {}, rules: { [TYPE]: { read: { allow: true } } } },
});
const view = (objectId: string, key: string, body: ViewBody): ConfigObject => ({
  id: objectId,
  kind: 'view',
  key,
  rev: 1,
  body,
});

const eq = (fieldId: string, value: string | number) => ({
  v: 1 as const,
  root: { op: 'eq' as const, left: { field: fieldId }, right: { value } },
});
/** A view of TYPE; `over` adds or replaces members. */
const simple = (over: Partial<ViewBody> = {}): ViewBody => ({
  name: { en: 'Simple' },
  typeId: TYPE,
  ...over,
});
/** Every member, each field of TYPE in its right place. */
const everything: ViewBody = {
  name: { en: 'Everything', de: 'Alles' },
  typeId: TYPE,
  filter: {
    v: 1,
    root: {
      op: 'and',
      args: [eq(TEXT, 'a').root, { op: 'gte', left: { field: NUMBER }, right: { value: 2 } }],
    },
  },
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
};

const docOf = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });
const live: ConfigObject[] = [
  recordType(TYPE, 'ticket'),
  recordType(OTHER_TYPE, 'task'),
  field(TEXT, TYPE, 'subject', 'text'),
  field(NUMBER, TYPE, 'priority', 'number'),
  field(LONG, TYPE, 'notes', 'longText'),
  field(DATE, TYPE, 'due', 'date'),
  field(MONEY, TYPE, 'price', 'money'),
  field(OWNER, TYPE, 'assignee', 'user'),
  field(OTHER_FIELD, OTHER_TYPE, 'hours', 'number'),
  role(ROLE, 'agent'),
  role(OTHER_ROLE, 'lead'),
];
const stackOf = (...tenant: ConfigObject[]): ConfigStack => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: docOf(...live) }],
  doc: docOf(...tenant),
});
const at = (issues: ConfigIssue[], objectId: string, code: string) =>
  issues.filter((i) => i.path === `objects.${objectId}` && i.code === code);
/** The issues a document fails with; `[]` when it opens. */
function formatIssues(doc: unknown): ConfigIssue[] {
  try {
    parseConfigDoc(doc);
    return [];
  } catch (error) {
    if (error instanceof ConfigFormatError) return error.issues;
    throw error;
  }
}
const entryDoc = (body: unknown) => ({
  schemaVersion: 2,
  objects: [{ id: VIEW, kind: 'view', key: 'x_v', rev: 1, body }],
});

describe('the kind view (§1.2, §2.11)', () => {
  it('is the last kind of OBJECT_KINDS but data_source, after workflow', () => {
    expect(OBJECT_KINDS.slice(-3)).toEqual(['workflow', 'view', 'data_source']);
  });

  it('accepts a valid body in a document of format 2, unchanged', () => {
    const doc = docOf(view(VIEW, 'x_all', everything), view(id(302), 'x_simple', simple()));
    const copy = structuredClone(doc);
    expect(parseConfigDoc(doc)).toEqual(copy);
    expect(doc).toEqual(copy);
    expect(viewObjectBodySchema.safeParse(everything).success).toBe(true);
    expect(viewObjectBodySchema.safeParse(simple()).success).toBe(true);
  });

  const sorts = (n: number) =>
    [TEXT, NUMBER, DATE, 'createdAt'].slice(0, n).map((f) => ({ field: f, dir: 'asc' }));
  it.each([
    ['an unknown member', { ...simple(), extra: 1 }],
    ['no name', { typeId: TYPE }],
    ['a name without en', simple({ name: { de: 'Einfach' } })],
    ['no typeId', { name: { en: 'No type' } }],
    ['a typeId that is no UUID', simple({ typeId: 'ticket' })],
    ['a filter that is no object', { ...simple(), filter: 'status = open' }],
    ['a filter that is a list', { ...simple(), filter: [] }],
    ['four sort keys', { ...simple(), sort: sorts(4) }],
    ['no sort key', { ...simple(), sort: [] }],
    [
      'a repeated sort field',
      {
        ...simple(),
        sort: [
          { field: TEXT, dir: 'asc' },
          { field: TEXT, dir: 'desc' },
        ],
      },
    ],
    ['a sort direction that is unknown', { ...simple(), sort: [{ field: TEXT, dir: 'up' }] }],
    [
      'a sort entry with another member',
      { ...simple(), sort: [{ field: TEXT, dir: 'asc', x: 1 }] },
    ],
    ['no column', { ...simple(), columns: [] }],
    ['51 columns', { ...simple(), columns: Array.from({ length: 51 }, (_, i) => id(1000 + i)) }],
    ['a repeated column', { ...simple(), columns: [TEXT, TEXT] }],
    ['a column named by key', { ...simple(), columns: ['subject'] }],
    ['a column that is no system field', { ...simple(), columns: ['created_at'] }],
    ['an unknown period', { ...simple(), groupBy: { field: DATE, period: 'decade' } }],
    [
      'thenBy without groupBy',
      { ...simple(), thenBy: { field: TEXT }, measures: [{ fn: 'count' }] },
    ],
    ['no measure', { ...simple(), measures: [] }],
    [
      'eleven measures',
      { ...simple(), measures: Array.from({ length: 11 }, () => ({ fn: 'count' })) },
    ],
    ['a count with a field', { ...simple(), measures: [{ fn: 'count', field: NUMBER }] }],
    ['a sum without a field', { ...simple(), measures: [{ fn: 'sum' }] }],
    ['an unknown measure', { ...simple(), measures: [{ fn: 'max', field: NUMBER }] }],
    ['no role in roles', { ...simple(), roles: [] }],
    ['a repeated role', { ...simple(), roles: [ROLE, ROLE] }],
    ['not an object', 'view'],
  ])('refuses %s as invalid_shape at objects.<id>', (_what, body) => {
    expect(at(formatIssues(entryDoc(body)), VIEW, 'invalid_shape')).toHaveLength(1);
    expect(viewObjectBodySchema.safeParse(body).success).toBe(false);
  });

  it('accepts three sort keys, fifty columns and ten measures', () => {
    const body = {
      ...simple(),
      sort: sorts(3),
      columns: Array.from({ length: 50 }, (_, i) => id(1000 + i)),
      measures: Array.from({ length: 10 }, () => ({ fn: 'count' })),
    };
    expect(formatIssues(entryDoc(body))).toEqual([]);
  });

  it.each([
    ['of an unknown version', { v: 2, root: eq(TEXT, 'a').root }],
    ['with an unknown operator', { v: 1, root: { op: 'like', left: { field: TEXT } } }],
    ['without a root', { v: 1 }],
  ])('refuses a filter %s as invalid_condition (§4.1)', (_what, filter) => {
    const issues = formatIssues(entryDoc({ ...simple(), filter }));
    expect(at(issues, VIEW, 'invalid_condition')).toHaveLength(1);
    expect(at(issues, VIEW, 'invalid_shape')).toEqual([]);
  });

  it('keeps the other entries of a document judged on their own', () => {
    const doc = {
      schemaVersion: 2,
      objects: [
        recordType(TYPE, 'ticket'),
        { id: VIEW, kind: 'view', key: 'x_v', rev: 1, body: { name: { en: 'Bad' } } },
      ],
    };
    const issues = formatIssues(doc);
    expect(at(issues, VIEW, 'invalid_shape')).toHaveLength(1);
    expect(issues.filter((i) => i.path === `objects.${TYPE}`)).toEqual([]);
  });
});

describe('references of a view (§4.3)', () => {
  it('lists the fields of a view by place, system names but those of the filter', () => {
    expect(viewFieldRefs(everything)).toEqual([
      { place: 'sort', field: NUMBER },
      { place: 'sort', field: 'createdAt' },
      { place: 'sort', field: 'id' },
      { place: 'columns', field: TEXT },
      { place: 'columns', field: LONG },
      { place: 'columns', field: 'ownerId' },
      { place: 'groupBy', field: TEXT },
      { place: 'thenBy', field: DATE, period: 'month' },
      { place: 'measures', field: NUMBER, fn: 'sum' },
      { place: 'measures', field: MONEY, fn: 'avg' },
      { place: 'filter', field: NUMBER },
      { place: 'filter', field: TEXT },
    ]);
    const withSystem = simple({ filter: eq('ownerId', 'x') });
    expect(viewFieldRefs(withSystem)).toEqual([]);
  });

  it('names the record type, every field id and the roles, never a system field', () => {
    const ids = referencedIds(view(VIEW, 'x_all', everything));
    expect(ids).toEqual([TYPE, TEXT, NUMBER, LONG, DATE, MONEY, ROLE].sort());
    for (const name of ['createdAt', 'id', 'ownerId']) expect(ids).not.toContain(name);
  });

  it('names the field of each place on its own', () => {
    const cases: [Partial<ViewBody>, string][] = [
      [{ sort: [{ field: TEXT, dir: 'asc' }] }, TEXT],
      [{ columns: [LONG] }, LONG],
      [{ groupBy: { field: TEXT }, measures: [{ fn: 'count' }] }, TEXT],
      [
        { groupBy: { field: 'createdAt' }, thenBy: { field: DATE }, measures: [{ fn: 'count' }] },
        DATE,
      ],
      [{ measures: [{ fn: 'avg', field: MONEY }] }, MONEY],
      [{ filter: eq(NUMBER, 1) }, NUMBER],
    ];
    for (const [over, fieldId] of cases) {
      expect(referencedIds(view(VIEW, 'x_v', simple(over)))).toEqual([TYPE, fieldId].sort());
    }
  });

  it('names nothing of a tombstone', () => {
    const tombstone: ConfigObject = {
      id: VIEW,
      kind: 'view',
      key: 'v',
      rev: 2,
      base: { layer: TEMPLATE, rev: 1 },
      removed: true,
    };
    expect(referencedIds(tombstone)).toEqual([]);
  });

  it('a stack whose view names only live objects of its type is sound', () => {
    expect(stackIssues(stackOf(view(VIEW, 'x_all', everything)))).toEqual([]);
  });

  it.each([
    ['a record type that is not live', simple({ typeId: id(9) })],
    ['a field that is not live', simple({ columns: [id(99)] })],
    ['a sort field that is not live', simple({ sort: [{ field: id(99), dir: 'asc' }] })],
    ['a measure field that is not live', simple({ measures: [{ fn: 'sum', field: id(99) }] })],
    ['a role that is not live', simple({ roles: [id(29)] })],
    ['a role as a field', simple({ columns: [ROLE] })],
    ['a field as the record type', simple({ typeId: TEXT })],
  ])('reports missing_ref at the view for %s', (_what, body) => {
    const issues = stackIssues(stackOf(view(VIEW, 'x_v', body)));
    expect(at(issues, VIEW, 'missing_ref')).toEqual([
      { path: `objects.${VIEW}`, code: 'missing_ref' },
    ]);
  });

  it('reports missing_ref when a role the view names is removed by a tombstone', () => {
    const tombstone: ConfigObject = {
      id: ROLE,
      kind: 'role',
      key: 'agent',
      rev: 2,
      base: { layer: TEMPLATE, rev: 1 },
      removed: true,
    };
    const issues = stackIssues(stackOf(tombstone, view(VIEW, 'x_v', simple({ roles: [ROLE] }))));
    expect(at(issues, VIEW, 'missing_ref')).toHaveLength(1);
  });
});

describe('the rules on a live view (§4.2)', () => {
  const issuesOf = (body: ViewBody) => stackIssues(stackOf(view(VIEW, 'x_v', body)));

  it.each([
    ['a field that is not live', eq(id(99), 'a')],
    ['a field of another record type', eq(OTHER_FIELD, 1)],
    [
      'an operator the type lacks',
      { v: 1, root: { op: 'contains', left: { field: NUMBER }, right: { value: 'a' } } },
    ],
    ['a value of another type', eq(NUMBER, 'many')],
  ])('refuses a filter that names %s as invalid_condition, not missing_ref', (_what, filter) => {
    const issues = issuesOf(simple({ filter: filter as ViewBody['filter'] }));
    expect(at(issues, VIEW, 'invalid_condition')).toEqual([
      { path: `objects.${VIEW}`, code: 'invalid_condition' },
    ]);
    expect(at(issues, VIEW, 'missing_ref')).toEqual([]);
  });

  it('accepts a filter with a system field, the current user and a page parameter', () => {
    const filter: ViewBody['filter'] = {
      v: 1,
      root: {
        op: 'or',
        args: [
          { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
          { op: 'eq', left: { field: TEXT }, right: { var: 'page.subject' } },
        ],
      },
    };
    expect(issuesOf(simple({ filter }))).toEqual([]);
  });

  it('judges no rule of a view whose record type is not live', () => {
    const issues = issuesOf(
      simple({ typeId: id(9), filter: eq(id(99), 1), groupBy: { field: LONG } }),
    );
    expect(at(issues, VIEW, 'invalid_view')).toEqual([]);
    expect(at(issues, VIEW, 'invalid_condition')).toEqual([]);
    expect(at(issues, VIEW, 'missing_ref')).toHaveLength(1);
  });

  const message = (issues: ConfigIssue[]) => at(issues, VIEW, 'invalid_view').map((i) => i.message);
  it.each<[string, Partial<ViewBody>, string]>([
    ['a column of another type', { columns: [OTHER_FIELD] }, 'field_of_other_type'],
    [
      'a sort field of another type',
      { sort: [{ field: OTHER_FIELD, dir: 'asc' }] },
      'field_of_other_type',
    ],
    [
      'a grouping by a field of another type',
      { groupBy: { field: OTHER_FIELD }, measures: [{ fn: 'count' }] },
      'field_of_other_type',
    ],
    [
      'a sum of a field of another type',
      { measures: [{ fn: 'sum', field: OTHER_FIELD }] },
      'field_of_other_type',
    ],
    ['a sum of a text', { measures: [{ fn: 'sum', field: TEXT }] }, 'measure_needs_number'],
    ['an average of a date', { measures: [{ fn: 'avg', field: DATE }] }, 'measure_needs_number'],
    [
      'an average of a system date',
      { measures: [{ fn: 'avg', field: 'createdAt' }] },
      'measure_needs_number',
    ],
    [
      'a grouping by a long text',
      { groupBy: { field: LONG }, measures: [{ fn: 'count' }] },
      'not_groupable',
    ],
    [
      'a grouping by money',
      { groupBy: { field: MONEY }, measures: [{ fn: 'count' }] },
      'not_groupable',
    ],
    [
      'a grouping by id',
      { groupBy: { field: 'id' }, measures: [{ fn: 'count' }] },
      'not_groupable',
    ],
    [
      'a grouping by a date-time without a period',
      { groupBy: { field: 'createdAt' }, measures: [{ fn: 'count' }] },
      'not_groupable',
    ],
    [
      'a grouping by a text per month',
      { groupBy: { field: TEXT, period: 'month' }, measures: [{ fn: 'count' }] },
      'not_groupable',
    ],
    [
      'a second grouping by a long text',
      { groupBy: { field: TEXT }, thenBy: { field: LONG }, measures: [{ fn: 'count' }] },
      'not_groupable',
    ],
    ['a sort by a long text', { sort: [{ field: LONG, dir: 'asc' }] }, 'not_sortable'],
    ['a sort by a user field', { sort: [{ field: OWNER, dir: 'asc' }] }, 'not_sortable'],
    ['a sort by the owner', { sort: [{ field: 'ownerId', dir: 'desc' }] }, 'not_sortable'],
    ['a grouping without measures', { groupBy: { field: TEXT } }, 'group_without_measure'],
  ])('refuses %s as invalid_view', (_what, over, expected) => {
    const issues = issuesOf(simple(over));
    expect(message(issues)).toEqual([expected]);
    expect(VIEW_ISSUE_MESSAGES).toContain(expected);
    expect(at(issues, VIEW, 'missing_ref')).toEqual([]);
  });

  it.each<[string, Partial<ViewBody>]>([
    ['a sort by id', { sort: [{ field: 'id', dir: 'asc' }] }],
    ['a sort by money', { sort: [{ field: MONEY, dir: 'asc' }] }],
    ['a grouping by a user field', { groupBy: { field: OWNER }, measures: [{ fn: 'count' }] }],
    [
      'a grouping by a date per week',
      { groupBy: { field: DATE, period: 'week' }, measures: [{ fn: 'count' }] },
    ],
    [
      'a grouping by a date-time per year',
      { groupBy: { field: 'createdAt', period: 'year' }, measures: [{ fn: 'count' }] },
    ],
    ['a sum of money', { measures: [{ fn: 'sum', field: MONEY }] }],
    ['an average of the version', { measures: [{ fn: 'avg', field: 'version' }] }],
    ['measures without a grouping', { measures: [{ fn: 'count' }] }],
  ])('accepts %s', (_what, over) => {
    expect(issuesOf(simple(over))).toEqual([]);
  });

  it('reports one invalid_view, with the first message in the order of the rules', () => {
    const all = simple({
      columns: [OTHER_FIELD],
      sort: [{ field: LONG, dir: 'asc' }],
      groupBy: { field: LONG },
    });
    expect(message(issuesOf(all))).toEqual(['field_of_other_type']);
    const later = simple({ sort: [{ field: LONG, dir: 'asc' }], groupBy: { field: LONG } });
    expect(message(issuesOf(later))).toEqual(['not_groupable']);
    const last = simple({ sort: [{ field: LONG, dir: 'asc' }], groupBy: { field: TEXT } });
    expect(message(issuesOf(last))).toEqual(['not_sortable']);
    const measure = simple({ measures: [{ fn: 'sum', field: TEXT }], groupBy: { field: LONG } });
    expect(message(issuesOf(measure))).toEqual(['measure_needs_number']);
  });

  it('a view of a live type with an issue and a sound one are judged apart', () => {
    const issues = stackIssues(
      stackOf(
        view(VIEW, 'x_bad', simple({ groupBy: { field: TEXT } })),
        view(id(302), 'x_good', everything),
      ),
    );
    expect(at(issues, VIEW, 'invalid_view')).toHaveLength(1);
    expect(issues.filter((i) => i.path === `objects.${id(302)}`)).toEqual([]);
  });
});

describe('the units of a view (merge, design part 4, 3.2)', () => {
  it('the name is a unit per language, every other member one unit', () => {
    const { roles: _roles, ...rest } = everything;
    const after: ViewBody = {
      ...rest,
      name: { en: 'Other', de: 'Alles' },
      sort: [{ field: TEXT, dir: 'asc' }],
    };
    const patch = diffBody('view', everything, after);
    expect(patch).toEqual({
      set: { '/name/en': 'Other', '/sort': [{ field: TEXT, dir: 'asc' }] },
      unset: ['/roles'],
    });
  });
});

describe('views in the effective configuration and in resolveConfig (§3.5, §5)', () => {
  const v2 = fixture<{ templateId: string; version: number; doc: ConfigDoc }>(
    'apps-template-v2',
    'v2',
  );
  const tenant = fixture<{ doc: ConfigDoc }>('tenant-views', 'v2').doc;
  const withoutViews = (doc: ConfigDoc): ConfigDoc => ({
    ...doc,
    objects: doc.objects.filter((o) => o.kind !== 'view'),
  });
  const layer: ConfigLayer = { templateId: v2.templateId, version: v2.version, doc: v2.doc };
  const bare: ConfigLayer = { ...layer, doc: withoutViews(v2.doc) };
  const ADMIN = '0190f100-0000-7000-8000-000000003501';
  const AGENT = '0190f100-0000-7000-8000-000000003502';

  it('lists views after every other kind but data_source (T09F), by id', () => {
    const objects = effectiveConfig({ layers: [layer], doc: tenant }).objects;
    const kinds = objects.map((o) => o.kind);
    const first = kinds.indexOf('view');
    expect(first).toBeGreaterThan(0);
    const end = kinds.lastIndexOf('view') + 1;
    expect(kinds.slice(first, end).every((k) => k === 'view')).toBe(true);
    expect(kinds.slice(first, end)).toHaveLength(5);
    expect(kinds.slice(end)).toEqual(['data_source']);
    const ids = objects.slice(first, end).map((o) => o.id);
    expect(ids).toEqual([...ids].sort());
  });

  it.each([
    ['the admin', [ADMIN]],
    ['an agent', [AGENT]],
    ['both', [ADMIN, AGENT]],
    ['nobody with a role', []],
  ])('gives %s the same result with the views as without them', (_who, roles) => {
    const user = { id: '0190f1aa-0000-7000-8000-000000000001' };
    for (const features of [[], ['apps.tickets']]) {
      const withThem = resolveConfig({ layers: [layer], doc: tenant, features }, roles, user);
      const without = resolveConfig(
        { layers: [bare], doc: withoutViews(tenant), features },
        roles,
        user,
      );
      expect(withThem).toEqual(without);
      expect(JSON.stringify(withThem)).not.toContain('"view"');
      expect(JSON.stringify(withThem)).not.toContain('x_urgent_open');
    }
  });
});

describe('the fixtures with views open (§11.5)', () => {
  type Template = { templateId: string; version: number; doc: ConfigDoc };
  const template = (v: 1 | 2) => fixture<Template>(`apps-template-v${v}`, 'v2');
  const layerOf = (t: Template): ConfigLayer => ({
    templateId: t.templateId,
    version: t.version,
    doc: t.doc,
  });
  const viewsOf = (doc: ConfigDoc) =>
    doc.objects.flatMap((o) => (o.kind === 'view' && o.removed !== true ? [o] : []));
  const EMPTY: ConfigDoc = { schemaVersion: 2, objects: [] };

  it.each([1, 2] as const)('apps-template-v%s holds one view and its stack is sound', (v) => {
    const t = template(v);
    parseConfigDoc(t.doc);
    expect(stackIssues({ layers: [layerOf(t)], doc: EMPTY })).toEqual([]);
    expect(viewsOf(t.doc).map((o) => o.key)).toEqual(['open_tickets']);
  });

  it('both template versions hold the same view', () => {
    expect(viewsOf(template(1).doc)).toEqual(viewsOf(template(2).doc));
  });

  it('tenant-patches-all-kinds patches the view and opens with no issue', () => {
    const f = fixture<{ on: string[]; doc: ConfigDoc }>('tenant-patches-all-kinds', 'v2');
    expect(f.on).toEqual(['apps-template-v2.json']);
    const stack = { layers: [layerOf(template(2))], doc: f.doc };
    expect(stackIssues(stack)).toEqual([]);
    const patched = effectiveConfig(stack).objects.flatMap((o) => (o.kind === 'view' ? [o] : []));
    expect(patched).toHaveLength(1);
    expect(patched[0]?.body.name.en).toBe('Tickets still open');
    expect(patched[0]?.body.sort).toEqual([{ field: 'updatedAt', dir: 'desc' }]);
  });

  it('tenant-views holds a list, a totals, a role and a period view on apps-template-v2, sound', () => {
    const f = fixture<{ on: string[]; doc: ConfigDoc }>('tenant-views', 'v2');
    expect(f.on).toEqual(['apps-template-v2.json']);
    parseConfigDoc(f.doc);
    expect(stackIssues({ layers: [layerOf(template(2))], doc: f.doc })).toEqual([]);
    const views = viewsOf(f.doc);
    expect(f.doc.objects).toHaveLength(views.length);
    expect(views).toHaveLength(4);
    for (const o of views) expect(o.key.startsWith('x_'), o.key).toBe(true);
    const bodies = views.map((o) => o.body);
    expect(bodies.some((b) => b.filter && b.sort && b.columns)).toBe(true);
    expect(
      bodies.some(
        (b) =>
          b.groupBy !== undefined &&
          b.measures?.some((m) => m.fn === 'count') &&
          b.measures?.some((m) => m.fn === 'sum'),
      ),
    ).toBe(true);
    expect(bodies.some((b) => b.roles?.includes('0190f100-0000-7000-8000-000000003502'))).toBe(
      true,
    );
    expect(
      bodies.some(
        (b) => b.groupBy?.field === 'createdAt' && b.groupBy.period === 'month' && b.thenBy,
      ),
    ).toBe(true);
  });
});
