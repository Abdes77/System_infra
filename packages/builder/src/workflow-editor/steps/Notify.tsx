// "Notify": who is told, a title and a text in the author's own words, and what it links to.
import { useTranslation } from '@erp/i18n';
import { Label } from '@erp/ui';
import { type Step, scopeAt } from '@erp/workflow';
import { useId, useState } from 'react';
import { ErrorList, selectClass } from '../../forms/parts.tsx';
import { AuthorTextInput } from '../inputs/AuthorTextInput.tsx';
import { issueText } from '../issue-text.ts';
import { RecipientsPicker } from '../RecipientsPicker.tsx';
import { stepLabels } from '../step-words.ts';
import { useIssues } from '../use-workflow-check.ts';
import { useWorkflowEditor } from '../WorkflowEditor.tsx';
import { FormBodyProvider } from './form-body.ts';
import type { StepFormProps } from './types.ts';
import { triggerType } from './UpdateRecord.tsx';

type NotifyStep = Extract<Step, { type: 'notify' }>;

const isBlank = (text: Record<string, string>) => Object.values(text).every((v) => !v.trim());

export default function Notify({ step, onChange, body }: StepFormProps<NotifyStep>) {
  const { t, i18n } = useTranslation('workflowEditor');
  const editor = useWorkflowEditor();
  const id = useId();
  const recordIssues = useIssues(`steps.${step.id}.record`, { below: true });
  // What was typed for the text, also while every language of it is empty.
  const [text, setText] = useState<Record<string, string>>(() => ({ ...step.body }));

  const earlier = scopeAt(editor.body, step.id).flatMap((e) =>
    e.kind === 'record' && 'from' in e ? [e] : [],
  );
  const labels = earlier.length > 0 ? stepLabels(t as never, body, i18n.language) : null;
  const record = step.record;
  const varName = typeof record === 'object' ? record.var : undefined;
  const value = varName !== undefined ? `var:${varName}` : record === 'trigger' ? 'trigger' : '';
  const link = (next: string) => {
    const { record: _old, ...rest } = step;
    if (next === '') onChange(rest);
    else {
      onChange({ ...rest, record: next === 'trigger' ? next : { var: next.slice(4) } });
    }
  };
  const problems = [...new Set(recordIssues.map((i) => issueText(t, i)))];

  return (
    <FormBodyProvider value={body}>
      <RecipientsPicker
        label={t('steps.notify.to')}
        value={step.to}
        path={`steps.${step.id}.to`}
        onChange={(to) => onChange({ ...step, to })}
      />
      <AuthorTextInput
        label={t('steps.notify.title')}
        value={step.title}
        path={`steps.${step.id}.title`}
        onChange={(title) => onChange({ ...step, title })}
      />
      <AuthorTextInput
        label={t('steps.notify.body')}
        value={text}
        path={`steps.${step.id}.body`}
        multiline
        onChange={(next) => {
          setText(next);
          const { body: _old, ...rest } = step;
          onChange(isBlank(next) ? rest : { ...rest, body: next });
        }}
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{t('steps.notify.link')}</Label>
        <select
          id={id}
          className={selectClass}
          value={value}
          aria-invalid={problems.length > 0 || undefined}
          aria-describedby={problems.length > 0 ? `${id}-problem` : undefined}
          onChange={(e) => link(e.target.value)}
        >
          <option value="">{t('steps.notify.links.none')}</option>
          {triggerType(body, step.id) !== undefined || record === 'trigger' ? (
            <option value="trigger">{t('steps.notify.links.trigger')}</option>
          ) : null}
          {varName !== undefined && !earlier.some((e) => e.name === varName) ? (
            <option value={value}>{t('steps.updateRecord.unknownVar', { name: varName })}</option>
          ) : null}
          {earlier.map((e) => (
            <option key={e.name} value={`var:${e.name}`}>
              {t('steps.notify.links.var', { name: e.name, step: labels?.get(e.from) ?? '' })}
            </option>
          ))}
        </select>
        <ErrorList id={`${id}-problem`} errors={problems} />
      </div>
    </FormBodyProvider>
  );
}
