// Conditions as lines: a stored condition to the lines a person edits and back
// (autobuild/steps/TUI02-CONDITION.md, "Pure functions"). Pure: no React, no I/O.
//
// The value of a line, by its operator:
// - `eq` … `startsWith`: what the input holds (`literalOf` of `../forms/expr-rules.ts` reads it),
//   or `{ var: name }` for a variable. A stored date-time is its whole instant (ISO, UTC): the
//   input shows it in the reader's zone;
// - `in`: a list of such values, the list variables among them;
// - `hasAny`, `hasAll`: a list of ids, or the same joined by commas as `ExprEditor` holds them;
// - `empty`, `notEmpty`: none.
import type { ConditionChange, ConditionField, ConditionVariable, Lines } from './types.ts';

/**
 * The lines that show `expr`; `null` when they cannot: `fromLines` would not give the same
 * expression again (deep equal, the order of members free). No expression (`undefined`) is no line.
 */
export function toLines(
  _expr: unknown,
  _fields: readonly ConditionField[],
  _variables: readonly ConditionVariable[],
): Lines | null {
  throw new Error('built by TUI02S02b');
}

/** The condition the lines stand for, or that it is not finished: never a smaller one. */
export function fromLines(
  _lines: Lines,
  _fields: readonly ConditionField[],
  _variables: readonly ConditionVariable[],
): ConditionChange {
  throw new Error('built by TUI02S02b');
}

/** The variables of a role condition: `user.id`, `now` and the role variables a field can hold. */
export function roleVariables(_t: (key: string) => string): ConditionVariable[] {
  throw new Error('built by TUI02S02b');
}
