// A page's block tree: each node through `BlockBoundary` (registry lookup, feature, migration,
// lazy load, placeholder), its children and named slots rendered the same way, `visibleWhen`
// evaluated against the page scope, and the node's events bound to its actions (`on`).
import { BlockBoundary, type EventPayload } from '@erp/blocks';
import type { BlockNode } from '@erp/config';
import { type Expr, evaluate, type Scope } from '@erp/records/expr';
import type { ReactNode } from 'react';
import { useOpenPage, useRuntime } from './context.tsx';

/**
 * Whether a node shows. No condition: shown. A condition that cannot be evaluated without a
 * record (a field operand) or that `evaluate` refuses hides the node, with a warning.
 */
export function isVisible(expr: Expr | undefined, scope: Scope): boolean {
  if (!expr) return true;
  try {
    return evaluate(expr, null, scope);
  } catch (error) {
    console.warn('visibleWhen could not be evaluated; the block is hidden', error);
    return false;
  }
}

function renderNodes(nodes: readonly BlockNode[]): ReactNode[] {
  return nodes.map((child) => <BlockTree key={child.id} node={child} />);
}

export function BlockTree({ node }: { node: BlockNode }) {
  const { registry } = useRuntime('BlockTree');
  const { scope, runner } = useOpenPage('BlockTree');
  if (!isVisible(node.visibleWhen, scope)) return null;

  // Own members only: an event named like a member of `Object.prototype` is not bound by that.
  const actionOf = (event: string) =>
    node.on && Object.hasOwn(node.on, event) ? node.on[event] : undefined;
  const leads = (event: string) => actionOf(event) !== undefined;
  const emit = (event: string, payload: EventPayload = {}) => {
    const action = actionOf(event);
    if (!action) return;
    runner.run(action, payload).catch((error: unknown) => {
      console.warn(`the action of "${event}" on block ${node.id} failed`, error);
    });
  };
  const children = node.children?.length ? renderNodes(node.children) : undefined;
  const slots = node.slots
    ? Object.fromEntries(
        Object.entries(node.slots).map(([name, nodes]) => [name, renderNodes(nodes)] as const),
      )
    : undefined;
  return (
    <BlockBoundary registry={registry} node={node} emit={emit} leads={leads} slots={slots}>
      {children}
    </BlockBoundary>
  );
}
