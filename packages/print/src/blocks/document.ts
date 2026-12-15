// `print.document`: the root of a print template, with the slots `header`, `body` and `footer`
// (design part 10, section 4.2). `documentParts` walks each slot on its own; a page number in the
// body is left out with the notice `placement` (it belongs in the header or footer, design 2.18).
import type { DocNode } from '../model.ts';
import {
  type BlockNode,
  buildTree,
  definePrint,
  type PrintCtx,
  type PrintNotice,
  type PrintWalk,
} from '../walk.ts';
import { recordNeed } from './common.ts';
import { type DocumentSettings, documentSettingsDef } from './settings/document.ts';

export const printDocument = definePrint<DocumentSettings>({
  ...documentSettingsDef,
  feature: 'print.templates',
  // The printed record itself: the loader reads it with the person's store.
  needs: (_settings, scope) => {
    const need = recordNeed(scope, []);
    return need ? [need] : [];
  },
  print: (_settings, _ctx, children) => ({ kind: 'stack', children: children.body ?? [] }),
});

/** The root's settings at the definition's version and valid; `null` when they cannot be. */
function rootSettings(root: BlockNode, walk: PrintWalk): DocumentSettings | null {
  const def = walk.registry.get(root.type) ?? printDocument;
  if (!Number.isInteger(root.v) || root.v < 1 || root.v > def.version) return null;
  let settings: unknown = root.settings;
  if (root.v < def.version) {
    try {
      settings = def.migrate(structuredClone(root.settings), root.v);
    } catch {
      return null;
    }
  }
  const parsed = printDocument.settings.safeParse(settings);
  return parsed.success ? parsed.data : null;
}

/** The nodes without `print.pageNumber`, at any depth; each one left out is a notice. */
function withoutPageNumbers(nodes: readonly BlockNode[], notices: PrintNotice[]): BlockNode[] {
  const out: BlockNode[] = [];
  for (const node of nodes) {
    if (node.type === 'print.pageNumber') {
      notices.push({ nodeId: node.id, type: node.type, reason: 'placement' });
      continue;
    }
    const next: BlockNode = { ...node };
    if (node.children) next.children = withoutPageNumbers(node.children, notices);
    if (node.slots) {
      const slots: Record<string, BlockNode[]> = {};
      for (const [name, list] of Object.entries(node.slots)) {
        slots[name] = withoutPageNumbers(list, notices);
      }
      next.slots = slots;
    }
    out.push(next);
  }
  return out;
}

/** The nodes of one slot of the root, own slots only. */
function slotOf(root: BlockNode, name: string): BlockNode[] {
  const slots = root.slots ?? {};
  return Object.hasOwn(slots, name) ? (slots[name] ?? []) : [];
}

function walkNodes(
  nodes: readonly BlockNode[],
  walk: PrintWalk,
  ctx: PrintCtx,
  notices: PrintNotice[],
): DocNode[] {
  const children: DocNode[] = [];
  for (const node of nodes) {
    const { tree, notices: own } = buildTree(node, walk, ctx);
    if (tree.kind === 'stack') children.push(...tree.children);
    else children.push(tree);
    notices.push(...own);
  }
  return children;
}

/**
 * The parts of a template whose root is `print.document`: its settings and the body, header and
 * footer printed separately (header and footer `null` when nothing in them prints). `null` when
 * the root is not a `print.document` or its settings do not migrate.
 */
export function documentParts(
  root: BlockNode,
  walk: PrintWalk,
  ctx: PrintCtx,
): {
  settings: DocumentSettings;
  body: DocNode;
  header: DocNode | null;
  footer: DocNode | null;
  notices: PrintNotice[];
} | null {
  if (root.type !== printDocument.type) return null;
  const settings = rootSettings(root, walk);
  if (!settings) return null;
  const notices: PrintNotice[] = [];
  const header = walkNodes(slotOf(root, 'header'), walk, ctx, notices);
  const body = walkNodes(withoutPageNumbers(slotOf(root, 'body'), notices), walk, ctx, notices);
  const footer = walkNodes(slotOf(root, 'footer'), walk, ctx, notices);
  return {
    settings,
    body: { kind: 'stack', children: body },
    header: header.length > 0 ? { kind: 'stack', children: header } : null,
    footer: footer.length > 0 ? { kind: 'stack', children: footer } : null,
    notices,
  };
}
