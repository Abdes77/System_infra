// `appIds` (docs/design/part-47.md section 6; track TUP5S05): the ids of a resolved app a person can
// order or hide.
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { appIds, type BlockNode, type ResolvedNavItem, type ResolvedPage } from '../src/index.ts';

const item = (id: string, children: ResolvedNavItem[] = [], pageId?: string): ResolvedNavItem => ({
  ...{ id, key: 'item', label: { en: 'Item' }, children },
  ...(pageId === undefined ? {} : { pageId }),
});
const block = (id: string, more: Partial<BlockNode> = {}): BlockNode => ({
  ...{ id, type: 'text', v: 1, settings: {} },
  ...more,
});
const page = (id: string, root: BlockNode): ResolvedPage => ({
  ...{ id, key: 'page', title: { en: 'Page' }, params: [], vars: [], root },
});
const some = (n: number) => Array.from({ length: n }, () => newId());

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

describe('appIds', () => {
  it('app ids: the items of the navigation, nested ones too', () => {
    const [a, b, c, d] = some(4) as [string, string, string, string];
    const navigation = [item(a, [item(b, [item(c)])]), item(d)];
    expect(appIds({ navigation, pages: [] })).toEqual(new Set([a, b, c, d]));
  });

  it('app ids: the blocks of every page, in children and in slots at any depth', () => {
    const [root, child, deep, slot, inSlot, other] = some(6);
    const first = block(root as string, {
      children: [block(child as string, { children: [block(deep as string)] })],
      slots: { side: [block(slot as string, { children: [block(inSlot as string)] })], none: [] },
    });
    const pages = [page(newId(), first), page(newId(), block(other as string))];
    expect(appIds({ navigation: [], pages })).toEqual(
      new Set([root, child, deep, slot, inSlot, other]),
    );
  });

  it('app ids: not the ids of pages, nor what a block or an item only names', () => {
    const [nav, root, pageId, typeId, roleId] = some(5) as [string, string, string, string, string];
    const node = block(root, {
      settings: { typeId, id: typeId },
      on: { click: { do: 'openPage', pageId } },
      roles: [roleId],
    });
    const app = { navigation: [item(nav, [], pageId)], pages: [page(pageId, node)] };
    expect(appIds(app)).toEqual(new Set([nav, root]));
  });

  it('app ids: a frozen app is read and not changed, an empty one has none', () => {
    const [a, b, root] = some(3) as [string, string, string];
    const app = deepFreeze({
      navigation: [item(a, [item(b)])],
      pages: [page(newId(), block(root))],
    });
    const before = JSON.stringify(app);
    const first = appIds(app);
    first.clear();
    expect(appIds(app)).toEqual(new Set([a, b, root]));
    expect(JSON.stringify(app)).toBe(before);
    expect(appIds({ navigation: [], pages: [] }).size).toBe(0);
  });
});
