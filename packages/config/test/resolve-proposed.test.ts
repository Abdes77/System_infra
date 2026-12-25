// `resolveProposed` (track TUI05, SPEC section C4): what one person sees of a proposed draft that is
// stored nowhere, worked out in the browser over the server's own preview answer. The oracle is the
// server's rule itself: `resolvePreview` of the proposed document with the published side, which the
// browser never has (configuration.md §8.3).
import { buildAccessPolicy, type PolicyUser } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import {
  applyOps,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigInput,
  type ConfigLayer,
  type ConfigObject,
  type DraftOp,
  effectiveConfig,
  type ProposedInput,
  previewDoc,
  type ResolvedConfig,
  resolveProposed,
  rolesOf,
} from '../src/index.ts';
import { resolvePreview } from '../src/resolve.ts';
import { deepFreeze, Rng } from './gen.ts';
import * as team from './member-policy-support.ts';

const id = (n: number): string => `0190f430-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(9);
const ITEM = id(1);
const OTHER = id(2);
const DRAFT_TYPE = id(3);
const NEW_TYPE = id(4);
const NAME = id(10);
const SECRET = id(11);
const OTHER_NAME = id(12);
const NEW = id(13);
const NEW_HIDDEN = id(14);
const T_OPEN = id(15);
const T_SECRET = id(16);
const DRAFT_NAME = id(17);
const DRAFT_CLOSED = id(18);
const ADDED = id(19);
const ROLE = id(20);
const OTHER_ROLE = id(21);
const PAGE = id(50);
const PAGE_2 = id(51);
const ROLE_PAGE = id(52);
const NAV = id(55);
const NAV_2 = id(56);
const VIEW = id(57);
const VIEW_2 = id(58);
const user = { id: id(99) };
const features = ['views.core', 'datasources.core'];
const allow = { allow: true };
const all = { read: allow, create: allow, update: allow, delete: allow };

type Body = Record<string, unknown>;
const object = (objectId: string, kind: string, key: string, body: Body): ConfigObject =>
  ({ id: objectId, kind, key, rev: 1, body }) as unknown as ConfigObject;
const type = (objectId: string, key: string, more: Body = {}): ConfigObject =>
  object(objectId, 'record_type', key, {
    name: { en: key },
    pluralName: { en: key },
    storage: 'json',
    ...more,
  });
const field = (objectId: string, typeId: string, key: string, more: Body = {}): ConfigObject =>
  object(objectId, 'field', key, { typeId, type: 'text', name: { en: key }, order: 5, ...more });
const roleBody = (rules: Body, more: Body = {}): Body => ({
  name: { en: 'Role' },
  grants: { 'config.publish': true },
  rules,
  ...more,
});
const role = (rules: Body, more: Body = {}): ConfigObject =>
  object(ROLE, 'role', 'x_role', roleBody(rules, more));
const view = (objectId: string, key: string, column: string, typeId = ITEM): ConfigObject =>
  object(objectId, 'view', key, { name: { en: key }, typeId, columns: [column] });
const nav = (objectId: string, key: string, pageId: string): ConfigObject =>
  object(objectId, 'nav_item', key, { label: { en: key }, order: 1, pageId });
/** A list on `typeId` with `fields` as columns, a figure of the first one and a value per formula. */
const page = (
  objectId: string,
  typeId: string,
  fields: string[],
  formulas: string[] = [],
  more: Body = {},
): ConfigObject => {
  const n = Number(objectId.slice(-3)) * 100;
  const block = (k: number, kind: string, settings: Body) => ({
    id: id(n + k),
    type: kind,
    v: 1,
    settings,
  });
  return object(objectId, 'page', `x_page_${objectId.slice(-3)}`, {
    title: { en: 'Page' },
    params: [],
    vars: [],
    root: {
      ...block(1, 'stack', {}),
      children: [
        block(2, 'list', { typeId, columns: fields.map((f) => ({ field: f })) }),
        ...fields.slice(0, 1).map((f) => block(3, 'figure', { typeId, field: f })),
        ...formulas.map((formula, i) => block(10 + i, 'print.value', { formula })),
      ],
    },
    ...more,
  });
};

const docOf = (objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 1, objects });
const layer: ConfigLayer = {
  templateId: TEMPLATE,
  version: 1,
  doc: docOf([
    field(T_OPEN, ITEM, 't_open', { order: 7 }),
    field(T_SECRET, ITEM, 't_secret', { order: 8 }),
  ]),
};
const closed = { [ITEM]: { ...all, fields: { [SECRET]: 'hidden', [T_SECRET]: 'hidden' } } };
/** Published: SECRET, T_SECRET (of the template) and the whole type OTHER are hidden from ROLE. */
const PUBLISHED = [
  type(ITEM, 'x_item'),
  type(OTHER, 'x_other'),
  field(NAME, ITEM, 'x_name'),
  field(SECRET, ITEM, 'x_secret'),
  field(OTHER_NAME, OTHER, 'x_other_name'),
  role(closed),
  page(PAGE, ITEM, [NAME], ['x_name']),
  nav(NAV, 'x_nav', PAGE),
  view(VIEW, 'x_view', NAME),
];
/** The draft's role opens all that; none of it counts. */
const OPEN = {
  [ITEM]: { ...all, fields: { [NEW_HIDDEN]: 'hidden' } },
  [OTHER]: all,
  [DRAFT_TYPE]: { ...all, fields: { [DRAFT_CLOSED]: 'hidden' } },
};
const openRole = role(OPEN);
/** The same document, its role without the right to publish. */
const withoutPublish = (objects: ConfigObject[]): ConfigObject[] =>
  objects.map((o) =>
    o.id === ROLE && 'body' in o
      ? ({ ...o, body: { ...o.body, grants: { 'config.edit.data': true } } } as ConfigObject)
      : o,
  );
const tombstone = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'field',
  key,
  rev: 1,
  base: { layer: TEMPLATE, rev: 1 },
  removed: true,
});
/** The draft of `resolve-preview.test.ts`: fields and a type only it has, and a page naming them. */
const DRAFT = [
  ...PUBLISHED.filter((o) => o.id !== ROLE),
  openRole,
  field(NEW, ITEM, 'x_new', { order: 1, required: true, indexed: true, unique: true }),
  field(NEW_HIDDEN, ITEM, 'x_new_hidden'),
  type(DRAFT_TYPE, 'x_draft_type'),
  field(DRAFT_NAME, DRAFT_TYPE, 'x_draft_name'),
  field(DRAFT_CLOSED, DRAFT_TYPE, 'x_draft_closed'),
  page(PAGE_2, DRAFT_TYPE, [DRAFT_NAME, DRAFT_CLOSED], ['x_draft_name', 'x_draft_closed']),
];

interface Case {
  published?: ConfigObject[];
  draft?: ConfigObject[];
  layers?: ConfigLayer[];
  /** The layers of the published stack; default those of the draft. */
  publishedLayers?: ConfigLayer[];
  /** The person may not publish: the server draws only the pages, menu and theme of a draft. */
  pagesOnly?: boolean;
  /** The roles assigned to the person; default ROLE alone. */
  assigned?: string[];
}
const add = (o: ConfigObject): DraftOp => {
  const { id: objectId, kind, key, body } = o as Extract<ConfigObject, { body: unknown }>;
  return { op: 'add', object: { id: objectId, kind, key, body } } as DraftOp;
};
const update = (o: ConfigObject): DraftOp =>
  ({ op: 'update', id: o.id, body: (o as { body: unknown }).body }) as DraftOp;

/** The draft's own preview, the proposal's (`pagesOnly`: of a person whose role may not publish) (which only a server can make) and the browser's answer. */
function propose(
  ops: DraftOp[] | ((doc: ConfigDoc) => ConfigDoc),
  {
    published: publishedDoc = PUBLISHED,
    draft = DRAFT,
    layers = [layer],
    publishedLayers = layers,
    pagesOnly = false,
    assigned = [ROLE],
  }: Case = {},
  more: Partial<ProposedInput> = {},
) {
  const published = pagesOnly ? withoutPublish(publishedDoc) : publishedDoc;
  const live = effectiveConfig({ layers: publishedLayers, doc: docOf(published) });
  const side = { effective: live, held: rolesOf(live, assigned) };
  const server = (whole: ConfigDoc): ResolvedConfig => {
    const doc = pagesOnly ? previewDoc(docOf(published), whole) : whole;
    return resolvePreview({ layers, doc, features } satisfies ConfigInput, assigned, user, side)
      .drawn;
  };
  const doc = docOf(draft);
  const proposed =
    typeof ops === 'function'
      ? ops(structuredClone(doc))
      : applyOps({ owner: 'tenant', layers, base: docOf(published), doc }, ops);
  const drawn = server(doc);
  const input: ProposedInput = { drawn, layers, doc, proposed, features, user, ...more };
  return { drawn, wanted: server(proposed), got: resolveProposed(deepFreeze(input)) };
}
/** Everything of the answer but the home page, which `openPageId` may set. */
const seen = ({ homePageId: _home, ...rest }: ResolvedConfig) => rest;
const same = (r: ReturnType<typeof propose>) => expect(seen(r.got)).toEqual(seen(r.wanted));
const fieldIds = (c: ResolvedConfig, typeId = ITEM): string[] =>
  (c.recordTypes.find((t) => t.id === typeId)?.fields ?? []).map((f) => f.id);
const pageOf = (c: ResolvedConfig, pageId: string) => {
  const nodes = c.pages.find((p) => p.id === pageId)?.root.children ?? [];
  const [list] = nodes.filter((n) => n.type === 'list');
  return {
    columns: (list?.settings.columns as { field: string }[] | undefined)?.map((x) => x.field),
    figures: nodes.filter((n) => n.type === 'figure').map((n) => n.settings.field),
    formulas: nodes.filter((n) => n.type === 'print.value').map((n) => n.settings.formula),
  };
};

const VIEW_BODY = { name: { en: 'View' }, typeId: ITEM, columns: [NAME] };
/** `page` of the list of names, with a block only ROLE sees. */
function limitedBlock(objectId: string): ConfigObject {
  const out = structuredClone(page(objectId, ITEM, [NAME])) as Extract<
    ConfigObject,
    { kind: 'page' }
  >;
  const node = { id: id(5099), type: 'text', v: 1, settings: {}, roles: [ROLE] };
  out.body.root.children?.push(node);
  return out;
}

describe('resolveProposed answers as the server would for the proposal (QU05.83)', () => {
  const EVERY = [NAME, SECRET, T_OPEN, T_SECRET, NEW, NEW_HIDDEN];
  const KEYS = ['x_name', 'x_secret', 't_open', 't_secret', 'x_new', 'x_new_hidden'];
  const own = PUBLISHED.filter((o) => o.id !== ROLE);
  const cases: [string, DraftOp[], Case?][] = [
    ['a page naming every field of the type', [add(page(ROLE_PAGE, ITEM, EVERY, KEYS))]],
    [
      'a field it adds, on a page, in the menu and in a view',
      [
        add(field(ADDED, ITEM, 'x_added', { order: 2, required: true })),
        update(page(PAGE, ITEM, [ADDED, NAME, SECRET], ['x_added', 'x_secret'])),
        add(nav(NAV_2, 'x_nav_2', PAGE_2)),
        add(view(VIEW_2, 'x_view_2', ADDED)),
      ],
    ],
    ['a view that names a hidden field', [add(view(VIEW_2, 'x_view_2', SECRET))]],
    ['a view on a hidden type', [add(view(VIEW_2, 'x_view_2', OTHER_NAME, OTHER))]],
    [
      'a type it adds, with a page',
      [
        add(type(NEW_TYPE, 'x_new_type')),
        add(field(ADDED, NEW_TYPE, 'x_added')),
        update(role({ ...OPEN, [NEW_TYPE]: all })),
        add(page(ROLE_PAGE, NEW_TYPE, [ADDED], ['x_added'])),
      ],
    ],
    [
      'a type it adds, that no rule opens',
      [
        add(type(NEW_TYPE, 'x_new_type')),
        add(field(ADDED, NEW_TYPE, 'x_added')),
        add(page(ROLE_PAGE, NEW_TYPE, [ADDED], ['x_added'])),
      ],
    ],
    [
      'a type only the draft has, on the page that has it and on another',
      [
        update(page(PAGE_2, DRAFT_TYPE, [DRAFT_NAME, DRAFT_CLOSED])),
        add(page(ROLE_PAGE, DRAFT_TYPE, [DRAFT_NAME, DRAFT_CLOSED], ['x_draft_name'])),
      ],
    ],
    [
      'a published type hidden from the person that the role of the draft shows',
      [add(page(ROLE_PAGE, OTHER, [OTHER_NAME], ['x_other_name']))],
    ],
    [
      'a field only the draft has, changed, and one removed',
      [update(field(NEW, ITEM, 'x_new', { order: 9, name: { en: 'Other name' } }))],
    ],
    ['a field only the draft has, removed', [{ op: 'remove', id: NEW }]],
    ['a published field removed', [{ op: 'remove', id: NAME }, add(page(ROLE_PAGE, ITEM, [NAME]))]],
    [
      'a shown field made again under another id',
      [{ op: 'remove', id: NAME }, add(field(ADDED, ITEM, 'x_name'))],
    ],
    ['the key of a hidden field of another type', [add(field(ADDED, ITEM, 'x_other_name'))]],
    [
      'a hidden field made again under another id',
      [
        { op: 'remove', id: SECRET },
        add(field(ADDED, ITEM, 'x_secret')),
        add(page(ROLE_PAGE, ITEM, [ADDED, SECRET, NAME], ['x_secret'])),
        add(view(VIEW_2, 'x_view_2', ADDED)),
      ],
    ],
    [
      'a hidden template field removed in the draft and brought back',
      [{ op: 'restore', id: T_SECRET }, add(page(ROLE_PAGE, ITEM, [T_SECRET, NAME], ['t_secret']))],
      { draft: [...DRAFT, tombstone(T_SECRET, 't_secret')] },
    ],
    [
      'a hidden template field removed in the draft, named by a page and made again',
      [
        add(field(ADDED, ITEM, 'x_t')),
        add(page(ROLE_PAGE, ITEM, [T_SECRET, ADDED], ['t_secret', 'x_t'])),
      ],
      { draft: [...DRAFT, tombstone(T_SECRET, 't_secret')] },
    ],
    [
      'a shown template field removed in the draft and brought back',
      [{ op: 'restore', id: T_OPEN }],
      { draft: [...DRAFT, tombstone(T_OPEN, 't_open')] },
    ],
    [
      'the id of a hidden field the draft removed without a trace, used again',
      [add(field(SECRET, ITEM, 'x_again')), add(page(ROLE_PAGE, ITEM, [SECRET], ['x_again']))],
      { draft: DRAFT.filter((o) => o.id !== SECRET) },
    ],
    [
      'the draft as published, with a field added',
      [add(field(ADDED, ITEM, 'x_added')), update(page(PAGE, ITEM, [ADDED]))],
      { draft: PUBLISHED },
    ],
    [
      'a type the draft closes',
      [add(field(ADDED, ITEM, 'x_added'))],
      { draft: [...own, role({})] },
    ],
    ['the page and its menu item gone', [{ op: 'remove', id: PAGE }]],
    [
      'the role of the person removed, with a page, a block, a menu item and a view limited to it',
      [
        { op: 'remove', id: ROLE },
        add(page(ROLE_PAGE, ITEM, [NAME], [], { roles: [ROLE] })),
        add(nav(NAV_2, 'x_nav_2', ROLE_PAGE)),
        update(limitedBlock(PAGE)),
        add(object(VIEW_2, 'view', 'x_view_2', { ...VIEW_BODY, roles: [ROLE] })),
        add(field(ADDED, ITEM, 'x_added')),
      ],
    ],
    [
      'pages that name, by id and by key, a hidden field the draft removed without a trace',
      [add(page(ROLE_PAGE, ITEM, [SECRET, NAME], ['x_secret', 'x_name + x_secret', 'x_name']))],
      { draft: [...DRAFT.filter((o) => o.id !== SECRET), page(id(54), ITEM, [SECRET, NAME])] },
    ],
    [
      'a formula alone that names such a field, with no other hidden field',
      [add(page(ROLE_PAGE, ITEM, [NAME], ['x_secret', 'x_name']))],
      {
        published: PUBLISHED.filter((o) => o.id !== OTHER_NAME && o.id !== OTHER),
        draft: [role(OPEN), ...own.filter((o) => ![SECRET, OTHER, OTHER_NAME].includes(o.id))],
        layers: [],
      },
    ],
    [
      'a formula with the key of such a field, which a field the proposal removes had too',
      [{ op: 'remove', id: NEW }, add(page(ROLE_PAGE, ITEM, [NAME], ['x_same', 'x_name']))],
      {
        published: [...PUBLISHED, field(id(30), OTHER, 'x_same')],
        draft: [
          ...DRAFT.filter((o) => o.id !== NEW && o.id !== PAGE_2),
          field(NEW, ITEM, 'x_same'),
          page(PAGE_2, ITEM, [NEW], ['x_same']),
        ],
      },
    ],
    [
      'the old key of a hidden field that the proposal gives another, which a shown field has too',
      [
        { op: 'remove', id: OTHER_NAME },
        add(field(OTHER_NAME, OTHER, 'x_again')),
        add(page(ROLE_PAGE, ITEM, [NAME], ['x_same', 'x_name'])),
      ],
      {
        published: [
          ...PUBLISHED.filter((o) => o.id !== OTHER_NAME),
          field(OTHER_NAME, OTHER, 'x_same'),
          field(id(30), ITEM, 'x_same'),
        ],
        draft: [
          ...DRAFT.filter((o) => o.id !== OTHER_NAME),
          field(OTHER_NAME, OTHER, 'x_same'),
          field(id(30), ITEM, 'x_same'),
        ],
      },
    ],
    [
      'the key of a hidden field the draft moved to another type',
      [add(field(ADDED, ITEM, 'x_secret')), add(page(ROLE_PAGE, ITEM, [ADDED], ['x_secret']))],
      {
        draft: DRAFT.map((o) =>
          o.id === SECRET ? { ...field(SECRET, OTHER, 'x_secret'), rev: 2 } : o,
        ) as ConfigObject[],
      },
    ],
  ];
  it.each(cases)('%s', (_name, ops, fixture) => {
    same(propose(ops, fixture));
  });

  it('draws a proposed field marked and bare, with nothing else of its body', () => {
    const { got } = propose([
      add(field(ADDED, ITEM, 'x_added', { order: 2, required: true, indexed: true })),
    ]);
    expect(got.recordTypes[0]?.fields.find((f) => f.id === ADDED)).toEqual({
      id: ADDED,
      key: 'x_added',
      typeId: ITEM,
      type: 'text',
      name: { en: 'x_added' },
      order: 2,
      readonly: true,
      unpublished: true,
    });
  });

  // The two differences SPEC C4 and C5 name. The browser is not told why the server leaves
  // something out, so it leaves out more: in both the answer shows less, never more.
  it('difference 1: names no field of a type the person cannot read, unless the server did', () => {
    const lone = DRAFT.filter((o) => o.id !== PAGE_2);
    const draftOnly = propose([add(page(ROLE_PAGE, DRAFT_TYPE, [DRAFT_NAME], ['x_draft_name']))], {
      draft: lone,
    });
    // The server knows that nobody has published the type; to the browser it may be a hidden one.
    expect(pageOf(draftOnly.wanted, ROLE_PAGE)).toEqual({
      columns: [DRAFT_NAME],
      figures: [DRAFT_NAME],
      formulas: ['x_draft_name'],
    });
    expect(pageOf(draftOnly.got, ROLE_PAGE)).toEqual({ columns: [], figures: [], formulas: [] });
    expect(draftOnly.got.recordTypes).toEqual(draftOnly.wanted.recordTypes);
    // A hidden one, opened by the role of the draft: the block stays, no field of it is named.
    const hidden = propose([add(page(ROLE_PAGE, OTHER, [OTHER_NAME], ['x_other_name']))]);
    same(hidden);
    expect(pageOf(hidden.got, ROLE_PAGE)).toEqual({ columns: [], figures: [], formulas: [] });
    expect(JSON.stringify(hidden.got)).not.toContain(OTHER_NAME);
  });

  it('difference 2: a field never published, removed in the draft and brought back, stays away', () => {
    const r = propose([{ op: 'restore', id: T_OPEN }, update(page(PAGE, ITEM, [NAME, T_OPEN]))], {
      publishedLayers: [],
      draft: [...DRAFT, tombstone(T_OPEN, 't_open')],
    });
    expect(fieldIds(r.wanted)).toContain(T_OPEN);
    expect(fieldIds(r.got)).toEqual(fieldIds(r.wanted).filter((f) => f !== T_OPEN));
    expect(pageOf(r.got, PAGE).columns).toEqual([NAME]);
  });

  it('cannot see a hidden field of the workspace that the draft removed without a trace', () => {
    const draft = DRAFT.filter((o) => o.id !== SECRET);
    const r = propose([add(field(ADDED, ITEM, 'x_secret'))], { draft });
    expect(fieldIds(r.wanted)).not.toContain(ADDED);
    // Nothing the browser holds names it any more. What is drawn is the proposal's own field,
    // under its own id, marked, so that no record is asked for it; nothing of the hidden one is.
    expect(r.got.recordTypes[0]?.fields.find((f) => f.id === ADDED)?.unpublished).toBe(true);
    expect(JSON.stringify(r.got)).not.toContain(SECRET);
  });

  it('cannot see the published key of a hidden field that the draft made again with another key', () => {
    // The same gap: the draft still has the id, but no longer the key the published version gave it.
    const again = { ...field(SECRET, ITEM, 'x_again'), rev: 2 } as ConfigObject;
    const draft = [...DRAFT.filter((o) => o.id !== SECRET), again];
    const r = propose(
      [
        add(field(ADDED, ITEM, 'x_secret')),
        add(page(ROLE_PAGE, ITEM, [SECRET, ADDED, NAME], ['x_secret', 'x_again'])),
      ],
      { draft },
    );
    expect(fieldIds(r.wanted)).not.toContain(ADDED);
    expect(pageOf(r.wanted, ROLE_PAGE)).toEqual({ columns: [NAME], figures: [], formulas: [] });
    // Drawn is the new field of the proposal, marked, with its key: of the hidden one neither its
    // id nor its key in the draft.
    expect(r.got.recordTypes[0]?.fields.find((f) => f.id === ADDED)?.unpublished).toBe(true);
    expect(pageOf(r.got, ROLE_PAGE)).toEqual({
      columns: [ADDED, NAME],
      figures: [],
      formulas: ['x_secret'],
    });
    for (const word of [SECRET, 'x_again']) expect(JSON.stringify(r.got)).not.toContain(word);
  });
});

describe('a proposal never widens what the person sees (QU05.83)', () => {
  const EVERY = [NAME, SECRET, T_SECRET, OTHER_NAME, NEW_HIDDEN, ADDED];
  const KEYS = ['x_name', 'x_secret', 't_secret', 'x_other_name', 'x_new_hidden', 'x_added'];
  const asked = [
    add(field(ADDED, ITEM, 'x_added')),
    add(page(ROLE_PAGE, ITEM, EVERY, KEYS)),
    add(page(id(53), OTHER, [OTHER_NAME], ['x_other_name'])),
    add(view(VIEW_2, 'x_view_2', NAME)),
  ];
  const GRANTS = {
    'config.edit.roles': true,
    'config.edit.data': true,
    'config.edit.workflows': true,
    'config.publish': true,
  };

  it('its own access, grants and roles change nothing in the answer', () => {
    const closedDraft = [...DRAFT.filter((o) => o.id !== ROLE), role(closed)];
    for (const draft of [DRAFT, closedDraft]) {
      const plain = propose(asked, { draft }).got;
      const wide = propose(
        [
          ...asked,
          update(role({ [ITEM]: all, [OTHER]: all, [DRAFT_TYPE]: all }, { grants: GRANTS })),
          add(object(OTHER_ROLE, 'role', 'x_other_role', roleBody({ [OTHER]: all }))),
        ],
        { draft },
      ).got;
      expect(wide).toEqual(plain);
    }
  });

  it('takes types, access, roles, grants and data sources from the answer of the server', () => {
    const { drawn } = propose(asked);
    const readOnly = { read: allow, create: { allow: false }, update: { allow: false } };
    const given: ResolvedConfig = {
      ...drawn,
      recordTypes: drawn.recordTypes.map((t) => ({
        ...t,
        access: { ...readOnly, delete: { allow: false } },
      })),
      dataSources: [{ id: id(80), key: 'x_rows', name: { en: 'Rows' }, params: [], columns: [] }],
    };
    const { got } = propose(asked, {}, { drawn: given });
    expect(got.recordTypes.map((t) => [t.id, t.access])).toEqual([
      [ITEM, { ...readOnly, delete: { allow: false } }],
    ]);
    for (const part of ['roles', 'heldRoleIds', 'grants', 'dataSources'] as const) {
      expect(got[part]).toEqual(given[part]);
    }
    // With no type to read, the proposal gives none.
    const none = propose(asked, {}, { drawn: { ...drawn, recordTypes: [], pages: [] } }).got;
    expect(none.recordTypes).toEqual([]);
    expect(pageOf(none, ROLE_PAGE)).toEqual({ columns: [], figures: [], formulas: [] });
  });

  it('draws no field and no view of the proposal for a person who may not publish, as the server', () => {
    const { drawn, got, wanted } = propose(asked, { pagesOnly: true });
    expect(fieldIds(got)).toEqual([NAME, T_OPEN]);
    expect(got.recordTypes).toEqual(wanted.recordTypes);
    expect(got.recordTypes).toEqual(drawn.recordTypes);
    expect(got.views?.map((v) => v.id)).toEqual([VIEW]);
    expect(got.views).toEqual(wanted.views);
    expect(pageOf(got, ROLE_PAGE)).toEqual({
      columns: [NAME],
      figures: [NAME],
      formulas: ['x_name'],
    });
    expect(pageOf(got, id(53))).toEqual({ columns: [], figures: [], formulas: [] });
  });

  it('takes a key on a page as no proof for an id, where the draft gave a hidden field another key', () => {
    // Only the pages of the draft are drawn, so the server cleans them of the published key alone.
    const again = { ...field(SECRET, DRAFT_TYPE, 'x_again'), rev: 2 } as ConfigObject;
    const draft = [
      ...DRAFT.filter((o) => o.id !== SECRET && o.id !== PAGE_2),
      again,
      page(PAGE_2, ITEM, [NAME], ['x_again']),
    ];
    for (const removed of [false, true]) {
      const r = propose(
        [
          ...(removed ? [{ op: 'remove', id: SECRET } as const] : []),
          add(page(ROLE_PAGE, DRAFT_TYPE, [SECRET])),
        ],
        { draft, pagesOnly: true },
      );
      expect(JSON.stringify(r.drawn.pages)).toContain('x_again');
      expect(JSON.stringify(r.wanted)).not.toContain(SECRET);
      expect(JSON.stringify(r.got)).not.toContain(SECRET);
    }
  });

  it('counts the id of a block as no proof that the server shows a field', () => {
    // Ids the server does not clean: a draft may give a node the id of a hidden field.
    const tricky = page(PAGE_2, ITEM, [NAME]) as Extract<ConfigObject, { kind: 'page' }>;
    const node = { id: OTHER_NAME, type: 'text', v: 1, settings: {} };
    tricky.body.root = { ...tricky.body.root, children: [node] };
    const draft = [...DRAFT.filter((o) => o.id !== PAGE_2), tricky];
    const r = propose([add(page(ROLE_PAGE, OTHER, [OTHER_NAME], ['x_other_name']))], { draft });
    expect(JSON.stringify(r.drawn.pages)).toContain(OTHER_NAME);
    expect(pageOf(r.got, ROLE_PAGE)).toEqual({ columns: [], figures: [], formulas: [] });
  });

  // Second review: what an independent generator found (every kind of object, any id for any kind).
  const SOURCE = id(80);
  const source = (more: Body = {}): ConfigObject =>
    object(SOURCE, 'data_source', 'x_rows', {
      name: { en: 'Rows' },
      kind: 'connector',
      connectionKey: 'c',
      operation: 'o',
      input: {},
      params: [],
      rows: { format: 'json', pointer: '' },
      columns: [{ key: 'one', name: { en: 'One' }, type: 'text', from: '/one' }],
      ...more,
    });

  it('gives a data source of the draft only as the proposal leaves it', () => {
    const mayWrite = { grants: { 'config.publish': true, 'config.edit.workflows': true } };
    const writer = [...PUBLISHED.filter((o) => o.id !== ROLE), role(closed, mayWrite), source()];
    const two = { key: 'two', name: { en: 'Two' }, type: 'text', from: '/two' };
    const changes: DraftOp[][] = [
      [{ op: 'remove', id: SOURCE }],
      [update(source({ roles: [OTHER_ROLE] }))],
      [update(source({ roles: [ROLE], columns: [two] }))],
      [add(page(ROLE_PAGE, ITEM, [NAME]))],
    ];
    for (const [i, ops] of changes.entries()) {
      const r = propose(ops, { published: writer, draft: writer });
      expect(r.drawn.dataSources).toHaveLength(1);
      expect(r.got.dataSources?.length ?? 0).toBe(i < 2 ? 0 : 1);
      same(r);
    }
    // Without the right to write one, those of the published version stay, whatever is proposed.
    const reader = [...PUBLISHED, source()];
    const kept = propose([{ op: 'remove', id: SOURCE }], { published: reader, draft: reader });
    expect(kept.got.dataSources).toHaveLength(1);
    same(kept);
    // A new one is not stored, so no rows can be asked for it: the answer shows less.
    const fresh = propose([add(source())], {
      published: writer.filter((o) => o.id !== SOURCE),
      draft: writer.filter((o) => o.id !== SOURCE),
    });
    expect(fresh.wanted.dataSources).toHaveLength(1);
    expect(fresh.got).not.toHaveProperty('dataSources');
  });

  it('names no hidden field whose id the proposal gives to an object of another kind', () => {
    const draft = DRAFT.filter((o) => o.id !== SECRET);
    for (const other of [
      type(SECRET, 'x_again'),
      nav(SECRET, 'x_again', PAGE),
      page(SECRET, ITEM, []),
    ]) {
      const r = propose(
        [
          add({ ...other, key: 'x_again' } as ConfigObject),
          add(page(ROLE_PAGE, ITEM, [SECRET, NAME])),
        ],
        { draft },
      );
      expect(pageOf(r.wanted, ROLE_PAGE).columns).toEqual([NAME]);
      expect(pageOf(r.got, ROLE_PAGE)).toEqual(pageOf(r.wanted, ROLE_PAGE));
    }
  });

  it('cannot see that the draft itself gave the id of a hidden field to another object', () => {
    const again = { ...nav(SECRET, 'x_again', PAGE), rev: 2 } as ConfigObject;
    const draft = [...DRAFT.filter((o) => o.id !== SECRET), again];
    const r = propose([add(page(ROLE_PAGE, ITEM, [SECRET, NAME], ['x_secret']))], { draft });
    expect(pageOf(r.wanted, ROLE_PAGE).columns).toEqual([NAME]);
    // To the browser it is the id of the menu item it holds: no field, no key and no name with it.
    expect(pageOf(r.got, ROLE_PAGE)).toEqual({
      columns: [SECRET, NAME],
      figures: [SECRET],
      formulas: [],
    });
    expect(r.got.recordTypes).toEqual(r.wanted.recordTypes);
  });

  it('holds no role, and gives no view, whose id the proposal gives to a page (pages only)', () => {
    const limited = add(page(ROLE_PAGE, ITEM, [NAME], [], { roles: [ROLE] }));
    const reused = (objectId: string) =>
      propose([{ op: 'remove', id: objectId }, add(page(objectId, ITEM, [NAME])), limited], {
        draft: PUBLISHED,
        pagesOnly: true,
      });
    const asRole = reused(ROLE);
    expect(asRole.wanted.heldRoleIds).toEqual([]);
    expect(asRole.got.heldRoleIds).toEqual([]);
    expect(asRole.got.pages.map((p) => p.id)).toEqual(asRole.wanted.pages.map((p) => p.id));
    // Nor what is limited to that role: a view of the published version.
    const onlyRole = object(VIEW, 'view', 'x_view', { ...VIEW_BODY, roles: [ROLE] });
    const own = [...PUBLISHED.filter((o) => o.id !== VIEW), onlyRole];
    const gone = propose([{ op: 'remove', id: ROLE }, add(page(ROLE, ITEM, [NAME]))], {
      published: own,
      draft: own,
      pagesOnly: true,
    });
    expect(gone.drawn.views).toHaveLength(1);
    expect(gone.wanted).not.toHaveProperty('views');
    expect(gone.got).not.toHaveProperty('views');
    const asView = reused(VIEW);
    expect(asView.drawn.views).toHaveLength(1);
    expect(asView.wanted).not.toHaveProperty('views');
    expect(asView.got).not.toHaveProperty('views');
  });

  it('takes the key the draft gives a shown field for no key of the published one (pages only)', () => {
    // NAME has the key of the hidden field in the draft; the server draws it with its own.
    const again = { ...field(NAME, ITEM, 'x_secret'), rev: 2 } as ConfigObject;
    const draft = [...PUBLISHED.filter((o) => ![SECRET, NAME].includes(o.id)), again];
    const r = propose([add(page(ROLE_PAGE, ITEM, [NAME], ['x_secret', 'x_name']))], {
      draft,
      pagesOnly: true,
    });
    expect(pageOf(r.wanted, ROLE_PAGE).formulas).toEqual(['x_name']);
    expect(pageOf(r.got, ROLE_PAGE)).toEqual(pageOf(r.wanted, ROLE_PAGE));
  });

  it('takes the id of a field on a page of the server for no proof of its key', () => {
    // The page names a field of a type only the draft has, by id; its key is that of a hidden field.
    const draft = [
      ...DRAFT.filter((o) => ![SECRET, DRAFT_NAME, PAGE_2].includes(o.id)),
      field(DRAFT_NAME, DRAFT_TYPE, 'x_secret'),
      page(PAGE_2, DRAFT_TYPE, [DRAFT_NAME]),
    ];
    const r = propose([add(page(ROLE_PAGE, DRAFT_TYPE, [DRAFT_NAME], ['x_secret']))], { draft });
    expect(pageOf(r.wanted, ROLE_PAGE)).toMatchObject({ columns: [DRAFT_NAME], formulas: [] });
    expect(pageOf(r.got, ROLE_PAGE)).toEqual(pageOf(r.wanted, ROLE_PAGE));
  });

  it('draws a proposed field of a type it does not know by name bare, and hides it by its tag', () => {
    const entity = (more: Body = {}) =>
      field(ADDED, ITEM, 'x_entity', { type: 'legalEntity', ...more });
    const plain = propose([add(entity())]);
    same(plain);
    expect(plain.got.recordTypes[0]?.fields.find((f) => f.id === ADDED)).toMatchObject({
      type: 'legalEntity',
      unpublished: true,
    });
    const tagged = propose([
      update(role(OPEN, { tagRules: { pay: 'hidden' } })),
      add(entity({ tags: ['pay'] })),
      add(page(ROLE_PAGE, ITEM, [ADDED, NAME], ['x_entity'])),
    ]);
    same(tagged);
    expect(JSON.stringify(tagged.got)).not.toContain(ADDED);
  });

  it('opens the page asked for when it is kept, else the home page of the draft', () => {
    const home = (pageId: string) => role(OPEN, { homePageId: pageId });
    const draft = [...DRAFT.filter((o) => o.id !== ROLE), home(PAGE)];
    const ops = [
      add(page(ROLE_PAGE, ITEM, [NAME])),
      add(page(id(53), ITEM, [NAME], [], { roles: [OTHER_ROLE] })),
    ];
    const opened = (openPageId?: string, more: DraftOp[] = []) =>
      propose([...ops, ...more], { draft }, openPageId === undefined ? {} : { openPageId }).got;
    expect(opened(ROLE_PAGE).homePageId).toBe(ROLE_PAGE);
    expect(opened().homePageId).toBe(PAGE);
    // Of another role: neither drawn nor opened.
    expect(opened(id(53)).homePageId).toBe(PAGE);
    expect(opened(id(53)).pages.map((p) => p.id)).not.toContain(id(53));
    expect(opened(undefined, [{ op: 'remove', id: PAGE }])).not.toHaveProperty('homePageId');
  });

  // 150 random drafts and proposals each.
  it.each([1, 2, 3, 4, 5])('random proposals (seed %i): nothing the server leaves out', (seed) => {
    const rng = new Rng(seed);
    const TYPES = [ITEM, OTHER, DRAFT_TYPE, NEW_TYPE];
    const FIELDS = [NAME, SECRET, OTHER_NAME, NEW, NEW_HIDDEN, T_OPEN, T_SECRET, DRAFT_NAME, ADDED];
    const NAMES = ['name', 'secret', 'other_name', 'new', 'open', 'added'];
    const some = <T>(list: readonly T[]): T[] => list.filter(() => rng.chance(0.5));
    const rules = () =>
      Object.fromEntries(
        some(TYPES).map((t) => [
          t,
          { ...all, fields: Object.fromEntries(some(FIELDS).map((f) => [f, 'hidden'])) },
        ]),
      );
    const below = [
      ...PUBLISHED.filter((o) => o.kind === 'field' || o.kind === 'record_type'),
      field(T_OPEN, ITEM, 't_open'),
      field(T_SECRET, OTHER, 'x_secret'),
    ];
    const layers: ConfigLayer[] = [{ ...layer, doc: docOf(below) }];
    const randomPage = (objectId: string): ConfigObject =>
      page(
        objectId,
        rng.pick(TYPES),
        some(FIELDS),
        some(NAMES).map((n) => `x_${n}`),
      );
    /** Fields and types of the tenant's own, tombstones of the template's, a role, pages, a view. */
    const randomDoc = (
      before: readonly ConfigObject[],
      typesBefore: ReadonlySet<string> = new Set(),
    ): ConfigObject[] => {
      const taken = new Set<string>();
      const out: ConfigObject[] = [...before.filter((o) => o.kind === 'field')];
      for (const o of out) taken.add(o.id);
      for (const f of [NAME, SECRET, OTHER_NAME, T_OPEN, T_SECRET]) {
        const key = below.find((o) => o.id === f)?.key ?? '';
        if (!taken.has(f) && rng.chance(0.3)) out.push(tombstone(f, key));
        else if (taken.has(f) && rng.chance(0.5))
          out.splice(
            out.findIndex((o) => o.id === f),
            1,
          );
      }
      for (const f of [NEW, NEW_HIDDEN, DRAFT_NAME, ADDED]) {
        if (!taken.has(f) && rng.chance(0.5)) {
          out.push(field(f, rng.pick(TYPES), `x_${rng.pick(NAMES)}`, { order: rng.int(9) }));
        }
      }
      // A type published before has the `rev` `applyOps` gives it when it is made again (§6.6).
      const types = some([type(DRAFT_TYPE, 'x_draft_type'), type(NEW_TYPE, 'x_new_type')]).map(
        (t) => (typesBefore.has(t.id) ? { ...t, rev: 2 } : t),
      );
      return [
        ...out,
        ...types,
        role(rules()),
        randomPage(PAGE),
        randomPage(PAGE_2),
        view(VIEW, 'x_view', rng.pick(FIELDS), rng.pick(TYPES)),
      ];
    };
    const texts = (c: ResolvedConfig): string[] =>
      [PAGE, PAGE_2].flatMap((p) =>
        Object.entries(pageOf(c, p)).flatMap(([part, list]) =>
          (list ?? []).map((x) => `${p} ${part} ${String(x)}`),
        ),
      );
    let equal = 0;
    for (let i = 0; i < 150; i++) {
      // The published document keeps what is its own, so that nothing of it goes without a trace.
      const published = randomDoc([]);
      const were = new Set(published.map((o) => o.id));
      const draft = randomDoc(published, were);
      const next = docOf(randomDoc(draft, were));
      const { got, wanted } = propose(() => next, { published, draft, layers });
      const more = (a: string[], b: string[]) => a.filter((x) => !b.includes(x));
      const all = (c: ResolvedConfig) => c.recordTypes.flatMap((t) => fieldIds(c, t.id));
      expect(more(all(got), all(wanted)), `fields, run ${i}`).toEqual([]);
      expect(more(texts(got), texts(wanted)), `pages, run ${i}`).toEqual([]);
      const views = (c: ResolvedConfig) => (c.views ?? []).map((v) => v.id);
      expect(more(views(got), views(wanted)), `views, run ${i}`).toEqual([]);
      // The rule itself (§8.3), also for a person who may not publish: no page names a published
      // field that the published policy hides, by id or by key.
      const fields = effectiveConfig({ layers, doc: docOf(published) }).objects.filter(
        (o) => o.kind === 'field',
      );
      for (const pagesOnly of [false, true]) {
        const r = propose(() => next, { published, draft, layers, pagesOnly }).got;
        const hidden = fields.filter((f) => !all(r).includes(f.id));
        const names = texts(r).map((t) => t.split(' ')[2]);
        const wrong = hidden.filter((f) => names.includes(f.id) || names.includes(f.key));
        expect(wrong, `hidden, run ${i}, pages only ${pagesOnly}`).toEqual([]);
      }
      if (JSON.stringify(seen(got)) === JSON.stringify(seen(wanted))) equal++;
    }
    // Not empty: the two answers are often the same.
    expect(equal).toBeGreaterThan(30);
  });

  // Drafts and proposals as `applyOps` makes them, so a field of the workspace's own goes without a
  // trace, comes back under its id, takes another key or type; for both previews of §8.3.
  it.each([1, 2, 3, 4])('random operations (seed %i): only the named gap shows more', (seed) => {
    const rng = new Rng(seed * 7919);
    const some = <T>(list: readonly T[], p = 0.5): T[] => list.filter(() => rng.chance(p));
    const TYPES = [ITEM, OTHER, DRAFT_TYPE];
    const OWN = [NAME, SECRET, OTHER_NAME, NEW, ADDED];
    const FIELDS = [...OWN, T_OPEN, T_SECRET];
    const PAGES = [PAGE, PAGE_2];
    const VIEWS = [VIEW, VIEW_2];
    const OWN_KEYS = ['x_a', 'x_b', 'x_c'];
    const anyField = (f: string) =>
      field(f, rng.pick(TYPES), rng.pick(OWN_KEYS), { order: rng.int(9) });
    const limited = () => (rng.chance(0.2) ? { roles: [rng.pick([ROLE, OTHER_ROLE])] } : {});
    const anyPage = (p: string) =>
      page(p, rng.pick(TYPES), some(FIELDS, 0.4), some([...OWN_KEYS, 't_open']), limited());
    const anyView = (v: string) =>
      object(v, 'view', v === VIEW ? 'x_view' : 'x_view_2', {
        name: { en: 'View' },
        typeId: rng.pick(TYPES),
        columns: [rng.pick(FIELDS)],
        ...limited(),
      });
    const anyRole = (r: string) => {
      const rules = some(TYPES, 0.8).map((t) => [
        t,
        { ...all, fields: Object.fromEntries(some(FIELDS, 0.3).map((f) => [f, 'hidden'])) },
      ]);
      return object(r, 'role', r === ROLE ? 'x_role' : 'x_other_role', {
        ...roleBody(Object.fromEntries(rules)),
      });
    };
    /** `doc` after some operations; one `applyOps` refuses is left out. */
    const edited = (base: ConfigDoc, start: ConfigDoc, times: number): ConfigDoc => {
      let doc = start;
      for (let k = 0; k < times; k++) {
        const target = rng.pick([
          ...FIELDS,
          ...FIELDS,
          ...TYPES,
          ...PAGES,
          ...PAGES,
          ...VIEWS,
          ROLE,
        ]);
        const made = PAGES.includes(target)
          ? anyPage(target)
          : VIEWS.includes(target)
            ? anyView(target)
            : target === ROLE
              ? anyRole(target)
              : TYPES.includes(target)
                ? type(target, `x_type_${target.slice(-1)}`)
                : anyField(target);
        const there = doc.objects.some((o) => o.id === target);
        const ops: DraftOp[] = rng.chance(0.4)
          ? [{ op: 'remove', id: target }]
          : [there || target === T_OPEN || target === T_SECRET ? update(made) : add(made)];
        if (there && rng.chance(0.2)) ops[0] = { op: 'restore', id: target };
        try {
          doc = applyOps({ owner: 'tenant', layers: [layer], base, doc }, ops);
        } catch (error) {
          if (!(error instanceof ConfigFormatError)) throw error;
        }
      }
      return doc;
    };
    let gaps = 0;
    let checked = 0;
    for (let i = 0; i < 300; i++) {
      // Published: one live field per key and type, as every version has it.
      const own = new Map(some(OWN, 0.7).map((f) => [f, anyField(f)] as const));
      const byKey = new Map(
        [...own.values()].map((f) => [`${f.key} ${(f as { body: Body }).body.typeId}`, f]),
      );
      const published = [
        ...some(TYPES, 0.8).map((t) => type(t, `x_type_${t.slice(-1)}`)),
        ...byKey.values(),
        anyRole(ROLE),
        anyPage(PAGE),
        anyView(VIEW),
      ];
      const draft = edited(docOf(published), docOf(published), rng.int(10));
      const next = edited(docOf(published), draft, 1 + rng.int(8));
      const pagesOnly = rng.chance(0.4);
      const { drawn, got, wanted } = propose(() => next, {
        published,
        draft: draft.objects,
        pagesOnly,
      });
      // The gap: keys of published fields the server hides, of which the draft holds no entry.
      const listed = new Set(drawn.recordTypes.flatMap((t) => t.fields.map((f) => f.id)));
      const gone = published.filter(
        (o) =>
          o.kind === 'field' &&
          !listed.has(o.id) &&
          !draft.objects.some((d) => d.id === o.id && d.key === o.key),
      );
      const goneKeys = new Set(gone.map((o) => o.key));
      // Shown all the same: a new field with such a key, by its own id, and the word of a formula
      // that is the key of a shown field too.
      const reused = next.objects.filter(
        (o) =>
          o.kind === 'field' && goneKeys.has(o.key) && !published.some((was) => was.id === o.id),
      );
      const shownKeys = new Set(
        [...got.recordTypes.flatMap((t) => t.fields), ...reused].map((f) => f.key),
      );
      const isGap = (x: string): boolean => {
        const word = / formulas (\w+)$/.exec(x)?.[1];
        if (word !== undefined) return goneKeys.has(word) && shownKeys.has(word);
        return reused.some((f) => x.includes(f.id));
      };
      const parts = (c: ResolvedConfig): string[] => [
        ...c.recordTypes.flatMap((t) => t.fields.map((f) => `field ${t.id} ${JSON.stringify(f)}`)),
        ...c.pages.flatMap(({ id: p }) => [
          `page ${p}`,
          ...Object.entries(pageOf(c, p)).flatMap(([part, list]) =>
            (list ?? []).map((x) => `${p} ${part} ${String(x)}`),
          ),
        ]),
        ...(c.views ?? []).map((v) => `view ${JSON.stringify(v)}`),
        ...c.heldRoleIds.map((r) => `role ${r}`),
      ];
      const right = new Set(parts(wanted));
      const more = parts(got).filter((x) => !right.has(x));
      const named = more.filter(isGap);
      expect(
        more.filter((x) => !named.includes(x)),
        `run ${i}, pages only ${pagesOnly}`,
      ).toEqual([]);
      // Never a hidden field itself, by its id: only the proposal's own.
      const pagesText = JSON.stringify(got.pages);
      for (const f of gone) {
        if (JSON.stringify(wanted.pages).includes(f.id)) continue;
        expect(pagesText, `run ${i}, id of a hidden field`).not.toContain(f.id);
      }
      gaps += named.length > 0 ? 1 : 0;
      checked += more.length === 0 ? 1 : 0;
    }
    // Not empty: the gap is met, and most answers show nothing more.
    expect(gaps).toBeGreaterThan(0);
    expect(checked).toBeGreaterThan(200);
  });
});

// The server cuts its answer to the person's own access policy (`withinMember`, §5.5, §5.8): a role
// whose condition is refused for them (more colleagues than it may hold) opens nothing any more.
// The browser knows neither the policy nor the reason; it has only what the answer lists.
describe('a proposal within the access policy of one member (QU05.83)', () => {
  const [PLAIN_ROLE, TEAM_ROLE] = team.HELD as [string, string];
  const published = docOf(
    team.input.doc.objects.map((o) =>
      o.id === PLAIN_ROLE && 'body' in o
        ? ({ ...o, body: { ...o.body, grants: { 'config.publish': true } } } as ConfigObject)
        : o,
    ),
  );
  const live = effectiveConfig({ layers: [], doc: published });
  const held = rolesOf(live, team.HELD);
  const forMember = (member: PolicyUser, ops: DraftOp[], doc: ConfigDoc = published) => {
    const side = { effective: live, held, member: buildAccessPolicy(held, member) };
    const server = (d: ConfigDoc) =>
      resolvePreview({ layers: [], doc: d, features }, team.HELD, { id: member.id }, side).drawn;
    const proposed = applyOps({ owner: 'tenant', layers: [], base: published, doc }, ops);
    const drawn = server(doc);
    const input = { drawn, layers: [], doc, proposed, features, user: { id: member.id } };
    return { drawn, wanted: server(proposed), got: resolveProposed(deepFreeze(input)) };
  };
  const { DEAL, TEAM_ONLY, NAME: DEAL_NAME, AMOUNT, TEAM_FIELD, MANY, FEW } = team;
  const teamRole = (deal: Body, more: Body = {}) =>
    object(TEAM_ROLE, 'role', 'x_team', {
      name: { en: 'Team' },
      grants: {},
      rules: { [DEAL]: { ...all, ...deal }, [TEAM_ONLY]: all },
      ...more,
    });
  const asks: DraftOp[] = [
    // Every rule open to everyone, in the proposal: it opens nothing.
    update(teamRole({})),
    add(page(ROLE_PAGE, DEAL, [AMOUNT, DEAL_NAME], ['x_amount', 'x_name', 'x_team_field'])),
    add(page(id(53), TEAM_ONLY, [TEAM_FIELD], ['x_team_field'])),
    add(view(VIEW_2, 'x_amounts', AMOUNT, DEAL)),
    add(view(id(59), 'x_teams', TEAM_FIELD, TEAM_ONLY)),
    add(field(ADDED, TEAM_ONLY, 'x_added')),
  ];

  it('names nothing that only a role taken out of their policy opened', () => {
    const { drawn, wanted, got } = forMember(MANY, asks);
    expect(fieldIds(drawn, DEAL)).toEqual([DEAL_NAME]);
    expect(seen(got)).toEqual(seen(wanted));
    expect(pageOf(got, ROLE_PAGE)).toEqual({
      columns: [DEAL_NAME],
      figures: [],
      formulas: ['x_name'],
    });
    for (const hidden of [AMOUNT, TEAM_ONLY, TEAM_FIELD, 'x_amount', 'x_team_field']) {
      expect(JSON.stringify([got.recordTypes, got.views, pageOf(got, ROLE_PAGE)])).not.toContain(
        hidden,
      );
    }
    // The same proposal for a member the condition holds for: they see all of it.
    const few = forMember(FEW, asks);
    expect(seen(few.got)).toEqual(seen(few.wanted));
    expect(pageOf(few.got, ROLE_PAGE).columns).toEqual([AMOUNT, DEAL_NAME]);
    expect(fieldIds(few.got, TEAM_ONLY)).toEqual([TEAM_FIELD, ADDED]);
  });

  it('keeps such a field away when it is made again, moved, or removed in the draft', () => {
    const base = { owner: 'tenant' as const, layers: [], base: published };
    const gone = applyOps({ ...base, doc: published }, [{ op: 'remove', id: AMOUNT }]);
    const cases: [DraftOp[], ConfigDoc?][] = [
      [[{ op: 'remove', id: AMOUNT }, add(field(ADDED, DEAL, 'x_amount'))]],
      [[{ op: 'remove', id: AMOUNT }, add(field(AMOUNT, DEAL, 'x_again'))]],
      [[update(field(AMOUNT, DEAL, 'x_amount', { name: { en: 'Free' } }))]],
      [[add(field(AMOUNT, DEAL, 'x_amount'))], gone],
      [[add(page(id(53), DEAL, [AMOUNT], ['x_amount']))], gone],
    ];
    for (const [ops, doc] of cases) {
      const proposal = [...ops, add(page(ROLE_PAGE, DEAL, [DEAL_NAME, AMOUNT], ['x_amount']))];
      const { wanted, got } = forMember(MANY, proposal, doc);
      expect(seen(got)).toEqual(seen(wanted));
      expect(fieldIds(got, DEAL)).toEqual([DEAL_NAME]);
      expect(JSON.stringify(got)).not.toContain(AMOUNT);
    }
  });

  it('draws, as the server does, what is limited to such a role and a new field it alone opens', () => {
    // The role is still held (§5.5): only its rules open nothing. A new field is judged by the rules
    // of the proposal alone (§8.3), so its name is drawn, marked; no record has a value for it.
    const plain = published.objects.find((o) => o.id === PLAIN_ROLE) as { body: Body };
    const ops: DraftOp[] = [
      update(
        object(PLAIN_ROLE, 'role', 'x_plain', {
          ...plain.body,
          rules: { [DEAL]: { ...all, fields: { [AMOUNT]: 'hidden', [ADDED]: 'hidden' } } },
        }),
      ),
      add(field(ADDED, DEAL, 'x_added')),
      add(page(ROLE_PAGE, DEAL, [DEAL_NAME, AMOUNT, ADDED], [], { roles: [TEAM_ROLE] })),
    ];
    const { wanted, got } = forMember(MANY, ops);
    expect(seen(got)).toEqual(seen(wanted));
    expect(got.heldRoleIds).toEqual(team.HELD);
    expect(pageOf(got, ROLE_PAGE).columns).toEqual([DEAL_NAME, ADDED]);
    expect(got.recordTypes.flatMap((t) => t.fields).find((f) => f.id === ADDED)).toMatchObject({
      readonly: true,
      unpublished: true,
    });
  });
});

// The customer portal (§2.8, §5.13): no member holds a portal role, and a proposal is drawn for a
// member. So what names portal roles only is left out, and what names no role stays.
describe('a proposal and the roles of the customer portal (QU05.83)', () => {
  const PORTAL = id(22);
  const PORTAL_PAGE = id(53);
  const BOTH_PAGE = id(54);
  const portalRole = (more: Body = {}): ConfigObject =>
    object(PORTAL, 'role', 'x_portal', {
      name: { en: 'Customer' },
      grants: {},
      rules: { [ITEM]: all, [OTHER]: all },
      audience: 'portal',
      ...more,
    });
  const published = [...PUBLISHED, portalRole()];
  const draft = [...DRAFT.filter((o) => o.id !== PAGE_2), portalRole()];
  // Somebody with the id of a portal role among theirs: it gives a member nothing.
  const fixture: Case = { published, draft, assigned: [ROLE, PORTAL] };
  const limited = (o: ConfigObject, roles: string[]): ConfigObject =>
    ({ ...o, body: { ...(o as { body: Body }).body, roles } }) as unknown as ConfigObject;
  const pageIds = (c: ResolvedConfig) => c.pages.map((p) => p.id);
  const ask: DraftOp[] = [
    add(page(ROLE_PAGE, ITEM, [NAME, SECRET])),
    add(limited(page(PORTAL_PAGE, ITEM, [NAME]), [PORTAL])),
    add(limited(page(BOTH_PAGE, ITEM, [NAME]), [PORTAL, ROLE])),
    add(nav(NAV_2, 'x_nav_2', ROLE_PAGE)),
    add(limited(nav(id(60), 'x_nav_3', ROLE_PAGE), [PORTAL])),
    add(limited(nav(id(61), 'x_nav_4', BOTH_PAGE), [PORTAL, ROLE])),
    add(view(VIEW_2, 'x_view_2', NAME)),
    add(limited(view(id(62), 'x_view_3', NAME), [PORTAL])),
    add(limited(view(id(63), 'x_view_4', NAME), [PORTAL, ROLE])),
  ];

  it('draws what names no role or one of a member, and not what names a portal role only', () => {
    for (const pagesOnly of [false, true]) {
      const r = propose(ask, { ...fixture, pagesOnly });
      same(r);
      expect(r.got.heldRoleIds).toEqual([ROLE]);
      expect(pageIds(r.got)).toEqual(expect.arrayContaining([PAGE, ROLE_PAGE, BOTH_PAGE]));
      expect(pageIds(r.got)).not.toContain(PORTAL_PAGE);
      expect(r.got.navigation.map((n) => n.id).sort()).toEqual([NAV, NAV_2, id(61)]);
      expect(r.got.views?.map((v) => v.id)).toEqual(pagesOnly ? [VIEW] : [VIEW, VIEW_2, id(63)]);
      // The mark of a portal role is carried, for the lists of roles that leave it out.
      expect(r.got.roles.map((x) => [x.id, x.audience])).toEqual([
        [PORTAL, 'portal'],
        [ROLE, undefined],
      ]);
    }
  });

  it('holds a role no more that the proposal makes a portal role', () => {
    const rights = (more: Body) => update(role(OPEN, more));
    const only: DraftOp[] = [
      add(limited(page(ROLE_PAGE, ITEM, [NAME]), [ROLE])),
      add(limited(nav(NAV_2, 'x_nav_2', PAGE), [ROLE])),
      add(limited(view(VIEW_2, 'x_view_2', NAME), [ROLE])),
      add(field(ADDED, ITEM, 'x_added')),
      update(limitedBlock(PAGE)),
    ];
    const gone = propose([rights({ audience: 'portal' }), ...only], fixture);
    same(gone);
    expect(gone.got.heldRoleIds).toEqual([]);
    expect(pageIds(gone.got)).not.toContain(ROLE_PAGE);
    expect(JSON.stringify(gone.got)).not.toContain(ADDED);
    // `members` says what no audience says.
    const kept = propose([rights({ audience: 'members' }), ...only], fixture);
    same(kept);
    expect(pageIds(kept.got)).toContain(ROLE_PAGE);
    // In a preview of pages the roles are the published ones.
    const pagesOnly = propose([rights({ audience: 'portal' }), ...only], {
      ...fixture,
      pagesOnly: true,
    });
    same(pagesOnly);
    expect(pagesOnly.got.heldRoleIds).toEqual([ROLE]);
  });

  it('gives back nothing when the proposal undoes the audience of the draft or of a portal role', () => {
    const made = draft.map((o) => (o.id === ROLE ? role(OPEN, { audience: 'portal' }) : o));
    const only = add(limited(page(ROLE_PAGE, ITEM, [NAME]), [ROLE, PORTAL]));
    for (const ops of [
      // The server would hold the role again; the browser cannot know that it was assigned.
      [update(role(OPEN)), only],
      [update(portalRole({ audience: 'members' })), only],
      [{ op: 'remove', id: PORTAL } as DraftOp, only],
    ]) {
      const { drawn, got } = propose(ops, { ...fixture, draft: made });
      expect(drawn.heldRoleIds).toEqual([]);
      expect(got.heldRoleIds).toEqual([]);
      expect(pageIds(got)).not.toContain(ROLE_PAGE);
    }
  });

  it('gives no data source for a role that is published as a portal role', () => {
    const mayWrite = { grants: { 'config.publish': true, 'config.edit.workflows': true } };
    const source = (roles?: string[]) =>
      object(id(80), 'data_source', 'x_rows', {
        name: { en: 'Rows' },
        kind: 'connector',
        connectionKey: 'c',
        operation: 'o',
        input: {},
        params: [],
        rows: { format: 'json', pointer: '' },
        columns: [{ key: 'one', name: { en: 'One' }, type: 'text', from: '/one' }],
        ...(roles === undefined ? {} : { roles }),
      });
    const own = [...PUBLISHED.filter((o) => o.id !== ROLE), role(closed, mayWrite), source()];
    // The draft calls the portal role a member's, so it is held there, but not as published.
    const r = propose([update(source([PORTAL]))], {
      published: [...own, portalRole()],
      draft: [...own, portalRole({ audience: 'members' })],
      assigned: [ROLE, PORTAL],
    });
    expect(r.drawn.heldRoleIds).toEqual([ROLE, PORTAL]);
    expect(r.drawn.dataSources).toHaveLength(1);
    expect(r.wanted).not.toHaveProperty('dataSources');
    same(r);
  });

  it('draws nothing on an answer that was made as portal roles', () => {
    const live = effectiveConfig({ layers: [layer], doc: docOf(published) });
    const viewed = rolesOf(live, [PORTAL], undefined, 'portal');
    const side = { effective: live, held: rolesOf(live, [ROLE]), viewed };
    const doc = docOf(draft);
    const asPortal = (d: ConfigDoc) =>
      resolvePreview({ layers: [layer], doc: d, features }, [PORTAL], user, side, {
        audience: 'portal',
      }).drawn;
    const proposed = applyOps(
      { owner: 'tenant', layers: [layer], base: docOf(published), doc },
      ask,
    );
    // The portal shows its own pages only; the rules of a member would add every page without roles.
    const drawn = asPortal(doc);
    expect(drawn.heldRoleIds).toEqual([PORTAL]);
    expect(pageIds(asPortal(proposed))).toEqual([PORTAL_PAGE, BOTH_PAGE]);
    const got = resolveProposed({ drawn, layers: [layer], doc, proposed, features, user });
    expect(got).toEqual({
      recordTypes: [],
      navigation: [],
      pages: [],
      roles: [],
      heldRoleIds: [],
      grants: drawn.grants,
    });
    // Nor for a person without any right to configure, who has no preview.
    const none = { ...propose(ask, fixture).drawn, grants: drawn.grants };
    expect(
      resolveProposed({ drawn: none, layers: [layer], doc, proposed, features, user }).pages,
    ).toEqual([]);
  });

  it('refuses an audience it does not know, as the server does', () => {
    const odd = docOf(draft.map((o) => (o.id === ROLE ? role(OPEN, { audience: 'guests' }) : o)));
    const { drawn } = propose(ask, fixture);
    const input = { drawn, layers: [layer], doc: docOf(draft), features, user };
    expect(() => resolveProposed({ ...input, proposed: odd })).toThrow(ConfigFormatError);
    expect(() => propose(() => odd, fixture)).toThrow(ConfigFormatError);
  });
});

// Review TUI05-fable-1. A field is hidden when every held role that reads its type hides it
// (permissions.md §2.3), so a role that comes back can hide what the roles held without it show:
// where none of them reads the type. The server would hold such a role when it is assigned; the
// browser cannot know whether it is.
describe('a role the proposal brings back (QU05.83)', () => {
  const T_ROLE = id(23);
  const hidesNew = { [ITEM]: { ...all, fields: { [NEW]: 'hidden' } } };
  /** Of the template: reads items, without the field that only the draft has. */
  const reader = object(T_ROLE, 'role', 't_reader', {
    name: { en: 'Reader' },
    grants: {},
    rules: hidesNew,
  });
  const layers: ConfigLayer[] = [{ ...layer, doc: docOf([...layer.doc.objects, reader]) }];
  /** Makes items without reading them, so no rule of it hides a field. */
  const maker = role({ [ITEM]: { read: { allow: false }, create: allow } });
  const published = [...PUBLISHED.filter((o) => o.id !== ROLE), maker];
  /** The draft took the template's role out of the workspace. */
  const removed = {
    id: T_ROLE,
    kind: 'role',
    key: 't_reader',
    rev: 1,
    base: { layer: TEMPLATE, rev: 1 },
    removed: true,
  } as ConfigObject;
  const draft = [
    ...published,
    removed,
    field(NEW, ITEM, 'x_new'),
    page(PAGE_2, ITEM, [NAME, NEW], ['x_new']),
  ];
  const fixture: Case = { published, draft, layers, assigned: [ROLE, T_ROLE] };

  it('draws no field of the draft that such a role hides, as the server', () => {
    const r = propose([{ op: 'restore', id: T_ROLE }], fixture);
    // Without the role, the one that is left shows the field: the server drew it for the draft.
    expect(r.drawn.heldRoleIds).toEqual([ROLE]);
    expect(fieldIds(r.drawn)).toContain(NEW);
    expect(pageOf(r.drawn, PAGE_2)).toEqual({
      columns: [NAME, NEW],
      figures: [NAME],
      formulas: ['x_new'],
    });
    // With it again, the server would not.
    expect(r.wanted.heldRoleIds).toEqual([ROLE, T_ROLE]);
    expect(fieldIds(r.wanted)).not.toContain(NEW);
    expect(pageOf(r.wanted, PAGE_2)).toEqual({ columns: [NAME], figures: [NAME], formulas: [] });
    // The browser does not know that the person holds it, and draws as if they did.
    expect(r.got.heldRoleIds).toEqual([ROLE]);
    expect(r.got.recordTypes).toEqual(r.wanted.recordTypes);
    expect(pageOf(r.got, PAGE_2)).toEqual(pageOf(r.wanted, PAGE_2));
    expect(JSON.stringify(r.got.pages)).not.toContain(NEW);
  });

  it('so too when the person does not hold it: less than the server, never more', () => {
    const r = propose([{ op: 'restore', id: T_ROLE }], { ...fixture, assigned: [ROLE] });
    expect(fieldIds(r.wanted)).toContain(NEW);
    expect(fieldIds(r.got)).not.toContain(NEW);
  });

  it('draws the field while the role stays away, also beside a role of the draft that is not held', () => {
    const more = [add(page(ROLE_PAGE, ITEM, [NAME, NEW], ['x_new']))];
    const kept = propose(more, fixture);
    same(kept);
    expect(fieldIds(kept.got)).toContain(NEW);
    // The server's answer for the draft says that the person does not hold this one.
    const other = object(OTHER_ROLE, 'role', 'x_other_role', roleBody(hidesNew));
    const beside = propose(more, { ...fixture, draft: [...draft, other] });
    same(beside);
    expect(fieldIds(beside.got)).toContain(NEW);
  });

  it('draws it when a held role reads the type and shows it, whatever the role that is back hides', () => {
    const reads = role({ [ITEM]: all });
    const open = (objects: ConfigObject[]) => objects.map((o) => (o.id === ROLE ? reads : o));
    const r = propose([{ op: 'restore', id: T_ROLE }], {
      ...fixture,
      published: open(published),
      draft: open(draft),
    });
    expect(r.wanted.heldRoleIds).toEqual([ROLE, T_ROLE]);
    expect(fieldIds(r.wanted)).toContain(NEW);
    expect(r.got.recordTypes).toEqual(r.wanted.recordTypes);
    expect(pageOf(r.got, PAGE_2)).toEqual(pageOf(r.wanted, PAGE_2));
  });

  it('counts a new role too: an id says nothing about who is assigned', () => {
    const fresh = [add(object(OTHER_ROLE, 'role', 'x_other_role', roleBody(hidesNew)))];
    // Assigned under that id already: the server would hold it.
    const held = propose(fresh, { ...fixture, assigned: [ROLE, OTHER_ROLE] });
    expect(held.wanted.heldRoleIds).toEqual([ROLE, OTHER_ROLE]);
    expect(fieldIds(held.wanted)).not.toContain(NEW);
    expect(fieldIds(held.got)).not.toContain(NEW);
    expect(pageOf(held.got, PAGE_2)).toEqual(pageOf(held.wanted, PAGE_2));
    // Not assigned: less than the server, never more.
    const free = propose(fresh, fixture);
    expect(fieldIds(free.wanted)).toContain(NEW);
    expect(fieldIds(free.got)).not.toContain(NEW);
  });

  it('counts a role that is a member role again as one that may be held', () => {
    // Published as a member role and assigned; the draft made it a role of the portal.
    const other = (more: Body = {}) =>
      object(OTHER_ROLE, 'role', 'x_other_role', { ...roleBody(hidesNew), grants: {}, ...more });
    const made = [
      ...published,
      other({ audience: 'portal' }),
      field(NEW, ITEM, 'x_new'),
      page(PAGE_2, ITEM, [NAME, NEW], ['x_new']),
    ];
    const r = propose([update(other())], {
      published: [...published, other()],
      draft: made,
      assigned: [ROLE, OTHER_ROLE],
    });
    expect(r.drawn.heldRoleIds).toEqual([ROLE]);
    expect(fieldIds(r.drawn)).toContain(NEW);
    expect(fieldIds(r.wanted)).not.toContain(NEW);
    expect(fieldIds(r.got)).not.toContain(NEW);
    expect(pageOf(r.got, PAGE_2)).toEqual(pageOf(r.wanted, PAGE_2));
  });
});

// Review TUI05-fable-1: the guard that no test held (a fault planted there passed all of them). A
// person who may not publish is drawn no field of the proposal, so the key of a new one explains no
// word of a formula: it may be the key of a hidden field that the draft removed without a trace.
describe('a new field of the proposal and the words of a formula, pages only (QU05.83)', () => {
  it('keeps no formula for the key of a new field of a new type', () => {
    const draft = DRAFT.filter((o) => o.id !== SECRET);
    const ops = [
      add(type(NEW_TYPE, 'x_new_type')),
      add(field(ADDED, NEW_TYPE, 'x_secret')),
      update(role({ ...OPEN, [NEW_TYPE]: all })),
      add(page(ROLE_PAGE, NEW_TYPE, [ADDED], ['x_secret', 'x_name'])),
    ];
    const r = propose(ops, { draft, pagesOnly: true });
    // The server knows the published field of that key, and that it is hidden.
    expect(pageOf(r.wanted, ROLE_PAGE)).toEqual({
      columns: [ADDED],
      figures: [ADDED],
      formulas: ['x_name'],
    });
    expect(pageOf(r.got, ROLE_PAGE)).toEqual(pageOf(r.wanted, ROLE_PAGE));
  });
});
