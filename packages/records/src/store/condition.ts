// A permission condition compiled for the rows of one type (docs/contracts/permissions.md §1.5,
// §3.2, §4). Shared by the read side (`readAccess`, get.ts) and the write side (access.ts), so a
// condition means exactly the same on a read and on a write.
import { ExprError, type RecordTypeDef, type Scope } from '../contract.ts';
import { parseExpr } from '../expr/schema.ts';
import { compileExpr } from '../sql/compile.ts';
import { fieldSql } from '../sql/field-sql.ts';
import type { StoreContext } from './get.ts';

/** A compiled condition: its SQL over the row alias `r`, its parameters pushed onto `params`. */
export type RowCondition = (params: unknown[]) => string;

/**
 * `when` compiled for rows of `type` through `compileExpr` and `fieldSql` over all fields of the
 * type, hidden ones included, with the scope of §1.5 only: the variables of a query never reach
 * it (§3.3). Null when it does not compile (an `ExprError`, for example a field the type no
 * longer has): a broken condition never allows (§1.6, §2.6).
 */
export function compileCondition(
  ctx: Pick<StoreContext, 'actor' | 'now'>,
  type: RecordTypeDef,
  when: unknown,
): RowCondition | null {
  const compile = (firstParam: number) => {
    const scope: Scope = { user: { id: ctx.actor.userId }, now: ctx.now().toISOString() };
    return compileExpr(parseExpr(when), (ref) => fieldSql(type, ref), scope, { firstParam });
  };
  try {
    compile(1);
  } catch (e) {
    if (e instanceof ExprError) return null;
    throw e;
  }
  return (params) => {
    const compiled = compile(params.length + 1);
    params.push(...compiled.params);
    return `(${compiled.sql})`;
  };
}
