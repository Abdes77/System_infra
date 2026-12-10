// What the visual editor does with a change in Puck's data: converts it back to the page format
// and hands it to the draft store as an edit of the page (`editPage`), never to the API itself.
// The store turns the edit into `DraftOp`s. Settings a block's schema refuses are marked invalid
// first (`setInvalid`, naming the page), so the store holds the page back, whole, until they are
// valid again or the block is gone: the draft never receives them.
import { type BlockRegistry, settingsJsonSchema } from '@erp/blocks';
import {
  type BlockNode,
  type ConfigLimits,
  DEFAULT_CONFIG_LIMITS,
  type JsonObject,
  type PageBody,
} from '@erp/config';
import { emptySettings } from '../forms/index.ts';
import { countNodes, depthOf, PAGE_DEPTH_MAX } from '../page-editor/tree.ts';
import type { DraftStore } from '../store.ts';
import { type FromPuckOptions, fromPuck } from './convert.ts';

/** The same value however its keys are ordered: for comparing pages. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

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
  const next = fromPuck(data, base, convert);
  if (canonical(next) === canonical(base)) return { status: 'same', body: base };
  if (countNodes(next.root) > limits.pageNodes || depthOf(next.root) > PAGE_DEPTH_MAX) {
    return { status: 'refused', body: base };
  }
  const before = nodesOf(base.root);
  const after = nodesOf(next.root);
  for (const id of before.keys()) if (!after.has(id)) store.setInvalid(settingsCause(id), false);
  for (const [id, node] of after) {
    const old = before.get(id);
    if (old && old.v === node.v && canonical(old.settings) === canonical(node.settings)) continue;
    const def = registry.get(node.type);
    if (!def) continue;
    store.setInvalid(settingsCause(id), !def.settings.safeParse(node.settings).success, pageId);
  }
  const structural = shapeOf(base.root) !== shapeOf(next.root);
  store.editPage(pageId, () => next, {
    delayMs: structural ? 0 : settingsDelayMs,
    source: `visual:${pageId}`,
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
