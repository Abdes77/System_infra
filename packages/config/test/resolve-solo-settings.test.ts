// The settings of a block that go alone when their field is hidden (configuration.md §5.9, step
// TS10AS20; the list is `src/solo-settings.ts`): the member is left out, and the block, its page
// and its navigation item stay. Everything else keeps the general rule: a hidden field named
// where no array element can go removes the node, and with the root the page. No page holds the
// hidden id either way.
import { describe, expect, it } from 'vitest';
import {
  type BlockNode,
  type ConfigInput,
  type ConfigObject,
  type ResolvedConfig,
  resolveConfig,
} from '../src/index.ts';
import { pagesAsStored } from '../src/resolve.ts';

const id = (n: number): string => `0190f520-0000-7000-8000-${String(n).padStart(12, '0')}`;
const DEAL = id(1);
const NAME = id(10);
const STAGE = id(11);
const CLOSE = id(12);
const OTHER = id(13);
const SECRET = id(14);
const SECRET_KEY = 'x_secret';
const ROLE = { clerk: id(20), admin: id(21) };
const PAGE = id(30);
const NAV = id(31);
const user = { id: id(99) };
const allow = { allow: true };
const all = { read: allow, create: allow, update: allow, delete: allow };

const object = (objectId: string, kind: string, key: string, body: object): ConfigObject =>
  ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;
const field = (fieldId: string, key: string, type: string): ConfigObject =>
  object(fieldId, 'field', key, { typeId: DEAL, name: { en: key }, order: 1, type });
const block = (type: string, settings: unknown, more = {}): BlockNode =>
  ({ id: id(40), type, v: 1, settings, ...more }) as BlockNode;

/** A stack whose one page has `root` as its root; the clerk may not read `SECRET` (a field rule). */
const inputOf = (root: BlockNode): ConfigInput => ({
  layers: [
    {
      templateId: id(98),
      version: 1,
      doc: {
        schemaVersion: 2,
        objects: [
          object(DEAL, 'record_type', 'deal', {
            name: { en: 'Deal' },
            pluralName: { en: 'Deals' },
            storage: 'json',
          }),
          field(NAME, 'name', 'text'),
          field(STAGE, 'stage', 'text'),
          field(CLOSE, 'close', 'date'),
          field(OTHER, 'other', 'number'),
          field(SECRET, SECRET_KEY, 'number'),
          object(ROLE.clerk, 'role', 'clerk', {
            name: { en: 'Clerk' },
            grants: {},
            rules: { [DEAL]: { ...all, fields: { [SECRET]: 'hidden' } } },
            homePageId: PAGE,
          }),
          object(ROLE.admin, 'role', 'admin', {
            name: { en: 'Admin' },
            grants: {},
            rules: { [DEAL]: all },
          }),
          object(PAGE, 'page', 'x_page', {
            title: { en: 'Page' },
            params: [],
            vars: [],
            root,
          }),
          object(NAV, 'nav_item', 'x_nav', { label: { en: 'Go' }, order: 1, pageId: PAGE }),
        ],
      },
    },
  ],
  doc: { schemaVersion: 2, objects: [] },
  features: ['core'],
});

/** Resolves for the clerk and proves what holds in every case, whatever the block loses. */
function forClerk(root: BlockNode): { result: ResolvedConfig; root: BlockNode | undefined } {
  const input = inputOf(root);
  const before = JSON.stringify(input);
  const result = resolveConfig(input, [ROLE.clerk], user);
  expect(JSON.stringify(result).toLowerCase()).not.toContain(SECRET);
  expect(JSON.stringify(input)).toBe(before);
  // The print path still reads the page as stored, and who may read the field gets it whole.
  expect(pagesAsStored(result).map((p) => p.root)).toEqual([root]);
  const admin = resolveConfig(input, [ROLE.admin], user);
  expect(admin.pages.map((p) => p.root)).toEqual([root]);
  return { result, root: result.pages.find((p) => p.id === PAGE)?.root };
}

const board = (more: object, settings: object = {}): BlockNode =>
  block('board', {
    typeId: DEAL,
    columnFieldId: STAGE,
    titleFieldId: NAME,
    ...settings,
    ...more,
  });
const source = (more: object = {}) => ({ typeId: DEAL, startFieldId: CLOSE, ...more });
const calendar = (...sources: object[]): BlockNode =>
  block('calendar', { sources, view: 'month', allowMove: true });

describe('a listed optional setting that names a hidden field goes alone (§5.9)', () => {
  it.each([
    ['board sumFieldId', board({ sumFieldId: SECRET }), board({})],
    [
      'calendar titleFieldId of a source',
      calendar(source({ titleFieldId: SECRET, colorFieldId: STAGE }), source()),
      calendar(source({ colorFieldId: STAGE }), source()),
    ],
    [
      'calendar colorFieldId of a source',
      calendar(source({ titleFieldId: NAME, colorFieldId: SECRET }), source()),
      calendar(source({ titleFieldId: NAME }), source()),
    ],
  ])('%s: the block, its page and its navigation item stay', (_name, stored, seen) => {
    const { result, root } = forClerk(stored);
    // `toStrictEqual`: the member is gone, not `undefined`.
    expect(root).toStrictEqual(seen);
    expect(result.navigation.map((n) => [n.id, n.pageId])).toEqual([[NAV, PAGE]]);
    expect(result.homePageId).toBe(PAGE);
  });

  it('holds in a block below the root, in children and in slots', () => {
    const inner = (b: BlockNode) => ({ ...b, id: id(41) });
    const tree = (b: BlockNode) =>
      block('stack', {}, { children: [block('tabs', {}, { id: id(42), slots: { a: [b] } })] });
    expect(forClerk(tree(inner(board({ sumFieldId: SECRET })))).root).toStrictEqual(
      tree(inner(board({}))),
    );
  });

  it('a board whose sum and card field are hidden loses both and stays', () => {
    expect(
      forClerk(board({ sumFieldId: SECRET, cardFieldIds: [SECRET, OTHER] })).root,
    ).toStrictEqual(board({ cardFieldIds: [OTHER] }));
  });

  it('a calendar source whose title and colour are hidden loses both and stays', () => {
    expect(
      forClerk(calendar(source({ titleFieldId: SECRET, colorFieldId: SECRET }))).root,
    ).toStrictEqual(calendar(source()));
  });

  it('a string that only holds the hidden id, in any letter case, goes alone too', () => {
    for (const text of [`${NAME}.${SECRET}`, SECRET.toUpperCase()]) {
      expect(forClerk(board({ sumFieldId: text })).root).toStrictEqual(board({}));
    }
  });
});

describe('everything else keeps the general rule', () => {
  /** The root goes, and with it the page, its navigation item and the home page. */
  const pageGone = (stored: BlockNode) => {
    const { result, root } = forClerk(stored);
    expect(root).toBeUndefined();
    expect(result.pages).toEqual([]);
    expect(result.navigation).toEqual([]);
    expect(result.homePageId).toBeUndefined();
  };

  // The type is looked up as an own member: one named like a member of `Object` matches nothing.
  it.each(['list', 'kanban', 'boards', 'constructor', 'valueOf'])(
    'the same settings on a block of type %s, which is not listed, remove the block',
    (type) => {
      pageGone(block(type, { typeId: DEAL, sumFieldId: SECRET }));
      pageGone(block(type, { typeId: DEAL, titleFieldId: SECRET }));
      expect(
        forClerk(block(type, { sources: [source({ colorFieldId: SECRET }), source()] })).root,
      ).toStrictEqual(block(type, { sources: [source()] }));
    },
  );

  it('a board whose column, title or filter is hidden goes, with or without a hidden sum', () => {
    for (const sum of [{}, { sumFieldId: SECRET }]) {
      pageGone(board({ columnFieldId: SECRET }, sum));
      pageGone(board({ titleFieldId: SECRET }, sum));
      pageGone(
        board(
          {
            filter: { v: 1, root: { op: 'gt', left: { field: SECRET }, right: { value: 1 } } },
          },
          sum,
        ),
      );
    }
  });

  it('a calendar source whose start or end is hidden goes, the others stay', () => {
    for (const member of ['startFieldId', 'endFieldId']) {
      for (const more of [{}, { titleFieldId: SECRET, colorFieldId: SECRET }]) {
        expect(
          forClerk(calendar(source({ ...more, [member]: SECRET }), source({ endFieldId: OTHER })))
            .root,
        ).toStrictEqual(calendar(source({ endFieldId: OTHER })));
      }
    }
  });

  it('a listed member that is not a string keeps the general rule', () => {
    pageGone(board({ sumFieldId: { field: SECRET } }));
    expect(forClerk(board({ sumFieldId: [SECRET, OTHER] })).root).toStrictEqual(
      board({ sumFieldId: [OTHER] }),
    );
    expect(
      forClerk(calendar(source({ titleFieldId: { field: SECRET } }), source())).root,
    ).toStrictEqual(calendar(source()));
  });

  it('a listed name in another place of the block keeps the general rule', () => {
    pageGone(board({ more: { sumFieldId: SECRET } }));
    pageGone(board({ titleFieldId: NAME, colorFieldId: SECRET }));
    pageGone(block('calendar', { sources: [source()], titleFieldId: SECRET }));
    pageGone(block('calendar', { sources: source({ titleFieldId: SECRET }) }));
    expect(
      forClerk(block('calendar', { sources: [[source({ titleFieldId: SECRET })], source()] })).root,
    ).toStrictEqual(block('calendar', { sources: [source()] }));
    pageGone({
      ...board({}),
      on: { click: { do: 'openDrawer', pageId: PAGE, params: { sumFieldId: { value: SECRET } } } },
    } as BlockNode);
  });

  it('a listed member with a formula that names the hidden key keeps the general rule', () => {
    pageGone(board({ sumFieldId: `{= ${SECRET_KEY} * 2 }` }));
  });
});
