// The check in the browser, for staff, who have no `workflows.check`. A module of its own, loaded
// only when used: the formula parser comes with it. It names what it takes, since a lazy load of
// the whole of `@erp/config` would keep every export of it, the parser in the first load included.
// It answers what `workflowCheck` (packages/server/src/procedures/workflows.ts) answers staff; the
// server's `browser-check.test.ts` holds the two together.
import { effectiveConfig, isMemberRole, toSchemaView, workflowFormulaIssues } from '@erp/config';
import { type WorkflowIssue, workflowBodySchema, workflowRefs } from '@erp/workflow';
import type { DraftState } from '../source.ts';

/** Path, then code, then `from` (an issue without `from` first); code-unit order. */
function compareIssues(a: WorkflowIssue, b: WorkflowIssue): number {
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  return (a.from ?? -1) - (b.from ?? -1);
}

/**
 * The problems of `body` against the whole draft: those of its tree and formulas
 * (`workflowFormulaIssues`), then, for a body of a valid shape, what only the draft can tell: a
 * trigger that needs a role to run as or a type that exists, and names that are gone. People and
 * connections are no part of the draft and are not judged.
 */
export function browserCheck(
  state: Pick<DraftState, 'layers' | 'doc'>,
  body: unknown,
): WorkflowIssue[] {
  const effective = effectiveConfig({ layers: state.layers, doc: state.doc });
  const schema = toSchemaView(effective);
  const issues = workflowFormulaIssues(schema, body);
  const parsed = workflowBodySchema.safeParse(body);
  if (!parsed.success) return issues.sort(compareIssues);

  const { trigger, runAs } = parsed.data;
  const types = new Map(schema.types.map((t) => [t.id, new Set(t.fields.map((f) => f.id))]));
  // A role for the customers of the portal is none a workflow can name.
  const roles = new Set(
    effective.objects.flatMap((o) => (o.kind === 'role' && isMemberRole(o.body) ? [o.id] : [])),
  );
  if ((trigger.kind === 'schedule' || trigger.kind === 'webhook') && runAs.kind !== 'role') {
    issues.push({ path: 'runAs', code: 'run_as_required' });
  }
  if (trigger.kind === 'record' && !types.has(trigger.typeId)) {
    issues.push({ path: 'trigger.typeId', code: 'trigger_needs_type' });
  }
  for (const ref of workflowRefs(body)) {
    const known =
      ref.kind === 'record_type'
        ? types.has(ref.id)
        : ref.kind === 'role'
          ? roles.has(ref.id)
          : ref.kind !== 'field' ||
            (ref.typeId === undefined
              ? [...types.values()].some((fields) => fields.has(ref.id))
              : types.get(ref.typeId)?.has(ref.id) === true);
    if (!known) issues.push({ path: ref.path, code: 'missing_ref' });
  }
  return issues.sort(compareIssues);
}
