// The columns of a view as a record type, so that the one filter format and its two back ends
// (`evaluator` and `compileExpr` of @erp/records) read a view's rows as they read records. The id
// of a field is the name of its column.
import type { ModuleViewSpec } from '@erp/module-registry';
import { type FieldDef, type RecordTypeDef, SYSTEM_FIELDS, type Values } from '@erp/records';
import { type Expr, evaluator, type Scope } from '@erp/records/expr';

/** The columns of the view without the `hidden` ones, which are then columns it does not have. */
export function pseudoType(spec: ModuleViewSpec, hidden: ReadonlySet<string>): RecordTypeDef {
  const fields = Object.entries(spec.columns)
    .filter(([name]) => !hidden.has(name))
    .map(
      ([name, { type, options }]): FieldDef => ({
        id: name,
        key: name,
        type,
        ...(options && { options: options.map(({ value }) => ({ id: value })) }),
      }),
    );
  return { id: spec.fullName, key: spec.fullName, storage: 'json', fields };
}

/**
 * Whether a row of the view, given as its values by column, passes the filter. Use it and not
 * `evaluator` itself: `evaluator` takes a column named like a system value of a record
 * (`createdAt`, `version`, …) for that value, of its type and not of the column's.
 */
export function rowFilter(
  type: RecordTypeDef,
  filter: Expr | null,
  scope: Scope,
): (values: Readonly<Record<string, unknown>>) => boolean {
  if (filter === null) return () => true;
  const own = (name: string) => (Object.hasOwn(SYSTEM_FIELDS, name) ? `column.${name}` : name);
  const renamed: RecordTypeDef = {
    ...type,
    fields: type.fields.map((field) => ({ ...field, id: own(field.id) })),
  };
  // In a checked filter only an operand has a member `field`.
  const expr = JSON.parse(JSON.stringify(filter), (member, value) =>
    member === 'field' ? own(value) : value,
  ) as Expr;
  const keeps = evaluator(expr, renamed, scope);
  return (values) => {
    const byField = Object.fromEntries(
      type.fields.map(({ id }) => [own(id), values[id]]),
    ) as Values;
    return keeps({ type: renamed, row: { values: byField } });
  };
}
