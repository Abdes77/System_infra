// "Ask for approval": who is asked, how many must agree, the title, and after how long it also
// goes to others. Its two paths are the tree's.
import { useTranslation } from '@erp/i18n';
import { Input, Label } from '@erp/ui';
import { type Recipients, type Step, WORKFLOW_LIMITS } from '@erp/workflow';
import { useId, useRef, useState } from 'react';
import { ErrorList } from '../../forms/parts.tsx';
import { AuthorTextInput } from '../inputs/AuthorTextInput.tsx';
import { issueText } from '../issue-text.ts';
import { RecipientsPicker } from '../RecipientsPicker.tsx';
import { useIssues } from '../use-workflow-check.ts';
import { FormBodyProvider } from './form-body.ts';
import type { StepFormProps } from './types.ts';

type ApprovalStep = Extract<Step, { type: 'approval' }>;

export default function Approval({ step, onChange, body }: StepFormProps<ApprovalStep>) {
  const { t, i18n } = useTranslation('workflowEditor');
  const id = useId();
  const dueIssues = useIssues(`steps.${step.id}.dueHours`);
  const [due, setDue] = useState(() => (step.dueHours === undefined ? '' : String(step.dueHours)));
  /** Who was asked next while the hours are empty, so that typing them again loses nobody. */
  const kept = useRef<Recipients | undefined>(step.escalateTo);

  const max = WORKFLOW_LIMITS.dueHoursMax;
  const n = Number(due.trim());
  const dueOk = due.trim() === '' || (Number.isInteger(n) && n >= 1 && n <= max);
  const errors = dueOk
    ? [...new Set(dueIssues.map((i) => issueText(t, i)))]
    : [t('steps.approval.dueProblem', { max: new Intl.NumberFormat(i18n.language).format(max) })];

  const writeDue = (written: string) => {
    setDue(written);
    const { dueHours: _due, escalateTo, ...rest } = step;
    if (escalateTo !== undefined) kept.current = escalateTo;
    if (written.trim() === '') return onChange(rest);
    const hours = Number(written.trim());
    const others = escalateTo ?? kept.current;
    onChange({
      ...rest,
      // What is no number is kept as one the format refuses, so that it cannot be saved.
      dueHours: Number.isFinite(hours) ? hours : 0,
      ...(others === undefined ? {} : { escalateTo: others }),
    });
  };
  const escalate = (to: Recipients) => {
    const { escalateTo: _old, ...rest } = step;
    kept.current = undefined;
    onChange(Object.keys(to).length === 0 ? rest : { ...rest, escalateTo: to });
  };

  return (
    <FormBodyProvider value={body}>
      <RecipientsPicker
        label={t('steps.approval.approvers')}
        value={step.approvers}
        path={`steps.${step.id}.approvers`}
        onChange={(approvers) => onChange({ ...step, approvers })}
      />
      <p data-slot="approval-note" className="m-0 text-sm text-muted-foreground">
        {t('steps.approval.note')}
      </p>
      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-1 p-0 text-sm font-semibold">{t('steps.approval.mode')}</legend>
        {(['any', 'all'] as const).map((mode) => (
          <label key={mode} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-mode`}
              value={mode}
              checked={step.mode === mode}
              onChange={() => onChange({ ...step, mode })}
            />
            {t(`steps.approval.modes.${mode}`)}
          </label>
        ))}
      </fieldset>
      <AuthorTextInput
        label={t('steps.approval.title')}
        value={step.title}
        path={`steps.${step.id}.title`}
        onChange={(title) => onChange({ ...step, title })}
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-due`}>{t('steps.approval.due')}</Label>
        <Input
          id={`${id}-due`}
          inputMode="numeric"
          value={due}
          aria-invalid={errors.length > 0 || undefined}
          aria-describedby={errors.length > 0 ? `${id}-due-problem` : undefined}
          onChange={(e) => writeDue(e.target.value)}
        />
        <ErrorList id={`${id}-due-problem`} errors={errors} />
      </div>
      {step.dueHours !== undefined || step.escalateTo !== undefined ? (
        <RecipientsPicker
          label={t('steps.approval.escalateTo')}
          value={step.escalateTo ?? kept.current ?? {}}
          path={`steps.${step.id}.escalateTo`}
          onChange={escalate}
        />
      ) : null}
    </FormBodyProvider>
  );
}
