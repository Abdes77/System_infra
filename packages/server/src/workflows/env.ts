// The type environment of a formula of a workflow at a place (docs/design/part-08.md 2.21, 2.26):
// the one `workflowFormulaEnv` of `@erp/config` with the scope `scopeAt` of `@erp/workflow` gives,
// so the engine (T08E), `workflows.check` (T08CS08) and the draft's check (`stackIssues`) agree on
// what a formula may name.
import { type WorkflowEnvOptions, workflowFormulaEnv } from '@erp/config';
import type { SchemaView } from '@erp/records/model';
import { scopeAt, type WorkflowBody } from '@erp/workflow';

/** The `TypeEnv` of `@erp/formula`, as `@erp/config` gives it. */
export type WorkflowTypeEnv = ReturnType<typeof workflowFormulaEnv>;

/**
 * What a formula in step `at` of `body` may name, or in the trigger's condition with `'trigger'`
 * (an id that names no step gives the trigger's variables only). `opts.hidden` removes the fields
 * hidden from the acting user, so a formula naming one is `unknown_name`.
 */
export function workflowEnv(
  schema: SchemaView,
  body: WorkflowBody,
  at: string,
  opts: WorkflowEnvOptions = {},
): WorkflowTypeEnv {
  return workflowFormulaEnv(schema, body.trigger, scopeAt(body, at), opts);
}
