// Small menus, pages and layouts for the tests of the personal layer (track TUP1). The ids are
// plain words, so that an expected order can be read.
import type {
  BlockNode,
  PersonalLayout,
  PersonalOrder,
  PersonalOwn,
  ResolvedNavItem,
  ResolvedPage,
} from '../src/index.ts';

/** The record type of the blocks below, and another one. */
export const TYPE = 'type-of-the-blocks';
export const OTHER_TYPE = 'another-type';

/** An item of the menu; with children it is a group, unless `pageId` gives it a page of its own. */
export const item = (
  id: string,
  children: ResolvedNavItem[] = [],
  pageId: string | undefined = children.length === 0 ? `page-of-${id}` : undefined,
): ResolvedNavItem => ({
  ...{ id, key: `key-${id}`, label: { en: id }, icon: 'home', children },
  ...(pageId === undefined ? {} : { pageId }),
});
export const items = (...ids: string[]) => ids.map((id) => item(id));

export const block = (id: string, more: Partial<BlockNode> = {}): BlockNode => ({
  ...{ id, type: 'text', v: 1, settings: { text: { en: id } } },
  ...more,
});
export const blocks = (...ids: string[]) => ids.map((id) => block(id));

export const page = (...children: BlockNode[]): ResolvedPage => ({
  ...{ id: 'page', key: 'page', title: { en: 'Page' }, params: [], vars: [] },
  root: block('top', { type: 'stack', settings: {}, children }),
});

export const list = (id: string, fields: string[]) =>
  block(id, {
    type: 'list',
    settings: { typeId: TYPE, columns: fields.map((field) => ({ field })), pageSize: 50 },
  });
const sectioned = (type: string) => (id: string, sections: Record<string, string[]>) =>
  block(id, {
    type,
    settings: {
      typeId: TYPE,
      sections: Object.entries(sections).map(([en, fields]) => ({ title: { en }, fields })),
    },
  });
/** A detail or a form; its sections by their title. */
export const detail = sectioned('detail');
export const form = sectioned('form');
export const board = (id: string, cardFieldIds: string[]) =>
  block(id, { type: 'board', settings: { typeId: TYPE, cardFieldIds, pageSize: 50 } });
/** Tabs with a block `in-<tab>` in the slot of each; `features` by the id of the tab. */
export const tabs = (id: string, ids: string[], features: Record<string, string> = {}) =>
  block(id, {
    type: 'tabs',
    settings: {
      tabs: ids.map((tab) => ({
        ...{ id: tab, label: { en: tab } },
        ...(Object.hasOwn(features, tab) ? { feature: features[tab] as string } : {}),
      })),
      variable: 'tab',
    },
    slots: Object.fromEntries(ids.map((tab) => [tab, blocks(`in-${tab}`)])),
  });

/** What a layout says of one container. */
export const said = (order: string[], hidden: string[] = []): PersonalOrder => ({ order, hidden });

export const NO_LAYOUT: PersonalLayout = {};
export const NOTHING_OWN: PersonalOwn = { fields: [], pages: [] };
export const ownPages = (...ids: string[]): PersonalOwn => ({
  ...{ fields: [], pages: ids.map((id) => ({ id })) },
});
export const ownFields = (ids: string[], typeId = TYPE): PersonalOwn => ({
  ...{ fields: ids.map((id) => ({ id, typeId })), pages: [] },
});

/** A menu as text: `a b(c d)`. */
export const menuText = (menu: readonly ResolvedNavItem[]): string =>
  menu
    .map(({ id, children }) => (children.length > 0 ? `${id}(${menuText(children)})` : id))
    .join(' ');

/** The block `id` among the children of the root of a page. */
export function blockOf(from: ResolvedPage, id: string): BlockNode {
  const found = from.root.children?.find((node) => node.id === id);
  if (!found) throw new Error(`no block ${id}`);
  return found;
}
export const childrenOf = (from: ResolvedPage) => from.root.children?.map(({ id }) => id);

type Settings = {
  columns: { field: string }[];
  sections: { title: { en: string }; fields: string[] }[];
  cardFieldIds: string[];
  tabs: { id: string }[];
};
const settingsOf = (from: ResolvedPage, id: string) =>
  blockOf(from, id).settings as unknown as Settings;
export const columnsOf = (from: ResolvedPage, id: string) =>
  settingsOf(from, id).columns.map(({ field }) => field);
export const cardsOf = (from: ResolvedPage, id: string) => settingsOf(from, id).cardFieldIds;
export const tabsOf = (from: ResolvedPage, id: string) =>
  settingsOf(from, id).tabs.map((tab) => tab.id);
/** The sections of a detail or a form as `[title, field, ..]`, in their order. */
export const sectionsOf = (from: ResolvedPage, id: string) =>
  settingsOf(from, id).sections.map(({ title, fields }) => [title.en, ...fields]);
