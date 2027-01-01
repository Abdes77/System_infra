// "Condition": one formula that gives yes or no. Its two paths are the tree's.
import { useTranslation } from '@erp/i18n';
import type { Step } from '@erp/workflow';
import { FormBodyProvider } from './form-body.ts';
import type { StepFormProps } from './types.ts';
import { StepFormula } from './ValuesEditor.tsx';

export default function Condition({
  step,
  onChange,
  body,
}: StepFormProps<Extract<Step, { type: 'condition' }>>) {
  const { t } = useTranslation('workflowEditor');
  return (
    <FormBodyProvider value={body}>
      <StepFormula
        label={t('steps.condition.when')}
        hint={t('steps.condition.hint')}
        value={step.when.formula}
        path={`steps.${step.id}.when`}
        stepId={step.id}
        required
        onChange={(formula) => onChange({ ...step, when: { ...step.when, formula } })}
      />
    </FormBodyProvider>
  );
}
