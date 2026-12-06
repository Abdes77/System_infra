// Compiles an expression to parameterized SQL (docs/contracts/records.md §4.7). Built by S016.
import type { CompiledExpr, CompileOptions, Expr, FieldResolver, Scope } from '../contract.ts';
import { notBuilt } from '../pending.ts';

export function compileExpr(
  _expr: Expr,
  _resolve: FieldResolver | null,
  _scope: Scope,
  _opts: CompileOptions = {},
): CompiledExpr {
  throw notBuilt('compileExpr', 'S016');
}
