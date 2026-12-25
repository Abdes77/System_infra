// A rollback the workflow checks of the tenant refuse (docs/contracts/configuration.md §7.15,
// §10.7), as data for the console: `upgrades.rollback` answers VALIDATION with an issue at
// `objects.<workflow id>` per workflow and code, or at `objects` for the limit of enabled workflows.
// The message of an issue is for programs (JSON, in English): it is never shown. What each code
// means and what to do is docs/RUNBOOK.md, "Rollback refused for a customer".
import { effectiveConfig } from '@erp/config';
import { errorCode, issuesOf } from '../../api';

/** The codes with a text of their own (`rollback.refused.code.*`); any other gets `other`. */
export const REFUSAL_CODES = [
  'run_as_exceeds',
  'missing_ref',
  'invalid_formula',
  'too_many_active',
] as const;

/** What one workflow refuses; `workflowId` null: the workspace as a whole. */
export interface WorkflowRefusal {
  workflowId: string | null;
  /** Each code once, in the order of the answer. */
  codes: string[];
}

/**
 * The refusals of a rollback by workflow, in the order of the answer; empty for any other failure
 * (the rollback itself checks nothing else of the configuration, so an issue at `objects` is one
 * of the workflow checks, also with a code this console does not know yet).
 */
export function workflowRefusals(error: unknown): WorkflowRefusal[] {
  if (errorCode(error) !== 'VALIDATION') return [];
  const found = new Map<string | null, WorkflowRefusal>();
  for (const { path, code } of issuesOf(error)) {
    const [head, id = null] = String(path).split('.');
    if (head !== 'objects') continue;
    const refusal = found.get(id) ?? { workflowId: id, codes: [] };
    found.set(id, refusal);
    if (!refusal.codes.includes(code)) refusal.codes.push(code);
  }
  return [...found.values()];
}

/** The key of a code's text under `rollback.refused.code`. */
export const refusalTextKey = (code: string): string =>
  (REFUSAL_CODES as readonly string[]).includes(code) ? code : 'other';

type Stack = Parameters<typeof effectiveConfig>[0];

/** The kinds of objects these screens name: what a notice of an upgrade points at. */
const NAMED = ['workflow', 'role', 'field'] as const;

/** The names (language maps) of the workflows, roles and fields of a tenant's configuration, by id. */
export function objectNamesOf(found: unknown): Map<string, Record<string, string>> {
  const { draft, layers } = found as { draft: { doc: Stack['doc'] }; layers: Stack['layers'] };
  return new Map(
    effectiveConfig({ layers, doc: draft.doc }).objects.flatMap((o) =>
      (NAMED as readonly string[]).includes(o.kind)
        ? [[o.id, (o.body as { name: Record<string, string> }).name] as const]
        : [],
    ),
  );
}
