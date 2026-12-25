// One step in the drawer: its name, then the form of its type, on a copy. The check reads the
// body with the copy in it.
import { useTranslation } from '@erp/i18n';
import { Skeleton } from '@erp/ui';
import { canonicalJson, type Step, type WorkflowBody, workflowBodySchema } from '@erp/workflow';
import { type ComponentType, Suspense, useState } from 'react';
import { type FormLookups, FormLookupsProvider, LocalizedTextEditor } from '../forms/index.ts';
import { DrawerCheck, DrawerCheckNote } from './DrawerCheck.tsx';
import { EditorDrawer } from './EditorDrawer.tsx';
import { coveredText, issueText } from './issue-text.ts';
import { stepForms } from './steps/index.ts';
import type { StepFormProps } from './steps/types.ts';
import { useCheck } from './use-workflow-check.ts';
import { useWorkflowEditor } from './WorkflowEditor.tsx';

const LIST = { paddingInlineStart: 16 } as const;

/** The step with `name`; with no text in any language it has none. */
function named(step: Step, name: Record<string, string>): Step {
  const { name: _old, ...rest } = step;
  return Object.values(name).every((v) => v === '') ? rest : { ...rest, name };
}

export interface StepDrawerProps {
  stepId: string;
  title: string;
  lookups: FormLookups;
  offText: string | undefined;
  onClose(): void;
}

export function StepDrawer({ stepId, ...props }: StepDrawerProps) {
  const { body } = useWorkflowEditor();
  const step = body.steps.find((s) => s.id === stepId);
  // A step somebody else removed has no drawer any more.
  return step ? <Open stored={step} {...props} /> : null;
}

function Open({
  stored,
  title,
  lookups,
  offText,
  onClose,
}: Omit<StepDrawerProps, 'stepId'> & { stored: Step }) {
  const { t } = useTranslation('workflowEditor');
  const { id, body, locked, save } = useWorkflowEditor();
  const [draft, setDraft] = useState<Step>(stored);
  // What was typed for the name, also while every text of it is empty.
  const [name, setName] = useState<Record<string, string>>(() => ({ ...stored.name }));
  const next: WorkflowBody = {
    ...body,
    steps: body.steps.map((s) => (s.id === draft.id ? draft : s)),
  };
  const valid = workflowBodySchema.safeParse(next).success;
  const Form = stepForms[draft.type] as unknown as ComponentType<StepFormProps>;
  return (
    <DrawerCheck id={id} body={next}>
      <EditorDrawer
        open
        title={title}
        dirty={canonicalJson(draft) !== canonicalJson(stored)}
        canSave={valid && !locked}
        cannotSaveReason={!valid ? t('editor.cannotSave') : offText}
        onSave={() => save(next)}
        onClose={onClose}
      >
        <DrawerCheckNote />
        <Problems stepId={draft.id} body={next} />
        <FormLookupsProvider lookups={lookups}>
          <LocalizedTextEditor
            label={t('tree.name')}
            value={name}
            onChange={(written) => {
              setName(written);
              setDraft((d) => named(d, written));
            }}
          />
          <Suspense fallback={<Skeleton className="h-5" />}>
            <Form key={draft.type} step={draft} onChange={setDraft} body={next} />
          </Suspense>
        </FormLookupsProvider>
      </EditorDrawer>
    </DrawerCheck>
  );
}

/** The problems of the step as it is typed. */
function Problems({ stepId, body }: { stepId: string; body: WorkflowBody }) {
  const { t } = useTranslation('workflowEditor');
  const issues = useCheck().places.steps.get(stepId) ?? [];
  if (issues.length === 0) return null;
  return (
    <ul data-slot="drawer-issues" className="m-0 text-sm text-destructive" style={LIST}>
      {issues.map((issue) => (
        <li key={`${issue.path} ${issue.code} ${issue.from ?? ''}`} data-code={issue.code}>
          {issueText(t, issue, coveredText(body, issue))}
        </li>
      ))}
    </ul>
  );
}
