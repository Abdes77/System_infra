// Entry `@erp/formula/parse`: `parseFormula`, the only entry that loads the parser library
// (docs/FORMULAS.md, "Grammar", "Limits", "Issue codes and positions").
import { countNodes } from '../tree.ts';
import type { FormulaIssue, FormulaIssueCode, Node } from '../types.ts';
import { FORMULA_LIMITS } from '../types.ts';
import { lexFormula } from './lexer.ts';
import { parseTokens } from './parser.ts';

export { stripPositions } from '../tree.ts';

export type ParseResult = { ok: true; ast: Node } | { ok: false; issues: FormulaIssue[] };

const fail = (code: FormulaIssueCode, from: number, to: number): ParseResult => ({
  ok: false,
  issues: [{ code, from, to }],
});

/**
 * Parses a formula text into its unresolved tree, or returns exactly one issue: `too_long`
 * (checked before lexing), `syntax` (the first unexpected token), `too_deep` (the token that
 * opens level 33) or `too_complex` (counted after parsing). Never throws.
 */
export function parseFormula(src: string): ParseResult {
  const length = src.length;
  if (length > FORMULA_LIMITS.textMax) return fail('too_long', 0, length);
  let outcome: ReturnType<typeof parseTokens>;
  try {
    outcome = parseTokens(lexFormula(src));
  } catch {
    // Depth is bounded while parsing, so nothing should reach here; the entry still never throws.
    return fail('syntax', 0, length);
  }
  if (!outcome.ok) {
    const t = outcome.token;
    if (t === undefined) return fail(outcome.kind, length, length);
    return fail(outcome.kind, t.startOffset, t.startOffset + t.image.length);
  }
  if (countNodes(outcome.ast, FORMULA_LIMITS.nodesMax) > FORMULA_LIMITS.nodesMax) {
    return fail('too_complex', 0, length);
  }
  return { ok: true, ast: outcome.ast };
}
