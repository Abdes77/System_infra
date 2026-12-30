// The draft's problems of its workflows, by name and in words, with the way to each page. The
// builder's general list keeps the problems of everything else.
import type { LiveObject } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { Alert, AlertDescription } from '@erp/ui';
import { useBuilder } from '../context.tsx';
import type { DraftIssue } from '../source.ts';
import { issueText } from './issue-text.ts';
import { workflowDraftIssuesById } from './issues.ts';
import { workflowObjectsOf } from './list.ts';
import { OpenWorkflowButton } from './PublishRefusal.tsx';

const LIST = { paddingInlineStart: 16 } as const;

/** The draft's problems that no workflow of the draft has. */
export function otherDraftIssues(
  issues: readonly DraftIssue[],
  objects: readonly LiveObject[],
): DraftIssue[] {
  const own = new Set([...workflowDraftIssuesById(issues, objects).values()].flat());
  return issues.filter((i) => !own.has(i));
}

export function DraftProblems() {
  const { t, i18n } = useTranslation('workflowEditor');
  const { store } = useBuilder();
  const byId = workflowDraftIssuesById(store.state?.issues ?? [], store.objects);
  if (byId.size === 0) return null;
  return (
    <Alert variant="destructive" data-slot="workflow-draft-problems">
      <AlertDescription className="min-w-0 justify-items-stretch gap-3 break-words">
        <h2 className="m-0 text-base font-bold">{t('list.problems')}</h2>
        {workflowObjectsOf(store.objects)
          .filter((w) => byId.has(w.id))
          .map((workflow) => {
            const name = text(workflow.body.name, i18n.language) || t('list.unnamed');
            // Two problems may read the same: each sentence is said once.
            const words = new Set(
              (byId.get(workflow.id) as DraftIssue[]).map((i) =>
                issueText(t, { path: '', code: i.code as never }),
              ),
            );
            return (
              <section
                key={workflow.id}
                data-slot="draft-workflow"
                aria-label={name}
                className="min-w-0"
              >
                <h3 className="m-0 text-sm font-bold">{name}</h3>
                <ul className="m-0 list-disc" style={LIST}>
                  {[...words].map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
                <OpenWorkflowButton id={workflow.id} name={name} />
              </section>
            );
          })}
      </AlertDescription>
    </Alert>
  );
}
