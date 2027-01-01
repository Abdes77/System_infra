// K2: the pages of `config.resolved` name no hidden field (step TS10AS15; configuration.md §5.9,
// §5.8; permissions.md §3.10). `resolveConfig` builds the pages after the record types, with the
// same effective policy: an id of a live field that is in no resolved type's `fields` is in no
// page. The grid is every place a page can name a field (37) × how the field is hidden from the
// clerk (3: a field rule, the record type's access, a computed field over a hidden input that only
// `effectivePolicy` hides) × the reader (2: the clerk, who may not read it, and the admin, who
// may). Beside each place stands a formula that names the field by its key. The clerk's page holds neither the hidden id nor the field's key, and is exactly the
// stored page with the smallest part around the field removed (an array element, else the node,
// else the page; the three optional settings of `solo-settings.ts` go alone, TS10AS20), and what is made of a removed measure or
// column goes with it, as does a block without its needed list (`setting-ties.ts`, TUI10S03,
// TUI10S06a), its words with it; a path with a hidden step is never cut; the admin's page is the
// stored page as before. Then what is left of the pages (configuration.md §5.6 at its end, TUI10S06b):
// a page of layout and one block that names the field × the ways to it (4: a button, a list's row, a
// menu entry with the home page, a page that is only a button to it) × how the field is hidden (3) ×
// the reader (2), 24 cases: the clerk's answer holds no id, key, title, menu label or button label of
// the page that went. Then what goes beside a hidden thing (TUI10S06d): the slot of a tab whose label
// names the field, a print button to a template of another role beside a list of the field, and a
// print button to a template that names the field, which stays, for printing reads the template as
// stored (3) × how the field is hidden (3) × the reader (2), 18 cases. Pure: no database, no stubs.
import { describe, expect, it } from 'vitest';
import {
  type BlockNode,
  type ConfigInput,
  type ConfigObject,
  type ResolvedConfig,
  type ResolvedPage,
  resolveConfig,
} from '../../../config/src/index.ts';
import { pagesAsStored } from '../../../config/src/resolve.ts';

const id = (n: string): string => `0190fa15-0000-7000-8000-${n.padStart(12, '0')}`;
const TEMPLATE = id('f00');
const USER = id('f99');
const DEAL = id('100');
const CUSTOMER = id('200');
const F = {
  name: id('101'),
  qty: id('102'),
  closeOn: id('103'),
  price: id('104'),
  total: id('105'),
  note: id('201'),
};
const ROLE = { clerk: id('500'), admin: id('501') };
const PAGE = id('600');

const text = (en: string) => ({ en });
const recordType = (typeId: string, key: string): ConfigObject =>
  ({
    id: typeId,
    kind: 'record_type',
    key,
    rev: 1,
    body: { name: text(key), pluralName: text(`${key}s`), storage: 'json' },
  }) as ConfigObject;
const field = (fieldId: string, typeId: string, key: string, body: Record<string, unknown>) =>
  ({
    id: fieldId,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: text(key), order: Number.parseInt(fieldId.slice(-3), 16), ...body },
  }) as ConfigObject;
const ALL = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
const role = (roleId: string, key: string, rules: Record<string, unknown>): ConfigObject =>
  ({
    id: roleId,
    kind: 'role',
    key,
    rev: 1,
    body: { name: text(key), grants: {}, rules },
  }) as ConfigObject;

/** How a field is hidden from the clerk, the field, and its key (its name in the page answer). */
const HIDDEN_BY = [
  ['a field rule', F.price, 'x_secret_price'],
  ["the record type's access", F.note, 'x_secret_note'],
  ['the effective policy (a computed field over the hidden price)', F.total, 'x_secret_total'],
] as const;
type HiddenBy = (typeof HIDDEN_BY)[number];
const KEY_OF: Record<string, string> = Object.fromEntries(HIDDEN_BY.map(([, h, key]) => [h, key]));
/** Titles and headings of the parts that go: the clerk's answer holds none of them. */
const GONE_WORDS = 'Words of what went';

const gt = (fieldId: string) => ({
  v: 1,
  root: { op: 'gt', left: { field: fieldId }, right: { value: 0 } },
});
const and = (...fieldIds: string[]) => ({
  v: 1,
  root: {
    op: 'and',
    args: fieldIds.map((f) => ({ op: 'gt', left: { field: f }, right: { value: 0 } })),
  },
});
/** The id of a block node by its name in this file. */
const NODE_NAMES = [
  'root',
  'list',
  'form',
  'board',
  'fig',
  'cal',
  'txt',
  'btn',
  'tabs',
  'inner',
  'deep',
];
const nodeId = (n: string): string => id(`8${(NODE_NAMES.indexOf(n) + 1).toString(16)}`);
const node = (n: string, type: string, settings: Record<string, unknown>, more = {}): BlockNode =>
  ({ id: nodeId(n), type, v: 1, settings, ...more }) as BlockNode;

/**
 * A place in a page that names a field: the page's root holds `stored(h)`, and the clerk sees
 * `clerk(h)` there (null: the node is removed). `vars`: the page's variables, when the place is
 * there; `clerkVars` what the clerk is given of them.
 */
interface Place {
  stored: (h: string) => BlockNode;
  clerk: (h: string) => BlockNode | null;
  vars?: (h: string) => unknown[];
  clerkVars?: unknown[];
}
const measureOf = (h: string) => ({ key: 'hid_sum', fn: 'sum', field: h, label: text('Sum') });
const choiceOf = (h: string) => ({ kind: 'choice', var: 'pick', typeId: DEAL, fieldId: h });
const PLACES: Record<string, Place> = {
  'a column of a list': {
    stored: (h) =>
      node('list', 'list', {
        typeId: DEAL,
        columns: [{ field: F.name }, { field: h, total: 'sum' }, { field: 'createdAt' }],
      }),
    clerk: () =>
      node('list', 'list', { typeId: DEAL, columns: [{ field: F.name }, { field: 'createdAt' }] }),
  },
  'a sort key of a list': {
    stored: (h) =>
      node('list', 'list', {
        typeId: DEAL,
        columns: [{ field: F.name }],
        sort: [
          { field: h, dir: 'desc' },
          { field: F.name, dir: 'asc' },
        ],
      }),
    clerk: () =>
      node('list', 'list', {
        typeId: DEAL,
        columns: [{ field: F.name }],
        sort: [{ field: F.name, dir: 'asc' }],
      }),
  },
  'the filter of a list (an expression: never cut, the node goes)': {
    stored: (h) =>
      node('list', 'list', { typeId: DEAL, columns: [{ field: F.name }], filter: and(F.qty, h) }),
    clerk: () => null,
  },
  'a field of a form section, nested, and a section of hidden fields only': {
    stored: (h) =>
      node('form', 'form', {
        typeId: DEAL,
        mode: 'create',
        sections: [
          { title: text('Main'), fields: [F.name, h, F.qty] },
          { title: text('More'), fields: [h] },
        ],
      }),
    clerk: () =>
      node('form', 'form', {
        typeId: DEAL,
        mode: 'create',
        sections: [{ title: text('Main'), fields: [F.name, F.qty] }],
      }),
  },
  "a form's starting value (the optional list is kept empty)": {
    stored: (h) =>
      node('form', 'form', {
        typeId: DEAL,
        mode: 'create',
        sections: [{ fields: [F.name] }],
        defaults: [{ field: h, from: { value: 1 } }],
      }),
    clerk: () =>
      node('form', 'form', {
        typeId: DEAL,
        mode: 'create',
        sections: [{ fields: [F.name] }],
        defaults: [],
      }),
  },
  'the group field of a board (no array: the node goes)': {
    stored: (h) => node('board', 'board', { typeId: DEAL, columnFieldId: h, titleFieldId: F.name }),
    clerk: () => null,
  },
  'a card field of a board': {
    stored: (h) =>
      node('board', 'board', {
        typeId: DEAL,
        columnFieldId: F.qty,
        titleFieldId: F.name,
        cardFieldIds: [h, F.closeOn],
      }),
    clerk: () =>
      node('board', 'board', {
        typeId: DEAL,
        columnFieldId: F.qty,
        titleFieldId: F.name,
        cardFieldIds: [F.closeOn],
      }),
  },
  'the measure of a figure (an object member: the node goes)': {
    stored: (h) => node('fig', 'figure', { typeId: DEAL, measure: { fn: 'sum', field: h } }),
    clerk: () => null,
  },
  'the sum of a board (optional: it goes alone)': {
    stored: (h) =>
      node('board', 'board', {
        typeId: DEAL,
        columnFieldId: F.qty,
        titleFieldId: F.name,
        sumFieldId: h,
      }),
    clerk: () =>
      node('board', 'board', { typeId: DEAL, columnFieldId: F.qty, titleFieldId: F.name }),
  },
  'a calendar source coloured by the field (optional: it goes alone)': {
    stored: (h) =>
      node('cal', 'calendar', {
        sources: [{ typeId: DEAL, startFieldId: F.closeOn, colorFieldId: h }],
      }),
    clerk: () => node('cal', 'calendar', { sources: [{ typeId: DEAL, startFieldId: F.closeOn }] }),
  },
  'a calendar source ended by the field (the source goes)': {
    stored: (h) =>
      node('cal', 'calendar', {
        sources: [
          { typeId: DEAL, startFieldId: F.closeOn, titleFieldId: F.name },
          { typeId: DEAL, startFieldId: F.closeOn, endFieldId: h },
        ],
      }),
    clerk: () =>
      node('cal', 'calendar', {
        sources: [{ typeId: DEAL, startFieldId: F.closeOn, titleFieldId: F.name }],
      }),
  },
  'a calendar source titled by the field (optional: it goes alone)': {
    stored: (h) =>
      node('cal', 'calendar', {
        sources: [
          { typeId: DEAL, startFieldId: F.closeOn, titleFieldId: F.name },
          { typeId: DEAL, startFieldId: F.closeOn, titleFieldId: h },
        ],
      }),
    clerk: () =>
      node('cal', 'calendar', {
        sources: [
          { typeId: DEAL, startFieldId: F.closeOn, titleFieldId: F.name },
          { typeId: DEAL, startFieldId: F.closeOn },
        ],
      }),
  },
  "a block's display condition": {
    stored: (h) => node('txt', 'text', { text: text('Shown') }, { visibleWhen: gt(h) }),
    clerk: () => null,
  },
  'the values of a createRecord action (a member named by the field)': {
    stored: (h) =>
      node(
        'btn',
        'button',
        { label: text('New') },
        {
          on: {
            click: {
              do: 'createRecord',
              typeId: DEAL,
              values: { [F.name]: { value: 'n' }, [h]: { value: 5 } },
            },
          },
        },
      ),
    clerk: () =>
      node(
        'btn',
        'button',
        { label: text('New') },
        {
          on: {
            click: { do: 'createRecord', typeId: DEAL, values: { [F.name]: { value: 'n' } } },
          },
        },
      ),
  },
  'a column of a list in a slot of tabs, two levels down': {
    stored: (h) =>
      node(
        'tabs',
        'tabs',
        { tabs: [{ key: 'a', label: text('A') }] },
        {
          slots: {
            a: [
              node(
                'inner',
                'stack',
                {},
                {
                  children: [
                    node('deep', 'list', {
                      typeId: DEAL,
                      columns: [{ field: h }, { field: F.name }],
                    }),
                  ],
                },
              ),
            ],
          },
        },
      ),
    clerk: () =>
      node(
        'tabs',
        'tabs',
        { tabs: [{ key: 'a', label: text('A') }] },
        {
          slots: {
            a: [
              node(
                'inner',
                'stack',
                {},
                {
                  children: [node('deep', 'list', { typeId: DEAL, columns: [{ field: F.name }] })],
                },
              ),
            ],
          },
        },
      ),
  },
  'a related-record column (a path that holds the id)': {
    stored: (h) =>
      node('list', 'list', {
        typeId: DEAL,
        columns: [{ field: F.name }, { field: `${F.name}.${h}` }],
      }),
    clerk: () => node('list', 'list', { typeId: DEAL, columns: [{ field: F.name }] }),
  },
  'a text that holds the id (no array: the node goes)': {
    stored: (h) => node('txt', 'text', { text: text(`See {{${h}}}`) }),
    clerk: () => null,
  },
  "a page variable's starting value": {
    stored: () => node('txt', 'text', { text: text('Hello') }),
    clerk: () => node('txt', 'text', { text: text('Hello') }),
    vars: (h) => [
      { name: 'picked', type: 'id', initial: h },
      { name: 'count', type: 'number', initial: 1 },
    ],
    clerkVars: [{ name: 'count', type: 'number', initial: 1 }],
  },
  'a measure of a report table (its column and the sort by that go too)': {
    stored: (h) =>
      node('fig', 'report.table', {
        typeId: DEAL,
        groupBy: { field: F.name },
        measures: [{ key: 'deals', fn: 'count' }, measureOf(h)],
        calculated: [
          { key: 'per_deal', label: text('Average'), formula: 'hid_sum / deals', format: 'number' },
          { key: 'twice', label: text('Twice'), formula: 'deals * 2', format: 'number' },
        ],
        sort: { by: 'per_deal', dir: 'desc' },
      }),
    clerk: () =>
      node('fig', 'report.table', {
        typeId: DEAL,
        groupBy: { field: F.name },
        measures: [{ key: 'deals', fn: 'count' }],
        calculated: [
          { key: 'twice', label: text('Twice'), formula: 'deals * 2', format: 'number' },
        ],
      }),
  },
  'the only measure of a report table (the node goes)': {
    stored: (h) =>
      node('fig', 'report.table', {
        typeId: DEAL,
        groupBy: { field: F.name },
        measures: [measureOf(h)],
      }),
    clerk: () => null,
  },
  'a column of a report list': {
    stored: (h) => node('fig', 'report.list', { typeId: DEAL, columns: [h, F.name] }),
    clerk: () => node('fig', 'report.list', { typeId: DEAL, columns: [F.name] }),
  },
  'the only column of a report list (the node goes)': {
    stored: (h) => node('fig', 'report.list', { typeId: DEAL, columns: [h] }),
    clerk: () => null,
  },
  'a choice of a parameter bar': {
    stored: (h) =>
      node('fig', 'report.params', { items: [choiceOf(h), { kind: 'user', var: 'who' }] }),
    clerk: () => node('fig', 'report.params', { items: [{ kind: 'user', var: 'who' }] }),
  },
  'the only choice of a parameter bar (the node goes)': {
    stored: (h) => node('fig', 'report.params', { items: [choiceOf(h)] }),
    clerk: () => null,
  },
  'a column of print lines (its total goes too)': {
    stored: (h) =>
      node('fig', 'print.lines', {
        typeId: DEAL,
        refFieldId: F.name,
        columns: [
          { key: 'qty', fieldId: F.qty },
          { key: 'hid', fieldId: h },
        ],
        totals: [
          { columnKey: 'hid', label: text('Sum') },
          { columnKey: 'qty', label: text('Pieces') },
        ],
      }),
    clerk: () =>
      node('fig', 'print.lines', {
        typeId: DEAL,
        refFieldId: F.name,
        columns: [{ key: 'qty', fieldId: F.qty }],
        totals: [{ columnKey: 'qty', label: text('Pieces') }],
      }),
  },
  'the only column of print lines (the node goes)': {
    stored: (h) =>
      node('fig', 'print.lines', {
        typeId: DEAL,
        refFieldId: F.name,
        columns: [{ key: 'hid', fieldId: h }],
        totals: [{ columnKey: 'hid', label: text('Sum') }],
      }),
    clerk: () => null,
  },
  'the only field of print fields (the node goes)': {
    stored: (h) => node('fig', 'print.fields', { fields: [{ fieldId: h }], columns: 1 }),
    clerk: () => null,
  },
  'the only row of print totals (the node goes)': {
    stored: (h) => node('fig', 'print.totals', { rows: [{ fieldId: h }] }),
    clerk: () => null,
  },
  'the only source of a calendar (the node goes)': {
    stored: (h) =>
      node('cal', 'calendar', {
        sources: [{ typeId: DEAL, startFieldId: h, titleFieldId: F.name }],
        label: text(GONE_WORDS),
      }),
    clerk: () => null,
  },
  'the end and the filter of the two sources of a calendar (the node goes)': {
    stored: (h) =>
      node('cal', 'calendar', {
        sources: [
          { typeId: DEAL, startFieldId: F.closeOn, endFieldId: h },
          { typeId: DEAL, startFieldId: F.closeOn, filter: gt(h) },
        ],
        label: text(GONE_WORDS),
      }),
    clerk: () => null,
  },
  'the only column of a list (the node goes, its sort and total with it)': {
    stored: (h) =>
      node('list', 'list', {
        typeId: DEAL,
        columns: [{ field: h, total: 'sum' }],
        sort: [{ field: F.name, dir: 'asc' }],
      }),
    clerk: () => null,
  },
  'every section of a detail view, by a field and by a title (the node goes)': {
    stored: (h) =>
      node('fig', 'detail', {
        typeId: DEAL,
        recordId: { var: 'page.id' },
        sections: [
          { title: text(GONE_WORDS), fields: [h] },
          { title: text(`${GONE_WORDS} {= ${KEY_OF[h]} }`), fields: [F.name] },
        ],
      }),
    clerk: () => null,
  },
  'a section of a detail view beside one that stays': {
    stored: (h) =>
      node('fig', 'detail', {
        typeId: DEAL,
        recordId: { var: 'page.id' },
        sections: [
          { title: text(GONE_WORDS), fields: [h] },
          { title: text('Main'), fields: [h, F.name] },
        ],
      }),
    clerk: () =>
      node('fig', 'detail', {
        typeId: DEAL,
        recordId: { var: 'page.id' },
        sections: [{ title: text('Main'), fields: [F.name] }],
      }),
  },
  'the only section of a form (the node goes, its starting values with it)': {
    stored: (h) =>
      node('form', 'form', {
        typeId: DEAL,
        mode: 'create',
        sections: [{ title: text(GONE_WORDS), fields: [h] }],
        defaults: [{ field: F.name, from: { value: 'n' } }],
      }),
    clerk: () => null,
  },
  'a step of a path of print fields (never cut: the element goes)': {
    stored: (h) =>
      node('fig', 'print.fields', {
        fields: [
          { fieldId: F.name, via: [h, F.qty] },
          { fieldId: F.name, via: [F.qty, F.closeOn] },
        ],
        columns: 1,
      }),
    clerk: () =>
      node('fig', 'print.fields', {
        fields: [{ fieldId: F.name, via: [F.qty, F.closeOn] }],
        columns: 1,
      }),
  },
  'a step of the path of a print field (the node goes)': {
    stored: (h) =>
      node('fig', 'print.field', { fieldId: F.name, via: [F.qty, h], label: text(GONE_WORDS) }),
    clerk: () => null,
  },
  'a sort and a calculated column of a report table stored as strings': {
    stored: (h) =>
      node('fig', 'report.table', {
        typeId: DEAL,
        groupBy: { field: F.name },
        measures: [{ key: 'deals', fn: 'count' }, measureOf(h)],
        calculated: ['hid_sum / deals', `${KEY_OF[h]} * 2`, 'deals * 2'],
        sort: 'hid_sum',
      }),
    clerk: () =>
      node('fig', 'report.table', {
        typeId: DEAL,
        groupBy: { field: F.name },
        measures: [{ key: 'deals', fn: 'count' }],
        calculated: ['deals * 2'],
      }),
  },
};

/** A formula naming a field by its key, as print templates do: removed for the clerk. */
const byKey = (key: string): BlockNode => ({
  id: id('8f'),
  type: 'print.value',
  v: 1,
  settings: { formula: `${key} * 2` },
});

/** The stack whose page holds `place`; with `key`, also a formula naming the field by it. */
const objectsOf = (place: Place, h: string, key?: string): ConfigObject[] => [
  recordType(DEAL, 'deal'),
  recordType(CUSTOMER, 'customer'),
  field(F.name, DEAL, 'deal_name', { type: 'text' }),
  field(F.qty, DEAL, 'deal_qty', { type: 'number' }),
  field(F.closeOn, DEAL, 'deal_close_on', { type: 'date' }),
  field(F.price, DEAL, 'x_secret_price', { type: 'number' }),
  field(F.total, DEAL, 'x_secret_total', {
    type: 'number',
    computed: { formula: 'x_secret_price * deal_qty' },
  }),
  field(F.note, CUSTOMER, 'x_secret_note', { type: 'text' }),
  // The clerk reads deals without their price, and no customer.
  role(ROLE.clerk, 'clerk', {
    [DEAL]: { read: { allow: true }, update: { allow: true }, fields: { [F.price]: 'hidden' } },
  }),
  role(ROLE.admin, 'admin', { [DEAL]: ALL, [CUSTOMER]: ALL }),
  {
    id: PAGE,
    kind: 'page',
    key: 'x_page',
    rev: 1,
    body: {
      title: text('The page'),
      params: [],
      vars: place.vars?.(h) ?? [],
      root: node(
        'root',
        'stack',
        {},
        { children: [place.stored(h), ...(key === undefined ? [] : [byKey(key)])] },
      ),
    },
  } as ConfigObject,
];

const inputOf = (objects: ConfigObject[]): ConfigInput => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects } }],
  doc: { schemaVersion: 2, objects: [] },
  features: ['core'],
});
const pageOf = (r: ResolvedConfig): ResolvedPage => {
  const page = r.pages.find((p) => p.id === PAGE);
  if (page === undefined) throw new Error('the page is not resolved');
  return page;
};
const READERS = ['clerk', 'admin'] as const;

const CASES = Object.entries(PLACES).flatMap(([where, place]) =>
  HIDDEN_BY.flatMap((by) => READERS.map((reader) => [where, by, reader, place] as const)),
);

describe('config.resolved pages name no hidden field (configuration.md §5.9)', () => {
  it.each(CASES.map(([where, by, reader, place]) => [where, by[0], reader, by, place] as const))(
    'TS10A pages: %s, hidden by %s, read by the %s',
    (_where, _how, reader, by: HiddenBy, place: Place) => {
      const [, h, key] = by;
      const input = inputOf(objectsOf(place, h, key));
      const r = resolveConfig(input, [ROLE[reader]], { id: USER });
      const page = pageOf(r);
      const answer = JSON.stringify(r.pages);
      const shown = r.recordTypes.some((t) => t.fields.some((f) => f.id === h));
      if (reader === 'clerk') {
        // The rest of `config.resolved` hides the field from the clerk with the same policy.
        expect(shown).toBe(false);
        expect(answer).not.toContain(h);
        expect(answer).not.toContain(key);
        expect(answer).not.toContain(GONE_WORDS);
        expect(answer).not.toContain('hid_sum');
        const seen = place.clerk(h);
        expect(page.root).toEqual(
          node('root', 'stack', {}, { children: seen === null ? [] : [seen] }),
        );
        expect(page.vars).toEqual(place.clerkVars ?? []);
      } else {
        // Control: the admin may read it, and the page is as stored.
        expect(shown).toBe(true);
        expect(answer).toContain(h);
        expect(answer).toContain(key);
        expect(page.root).toEqual(
          node('root', 'stack', {}, { children: [place.stored(h), byKey(key)] }),
        );
        expect(page.vars).toEqual(place.vars?.(h) ?? []);
      }
      // Equal arguments give deep-equal results; no argument is changed.
      const before = JSON.stringify(input);
      expect(resolveConfig(input, [ROLE[reader]], { id: USER })).toEqual(r);
      expect(JSON.stringify(input)).toBe(before);
    },
  );

  it('TS10A pages: a page whose title names a hidden field, nowhere to cut, is dropped with its home page and navigation', () => {
    const place = PLACES["a page variable's starting value"] as Place;
    const objects = objectsOf(place, F.price).map((o) =>
      o.id === PAGE
        ? ({ ...o, body: { ...(o.body as object), title: { en: F.price } } } as ConfigObject)
        : o.id === ROLE.clerk || o.id === ROLE.admin
          ? ({ ...o, body: { ...(o.body as object), homePageId: PAGE } } as ConfigObject)
          : o,
    );
    const nav = {
      id: id('700'),
      kind: 'nav_item',
      key: 'x_nav',
      rev: 1,
      body: { label: text('Go'), order: 1, pageId: PAGE },
    } as ConfigObject;
    const input = inputOf([...objects, nav]);
    const clerk = resolveConfig(input, [ROLE.clerk], { id: USER });
    expect(clerk.pages.map((p) => p.id)).toEqual([]);
    expect(clerk.homePageId).toBeUndefined();
    expect(clerk.navigation).toEqual([]);
    expect(JSON.stringify(clerk)).not.toContain(F.price);
    const admin = resolveConfig(input, [ROLE.admin], { id: USER });
    expect(admin.pages.map((p) => p.id)).toEqual([PAGE]);
    expect(admin.homePageId).toBe(PAGE);
    expect(admin.navigation.map((n) => n.pageId)).toEqual([PAGE]);
  });

  it('TS10A pages: signed out, a page naming any custom field holds none of them', () => {
    const place = PLACES['a column of a list'] as Place;
    const r = resolveConfig(inputOf(objectsOf(place, F.price)), [], { id: null });
    const page = pageOf(r);
    expect(page.root).toEqual(
      node(
        'root',
        'stack',
        {},
        {
          children: [node('list', 'list', { typeId: DEAL, columns: [{ field: 'createdAt' }] })],
        },
      ),
    );
  });

  it.each(HIDDEN_BY)(
    'TS10A pages: the server-only pagesAsStored keeps the field hidden by %s for print templates, and the answer never carries it',
    (_how, h) => {
      const place = PLACES['a column of a list'] as Place;
      const r = resolveConfig(inputOf(objectsOf(place, h)), [ROLE.clerk], { id: USER });
      const stored = pagesAsStored(r).find((p) => p.id === PAGE);
      expect(stored?.root).toEqual(node('root', 'stack', {}, { children: [place.stored(h)] }));
      // The answer as JSON (what any path sends) holds the cleaned page only.
      expect(JSON.stringify(r)).not.toContain(h);
      expect(pageOf(JSON.parse(JSON.stringify(r)) as ResolvedConfig)).toEqual(pageOf(r));
      // A copy of the answer is not a result of `resolveConfig`: its own pages.
      expect(pagesAsStored({ ...r })).toBe(r.pages);
      // Without a hidden field the stored pages are the answer's pages.
      const admin = resolveConfig(inputOf(objectsOf(place, h)), [ROLE.admin], { id: USER });
      expect(pagesAsStored(admin)).toBe(admin.pages);
    },
  );

  // Review of TS10AS15: formulas (print templates) name fields by key, and an id can hide behind a
  // longer run of hex digits or in capitals; each failed on the code of the step before review.
  const withNode = (n: BlockNode): ConfigObject[] =>
    objectsOf(PLACES["a page variable's starting value"] as Place, F.price).map((o) =>
      o.id === PAGE
        ? ({
            ...o,
            body: {
              ...(o.body as object),
              vars: [],
              root: node('root', 'stack', {}, { children: [n] }),
            },
          } as ConfigObject)
        : o,
    );
  const rootOf = (r: ResolvedConfig) => pageOf(r).root;
  it.each(HIDDEN_BY)(
    'TS10A pages (review): a formula naming the key of the field hidden by %s is cleaned like its id',
    (_how, h, key) => {
      const lines = node('fig', 'print.lines', {
        columns: [
          { formula: 'deal_qty * 2' },
          { formula: `${key} * deal_qty` },
          { formula: '"x_secret_price" & deal_name' },
        ],
      });
      const value = node('txt', 'print.value', { formula: `IF(${key} > 0, 1, 0)` });
      const segment = node('btn', 'print.text', { text: text(`Total {= SUM(lines.${key}) } due`) });
      const plain = node('cal', 'print.text', { text: text(`Total ${key} {= deal_name }`) });
      const input = inputOf(
        withNode(node('list', 'stack', {}, { children: [lines, value, segment, plain] })),
      );
      const clerk = resolveConfig(input, [ROLE.clerk], { id: USER });
      const answer = JSON.stringify(clerk.pages);
      for (const named of [`${key} * deal_qty`, `IF(${key}`, `lines.${key}`]) {
        expect(answer).not.toContain(named);
      }
      expect(rootOf(clerk)).toEqual(
        node(
          'root',
          'stack',
          {},
          {
            children: [
              node(
                'list',
                'stack',
                {},
                {
                  children: [
                    node('fig', 'print.lines', {
                      columns: [
                        { formula: 'deal_qty * 2' },
                        { formula: '"x_secret_price" & deal_name' },
                      ],
                    }),
                    // A key in plain text, outside a formula, names no field.
                    plain,
                  ],
                },
              ),
            ],
          },
        ),
      );
      const admin = resolveConfig(input, [ROLE.admin], { id: USER });
      expect(rootOf(admin)).toEqual(
        node(
          'root',
          'stack',
          {},
          {
            children: [node('list', 'stack', {}, { children: [lines, value, segment, plain] })],
          },
        ),
      );
    },
  );

  it.each(HIDDEN_BY)(
    'TS10A pages (review): the id of the field hidden by %s, behind more hex digits or in capitals, is cleaned',
    (_how, h) => {
      const behind = node('txt', 'text', { text: text(`aaaaaaaa-aaaa-aaaa-aaaa-aaaa${h}`) });
      const capitals = node('btn', 'text', { text: text(`See ${h.toUpperCase()}`) });
      const kept = node('fig', 'text', { text: text(`See ${F.name.toUpperCase()}`) });
      const input = inputOf(
        withNode(node('list', 'stack', {}, { children: [behind, capitals, kept] })),
      );
      const clerk = resolveConfig(input, [ROLE.clerk], { id: USER });
      expect(JSON.stringify(clerk.pages).toLowerCase()).not.toContain(h);
      expect(rootOf(clerk)).toEqual(
        node('root', 'stack', {}, { children: [node('list', 'stack', {}, { children: [kept] })] }),
      );
      const admin = resolveConfig(input, [ROLE.admin], { id: USER });
      expect(rootOf(admin)).toEqual(
        node(
          'root',
          'stack',
          {},
          {
            children: [node('list', 'stack', {}, { children: [behind, capitals, kept] })],
          },
        ),
      );
    },
  );

  it('TS10A pages: the size of the grid', () => {
    expect(CASES).toHaveLength(37 * 3 * 2);
  });

  // TUI10S06b: the ways to a page of layout and one list, whose only column is the hidden field.
  const EMPTIED = id('601');
  const FROM = id('602');
  const CLOSING = 'Gone with its page';
  const to = { do: 'openPage', pageId: EMPTIED };
  const pageObject = (pageId: string, key: string, title: string, root: BlockNode): ConfigObject =>
    ({
      id: pageId,
      kind: 'page',
      key,
      rev: 1,
      body: { title: text(title), params: [], vars: [], root },
    }) as ConfigObject;
  const press = node('btn', 'button', { label: text(CLOSING) }, { on: { click: to } });
  const rows = (more: object) =>
    node('list', 'list', { typeId: DEAL, columns: [{ field: F.name }] }, more);
  /** Per way: the root of the page it stands on, and what the clerk gets of that page (null: none). */
  const WAYS: Record<string, { root: BlockNode; clerk: BlockNode | null }> = {
    'a button': {
      root: node('root', 'stack', {}, { children: [press, rows({})] }),
      clerk: node('root', 'stack', {}, { children: [rows({})] }),
    },
    "a list's row": { root: rows({ on: { rowClick: to } }), clerk: rows({}) },
    'a menu entry and the home page alone': { root: rows({}), clerk: rows({}) },
    'a page that is only a button to it': {
      root: node('tabs', 'tabs', { tabs: [] }, { slots: { one: [press] } }),
      clerk: null,
    },
  };
  const WAY_CASES = Object.entries(WAYS).flatMap(([way, place]) =>
    HIDDEN_BY.flatMap(([how, h]) => READERS.map((r) => [way, how, r, h, place] as const)),
  );
  it.each(WAY_CASES)(
    'TUI10 emptied page: the way %s, its field hidden by %s, read by the %s',
    (_way, _how, reader, h, place) => {
      const emptied = node(
        'txt',
        'text',
        { text: { en: ' ', fr: '' } },
        { children: [node('deep', 'list', { typeId: DEAL, columns: [{ field: h }] })] },
      );
      const objects = objectsOf(PLACES["a page variable's starting value"] as Place, h).map((o) =>
        o.id === ROLE.clerk || o.id === ROLE.admin
          ? ({ ...o, body: { ...(o.body as object), homePageId: EMPTIED } } as ConfigObject)
          : o,
      );
      const input = inputOf([
        ...objects,
        pageObject(EMPTIED, 'x_emptied_page', `${CLOSING}, its title`, emptied),
        pageObject(FROM, 'x_from', 'From here', place.root),
        {
          id: id('701'),
          kind: 'nav_item',
          key: 'x_emptied_entry',
          rev: 1,
          body: { label: text(`${CLOSING}, its entry`), order: 1, pageId: EMPTIED },
        } as ConfigObject,
      ]);
      const r = resolveConfig(input, [ROLE[reader]], { id: USER });
      const rootOfPage = (pageId: string) => r.pages.find((p) => p.id === pageId)?.root ?? null;
      const answer = JSON.stringify(r);
      if (reader === 'clerk') {
        expect(rootOfPage(EMPTIED)).toBeNull();
        expect(rootOfPage(FROM)).toStrictEqual(place.clerk);
        expect(r.navigation).toEqual([]);
        expect(r.homePageId).toBeUndefined();
        for (const word of [EMPTIED, CLOSING, 'x_emptied', h]) expect(answer).not.toContain(word);
      } else {
        expect(rootOfPage(EMPTIED)).toEqual(emptied);
        expect(rootOfPage(FROM)).toEqual(place.root);
        expect(r.navigation.map((n) => n.pageId)).toEqual([EMPTIED]);
        expect(r.homePageId).toBe(EMPTIED);
      }
    },
  );

  it('TUI10 emptied page: the size of the grid', () => {
    expect(WAY_CASES).toHaveLength(4 * 3 * 2);
  });

  // TUI10S06d: the slot of a tab that went, and a print button by the pages printing reads.
  const SHEET = id('603');
  const printing = node('btn', 'print.button', {
    typeId: DEAL,
    recordId: { value: null },
    templatePageId: SHEET,
    label: text(`${CLOSING}, its button`),
  });
  const tab = (tabId: string, label: string) => ({ id: tabId, label: text(label) });
  const tabsOf = (tabs: object[], slots: Record<string, BlockNode[]>) =>
    node('tabs', 'tabs', { tabs, variable: 'tab' }, { slots });
  const inPay = node('txt', 'text', { text: text(`${CLOSING}, in its slot`) });
  const sheetOf = (body: BlockNode[], more: object = {}) =>
    node(
      'fig',
      'print.document',
      { typeId: DEAL },
      { slots: { header: [], body, footer: [] }, ...more },
    );
  interface Beside {
    root(h: string): BlockNode;
    clerk: BlockNode | null;
    /** The template of the button, with the field or of the other role. */
    sheet?(h: string): BlockNode;
    /** The clerk's print templates hold it although no page of theirs is it. */
    printed?: true;
  }
  const BESIDE: Record<string, Beside> = {
    'the slot of a tab whose label names the field': {
      root: (h) =>
        tabsOf([tab('pay', `${CLOSING} {= ${KEY_OF[h]} }`), tab('rest', 'The rest')], {
          pay: [inPay],
          rest: [rows({})],
        }),
      clerk: tabsOf([tab('rest', 'The rest')], { rest: [rows({})] }),
    },
    'a print button to a template of another role': {
      root: () => node('root', 'stack', {}, { children: [printing, rows({})] }),
      clerk: node('root', 'stack', {}, { children: [rows({})] }),
      sheet: () => sheetOf([], { roles: [ROLE.admin] }),
    },
    'a print button to a template whose title names the field': {
      root: () => node('root', 'stack', {}, { children: [printing, rows({})] }),
      clerk: node('root', 'stack', {}, { children: [printing, rows({})] }),
      sheet: (h) => sheetOf([node('inner', 'print.field', { fieldId: h })]),
      printed: true,
    },
  };
  const BESIDE_CASES = Object.entries(BESIDE).flatMap(([what, place]) =>
    HIDDEN_BY.flatMap(([how, h]) => READERS.map((r) => [what, how, r, h, place] as const)),
  );
  it.each(BESIDE_CASES)(
    'TUI10 beside a hidden thing: %s, hidden by %s, read by the %s',
    (_what, _how, reader, h, place) => {
      const title = place.printed ? `Sheet of ${h}` : 'Sheet';
      const input = inputOf([
        ...objectsOf(PLACES["a page variable's starting value"] as Place, h).filter(
          (o) => o.id !== PAGE,
        ),
        pageObject(FROM, 'x_from', 'From here', place.root(h)),
        ...(place.sheet ? [pageObject(SHEET, 'x_sheet', title, place.sheet(h))] : []),
      ]);
      const r = resolveConfig(input, [ROLE[reader]], { id: USER });
      const rootOfPage = (pageId: string) => r.pages.find((p) => p.id === pageId)?.root ?? null;
      const answer = JSON.stringify(r);
      const stored = pagesAsStored(r).map((p) => p.id);
      if (reader === 'clerk') {
        expect(rootOfPage(FROM)).toStrictEqual(place.clerk);
        expect(rootOfPage(SHEET)).toBeNull();
        expect(stored.includes(SHEET)).toBe(place.printed === true);
        expect(answer).not.toContain(h);
        expect(answer).not.toContain(KEY_OF[h]);
        if (!place.printed) {
          for (const word of [CLOSING, SHEET, 'pay']) expect(answer).not.toContain(word);
        }
      } else {
        expect(rootOfPage(FROM)).toEqual(place.root(h));
        expect(stored.includes(SHEET)).toBe(place.sheet !== undefined);
        expect(answer).toContain(CLOSING);
      }
    },
  );

  it('TUI10 beside a hidden thing: the size of the grid', () => {
    expect(BESIDE_CASES).toHaveLength(3 * 3 * 2);
  });
});
