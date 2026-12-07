// The two-way converter between the platform's page format and Puck's data (R57). Puck's data
// exists only in the browser while the visual editor is open; a page is stored in its own format
// and nowhere else (configuration.md §2.6). Puck's older `zones` are never used: a block's
// `children` and each named slot become Puck `slots`. This module imports no Puck code, only
// shapes, so a page that is never edited visually loads none.
//
// In Puck's data a block is `{ type, props }` and its props are
//   `id`, `v`, `settings`, `on` and `visibleWhen` (the last two only when the node has them),
//   `children` for the node's `children`, and `s_<name>` for the slot `<name>` of `slots`.
// What Puck's props cannot say is carried in a side map keyed by block id, read from the page the
// editor was opened on: whether an empty `children` or an empty slot was stored (so that a block
// with no change comes back byte for byte), and any member of the node this module does not know.
import type { BlockRegistry } from '@erp/blocks';
import type { BlockNode, JsonObject, PageBody } from '@erp/config';
import { ID_PATTERN } from '@erp/config';
import { newId } from '@erp/db/id';
import { slotNames } from '../page-editor/tree.ts';

/** The prop of a Puck block that holds the node's `children`. */
export const CHILDREN_PROP = 'children';
/** The start of the prop that holds the slot `<name>`: `s_<name>`; never equal to `children`. */
export const SLOT_PREFIX = 's_';

export const slotProp = (name: string): string => `${SLOT_PREFIX}${name}`;
export const slotOfProp = (prop: string): string | undefined =>
  prop.startsWith(SLOT_PREFIX) ? prop.slice(SLOT_PREFIX.length) : undefined;

export interface PuckItem {
  type: string;
  props: { id: string } & Record<string, unknown>;
}

/** Puck's data as the converter makes it: one top-level block, no `zones`. */
export interface PuckData {
  root: { props: Record<string, unknown> };
  content: PuckItem[];
}

/** The members of a node that this module knows; any other member goes in the side map. */
const KNOWN = new Set(['id', 'type', 'v', 'settings', 'on', 'visibleWhen', 'children', 'slots']);

/** What Puck's props cannot say about one block of the page the editor was opened on. */
export interface SideEntry {
  /** `children` was stored, even when empty. */
  hadChildren: boolean;
  /** `slots` was stored, even when empty. */
  hadSlots: boolean;
  /** The slots stored, even the empty ones. */
  slotNames: readonly string[];
  /** Members of the node that this module does not know, carried through untouched. */
  extra: Record<string, unknown>;
  /** The node's `v` and `settings`, for a block that comes back without them. */
  v: number;
  settings: JsonObject;
}

export type SideMap = ReadonlyMap<string, SideEntry>;

function childLists(node: BlockNode): BlockNode[][] {
  return [node.children ?? [], ...Object.values(node.slots ?? {})];
}

/** The side map of a page, keyed by block id. */
export function sideMapOf(page: PageBody): SideMap {
  const map = new Map<string, SideEntry>();
  const visit = (node: BlockNode) => {
    map.set(node.id, {
      hadChildren: node.children !== undefined,
      hadSlots: node.slots !== undefined,
      slotNames: Object.keys(node.slots ?? {}),
      extra: Object.fromEntries(Object.entries(node).filter(([k]) => !KNOWN.has(k))),
      v: node.v,
      settings: node.settings,
    });
    for (const list of childLists(node)) for (const child of list) visit(child);
  };
  visit(page.root);
  return map;
}

/** Every slot name each block type is used with in a page, and by the registry. */
export function slotsByType(
  page: PageBody | undefined,
  registry: BlockRegistry,
): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const add = (type: string, names: Iterable<string>) => {
    const set = found.get(type) ?? new Set<string>();
    for (const n of names) set.add(n);
    found.set(type, set);
  };
  for (const def of registry.list())
    add(def.type, slotNames({ type: def.type, settings: {} } as BlockNode, def));
  const visit = (node: BlockNode) => {
    const names = [...slotNames(node, registry.get(node.type)), ...Object.keys(node.slots ?? {})];
    if (node.children !== undefined) names.push(CHILDREN_PROP);
    add(node.type, names);
    for (const list of childLists(node)) for (const child of list) visit(child);
  };
  if (page) visit(page.root);
  return found;
}

function itemOf(node: BlockNode, registry: BlockRegistry): PuckItem {
  const props: PuckItem['props'] = { id: node.id, v: node.v, settings: node.settings };
  if (node.on !== undefined) props.on = node.on;
  if (node.visibleWhen !== undefined) props.visibleWhen = node.visibleWhen;
  // The slots the block offers are present, empty or not, as Puck itself would fill them in.
  for (const name of slotNames(node, registry.get(node.type))) {
    if (name === CHILDREN_PROP) props[CHILDREN_PROP] = [];
    else props[slotProp(name)] = [];
  }
  if (node.children !== undefined) {
    props[CHILDREN_PROP] = node.children.map((c) => itemOf(c, registry));
  }
  for (const [name, list] of Object.entries(node.slots ?? {})) {
    props[slotProp(name)] = list.map((c) => itemOf(c, registry));
  }
  return { type: node.type, props };
}

/** The page's block tree as Puck data: one top-level block, the page's root. */
export function toPuck(page: PageBody, registry: BlockRegistry): PuckData {
  return { root: { props: {} }, content: [itemOf(page.root, registry)] };
}

export interface FromPuckOptions {
  /**
   * Puck's id of a block to the id stored for it. A block the editor adds gets an id from Puck
   * that is not a platform id; it is given one from `newId()` once and keeps it for the session.
   * Pass the same map on every call of one editor session.
   */
  ids?: Map<string, string>;
  /** Puts several top-level blocks into one; default: a `text` block (version 1, no settings). */
  wrap?: (children: BlockNode[], id: string) => BlockNode;
}

const WRAP_KEY = '\u0000wrap';

const isList = (v: unknown): v is PuckItem[] => Array.isArray(v);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The page body that Puck's data stands for; the page's title, parameters and variables stay. */
export function fromPuck(data: unknown, page: PageBody, options: FromPuckOptions = {}): PageBody {
  const side = sideMapOf(page);
  const ids = options.ids ?? new Map<string, string>();
  const used = new Set<string>();

  const idOf = (puckId: unknown): string => {
    const raw = typeof puckId === 'string' ? puckId : '';
    if (ID_PATTERN.test(raw) && !used.has(raw)) {
      used.add(raw);
      return raw;
    }
    // Puck's own id (or a repeated one): a platform id, the same one on every call of a session.
    let id = ID_PATTERN.test(raw) ? undefined : ids.get(raw);
    if (id === undefined || used.has(id)) {
      id = newId();
      if (!ID_PATTERN.test(raw)) ids.set(raw, id);
    }
    used.add(id);
    return id;
  };

  const nodeOf = (item: PuckItem): BlockNode => {
    const props = isRecord(item.props) ? item.props : ({ id: '' } as PuckItem['props']);
    const id = idOf(props.id);
    const known = side.get(id);
    const node: BlockNode = {
      id,
      type: item.type,
      v: typeof props.v === 'number' ? props.v : (known?.v ?? 1),
      settings: (isRecord(props.settings) ? props.settings : (known?.settings ?? {})) as JsonObject,
    };
    if (props.on !== undefined) node.on = props.on as BlockNode['on'];
    if (props.visibleWhen !== undefined)
      node.visibleWhen = props.visibleWhen as BlockNode['visibleWhen'];
    Object.assign(node, known?.extra);
    const children = isList(props[CHILDREN_PROP]) ? props[CHILDREN_PROP].map(nodeOf) : [];
    if (children.length > 0 || (known?.hadChildren && isList(props[CHILDREN_PROP]))) {
      node.children = children;
    }
    const slots: Record<string, BlockNode[]> = {};
    for (const [prop, value] of Object.entries(props)) {
      const name = slotOfProp(prop);
      if (name === undefined || !isList(value)) continue;
      const list = value.map(nodeOf);
      if (list.length > 0 || known?.slotNames.includes(name)) slots[name] = list;
    }
    if (Object.keys(slots).length > 0 || (known?.hadSlots && node.children === undefined)) {
      node.slots = slots;
    }
    return node;
  };

  const content = isRecord(data) && isList(data.content) ? data.content : [];
  const top = content.map(nodeOf);
  let root: BlockNode;
  if (top.length === 1 && top[0]) root = top[0];
  else {
    // Several top-level blocks, or none: the page's top block is one that holds them.
    let id = ids.get(WRAP_KEY);
    if (id === undefined || used.has(id)) {
      id = newId();
      ids.set(WRAP_KEY, id);
    }
    used.add(id);
    root = options.wrap
      ? options.wrap(top, id)
      : { id, type: 'text', v: 1, settings: {}, children: top };
  }
  return { ...page, root };
}
