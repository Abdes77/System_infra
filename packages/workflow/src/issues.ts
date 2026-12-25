// `workflowIssues`: the tree checks plus every formula and template placeholder of a body through
// a checker the caller passes in (docs/design/part-08.md 2.20, 4.2a). This package never parses a
// formula: T08C passes the checker built on the formula language.
import { workflowInputSchema } from './schema.ts';
import { defOf, scopesOf, triggerScope } from './scope.ts';
import { parseTemplate } from './template.ts';
import { compareIssues, treeIssues } from './tree.ts';
import type { FormulaChecker, WorkflowBody, WorkflowIssue } from './types.ts';

/**
 * `treeIssues(body)` and the checker's issues, sorted as `treeIssues` sorts. While the shape fails
 * only the shape issues are returned and the checker is never called. Otherwise the checker gets,
 * in this order: `trigger.when` (purpose `condition`, expect `boolean`, the trigger's variables);
 * then per step in array order, with the scope at the step, every formula of the step type in its
 * order, then every placeholder of the template texts that parse (in `templates` order, languages
 * ascending, left to right; purpose `value`, no expect). A placeholder's issue positions are
 * shifted from the formula to the whole text.
 */
export function workflowIssues(body: unknown, checker: FormulaChecker): WorkflowIssue[] {
  const issues = treeIssues(body);
  let parsed: WorkflowBody;
  try {
    const result = workflowInputSchema.safeParse(body);
    if (!result.success) return issues;
    parsed = result.data;
  } catch {
    return issues;
  }
  const { trigger } = parsed;
  if (trigger.kind === 'record' && trigger.when !== undefined) {
    issues.push(
      ...checker({
        path: 'trigger.when',
        formula: trigger.when.formula,
        purpose: 'condition',
        expect: 'boolean',
        scope: triggerScope(trigger),
      }),
    );
  }
  const scopeOf = scopesOf(parsed);
  for (const step of parsed.steps) {
    const def = defOf(step.type);
    if (!def) continue;
    const scope = scopeOf(step.id);
    for (const f of def.formulas(step, { trigger, scope })) {
      issues.push(
        ...checker(
          f.expect === undefined
            ? { path: f.path, formula: f.formula, purpose: f.purpose, scope }
            : { path: f.path, formula: f.formula, purpose: f.purpose, expect: f.expect, scope },
        ),
      );
    }
    for (const t of def.templates(step)) {
      if (t.kind !== 'template') continue;
      for (const lang of Object.keys(t.text).sort(byCodeUnit)) {
        const template = parseTemplate(t.text[lang] as string);
        if (!template.ok) continue;
        const path = `${t.path}.${lang}`;
        for (const part of template.parts) {
          if (typeof part === 'string') continue;
          const found = checker({ path, formula: part.formula, purpose: 'value', scope });
          issues.push(...found.map((issue) => shifted(issue, part.from)));
        }
      }
    }
  }
  return issues.sort(compareIssues);
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** An issue of a placeholder's formula, its positions moved into the whole text. */
function shifted(issue: WorkflowIssue, by: number): WorkflowIssue {
  return {
    ...issue,
    ...(issue.from === undefined ? {} : { from: issue.from + by }),
    ...(issue.to === undefined ? {} : { to: issue.to + by }),
  };
}
