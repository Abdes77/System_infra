// "Create a record": the record type, the values of the new record and the name later steps use.
import { useTranslation } from '@erp/i18n';
import { Label } from '@erp/ui';
import type { Step } from '@erp/workflow';
import { useId } from 'react';
import { RecordTypePicker } from '../../forms/pickers.tsx';
import { issueText } from '../issue-text.ts';
import { useIssues } from '../use-workflow-check.ts';
import { FormBodyProvider } from './form-body.ts';
import { SaveAs } from './SaveAs.tsx';
import type { StepFormProps } from './types.ts';
import { useTypeChange, ValuesEditor } from './ValuesEditor.tsx';

export default function CreateRecord({
  step,
  onChange,
  body,
}: StepFormProps<Extract<Step, { type: 'createRecord' }>>) {
  const { t } = useTranslation('workflowEditor');
  const id = useId();
  const typeIssues = useIssues(`steps.${step.id}.typeId`);
  const typeChange = useTypeChange(step.values);
  return (
    <FormBodyProvider value={body}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{t('steps.createRecord.type')}</Label>
        <RecordTypePicker
          id={id}
          value={step.typeId}
          errors={[...new Set(typeIssues.map((i) => issueText(t, i)))]}
          onChange={(typeId) => {
            if (typeId) {
              typeChange.change(step.typeId, typeId, (values) =>
                onChange({ ...step, typeId, values }),
              );
            }
          }}
        />
      </div>
      <ValuesEditor
        typeId={step.typeId}
        value={step.values}
        stepId={step.id}
        creating
        pathOf={(field) => `steps.${step.id}.values.${field}`}
        onChange={(values) => onChange({ ...step, values })}
      />
      <SaveAs
        value={step.saveAs}
        optional
        path={`steps.${step.id}.saveAs`}
        onChange={(saveAs) => {
          const { saveAs: _old, ...rest } = step;
          onChange(saveAs === undefined ? rest : { ...rest, saveAs });
        }}
      />
      {typeChange.dialog}
    </FormBodyProvider>
  );
}
