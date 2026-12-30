// What the money of an order rests on that no row holds, in the shape of `../invoicing/unstored.ts`
// (its column list is about invoices). A formula over other records or over the clock is worked out
// when it is shown, so the rows an order is computed from lack its value and it would count as empty:
// `value_not_stored`. A net made without such a value looks right and is wrong, so there is none:
// neither `orders.calculate` nor the job `purchasing.recalc` gives one. A formula the row does hold
// counts as the value it holds, and one a job stores cannot stand on these tables (`postingRule`).
// Server only.
import type { RecordTypeDef, SchemaView } from '@erp/records';
import { plansOf } from '@erp/records/formula/server';
import { columns } from '../invoicing/context.ts';
import type { PurchasingTypes } from './context.ts';
import type { Issue } from './rules.ts';

/** The columns the nets and the total rest on, of those a tenant may put a formula on. */
const ORDER = ['currency'] as const;
const LINE = ['quantity', 'unit_price', 'discount_percent'] as const;

/** Whether the field on `column` is a formula that is worked out only when it is shown. */
function onRead(schema: SchemaView, type: RecordTypeDef, column: string): boolean {
  const field = type.fields.find((f) => f.id === columns(type)[column]);
  // Asked first: plans are made anew for a schema nobody planned yet, and most have no such field.
  if (field?.computed === undefined) return false;
  return plansOf(schema).types.get(type.id)?.computed.get(field.id)?.mode === 'read';
}

/** The issues of such values: at the column of the header, and at `lines` for one of the lines. */
export function unstoredIssues(schema: SchemaView, { order, orderLine }: PurchasingTypes): Issue[] {
  const issues: Issue[] = ORDER.filter((column) => onRead(schema, order, column)).map((path) => ({
    path,
    code: 'value_not_stored',
  }));
  if (LINE.some((column) => onRead(schema, orderLine, column))) {
    issues.push({ path: 'lines', code: 'value_not_stored' });
  }
  return issues;
}
