// Conditions in words: any stored condition as a tree and as a sentence
// (autobuild/steps/TUI02-CONDITION.md, "Pure functions"). Pure: no React, no I/O.
//
// `t` gets keys with their namespace (`builder:condition.…`, `records:list.op.…`), so the caller's
// own default namespace does not matter.
import type {
  ConditionIds,
  ConditionNames,
  ConditionVariable,
  WordsNode,
  WordsValue,
} from './types.ts';

/**
 * The tree of a stored condition, also one the lines cannot show; `unknown` for one that neither
 * `parseRoleCondition` nor `parseExpr` accepts. A comparison without a field on its left has
 * `field: null` and all its operands as `values`, as `access.explain` gives it.
 */
export function treeOf(_expr: unknown): WordsNode {
  throw new Error('built by TUI02S02b');
}

/** The tree of the comparisons `access.explain` gives, from their `path`; `unknown` for none. */
export function treeOfLines(
  _lines: readonly {
    path: string;
    field: string | null;
    op: string;
    values: WordsValue[] | null;
  }[],
): WordsNode {
  throw new Error('built by TUI02S02b');
}

/** The unit, person and record ids the literals of a tree hold, each once. */
export function idsIn(_node: WordsNode, _fields: ConditionNames['fields']): ConditionIds {
  throw new Error('built by TUI02S02b');
}

/** Whether somebody without a unit (or a group) may reach every record with this condition. */
export function mayReachAll(_node: WordsNode, _variables: readonly ConditionVariable[]): boolean {
  throw new Error('built by TUI02S02b');
}

/** One sentence for a summary or an `aria-label`. It never holds a raw id. */
export function sentenceOf(
  _node: WordsNode,
  _names: ConditionNames,
  _t: (key: string, values?: Record<string, unknown>) => string,
): string {
  throw new Error('built by TUI02S02b');
}
