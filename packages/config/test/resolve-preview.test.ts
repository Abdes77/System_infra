// `resolvePreview` (configuration.md §8.3): of a draft, the configuration the server works with
// (`config`) names no field only the draft has; what is drawn (`drawn`) has them, marked and bare,
// with the views that name them, and never a published field that is hidden or was moved. The pages
// of both name the drawn fields only the draft has, and no field the published policy hides. A page
// left empty, and a way to a page these roles do not get, are gone as for them (TUI10S06b).
import { describe, expect, it } from 'vitest';
import {
  type ConfigInput,
  type ConfigObject,
  effectiveConfig,
  resolveConfig,
  rolesOf,
} from '../src/index.ts';
import { pagesAsStored, resolvePreview } from '../src/resolve.ts';

const id = (n: number): string => `0190f420-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ITEM = id(1);
const OTHER = id(2);
const DRAFT_TYPE = id(3);
const NAME = id(10);
const SECRET = id(11);
const OTHER_NAME = id(12);
const NEW = id(13);
const NEW_HIDDEN = id(14);
const NEW_FORMULA = id(15);
const ROLE = id(20);
const VIEW_NAME = id(30);
const VIEW_NEW = id(31);
const VIEW_HIDDEN = id(32);
const user = { id: id(99) };
const allow = { allow: true };
const all = { read: allow, create: allow, update: allow, delete: allow };

type Hide = Record<string, 'hidden'>;
const type = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: key }, storage: 'json' },
});
const field = (objectId: string, typeId: string, key: string, more = {}): ConfigObject => ({
  id: objectId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId, type: 'text', name: { en: key }, order: 5, ...more },
});
const role = (fields: Hide, more = {}): ConfigObject => ({
  id: ROLE,
  kind: 'role',
  key: 'x_role',
  rev: 1,
  body: { name: { en: 'Role' }, grants: {}, rules: { [ITEM]: { ...all, fields }, ...more } },
});
const view = (objectId: string, key: string, column: string): ConfigObject => ({
  id: objectId,
  kind: 'view',
  key,
  rev: 1,
  body: { name: { en: key }, typeId: ITEM, columns: [column] },
});
const stack = (objects: ConfigObject[]): ConfigInput => ({
  layers: [],
  doc: { schemaVersion: 1, objects },
  features: ['views.core'],
});

const base = [type(ITEM, 'x_item'), type(OTHER, 'x_other'), field(NAME, ITEM, 'x_name')];
const published = stack([
  ...base,
  field(SECRET, ITEM, 'x_secret'),
  field(OTHER_NAME, OTHER, 'x_other_name'),
  role({ [SECRET]: 'hidden' }),
]);
const preview = (draft: ConfigObject[]) => {
  const effective = effectiveConfig(published);
  return resolvePreview(stack(draft), [ROLE], user, {
    effective,
    held: rolesOf(effective, [ROLE]),
  });
};
const viewIds = (views: { id: string }[] | undefined) => (views ?? []).map((v) => v.id);

describe('resolvePreview', () => {
  const { config, drawn } = preview([
    ...base,
    // Shown by the draft's role, and moved to the other type: a published id, never added.
    field(SECRET, ITEM, 'x_secret'),
    field(OTHER_NAME, ITEM, 'x_other_name'),
    field(NEW, ITEM, 'x_new', { order: 1, required: true, indexed: true, unique: true }),
    field(NEW_HIDDEN, ITEM, 'x_new_hidden'),
    field(NEW_FORMULA, ITEM, 'x_new_formula', {
      order: 9,
      computed: { formula: 'x_secret' },
    }),
    type(DRAFT_TYPE, 'x_draft_type'),
    field(id(40), DRAFT_TYPE, 'x_draft_name'),
    field(id(41), OTHER, 'x_not_seen'),
    role({ [NEW_HIDDEN]: 'hidden' }, { [OTHER]: all, [DRAFT_TYPE]: all }),
    view(VIEW_NAME, 'x_view_a', NAME),
    view(VIEW_NEW, 'x_view_b', NEW),
    view(VIEW_HIDDEN, 'x_view_c', NEW_HIDDEN),
  ]);

  it('keeps the configuration of the server without the fields only the draft has', () => {
    const live = resolveConfig(published, [ROLE], user);
    expect(config.recordTypes).toEqual(live.recordTypes);
    expect(config.recordTypes[0]?.fields.map((f) => f.id)).toEqual([NAME]);
    expect(viewIds(config.views)).toEqual([VIEW_NAME]);
  });

  it('draws them in their order, bare, read-only and marked, and the views that name them', () => {
    const [item, ...others] = drawn.recordTypes;
    expect(others).toEqual([]);
    const bare = { typeId: ITEM, type: 'text', readonly: true, unpublished: true };
    expect(item?.fields).toEqual([
      { ...bare, id: NEW, key: 'x_new', name: { en: 'x_new' }, order: 1 },
      config.recordTypes[0]?.fields[0],
      { ...bare, id: NEW_FORMULA, key: 'x_new_formula', name: { en: 'x_new_formula' }, order: 9 },
    ]);
    expect(viewIds(drawn.views)).toEqual([VIEW_NAME, VIEW_NEW]);
    expect({ ...drawn, recordTypes: [], views: [] }).toEqual({
      ...config,
      recordTypes: [],
      views: [],
    });
  });

  it('draws no field that makes a hidden published field again under another id', () => {
    const again = (key: string) =>
      preview([...base, field(NEW, ITEM, key), role({})]).drawn.recordTypes[0]?.fields;
    expect(again('x_secret')?.map((f) => f.id)).toEqual([NAME]);
    // Control: the key of a field of another type, or of a field that is shown, is no hidden one.
    expect(again('x_other_name')?.map((f) => f.id)).toEqual([NAME, NEW]);
    const replaced = preview([type(ITEM, 'x_item'), field(NEW, ITEM, 'x_name'), role({})]);
    expect(replaced.drawn.recordTypes[0]?.fields.map((f) => f.id)).toEqual([NAME, NEW]);
  });

  it('draws none for a type the draft no longer shows to the drawn roles', () => {
    const closed = preview([
      ...base,
      field(NEW, ITEM, 'x_new'),
      { ...role({}), body: { name: { en: 'Role' }, grants: {}, rules: {} } } as ConfigObject,
    ]);
    expect(closed.drawn.recordTypes).toEqual(closed.config.recordTypes);
  });
});

// The merge of TS10AS15 (§5.9: no page names a hidden field) with the preview of the published
// record side (§8.3): what a page of a preview may name.
describe('the pages of a preview', () => {
  const PAGE = id(50);
  const block = (n: number, type: string, settings: Record<string, unknown>) => ({
    id: id(n),
    type,
    v: 1,
    settings,
  });
  /** A draft page with a list on `typeId` showing `fields`, and one print value per formula. */
  const page = (typeId: string, fields: string[], formulas: string[] = []): ConfigObject =>
    ({
      id: PAGE,
      kind: 'page',
      key: 'x_page',
      rev: 1,
      body: {
        title: { en: 'Page' },
        params: [],
        vars: [],
        root: {
          ...block(51, 'stack', {}),
          children: [
            block(52, 'list', { typeId, columns: fields.map((field) => ({ field })) }),
            ...formulas.map((formula, i) => block(60 + i, 'print.value', { formula })),
          ],
        },
      },
    }) as unknown as ConfigObject;
  type Result = ReturnType<typeof preview>;
  type Pages = Result['drawn']['pages'];
  const settings = (pages: Pages) =>
    (pages.find((p) => p.id === PAGE)?.root.children ?? []).map((n) => n.settings);
  /** The fields the list of the page shows, and the formulas left on it. */
  const named = (pages: Pages) => {
    const [list, ...values] = settings(pages);
    return {
      columns: (list?.columns as { field: string }[] | undefined)?.map((c) => c.field),
      formulas: values.map((v) => v.formula),
    };
  };
  const RENAMED = id(16);
  const DRAFT_NAME = id(40);
  const DRAFT_CLOSED = id(41);
  const NOT_SEEN = id(42);
  const draft = [
    ...base,
    // The draft's role shows the hidden field and opens the other type: neither counts.
    field(SECRET, ITEM, 'x_secret'),
    field(OTHER_NAME, OTHER, 'x_other_name'),
    field(NOT_SEEN, OTHER, 'x_not_seen'),
    field(NEW, ITEM, 'x_new'),
    field(NEW_HIDDEN, ITEM, 'x_new_hidden'),
    type(DRAFT_TYPE, 'x_draft_type'),
    field(DRAFT_NAME, DRAFT_TYPE, 'x_draft_name'),
    field(DRAFT_CLOSED, DRAFT_TYPE, 'x_draft_closed'),
    role(
      { [NEW_HIDDEN]: 'hidden' },
      { [OTHER]: all, [DRAFT_TYPE]: { ...all, fields: { [DRAFT_CLOSED]: 'hidden' } } },
    ),
  ];
  const both = (r: Result, check: (pages: Pages) => void) => {
    check(r.config.pages);
    check(r.drawn.pages);
  };

  it('name a field only the draft has that is drawn, by id and by key, and no other of the type', () => {
    const r = preview([
      ...draft,
      page(ITEM, [NAME, NEW, NEW_HIDDEN, SECRET], ['x_name', 'x_new', 'x_new_hidden', 'x_secret']),
    ]);
    expect(r.drawn.recordTypes[0]?.fields.map((f) => f.id)).toEqual([NAME, NEW]);
    both(r, (pages) =>
      expect(named(pages)).toEqual({ columns: [NAME, NEW], formulas: ['x_name', 'x_new'] }),
    );
  });

  it('name no field the published policy hides, whatever the draft says of it', () => {
    const gone = (r: Result, ...texts: string[]) =>
      both(r, (pages) => {
        expect(named(pages)).toEqual({ columns: [NAME], formulas: ['x_name'] });
        for (const text of texts) expect(JSON.stringify(pages)).not.toContain(text);
      });
    const shown = page(ITEM, [NAME, SECRET], ['x_name', 'x_secret']);
    const renamed = page(ITEM, [NAME, SECRET], ['x_name', 'x_secret', 'x_renamed']);
    // Shown by the draft's role; renamed there; moved to a type only the draft has; no longer in
    // the draft at all; made again under another id.
    gone(preview([...draft, shown]), SECRET, 'x_secret');
    const without = draft.filter((o) => o.id !== SECRET);
    gone(
      preview([...without, field(SECRET, ITEM, 'x_renamed'), renamed]),
      SECRET,
      'x_secret',
      'x_renamed',
    );
    gone(preview([...without, field(SECRET, DRAFT_TYPE, 'x_secret'), shown]), SECRET, 'x_secret');
    gone(preview([...without, page(ITEM, [NAME, SECRET], ['x_name', 'x_secret'])]), SECRET);
    gone(
      preview([
        ...without,
        field(RENAMED, ITEM, 'x_secret'),
        page(ITEM, [NAME, SECRET, RENAMED], ['x_name', 'x_secret']),
      ]),
      SECRET,
      RENAMED,
      'x_secret',
    );
  });

  it('name no field of a type the published policy closes, one only the draft has included', () => {
    // The list lost every column, so it goes (§5.9), as the value over the field's key does.
    const r = preview([...draft, page(OTHER, [OTHER_NAME, NOT_SEEN], ['x_other_name'])]);
    both(r, (pages) => {
      expect(pages.map((p) => p.id)).toEqual([PAGE]);
      expect(settings(pages)).toEqual([]);
    });
    // The same on a type only the draft has, when the draft hides the one field from the roles.
    both(preview([...draft, page(DRAFT_TYPE, [DRAFT_CLOSED])]), (pages) =>
      expect(settings(pages)).toEqual([]),
    );
  });

  it('keep a block on a type only the draft has, with the fields the draft shows', () => {
    const r = preview([...draft, page(DRAFT_TYPE, [DRAFT_NAME, DRAFT_CLOSED], ['x_draft_name'])]);
    both(r, (pages) =>
      expect(named(pages)).toEqual({ columns: [DRAFT_NAME], formulas: ['x_draft_name'] }),
    );
    // It stays a type the user cannot read: it is in no record type of either answer.
    for (const { recordTypes } of [r.config, r.drawn]) {
      expect(recordTypes.map((t) => t.id)).toEqual([ITEM]);
    }
  });

  it('keep a field the published policy shows, also when the draft hides or drops it', () => {
    const wanted = { columns: [NAME], formulas: ['x_name'] };
    const p = page(ITEM, [NAME], ['x_name']);
    both(preview([...base, role({ [NAME]: 'hidden' }), p]), (pages) =>
      expect(named(pages)).toEqual(wanted),
    );
    both(preview([type(ITEM, 'x_item'), role({}), p]), (pages) =>
      expect(named(pages)).toEqual(wanted),
    );
  });

  it('as roles, name neither a field hidden from the user nor one hidden from those roles', () => {
    const VIEWED = id(21);
    const HELD = id(22);
    const OPEN = id(17);
    const roleOf = (objectId: string, fields: Hide): ConfigObject =>
      ({ ...role(fields), id: objectId, key: `x_role_${objectId.slice(-2)}` }) as ConfigObject;
    const live = effectiveConfig(
      stack([
        ...base,
        field(SECRET, ITEM, 'x_secret'),
        field(OPEN, ITEM, 'x_open'),
        roleOf(HELD, { [SECRET]: 'hidden' }),
        roleOf(VIEWED, { [OPEN]: 'hidden' }),
      ]),
    );
    const r = resolvePreview(
      stack([
        ...base,
        field(SECRET, ITEM, 'x_secret'),
        field(OPEN, ITEM, 'x_open'),
        field(NEW, ITEM, 'x_new'),
        roleOf(HELD, {}),
        roleOf(VIEWED, {}),
        page(ITEM, [NAME, SECRET, OPEN, NEW], ['x_secret', 'x_open', 'x_new']),
      ]),
      [VIEWED],
      user,
      { effective: live, held: rolesOf(live, [HELD]), viewed: rolesOf(live, [VIEWED]) },
    );
    both(r, (pages) => expect(named(pages)).toEqual({ columns: [NAME, NEW], formulas: ['x_new'] }));
  });

  it('are kept as stored on the server alone, for the print templates', () => {
    const stored = page(ITEM, [NAME, SECRET], ['x_secret']);
    const r = preview([...draft, stored]);
    for (const answer of [r.config, r.drawn]) {
      expect(named([...pagesAsStored(answer)])).toEqual({
        columns: [NAME, SECRET],
        formulas: ['x_secret'],
      });
      expect(JSON.stringify(answer)).not.toContain(SECRET);
    }
  });
});

// §5.6, at its end (step TUI10S06b), in a preview: a page of which nothing to see is left and a
// button to a page the drawn roles do not get are gone, a page only the draft has counts as there.
describe('the pages left empty and the ways to them, in a preview', () => {
  const VIEWED = id(21);
  const [WAYS, EMPTIED, CLOSED, NEW_PAGE] = [id(70), id(71), id(72), id(73)];
  const node = (n: number, type: string, settings: object, more: object = {}) => ({
    id: id(n),
    type,
    v: 1,
    settings,
    ...more,
  });
  const list = (n: number, column: string, more: object = {}) =>
    node(n, 'list', { typeId: ITEM, columns: [{ field: column }] }, more);
  const blank = (n: number, children: object[]) =>
    node(n, 'text', { text: { en: '' } }, { children });
  const button = (n: number, pageId: string) =>
    node(n, 'button', { label: { en: 'Go' } }, { on: { click: { do: 'openPage', pageId } } });
  const pageOf = (objectId: string, key: string, root: object, more: object = {}) =>
    ({
      id: objectId,
      kind: 'page',
      key,
      rev: 1,
      body: { title: { en: key }, params: [], vars: [], root, ...more },
    }) as unknown as ConfigObject;
  const entry = (n: number, pageId: string) =>
    ({
      id: id(n),
      kind: 'nav_item',
      key: `x_entry_${n}`,
      rev: 1,
      body: { label: { en: 'Go' }, order: n, pageId },
    }) as ConfigObject;
  const viewed = (more: object = {}): ConfigObject => ({
    id: VIEWED,
    kind: 'role',
    key: 'x_viewed',
    rev: 1,
    body: {
      name: { en: 'Viewed' },
      grants: {},
      rules: { [ITEM]: { ...all, fields: { [NAME]: 'hidden' } } },
      ...more,
    } as never,
  });
  const ways = blank(80, [button(81, EMPTIED), button(82, CLOSED), button(83, NEW_PAGE)]);
  const drafted = [
    ...base,
    role({}),
    viewed({ homePageId: EMPTIED }),
    pageOf(WAYS, 'x_ways', ways),
    pageOf(EMPTIED, 'x_emptied', blank(84, [list(85, NAME)])),
    pageOf(CLOSED, 'x_closed', list(86, 'id'), { roles: [ROLE] }),
    // Only the draft has this page.
    pageOf(NEW_PAGE, 'x_new_page', list(87, 'id')),
    entry(90, EMPTIED),
    entry(91, NEW_PAGE),
  ];
  const live = effectiveConfig(stack([...base, role({}), viewed()]));
  const held = rolesOf(live, [ROLE]);
  const keys = (r: { pages: { key: string }[] }) => r.pages.map((p) => p.key);

  it('"View as" shows what the role gets: neither the page, its entry and home page, nor a button to it', () => {
    const { config, drawn } = resolvePreview(stack(drafted), [VIEWED], user, {
      effective: live,
      held,
      viewed: rolesOf(live, [VIEWED]),
    });
    for (const r of [config, drawn]) {
      expect(keys(r)).toEqual(['x_new_page', 'x_ways']);
      expect(r.pages.find((p) => p.id === WAYS)?.root.children).toEqual([button(83, NEW_PAGE)]);
      expect(r.navigation.map((i) => i.key)).toEqual(['x_entry_91']);
      expect(r.homePageId).toBeUndefined();
      for (const gone of [EMPTIED, CLOSED]) expect(JSON.stringify(r)).not.toContain(gone);
      expect(pagesAsStored(r).map((p) => p.key)).toEqual(['x_emptied', 'x_new_page', 'x_ways']);
    }
  });

  it('the own preview keeps every page and button, one to a page only the draft has too', () => {
    const { drawn } = resolvePreview(stack(drafted), [ROLE], user, { effective: live, held });
    expect(keys(drawn)).toEqual(['x_closed', 'x_emptied', 'x_new_page', 'x_ways']);
    expect(drawn.pages.find((p) => p.id === WAYS)?.root).toEqual(ways);
  });

  it('a draft that takes the target away takes the button with it, and the page left empty so', () => {
    const only = pageOf(WAYS, 'x_ways', blank(80, [button(82, CLOSED)]));
    const objects = drafted.map((o) => (o.id === WAYS ? only : o));
    const asRole = resolvePreview(stack(objects), [VIEWED], user, {
      effective: live,
      held,
      viewed: rolesOf(live, [VIEWED]),
    });
    expect(keys(asRole.drawn)).toEqual(['x_new_page']);
  });

  // TUI10S06d: the slot of a tab, and a print button to one template.
  const [SHEET, OPEN_SHEET, OVER_PAY] = [id(74), id(75), id(76)];
  const print = (n: number, templatePageId: string) =>
    node(n, 'print.button', { typeId: ITEM, templatePageId, label: { en: `Print ${n}` } });
  const kept = list(102, 'id');
  const inSlot = node(103, 'text', { text: { en: 'Words of the slot' } });
  const tabsOf = (tabs: object[], slots: object) => node(101, 'tabs', { tabs }, { slots });
  const [first, second] = [
    { id: 'one', label: { en: 'One' } },
    { id: 'two', label: { en: 'Two {= x_secret }' } },
  ];
  const sheets = blank(100, [
    tabsOf([first, second], { one: [kept], two: [inSlot] }),
    print(104, SHEET),
    print(105, OPEN_SHEET),
    print(106, OVER_PAY),
  ]);
  const sheet = (n: number) => node(n, 'print.document', { typeId: ITEM }, { slots: { body: [] } });
  const printing = [
    // Hidden by the published roles alone: the draft's own rules would show it.
    ...base,
    role({}),
    viewed({}),
    field(SECRET, ITEM, 'x_secret'),
    pageOf(WAYS, 'x_ways', sheets),
    pageOf(SHEET, 'x_sheet', sheet(110), { roles: [ROLE] }),
    pageOf(OPEN_SHEET, 'x_open_sheet', sheet(111)),
    pageOf(OVER_PAY, 'x_over_pay', sheet(112), { title: { en: '{= x_secret }' } }),
  ];
  const ruled = effectiveConfig(
    stack([...base, field(SECRET, ITEM, 'x_secret'), role({ [SECRET]: 'hidden' }), viewed()]),
  );
  const ruledHeld = rolesOf(ruled, [ROLE]);
  const root = (r: { pages: { id: string; root: unknown }[] }) =>
    r.pages.find((p) => p.id === WAYS)?.root;

  it('"View as" holds neither the slot of a tab that went nor a print button to a sheet of others', () => {
    const { config, drawn } = resolvePreview(stack(printing), [VIEWED], user, {
      effective: ruled,
      held: ruledHeld,
      viewed: rolesOf(ruled, [VIEWED]),
    });
    for (const r of [config, drawn]) {
      expect(root(r)).toStrictEqual({
        ...sheets,
        children: [tabsOf([first], { one: [kept] }), print(105, OPEN_SHEET), print(106, OVER_PAY)],
      });
      const answer = JSON.stringify(r);
      for (const gone of [SHEET, 'Print 104', 'Words of the slot', 'x_secret']) {
        expect(answer).not.toContain(gone);
      }
      expect(root({ pages: [...pagesAsStored(r)] })).toEqual(sheets);
    }
  });

  it('the own preview loses the slot by the published rule and keeps every print button', () => {
    const { drawn } = resolvePreview(stack(printing), [ROLE], user, {
      effective: ruled,
      held: ruledHeld,
    });
    expect(root(drawn)).toStrictEqual({
      ...sheets,
      children: [tabsOf([first], { one: [kept] }), ...(sheets.children as object[]).slice(1)],
    });
  });
});
