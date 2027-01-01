// What a person cannot hide (docs/design/part-47.md, section 5 and D16; Q47.106): what the company
// keeps visible with everything that holds it, and the fields a form cannot be saved without. Pure.
// The last tab, column or field of a block is not in the set: `hiddenOf` of apply.ts keeps it.
import { normalizeValue } from '@erp/records/model';
import type {
  BlockNode,
  ResolvedConfig,
  ResolvedField,
  ResolvedNavItem,
  ResolvedRecordType,
} from '../contract.ts';
import { nodesOf } from '../format/refs.ts';
import { laidOut } from './apply.ts';
import type { PersonalOrder } from './layout.ts';
import { itemsOf, itemsPlace, listIn, type Place } from './places.ts';

/** How the set names a member of the container `key`: a field or a tab with its list, else by its id. */
export const stayId = (key: string, { kind }: Pick<Place, 'kind'>, id: string): string =>
  kind === 'items' || kind === 'blocks' ? id : `${key}/${id}`;

/** Types a form fills with their literal only when it is written as it is stored. */
const EXACT: ReadonlySet<string> = new Set([
  'date',
  'choice',
  'reference',
  'user',
  'orgUnit',
  'legalEntity',
]);

/**
 * Whether a form surely takes `value` as the starting value of `field`: the record store takes it
 * (`normalizeValue`), and so does the form block, which is narrower (`fittedValue` of @erp/blocks,
 * which this package cannot import): one value, no list and no amount; dates and ids to the letter;
 * no year before 100. In doubt the answer is no, and the field stays.
 */
function fills(field: ResolvedField, value: unknown): boolean {
  if (typeof value === 'object') return false;
  const stored = normalizeValue(field, value);
  if (!stored.ok || stored.value === null) return false;
  if (EXACT.has(field.type) && stored.value !== value) return false;
  if (field.type !== 'date' && field.type !== 'dateTime') return true;
  return typeof value === 'string' && value === value.trim() && !value.startsWith('00');
}

const memberOf = (v: unknown, name: string): unknown =>
  typeof v === 'object' && v !== null && Object.hasOwn(v, name)
    ? (v as Record<string, unknown>)[name]
    : undefined;

/** The literal starting values of a form that creates, by field id. An edit fills in none. */
function literalsOf(settings: BlockNode['settings']): ReadonlyMap<unknown, unknown> {
  const defaults = memberOf(settings, 'defaults');
  if (memberOf(settings, 'mode') !== 'create' || !Array.isArray(defaults)) return new Map();
  return new Map(
    defaults.map((entry) => [memberOf(entry, 'field'), memberOf(memberOf(entry, 'from'), 'value')]),
  );
}

/** The fields of a record type a form with these settings cannot do without (`missingRequired`). */
function neededFields(type: ResolvedRecordType, settings: BlockNode['settings']): ResolvedField[] {
  const literals = literalsOf(settings);
  return type.fields.filter(
    (field) =>
      field.required &&
      !field.readonly &&
      field.type !== 'boolean' &&
      !field.autoNumber &&
      (field.type === 'legalEntity' || !fills(field, literals.get(field.id))),
  );
}

/**
 * What cannot be hidden in this user's app: the ids of `keepVisible` that are in it, with the menu
 * items and blocks that hold them; a tab that holds one, as `<nodeId>#tabs/<tab id>`; and each field
 * a form needs, as `<nodeId>#fields/<field id>`.
 */
export function mustStay(
  config: Pick<ResolvedConfig, 'navigation' | 'pages' | 'recordTypes'>,
  keepVisible: Iterable<string>,
): ReadonlySet<string> {
  const kept = new Set(keepVisible);
  const stay = new Set<string>();
  const holds = (members: readonly { id: string }[]) => members.some(({ id }) => stay.has(id));
  // Backwards, so what is held comes before what holds it.
  for (const { id, children } of itemsOf(config.navigation).reverse()) {
    if (kept.has(id) || holds(children)) stay.add(id);
  }
  const types = new Map<unknown, ResolvedRecordType>(config.recordTypes.map((t) => [t.id, t]));
  for (const page of config.pages) {
    for (const node of nodesOf(page.root).reverse()) {
      // Read here and not by `blocksIn`, which makes a map of every container: this runs over the
      // whole app at each start of it, whether or not the user arranged anything (KUP4).
      const holding = Object.keys(node.slots ?? {}).filter((slot) =>
        holds(node.slots?.[slot] ?? []),
      );
      if (kept.has(node.id) || holding.length > 0 || holds(node.children ?? [])) stay.add(node.id);
      const type = node.type === 'form' && types.get(memberOf(node.settings, 'typeId'));
      const ids =
        node.type === 'tabs'
          ? holding
          : type
            ? neededFields(type, node.settings).map((field) => field.id)
            : [];
      const inside = ids.length > 0 ? listIn(node, new Map()) : null;
      if (!inside) continue;
      const { key, place } = inside;
      for (const id of ids) if (place.groupOf.has(id)) stay.add(stayId(key, place, id));
    }
  }
  return stay;
}

/** Follows which items of a menu are drawn while marks come and go. */
export interface KeptGroups {
  /**
   * The items whose hidden mark has no effect because a group that must stay had nothing left: the
   * first one by the user's order, and in a group the first one in that again.
   */
  opened: ReadonlySet<string>;
  /** Hides an item that is not hidden; false when a group that must stay would go with it. */
  hide(id: string): boolean;
  show(id: string): void;
}

/**
 * A group without a page goes with the last thing drawn in it (`applyPersonalNav`), so of a group
 * that must stay the last one stays too, however deep it is. One pass over the menu; then a change
 * costs the way up to the top.
 */
export function keptGroups(
  nav: readonly ResolvedNavItem[],
  entries: ReadonlyMap<string, PersonalOrder>,
  keep: ReadonlySet<string>,
): KeptGroups {
  const items = itemsOf(nav);
  const byId = new Map(items.map((item) => [item.id, item]));
  const parents = new Map(items.flatMap((item) => item.children.map((child) => [child, item])));
  const hidden = new Set<ResolvedNavItem>();
  for (const { id, children } of items) {
    const marked = new Set(entries.get(id)?.hidden);
    for (const child of children)
      if (marked.has(child.id) && !keep.has(child.id)) hidden.add(child);
  }

  /** How many children of an item are drawn, as far as it is drawn itself. */
  const drawn = new Map<ResolvedNavItem, number>();
  const count = (item: ResolvedNavItem) => drawn.get(item) ?? 0;
  const stands = (item: ResolvedNavItem) =>
    item.pageId !== undefined || item.children.length === 0 || count(item) > 0;
  /** `item` has come to be drawn: its parent has one more, and may come with it. */
  const come = (item: ResolvedNavItem) => {
    let up = parents.get(item);
    while (up) {
      const stood = stands(up);
      drawn.set(up, count(up) + 1);
      if (stood || hidden.has(up)) return;
      up = parents.get(up);
    }
  };
  for (const item of [...items].reverse()) {
    const now = item.children.filter((child) => !hidden.has(child) && stands(child)).length;
    drawn.set(item, now);
  }

  const opened = new Set<string>();
  const needed = new Set(items.filter(({ id }) => keep.has(id)));
  for (const item of needed) {
    // The set grows by children alone, so it is walked to its end.
    if (stands(item) || item.children.some(({ id }) => keep.has(id))) continue;
    const first = laidOut(itemsPlace(item.children), entries.get(item.id))[0]?.[0];
    const child = byId.get(first as string) as ResolvedNavItem;
    if (hidden.delete(child)) opened.add(child.id);
    if (stands(child)) come(child);
    else needed.add(child);
  }

  return {
    opened,
    hide(id) {
      const item = byId.get(id);
      if (!item) return true;
      hidden.add(item);
      if (!stands(item)) return true;
      let up = parents.get(item);
      while (up) {
        drawn.set(up, count(up) - 1);
        if (stands(up)) return true;
        if (keep.has(up.id)) return false;
        if (hidden.has(up)) return true;
        up = parents.get(up);
      }
      return true;
    },
    show(id) {
      const item = byId.get(id);
      if (item && hidden.delete(item) && stands(item)) come(item);
    },
  };
}
