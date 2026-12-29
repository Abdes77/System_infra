// One line of the builder's list of draft issues: for a data source its name and our text of the
// rule it breaks, for everything else the path and the code.
import type { LiveObject } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import type { DraftIssue } from '../source.ts';
import { sourceIssue } from './mistakes.ts';

export function IssueText({
  issue,
  objects,
}: {
  issue: DraftIssue;
  objects: readonly LiveObject[];
}) {
  const { t, i18n } = useTranslation('datasources');
  const found = sourceIssue(issue, objects);
  if (!found) return `${issue.path}: ${issue.code}`;
  const { source, textKey } = found;
  const name = source ? text(source.body.name, i18n.language) || source.key : '';
  return name === '' ? t(textKey) : t('editor.issue.line', { name, text: t(textKey) });
}
