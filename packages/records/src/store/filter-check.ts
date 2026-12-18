// Whether `records.list` would accept a filter on a type for a reader from whom `hidden` fields are
// hidden (docs/design/part-21.md 2.7: a device downloads a working set through `records.list`, so
// a working set's filter is stored only when every reader's list would take it). The check runs
// the same two functions `listParts` runs, `parseExpr` and `compileExpr`, against the type as
// `readAccessOrNull` shows it to that reader: a hidden field resolves exactly like a field the
// type does not have. Nothing here reads the database; the SQL it builds is thrown away.
import { ExprError, type ExprErrorReason, type RecordTypeDef, type Scope } from '../contract.ts';
import { parseExpr } from '../expr/schema.ts';
import { compileExpr } from '../sql/compile.ts';
import { fieldSql } from '../sql/field-sql.ts';

/**
 * A user id for the scope of the check. `scopeOf` gives the caller's id; the check has no caller,
 * and the value of `user.id` is a parameter of the SQL, never a reason to refuse.
 */
const CHECK_USER_ID = '00000000-0000-7000-8000-000000000000';

/**
 * The reason `records.list` would refuse `filter` on `type` for a reader from whom the fields
 * `hidden` are hidden (the codes of `parseExpr` and of the check against the type), or null when
 * it would accept it. A field of another type, or a hidden one, is `unknown_field`.
 */
export function filterIssue(
  type: RecordTypeDef,
  filter: unknown,
  hidden: ReadonlySet<string>,
): ExprErrorReason | null {
  // The type as the reader sees it, built exactly as `readAccessOrNull` builds `visible`.
  const fieldIds = new Set(type.fields.map((f) => f.id));
  const hides = [...hidden].some((id) => fieldIds.has(id));
  const visible: RecordTypeDef = hides
    ? { ...type, fields: type.fields.filter((f) => !hidden.has(f.id)) }
    : type;
  // The scope of the shape `scopeOf` gives a query without its own scope.
  const scope: Scope = { user: { id: CHECK_USER_ID }, now: new Date().toISOString() };
  try {
    compileExpr(parseExpr(filter), (ref) => fieldSql(visible, ref), scope);
    return null;
  } catch (error) {
    if (error instanceof ExprError) return error.reason;
    throw error;
  }
}
