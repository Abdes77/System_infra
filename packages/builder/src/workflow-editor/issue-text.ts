// A problem of a workflow in words, chosen by its code: never the code, a path or the server's
// text.
import type { useTranslation } from '@erp/i18n';
import type { WorkflowIssue } from '@erp/workflow';

/** The `t` of `useTranslation`. */
type Translate = ReturnType<typeof useTranslation>['t'];

/**
 * `covered`: the text a formula's problem points at. A problem with positions is one of a
 * formula, so the formula's words come first there (`unknown_name` is a code of both).
 */
export function issueText(t: Translate, issue: WorkflowIssue, covered = ''): string {
  const own = `workflowEditor:issue.${issue.code}`;
  const formula = `formula:issue.${issue.code}`;
  const keys = issue.from === undefined ? [own, formula] : [formula, own];
  return t([...keys, 'workflowEditor:issue.general'], { name: covered });
}

/** The text between an issue's positions in the formula or template at its path of `body`. */
export function coveredText(body: unknown, issue: WorkflowIssue): string {
  const { path, from, to } = issue;
  if (from === undefined || to === undefined) return '';
  let at: unknown = body;
  for (const part of path.split('.')) {
    if (Array.isArray(at)) {
      // A step is named by its id, anything else in a list by its place.
      at = at.find((x) => (x as { id?: unknown } | null)?.id === part) ?? at[Number(part)];
    } else at = (at as Record<string, unknown> | null | undefined)?.[part];
  }
  const text = typeof at === 'string' ? at : (at as { formula?: unknown } | undefined)?.formula;
  return typeof text === 'string' ? text.slice(from, to) : '';
}
