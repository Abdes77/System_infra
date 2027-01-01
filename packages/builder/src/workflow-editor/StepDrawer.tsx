// One step in the drawer: its name, then the form of its type, on a copy. The check reads the
// body with the copy in it.
import type { LiveObject } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Skeleton } from '@erp/ui';
import { canonicalJson, type Step, type WorkflowBody, workflowBodySchema } from '@erp/workflow';
import type { WorkflowTreeLaneMember } from '@erp/workflow/editor';
import { type ComponentType, Suspense, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { type FormLookups, FormLookupsProvider, LocalizedTextEditor } from '../forms/index.ts';
import { DrawerCheck, DrawerCheckNote } from './DrawerCheck.tsx';
import { EditorDrawer } from './EditorDrawer.tsx';
import { OfferedNames } from './inputs/offered.tsx';
import { problemText } from './issue-text.ts';
import { workflowNameOk } from './NewWorkflow.tsx';
import { stepForms } from './steps/index.ts';
import type { StepFormProps } from './steps/types.ts';
import { useCheck } from './use-workflow-check.ts';
import { useWorkflowEditor } from './WorkflowEditor.tsx';

const LIST = { paddingInlineStart: 16 } as const;

/** Whether nothing but blanks was written, in any language. */
const isBlank = (name: Record<string, string>) => Object.values(name).every((v) => !v.trim());

/** The step with `name`; with no text in any language it has none. */
function named(step: Step, name: Record<string, string>): Step {
  const { name: _old, ...rest } = step;
  return isBlank(name) ? rest : { ...rest, name };
}

/** The record types whose fields the form of a step lists: of the record it writes, and of its values. */
function writtenTypes(step: Step, objects: readonly LiveObject[]): string[] {
  if (step.type !== 'createRecord' && step.type !== 'updateRecord') return [];
  const own =
    step.type === 'createRecord'
      ? [step.typeId]
      : step.target.kind === 'formula'
        ? [step.target.typeId]
        : [];
  const values = objects.flatMap((o) =>
    o.kind === 'field' && Object.hasOwn(step.values, o.id) ? [o.body.typeId] : [],
  );
  return [...own, ...values];
}

/** The members that say which step follows: the tree's, never a form's. */
const LINKS: Record<'next' | Exclude<WorkflowTreeLaneMember, 'start'>, true> = {
  next: true,
  // biome-ignore lint/suspicious/noThenProperty: `then` is the condition's lane member of the format
  then: true,
  else: true,
  approved: true,
  rejected: true,
};

/**
 * The copy at the place the body gives the step now: after a refused save the body is loaded
 * again, and somebody else may have put other steps around this one. So with the setting an email step
 * from before it has not: once somebody else gave it one, the step is no longer without.
 */
function placed(copy: Step, stored: Step): Step {
  const own = Object.entries(copy).filter(([member]) => !(member in LINKS));
  const links = Object.entries(stored).filter(([member]) => member in LINKS);
  const lacks = copy.type === 'email' && stored.type === 'email' && !('sendToUnconfirmed' in copy);
  const given = lacks
    ? Object.entries(stored).filter(([member]) => member === 'sendToUnconfirmed')
    : [];
  return Object.fromEntries([...own, ...given, ...links]) as unknown as Step;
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
  const { store } = useBuilder();
  const { id, body, locked, save } = useWorkflowEditor();
  const [copy, setCopy] = useState<Step>(stored);
  const draft = placed(copy, stored);
  // What was typed for the name, also while every text of it is empty.
  const [name, setName] = useState<Record<string, string>>(() => ({ ...stored.name }));
  const next: WorkflowBody = {
    ...body,
    steps: body.steps.map((s) => (s.id === draft.id ? draft : s)),
  };
  const nameOk = isBlank(name) || workflowNameOk(name);
  const valid = nameOk && workflowBodySchema.safeParse(next).success;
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
              setCopy((c) => named(c, written));
            }}
            errors={nameOk ? [] : [t('new.problem.name')]}
          />
          {/* The names come from the saved body, as in `FormulaInput`. */}
          <OfferedNames body={body} stepId={draft.id} also={writtenTypes(draft, store.objects)}>
            <Suspense fallback={<Skeleton className="h-5" />}>
              <Form key={draft.type} step={draft} onChange={setCopy} body={next} />
            </Suspense>
          </OfferedNames>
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
    <ul data-slot="drawer-issues" className="m-0 list-disc text-sm text-destructive" style={LIST}>
      {issues.map((issue) => (
        <li key={`${issue.path} ${issue.code} ${issue.from ?? ''}`} data-code={issue.code}>
          {problemText(t, body, issue)}
        </li>
      ))}
    </ul>
  );
}
