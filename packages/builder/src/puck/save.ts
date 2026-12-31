// What the visual editor does with a change in Puck's data: converts it back to the page format
// and hands it to the draft store as an edit of the page (`editPage`), never to the API itself.
// The store turns the edit into `DraftOp`s. Settings a block's schema refuses are marked invalid
// first (`setInvalid`, naming the page), so the store holds the page back, whole, until they are
// valid again or the block is gone: the draft never receives them.
import {
  type AnyBlockDefinition,
  type BlockRegistry,
  migrateNode,
  settingsJsonSchema,
} from '@erp/blocks';
import {
  type BlockNode,
  type ConfigLimits,
  DEFAULT_CONFIG_LIMITS,
  type JsonObject,
  type PageBody,
} from '@erp/config';
import { emptySettings } from '../forms/index.ts';
import { canonical, raiseNode } from '../page-editor/raise.ts';
import { countNodes, depthOf, PAGE_DEPTH_MAX } from '../page-editor/tree.ts';
import type { DraftStore } from '../store.ts';
import { type FromPuckOptions, fromPuck } from './convert.ts';

export { canonical };

function nodesOf(root: BlockNode): Map<string, BlockNode> {
  const map = new Map<string, BlockNode>();
  const visit = (n: BlockNode) => {
    map.set(n.id, n);
    for (const c of n.children ?? []) visit(c);
    for (const list of Object.values(n.slots ?? {})) for (const c of list) visit(c);
  };
  visit(root);
  return map;
}

/** What a block says, whatever its id: two blocks with the same print mean the same. */
const printOf = (n: BlockNode): string => canonical([n.type, n.v, n.settings]);

/**
 * The prints of the blocks of an older version that the page had in one editor session, by the
 * session's map of ids (convert.ts): a block new to the page with one of them is a copy of a block
 * nobody edited, or that block brought back by an undo.
 */
const olderOf = new WeakMap<object, Set<string>>();

function rememberOlder(
  before: ReadonlyMap<string, BlockNode>,
  registry: BlockRegistry,
  session: object,
): ReadonlySet<string> {
  const older = olderOf.get(session) ?? new Set<string>();
  olderOf.set(session, older);
  for (const node of before.values()) {
    if (node.v < (registry.get(node.type)?.version ?? 0)) older.add(printOf(node));
  }
  return older;
}

/**
 * `node` with every edited block raised: one whose settings or version differ from the same block
 * in `before`, or a new one that is no copy of an unedited block (`older`): a copy of a block
 * edited just before still has the old `v`, because Puck keeps it. For the same reason the same
 * data compares equal to the raised page and is not saved a second time.
 */
function raiseEdited(
  node: BlockNode,
  before: ReadonlyMap<string, BlockNode>,
  older: ReadonlySet<string>,
  registry: BlockRegistry,
): BlockNode {
  const old = before.get(node.id);
  const def = registry.get(node.type);
  const edited = old
    ? old.v !== node.v || canonical(old.settings) !== canonical(node.settings)
    : !older.has(printOf(node));
  const out = { ...(edited && def ? raiseNode(def, node) : node) };
  const each = (list: BlockNode[]) => list.map((c) => raiseEdited(c, before, older, registry));
  if (out.children) out.children = each(out.children);
  if (out.slots) {
    out.slots = Object.fromEntries(Object.entries(out.slots).map(([k, l]) => [k, each(l)]));
  }
  return out;
}

/**
 * Whether the settings hold the page back. A block of an older version is judged as it will be
 * read, migrated. A copy of one of a version newer than this client knows cannot be judged here
 * and holds nothing back.
 */
function refused(def: AnyBlockDefinition, node: BlockNode, isNew: boolean): boolean {
  if (node.v > def.version) return !isNew && !def.settings.safeParse(node.settings).success;
  try {
    migrateNode(def, node);
    return false;
  } catch {
    return true;
  }
}

/** The order and nesting of the blocks, without their settings. */
function shapeOf(root: BlockNode): string {
  const part = (n: BlockNode): unknown => [
    n.id,
    (n.children ?? []).map(part),
    Object.entries(n.slots ?? {}).map(([k, l]) => [k, l.map(part)]),
  ];
  return JSON.stringify(part(root));
}

/** The cause the store knows an invalid block's settings by (the tree editor uses the same). */
export const settingsCause = (blockId: string): string => `settings:${blockId}`;

export type SaveResult =
  | { status: 'same'; body: PageBody }
  | { status: 'saved'; body: PageBody }
  | { status: 'refused'; body: PageBody };

export interface SaveOptions extends FromPuckOptions {
  registry: BlockRegistry;
  /** Wait this long before a change of settings goes out; a change of structure goes at once. */
  settingsDelayMs?: number;
  /** The fair-use limits (configuration.md §6.7); absent: the defaults. */
  limits?: ConfigLimits;
}

/**
 * Converts Puck's data to the page and edits the page in the store. `base` is the page as the
 * editor last knew it (what it wrote, or what it was opened on).
 */
export function saveVisual(
  store: Pick<DraftStore, 'editPage' | 'setInvalid'>,
  pageId: string,
  base: PageBody,
  data: unknown,
  options: SaveOptions,
): SaveResult {
  const { registry, settingsDelayMs = 300, limits = DEFAULT_CONFIG_LIMITS, ...convert } = options;
  const read = fromPuck(data, base, convert);
  const before = nodesOf(base.root);
  const older = rememberOlder(before, registry, convert.ids ?? {});
  const next = { ...read, root: raiseEdited(read.root, before, older, registry) };
  if (canonical(next) === canonical(base)) return { status: 'same', body: base };
  if (countNodes(next.root) > limits.pageNodes || depthOf(next.root) > PAGE_DEPTH_MAX) {
    return { status: 'refused', body: base };
  }
  const after = nodesOf(next.root);
  for (const id of before.keys()) if (!after.has(id)) store.setInvalid(settingsCause(id), false);
  for (const [id, node] of after) {
    const old = before.get(id);
    if (old && old.v === node.v && canonical(old.settings) === canonical(node.settings)) continue;
    const def = registry.get(node.type);
    if (!def) continue;
    store.setInvalid(settingsCause(id), refused(def, node, !old), pageId);
  }
  const structural = shapeOf(base.root) !== shapeOf(next.root);
  store.editPage(pageId, () => next, {
    delayMs: structural ? 0 : settingsDelayMs,
    source: `visual:${pageId}`,
    from: base,
  });
  return { status: 'saved', body: next };
}

/**
 * What holds several top-level blocks: a `text` block with its empty settings, as the tree editor
 * puts around a top block that holds no others. Undefined when the registry has no text block.
 */
export function textWrapper(registry: BlockRegistry): FromPuckOptions['wrap'] {
  const def = registry.get('text');
  if (!def) return undefined;
  return (children, id) => ({
    id,
    type: 'text',
    v: def.version,
    settings: emptySettings(settingsJsonSchema(def)) as JsonObject,
    children,
  });
}
