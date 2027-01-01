// Walks a page's block tree for printing: which records the blocks need, and the `PrintNode` each
// block that defines `print` gives. A block without `print` is skipped, but the blocks inside it
// (the slots of tabs, the children of a layout block) are still walked. Pure: no React, no API.
import {
  type AnyBlockDefinition,
  type BlockNode,
  type BlockRegistry,
  type DataNeed,
  migrateNode,
  type PrintContext,
  type PrintNode,
  type Scope,
} from '@erp/blocks';
import type { ResolvedRecordType } from '@erp/config';
import { type Expr, evaluate } from '@erp/records/expr';

export interface PrintWalk {
  registry: BlockRegistry;
  /** The tenant's feature keys; a block whose feature is missing is left out. */
  features: readonly string[];
  scope: Scope;
  /** The record types the user sees; a block that types a range by its fields needs them. */
  recordTypes?: readonly ResolvedRecordType[];
}

function shows(expr: Expr | undefined, scope: Scope): boolean {
  if (!expr) return true;
  try {
    return evaluate(expr, null, scope);
  } catch {
    return false;
  }
}

/** The definition and migrated settings of a node that prints or reads data; else `null`. */
function resolveNode(
  node: BlockNode,
  walk: PrintWalk,
): { def: AnyBlockDefinition; settings: unknown } | null {
  const def = walk.registry.get(node.type);
  if (!def || !walk.features.includes(def.feature)) return null;
  try {
    return { def, settings: migrateNode(def, node).settings };
  } catch {
    return null;
  }
}

/**
 * The children and slots of a node, in order, without the tabs a block `tabs` does not offer: those
 * that name a feature the tenant lacks (as `offeredNodes` of `packages/print/src/walk.ts`).
 */
function childNodes(node: BlockNode, features: readonly string[]): BlockNode[] {
  const tabs = (node.settings as { tabs?: unknown } | undefined)?.tabs;
  const off = (node.type === 'tabs' && Array.isArray(tabs) ? tabs : [])
    .filter((tab) => tab?.feature && !features.includes(tab.feature))
    .map((tab) => tab.id);
  const slots = Object.entries(node.slots ?? {}).filter(([name]) => !off.includes(name));
  return [...(node.children ?? []), ...slots.flatMap(([, nodes]) => nodes)];
}

/** What a print can load: records. */
export type PrintableNeed = Extract<DataNeed, { source: 'records' }>;

/**
 * The needs of records of every visible block of the tree, once each. A view of a module is not
 * loaded for a print: its block prints without rows, as a list that cannot be loaded does.
 */
export function printNeeds(root: BlockNode, walk: PrintWalk): PrintableNeed[] {
  const out = new Map<string, PrintableNeed>();
  const visit = (node: BlockNode) => {
    if (!shows(node.visibleWhen, walk.scope)) return;
    const r = resolveNode(node, walk);
    if (r?.def.print && r.def.data) {
      try {
        for (const need of r.def.data(r.settings, walk.scope, walk.recordTypes)) {
          if (need.source === 'records') out.set(JSON.stringify(need), need);
        }
      } catch {
        // a block whose needs cannot be worked out prints without data
      }
    }
    for (const child of childNodes(node, walk.features)) visit(child);
  };
  visit(root);
  return [...out.values()];
}

/** The print layout of the page: the `print` of each block that has one, in page order. */
export function printTree(root: BlockNode, walk: PrintWalk, ctx: PrintContext): PrintNode {
  const visit = (node: BlockNode): PrintNode[] => {
    if (!shows(node.visibleWhen, walk.scope)) return [];
    const r = resolveNode(node, walk);
    const own: PrintNode[] = [];
    if (r?.def.print) {
      try {
        own.push(r.def.print({ id: node.id, settings: r.settings, emit: () => undefined }, ctx));
      } catch (error) {
        console.warn(`block ${node.id} could not be printed and was left out`, error);
      }
    }
    return [...own, ...childNodes(node, walk.features).flatMap(visit)];
  };
  return { kind: 'stack', children: visit(root) };
}
