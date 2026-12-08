// Helpers over formula trees (docs/FORMULAS.md, "The tree"). Plain JSON work only: no parser
// library, so every entry may import this file.
import type { Node } from './types.ts';

/** The child nodes of a node, in text order (a call's `where` follows its first argument). */
export function childNodes(node: Node): Node[] {
  switch (node.k) {
    case 'un':
      return [node.a];
    case 'bin':
      return [node.l, node.r];
    case 'call': {
      if (node.where === undefined) return node.args;
      const [first, ...rest] = node.args;
      return first === undefined ? [node.where] : [first, node.where, ...rest];
    }
    case 'rollup':
      return node.where === undefined ? [] : [node.where];
    default:
      return [];
  }
}

/** Counts the nodes of a tree ("Limits", "Nodes"); stops early once the count passes `stopAbove`. */
export function countNodes(node: Node, stopAbove = Number.POSITIVE_INFINITY): number {
  let count = 0;
  const stack: Node[] = [node];
  while (stack.length > 0) {
    const n = stack.pop() as Node;
    count++;
    if (count > stopAbove) return count;
    stack.push(...childNodes(n));
  }
  return count;
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    // An own data member, also for `__proto__` (assignment would change the copy's prototype).
    if (key !== 'at') {
      Object.defineProperty(out, key, {
        value: strip(v),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return out;
}

/** A copy of the tree without the `at` positions of its nodes. */
export function stripPositions(node: Node): Node {
  return strip(node) as Node;
}
