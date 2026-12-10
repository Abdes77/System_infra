// `formulaIssues`: what is wrong with the formulas, computed fields and rules of a schema
// (docs/design/part-07.md 2.20, 2.21, 4.6; docs/contracts/records.md §3.2). Called at the end of
// `schemaIssues`. The issues come from the same cached analysis as `plansOf`, so a schema is
// planned once however often it is checked.
//
// Paths: `types.<type id>.fields.<field id>.computed` (`.defaultValue`, `.showWhen`,
// `.autoNumber`), `types.<type id>.rules.<rule id>`, and `types.<type id>` for the count limits.
// Codes: `invalid_formula`, `formula_type`, `formula_cycle`, `too_many_formulas`, `needs_index`,
// `invalid_setting`.
import type { ValidationIssue } from '@erp/db';
import type { SchemaView } from '../contract.ts';
import { formulaIssuesOf } from './plans.ts';

/** The issues of the formulas of `schema`; empty when they are sound or there are none. */
export function formulaIssues(schema: SchemaView): ValidationIssue[] {
  return formulaIssuesOf(schema);
}
