// Walks a page's block tree for printing: which records the blocks need, and the `PrintNode` each
// block that defines `print` or `lazyPrint` gives. A block without either is skipped, but the blocks inside it
// (the slots of tabs, the children of a layout block) are still walked. No React, no API.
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

const prints = (def: AnyBlockDefinition): boolean => Boolean(def.print ?? def.lazyPrint);

function childNodes(node: BlockNode): BlockNode[] {
  return [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
}

/** The data needs of every visible block of the tree, once each. */
export function printNeeds(root: BlockNode, walk: PrintWalk): DataNeed[] {
  const out = new Map<string, DataNeed>();
  const visit = (node: BlockNode) => {
    if (!shows(node.visibleWhen, walk.scope)) return;
    const r = resolveNode(node, walk);
    if (r && prints(r.def) && r.def.data) {
      try {
        for (const need of r.def.data(r.settings, walk.scope, walk.recordTypes)) {
          out.set(JSON.stringify(need), need);
        }
      } catch {
        // a block whose needs cannot be worked out prints without data
      }
    }
    for (const child of childNodes(node)) visit(child);
  };
  visit(root);
  return [...out.values()];
}

/**
 * The print layout of the page: the `print` of each block that has one, in page order. Rejects when
 * the code of a block's print could not be loaded: the page would lack a part, and nothing would say so.
 */
export async function printTree(
  root: BlockNode,
  walk: PrintWalk,
  ctx: PrintContext,
): Promise<PrintNode> {
  const visit = async (node: BlockNode): Promise<PrintNode[]> => {
    if (!shows(node.visibleWhen, walk.scope)) return [];
    const r = resolveNode(node, walk);
    const print = r && (r.def.print ?? (await r.def.lazyPrint?.())?.print);
    const own: PrintNode[] = [];
    if (print) {
      try {
        own.push(print({ id: node.id, settings: r.settings, emit: () => undefined }, ctx));
      } catch (error) {
        console.warn(`block ${node.id} could not be printed and was left out`, error);
      }
    }
    return [...own, ...(await Promise.all(childNodes(node).map(visit))).flat()];
  };
  return { kind: 'stack', children: await visit(root) };
}
