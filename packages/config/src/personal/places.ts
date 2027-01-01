// The containers of a menu and of a page a person may arrange (docs/design/part-47.md, section 5):
// their keys, what the role's app has in each, and which own fields and pages may stand there. The
// one reading of a base: what draws a layout, what changes one and what cuts one all judge by it. Pure.
import type { BlockNode, ResolvedNavItem } from '../contract.ts';
import { nodesOf } from '../format/refs.ts';
import type { PersonalBase } from './layout.ts';
import { PERSONAL_LISTS, type PersonalList } from './lists.ts';
import type { PersonalOwn } from './own.ts';

/** The key of the top of the menu; the children of an item stand under the item's id. */
export const MENU_ROOT = 'root';

export interface Place {
  /** `items` of the menu, `blocks` of a page, or the list inside the settings of a block. */
  kind: 'items' | 'blocks' | PersonalList['list'];
  /** The ids the role's app has here, in its order: a group for each section of `fields`, else one. */
  groups: readonly (readonly string[])[];
  /** The number of the group of each of these ids. */
  groupOf: ReadonlyMap<string, number>;
  /** The user's own ids that may stand here, in their order. */
  own: ReadonlySet<string>;
  /** As in `PersonalList`; items and blocks have no limits. */
  min: number;
  max: number;
  groupMax: number;
  /** The ids that may not be drawn although nobody hid them: tabs that depend on a feature. */
  unsure: ReadonlySet<string>;
}

const NONE: ReadonlySet<string> = new Set();
const FREE = { min: 0, max: Number.POSITIVE_INFINITY, groupMax: Number.POSITIVE_INFINITY };

function placeOf(
  kind: Place['kind'],
  groups: Place['groups'],
  { min, max, groupMax }: Pick<Place, 'min' | 'max' | 'groupMax'>,
  own = NONE,
  unsure = NONE,
): Place {
  const groupOf = new Map(groups.flatMap((ids, g) => ids.map((id) => [id, g] as const)));
  return { kind, groups, groupOf, own, min, max, groupMax, unsure };
}

const idsOf = (members: readonly { id: string }[]) => members.map(({ id }) => id);

/** The children of an item of the menu, or with `ownPages` its top. */
export function itemsPlace(
  items: readonly ResolvedNavItem[],
  ownPages: PersonalOwn['pages'] = [],
): Place {
  return placeOf('items', [idsOf(items)], FREE, new Set(idsOf(ownPages)));
}

/** Every item of a menu, each before those in it; no recursion, so the depth is of no concern. */
export function itemsOf(items: readonly ResolvedNavItem[]): ResolvedNavItem[] {
  const all = [...items];
  for (const item of all) for (const child of item.children) all.push(child);
  return all;
}

/** The blocks a block holds: its `children` (`slot` null) and each of its slots. */
export function blocksIn(node: BlockNode): {
  key: string;
  slot: string | null;
  blocks: BlockNode[];
  place: Place;
}[] {
  const list = (slot: string | null, blocks: BlockNode[]) => ({
    ...{ key: `${node.id}/${slot ?? 'children'}`, slot, blocks },
    place: placeOf('blocks', [idsOf(blocks)], FREE),
  });
  return [
    ...(node.children ? [list(null, node.children)] : []),
    ...Object.entries(node.slots ?? {}).map(([slot, blocks]) => list(slot, blocks)),
  ];
}

/** The user's own fields by record type. */
export function ownFieldsByType(own: PersonalOwn): ReadonlyMap<string, ReadonlySet<string>> {
  const byType = new Map<string, Set<string>>();
  for (const { id, typeId } of own.fields) {
    const ids = byType.get(typeId);
    if (ids) ids.add(id);
    else byType.set(typeId, new Set([id]));
  }
  return byType;
}

/** The list inside the settings of a block; null when it has none a person may arrange. */
export function listIn(
  { id, type, settings }: BlockNode,
  ownFields: ReadonlyMap<string, ReadonlySet<string>>,
): { key: string; list: PersonalList; place: Place } | null {
  const list = Object.hasOwn(PERSONAL_LISTS, type) ? PERSONAL_LISTS[type] : undefined;
  const groups = list?.read(settings);
  if (!list || !groups) return null;
  const typeId = Object.hasOwn(settings, 'typeId') ? settings.typeId : undefined;
  const own = list.own && typeof typeId === 'string' ? ownFields.get(typeId) : undefined;
  // `read` found objects with an id each.
  const tabs = list.list === 'tabs' ? (settings.tabs as { id: string; feature?: unknown }[]) : [];
  const unsure = new Set(idsOf(tabs.filter((tab) => tab.feature)));
  return { key: `${id}#${list.list}`, list, place: placeOf(list.list, groups, list, own, unsure) };
}

/** Every container of a base by its key. */
export function placesOf(base: PersonalBase, own: PersonalOwn): ReadonlyMap<string, Place> {
  const places = new Map<string, Place>();
  if ('nav' in base) {
    for (const { id, children } of itemsOf(base.nav)) places.set(id, itemsPlace(children));
    return places.set(MENU_ROOT, itemsPlace(base.nav, own.pages));
  }
  const ownFields = ownFieldsByType(own);
  for (const node of nodesOf(base.page.root)) {
    for (const { key, place } of blocksIn(node)) places.set(key, place);
    const list = listIn(node, ownFields);
    if (list) places.set(list.key, list.place);
  }
  return places;
}

/** Every id of a base an operation may know, in whatever container, and all that is the user's own. */
export function knownIds(
  base: PersonalBase,
  places: ReadonlyMap<string, Place>,
  own: PersonalOwn,
): ReadonlySet<string> {
  const ids = new Set([...idsOf(own.fields), ...idsOf(own.pages)]);
  if ('page' in base) ids.add(base.page.root.id);
  for (const { groupOf } of places.values()) for (const id of groupOf.keys()) ids.add(id);
  return ids;
}

/** Whether `key` is the list of a block of the base that has none to arrange now: an empty one, say. */
export const isClosedList = (base: PersonalBase, key: string): boolean =>
  'page' in base &&
  nodesOf(base.page.root).some(
    ({ id, type }) =>
      Object.hasOwn(PERSONAL_LISTS, type) && key === `${id}#${PERSONAL_LISTS[type]?.list}`,
  );
