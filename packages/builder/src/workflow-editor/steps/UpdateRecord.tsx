// "Change a record": which record (the one that started it, one an earlier step made, or another
// one found by a formula) and the values it gets.
import { useTranslation } from '@erp/i18n';
import { Label } from '@erp/ui';
import { type Step, scopeAt, type WorkflowBody } from '@erp/workflow';
import { workflowStarterStep } from '@erp/workflow/editor';
import { useId, useRef } from 'react';
import { ErrorList, selectClass } from '../../forms/parts.tsx';
import { RecordTypePicker } from '../../forms/pickers.tsx';
import { issueText } from '../issue-text.ts';
import { stepLabels } from '../step-words.ts';
import { useIssues } from '../use-workflow-check.ts';
import { useWorkflowEditor } from '../WorkflowEditor.tsx';
import { FormBodyProvider } from './form-body.ts';
import type { StepFormProps } from './types.ts';
import { StepFormula, useTypeChange, ValuesEditor } from './ValuesEditor.tsx';

type UpdateStep = Extract<Step, { type: 'updateRecord' }>;
type Target = UpdateStep['target'];
type Kind = Target['kind'];

/** The type of the record that started it, when the trigger has one. */
export function triggerType(body: WorkflowBody, stepId: string): string | undefined {
  const starter = workflowStarterStep('updateRecord', { id: stepId }, body.trigger);
  return starter?.type === 'updateRecord' && starter.target.kind === 'trigger'
    ? (body.trigger as { typeId?: string }).typeId
    : undefined;
}

export default function UpdateRecord({ step, onChange, body }: StepFormProps<UpdateStep>) {
  const { t, i18n } = useTranslation('workflowEditor');
  const editor = useWorkflowEditor();
  const id = useId();
  const targetIssues = useIssues(`steps.${step.id}.target`);
  const nameIssues = useIssues(`steps.${step.id}.target.name`);
  const typeIssues = useIssues(`steps.${step.id}.target.typeId`);
  const typeChange = useTypeChange(step.values);
  /** What "another record" held when it was left, so that going back loses nothing. */
  const kept = useRef<Extract<Target, { kind: 'formula' }> | null>(null);

  const started = triggerType(body, step.id);
  // Of the saved body: the steps above are the same there, and it has none for a refused copy.
  const saved = scopeAt(editor.body, step.id).flatMap((e) =>
    e.kind === 'record' && 'from' in e ? [e] : [],
  );
  const labels = saved.length > 0 ? stepLabels(t as never, body, i18n.language) : null;
  const target = step.target;

  const typeOf = (to: Target): string | undefined => {
    if (to.kind === 'formula') return to.typeId || undefined;
    if (to.kind === 'trigger') return started;
    return saved.find((e) => e.name === to.name)?.typeId;
  };
  const typeId = typeOf(target);
  const retarget = (to: Target) => {
    if (target.kind === 'formula') kept.current = target;
    typeChange.change(typeId, typeOf(to), (values) => onChange({ ...step, target: to, values }));
  };

  const kinds: Kind[] = [
    ...(started !== undefined || target.kind === 'trigger' ? (['trigger'] as const) : []),
    ...(saved.length > 0 || target.kind === 'var' ? (['var'] as const) : []),
    'formula',
  ];
  const choose = (kind: Kind) => {
    if (kind === 'trigger') retarget({ kind });
    else if (kind === 'var') {
      // One of the type the values are of, when there is one: then nothing has to be dropped.
      const first = saved.find((e) => e.typeId === typeId) ?? saved[0];
      retarget({ kind, name: first?.name ?? '' });
    } else retarget(kept.current ?? { kind, typeId: typeId ?? '', id: { formula: '' } });
  };
  const words = (issues: ReturnType<typeof useIssues>) => [
    ...new Set(issues.map((i) => issueText(t, i))),
  ];

  return (
    <FormBodyProvider value={body}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-kind`}>{t('steps.updateRecord.target')}</Label>
        <select
          id={`${id}-kind`}
          className={selectClass}
          value={target.kind}
          aria-invalid={targetIssues.length > 0 || undefined}
          aria-describedby={targetIssues.length > 0 ? `${id}-problem` : undefined}
          onChange={(e) => choose(e.target.value as Kind)}
        >
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {t(`steps.updateRecord.targets.${kind}`)}
            </option>
          ))}
        </select>
        <ErrorList id={`${id}-problem`} errors={words(targetIssues)} />
      </div>
      {target.kind === 'var' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-var`}>{t('steps.updateRecord.var')}</Label>
          <select
            id={`${id}-var`}
            className={selectClass}
            value={target.name}
            aria-invalid={nameIssues.length > 0 || undefined}
            aria-describedby={nameIssues.length > 0 ? `${id}-var-problem` : undefined}
            onChange={(e) => retarget({ kind: 'var', name: e.target.value })}
          >
            {saved.some((e) => e.name === target.name) ? null : (
              <option value={target.name}>
                {t('steps.updateRecord.unknownVar', { name: target.name })}
              </option>
            )}
            {saved.map((e) => (
              <option key={e.name} value={e.name}>
                {t('steps.updateRecord.varOption', {
                  name: e.name,
                  step: labels?.get(e.from) ?? '',
                })}
              </option>
            ))}
          </select>
          <ErrorList id={`${id}-var-problem`} errors={words(nameIssues)} />
        </div>
      ) : null}
      {target.kind === 'formula' ? (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-type`}>{t('steps.updateRecord.type')}</Label>
            <RecordTypePicker
              id={`${id}-type`}
              value={target.typeId || undefined}
              errors={target.typeId ? words(typeIssues) : [t('steps.updateRecord.chooseType')]}
              onChange={(next) => {
                if (next) retarget({ ...target, typeId: next });
              }}
            />
          </div>
          <StepFormula
            label={t('steps.updateRecord.id')}
            hint={t('steps.updateRecord.idHint')}
            value={target.id.formula}
            path={`steps.${step.id}.target.id`}
            stepId={step.id}
            required
            onChange={(formula) =>
              onChange({ ...step, target: { ...target, id: { ...target.id, formula } } })
            }
          />
        </>
      ) : null}
      <ValuesEditor
        typeId={typeId}
        value={step.values}
        stepId={step.id}
        pathOf={(field) => `steps.${step.id}.values.${field}`}
        onChange={(values) => onChange({ ...step, values })}
      />
      {typeChange.dialog}
    </FormBodyProvider>
  );
}
