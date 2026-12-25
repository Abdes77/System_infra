// The problems of a proposal in words: grouped as `issueGroup` says, each with the name of its
// object. Every name, code and message comes from a model or a server: text only, never markup.
import type { LocalizedText } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import type { DraftIssue, DraftState, Proposal } from '../source.ts';
import { type IssueGroup, issueGroup } from './issues.ts';
import { blocksOf, type Entry, isObject, liveObjects, textOf } from './objects.ts';

const GROUPS: readonly IssueGroup[] = ['stops', 'confirm', 'left', 'draft'];
/** The codes with a text of their own under `assist.issue.`; any other is `other`. */
const KNOWN = new Set([
  'block_settings',
  'feature_off',
  'tags_removed',
  'kind_not_allowed',
  'invalid_id',
  'too_many_ops',
  'roles_removed',
  'roles_widened',
  'stored_result',
]);

function nameOf(entry: Entry | undefined, language: string): string {
  if (!entry) return '';
  const { name, title, label, appName } = entry.body;
  for (const value of [name, title, label, appName]) {
    const said = isObject(value) ? textOf(text(value as LocalizedText, language)) : textOf(value);
    if (said) return said;
  }
  return entry.key;
}

export interface IssuesProps {
  issues: readonly DraftIssue[];
  base: DraftState;
  doc: Proposal['doc'];
}

export function Issues({ issues, base, doc }: IssuesProps) {
  const { t, i18n } = useTranslation('builder');
  if (issues.length === 0) return null;
  const before = liveObjects(base.layers, base.doc);
  const after = liveObjects(base.layers, doc as DraftState['doc']);
  const line = (issue: DraftIssue) => {
    // `objects.<id>` or `objects.<page>.nodes.<node>`
    const [, id = '', , node = ''] = issue.path.split('.');
    const entry = after.get(id) ?? before.get(id);
    return t(`assist.issue.${KNOWN.has(issue.code) ? issue.code : 'other'}`, {
      name: nameOf(entry, i18n.language) || t('assist.kind.other'),
      block: textOf(blocksOf(entry?.body).get(node)?.node.type),
      code: issue.code,
      roles: ('roles' in issue && Array.isArray(issue.roles) ? issue.roles : [])
        .map((id) => nameOf(after.get(id) ?? before.get(id), i18n.language) || String(id))
        .join(', '),
    });
  };
  return (
    <div data-slot="assist-issues" className="flex flex-col gap-2">
      <p className="m-0 font-medium">{t('assist.proposal.problems')}</p>
      {GROUPS.map((group) => {
        const own = issues.filter((i) => issueGroup(i.code) === group);
        if (own.length === 0) return null;
        return (
          <div key={group} data-group={group}>
            <p className="m-0 text-muted-foreground">{t(`assist.group.${group}`)}</p>
            <ul className="m-0 ps-5">
              {own.map((issue, i) => (
                <li key={i} className="break-words">
                  {line(issue)}
                  {issue.message ? (
                    <details>
                      <summary>{t('assist.proposal.detail')}</summary>
                      <p lang="en" dir="ltr" className="m-0 whitespace-pre-wrap">
                        {issue.message}
                      </p>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
