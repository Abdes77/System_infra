// The user's layout laid over what the role gives (docs/design/part-47.md, section 5; Q47.102,
// Q47.103, Q47.111): the menu and a page as they are drawn. Pure, never changes its input, and gives
// back the very objects in which nothing changed. The layout may come from an old row or a hostile
// request: an id that is not in its container has no effect. No recursion: the inner containers are
// laid before the outer ones, each once.
import type { BlockNode, JsonObject, ResolvedNavItem, ResolvedPage } from '../contract.ts';
import { nodesOf } from '../format/refs.ts';
import type { PersonalLayout, PersonalOrder } from './layout.ts';
import type { PersonalOwn } from './own.ts';
import {
  blocksIn,
  itemsOf,
  itemsPlace,
  listIn,
  MENU_ROOT,
  ownFieldsByType,
  type Place,
} from './places.ts';

type Groups = readonly (readonly string[])[];

/** `role` around `placed`: an id not in `placed` goes behind its nearest predecessor there, else first. */
export function around(role: readonly string[], placed: readonly string[]): string[] {
  const known = new Set(placed);
  const first: string[] = [];
  const behind = new Map(placed.map((id): [string, string[]] => [id, []]));
  let at = first;
  for (const id of role) {
    if (known.has(id)) at = behind.get(id) as string[];
    else at.push(id);
  }
  return [...first, ...placed.flatMap((id) => [id, ...(behind.get(id) as string[])])];
}

/**
 * All ids of a container in the order the user has them, the hidden ones at their places too, by
 * the groups of the role's app. An id of the app never leaves its group.
 *
 * An own field stands in the section of the nearest field of the app before it. With none before
 * it, it is the very first of the last section, before a new field of the admin too. Own ids
 * without a place stand at the end of the last group, but for `columns`: there they are nowhere.
 */
export function laidOut(place: Place, entry: PersonalOrder | undefined): string[][] {
  const { kind, groups, groupOf, own } = place;
  const last = groups.length - 1;
  const seen = new Set<string>();
  const placed: string[][] = groups.map(() => []);
  const leading: string[] = [];
  let section: number | undefined;
  for (const id of entry?.order ?? []) {
    const group = groupOf.get(id);
    if (seen.has(id) || (group === undefined && !own.has(id))) continue;
    seen.add(id);
    section = group ?? section;
    if (section === undefined && kind === 'fields') leading.push(id);
    else placed[section ?? last]?.push(id);
  }
  const laid = groups.map((ids, g) => around(ids, placed[g] ?? []));
  const unplaced =
    kind === 'columns' ? [] : [...own].filter((id) => !seen.has(id) && !groupOf.has(id));
  return laid.map((ids, g) => (g === last ? [...leading, ...ids, ...unplaced] : ids));
}

/** The ids that count for the least number: a tab that depends on a feature only when every tab does. */
export function lastingOf({ unsure }: Place, laid: Groups): string[] {
  const all = laid.flat();
  const sure = all.filter((id) => !unsure.has(id));
  return sure.length > 0 ? sure : all;
}

/** Of the `marked` ids those that are hidden: of a list below its least number the first ones stay. */
export function hiddenOf(place: Place, laid: Groups, marked: Iterable<string>): Set<string> {
  const hidden = new Set(marked);
  const lasting = lastingOf(place, laid);
  let missing = place.min - lasting.filter((id) => !hidden.has(id)).length;
  for (const id of lasting) if (missing > 0 && hidden.delete(id)) missing -= 1;
  return hidden;
}

/**
 * The ids of a container that are drawn: `laidOut` without those of `hiddenOf`. Own ids that do not
 * fit are left out from the end, never one of the app. `place.groups` itself when there is nothing
 * to do.
 */
export function shownOf(place: Place, entry: PersonalOrder | undefined): Groups {
  const { kind, groups, groupOf, own, max, groupMax } = place;
  if (entry === undefined && (own.size === 0 || kind === 'columns')) return groups;
  const laid = laidOut(place, entry);
  const hidden = hiddenOf(place, laid, entry?.hidden ?? []);
  const shown = laid.map((ids) => ids.filter((id) => !hidden.has(id)));
  const ofApp = (ids: readonly string[]) => ids.filter((id) => groupOf.has(id)).length;
  let room = max - ofApp(shown.flat());
  const fitting = shown.map((ids) => {
    let here = groupMax - ofApp(ids);
    return ids.filter((id) => groupOf.has(id) || (here-- > 0 && room-- > 0));
  });
  const same = fitting.every(
    (ids, g) => ids.length === groups[g]?.length && ids.every((id, i) => id === groups[g]?.[i]),
  );
  return same ? groups : fitting;
}

/** The entry of a container. The key comes from data: `constructor` has none unless it is there. */
const entryOf = (layout: PersonalLayout, key: string): PersonalOrder | undefined =>
  Object.hasOwn(layout, key) ? layout[key] : undefined;

const isEmpty = (layout: PersonalLayout) => Object.keys(layout).length === 0;

/**
 * The members of a container as they are drawn, each as `made` has it (null: left out); `members`
 * itself when that changes nothing. `more`: the user's own ones, which are not among them yet.
 */
function drawn<T extends { id: string }>(
  members: readonly T[],
  shown: { place: Place; entry: PersonalOrder | undefined },
  made: ReadonlyMap<T, T | null>,
  more: readonly T[] = [],
): T[] {
  const groups = shownOf(shown.place, shown.entry);
  let kept = members;
  if (groups !== shown.place.groups) {
    const byId = new Map([...more, ...members].map((member) => [member.id, member]));
    kept = groups.flat().map((id) => byId.get(id) as T);
  }
  const now = kept.flatMap((member) => {
    const as = made.get(member);
    return as === null ? [] : [as ?? member];
  });
  const same = now.length === members.length && now.every((member, i) => member === members[i]);
  return same ? (members as T[]) : now;
}

/**
 * The menu as the user has it. Own pages stand among the top items. `PersonalOwn` holds only their
 * ids, so an own page is an item without a label and without a `pageId`. The menu on screen has
 * entries of modules at its top too, so the runtime lays only what lies deeper with this function
 * and arranges the top itself, by the same rules (`menuOf` of `@erp/runtime`): there an own page has
 * its title and its address `/my/<id>`.
 */
export function applyPersonalNav(
  items: readonly ResolvedNavItem[],
  layout: PersonalLayout,
  own: PersonalOwn,
): ResolvedNavItem[] {
  if (isEmpty(layout) && own.pages.length === 0) return items as ResolvedNavItem[];
  const made = new Map<ResolvedNavItem, ResolvedNavItem | null>();
  for (const item of itemsOf(items).reverse()) {
    const shown = { place: itemsPlace(item.children), entry: entryOf(layout, item.id) };
    const children = drawn(item.children, shown, made);
    if (children === item.children) continue;
    const emptied = children.length === 0 && item.pageId === undefined;
    made.set(item, emptied ? null : { ...item, children });
  }
  const pages = own.pages.map(({ id }) => ({ id, key: id, label: {}, children: [] }));
  const top = { place: itemsPlace(items, own.pages), entry: entryOf(layout, MENU_ROOT) };
  return drawn(items, top, made, pages);
}

/** A page as the user has it: its blocks, and the columns, fields and tabs inside their settings. */
export function applyPersonalPage(
  page: ResolvedPage,
  layout: PersonalLayout,
  own: PersonalOwn,
): ResolvedPage {
  if (isEmpty(layout) && own.fields.length === 0) return page;
  const ownFields = ownFieldsByType(own);
  const made = new Map<BlockNode, BlockNode>();
  for (const node of nodesOf(page.root).reverse()) {
    const changed: Partial<BlockNode> = {};
    const slots = new Map<string, BlockNode[]>();
    for (const { key, slot, blocks, place } of blocksIn(node)) {
      const now = drawn(blocks, { place, entry: entryOf(layout, key) }, made);
      if (now === blocks) continue;
      if (slot === null) changed.children = now;
      else slots.set(slot, now);
    }
    if (slots.size > 0) {
      // Not by assignment: a slot may be called `__proto__`.
      const all = Object.entries(node.slots ?? {});
      changed.slots = Object.fromEntries(all.map(([name, was]) => [name, slots.get(name) ?? was]));
    }
    const inside = listIn(node, ownFields);
    if (inside) {
      const groups = shownOf(inside.place, entryOf(layout, inside.key));
      if (groups !== inside.place.groups) {
        changed.settings = inside.list.put(node.settings, groups) as JsonObject;
      }
    }
    if (Object.keys(changed).length > 0) made.set(node, { ...node, ...changed });
  }
  const root = made.get(page.root);
  return root === undefined ? page : { ...page, root };
}
