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

/** What the list of the record's people writes: a name, or a name and one below it. */
const CHOSEN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/;

/**
 * A problem of `body`, with the text its positions cover. Somebody from the record is chosen by
 * words and not written: a name there that does not answer may be one the person may not see, and
 * is not quoted.
 */
export function problemText(t: Translate, body: unknown, issue: WorkflowIssue): string {
  if (issue.code === 'unknown_name' && /\.userFields\.\d+$/.test(issue.path)) {
    const formula = coveredText(body, { ...issue, from: 0, to: Number.POSITIVE_INFINITY });
    if (CHOSEN.test(formula)) return issueText(t, { path: issue.path, code: 'missing_ref' });
  }
  return issueText(t, issue, coveredText(body, issue));
}

const firstCovered = new WeakMap<WorkflowIssue, string>();

/**
 * What a problem's positions covered in `text`, the text of an input, when the problem was first
 * shown there. An answer stays while a newer text is checked, and its positions are of the older
 * one: read again they would name words the problem was never about.
 */
export function coveredAtFirst(issue: WorkflowIssue, text: string): string {
  let covered = firstCovered.get(issue);
  if (covered === undefined) {
    covered = issue.from === undefined ? '' : text.slice(issue.from, issue.to);
    firstCovered.set(issue, covered);
  }
  return covered;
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
