// One line of the builder's list of draft issues: for a data source its name and our text of the
// rule it breaks, for a role that the wrong people would hold its name and what to do, for everything
// else the path and the code.
import type { LiveObject } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import type { DraftIssue } from '../source.ts';
import { objectName, publishIssueText, ROLE_ISSUES } from '../store.ts';
import { sourceIssue } from './mistakes.ts';

export function IssueText({
  issue,
  objects,
}: {
  issue: DraftIssue;
  objects: readonly LiveObject[];
}) {
  const { t, i18n } = useTranslation('datasources');
  const { t: words } = useTranslation('builder');
  if (ROLE_ISSUES.includes(issue.code)) {
    // Nothing can be published while it stands here, so this is where it is said.
    const role = objectName(objects, issue.path.replace(/^objects\./, ''), i18n.language);
    const said = publishIssueText((key, values) => words(key, { ...values }), issue) ?? issue.code;
    return role === undefined ? said : t('editor.issue.line', { name: role, text: said });
  }
  const found = sourceIssue(issue, objects);
  if (!found) return `${issue.path}: ${issue.code}`;
  const { source, textKey } = found;
  const name = source ? text(source.body.name, i18n.language) || source.key : '';
  return name === '' ? t(textKey) : t('editor.issue.line', { name, text: t(textKey) });
}
