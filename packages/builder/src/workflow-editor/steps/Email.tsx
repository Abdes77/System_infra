// "Send an e-mail": the addresses as formulas, the subject and the text.
import { useTranslation } from '@erp/i18n';
import { Button, Label, Switch } from '@erp/ui';
import { type Formula, type Step, WORKFLOW_LIMITS } from '@erp/workflow';
import { useEffect, useId, useRef, useState } from 'react';
import { ErrorList } from '../../forms/parts.tsx';
import { TemplateInput } from '../inputs/TemplateInput.tsx';
import { issueText } from '../issue-text.ts';
import { useIssues } from '../use-workflow-check.ts';
import { FormBodyProvider } from './form-body.ts';
import type { StepFormProps } from './types.ts';
import { StepFormula } from './ValuesEditor.tsx';

type EmailStep = Extract<Step, { type: 'email' }>;

export default function Email({ step, onChange, body }: StepFormProps<EmailStep>) {
  const { t } = useTranslation('workflowEditor');
  const id = useId();
  const whole = useIssues(`steps.${step.id}.to`);
  const root = useRef<HTMLFieldSetElement>(null);
  const nextKey = useRef(step.to.length);
  const [keys, setKeys] = useState(() => step.to.map((_, i) => i));
  const focusAt = useRef<number | null>(null);
  const max = WORKFLOW_LIMITS.emailTo;
  const full = step.to.length >= max;
  const setTo = (to: Formula[]) => onChange({ ...step, to });

  useEffect(() => {
    const index = focusAt.current;
    if (index === null) return;
    focusAt.current = null;
    const buttons =
      root.current?.querySelectorAll<HTMLElement>('[data-slot="address-remove"]') ?? [];
    const next =
      buttons[Math.min(index, buttons.length - 1)] ??
      root.current?.querySelector<HTMLElement>('[data-slot="address-add"]');
    next?.focus();
  }, [step.to.length]);

  return (
    <FormBodyProvider value={body}>
      <fieldset
        ref={root}
        data-slot="email-to"
        className="m-0 flex min-w-0 flex-col gap-3 rounded-md border p-3"
      >
        <legend className="px-1 text-sm font-semibold">{t('steps.email.to')}</legend>
        {step.to.map((address, i) => (
          <div key={keys[i] ?? -i - 1} data-slot="address-row" className="flex flex-col gap-1.5">
            <StepFormula
              label={t('steps.email.address', { n: i + 1 })}
              value={address.formula}
              path={`steps.${step.id}.to.${i}`}
              stepId={step.id}
              required
              onChange={(formula) =>
                setTo(step.to.map((a, j) => (j === i ? { ...a, formula } : a)))
              }
            />
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-slot="address-remove"
                aria-label={t('steps.email.remove', { n: i + 1 })}
                onClick={() => {
                  focusAt.current = i;
                  setKeys((now) => now.filter((_, j) => j !== i));
                  setTo(step.to.filter((_, j) => j !== i));
                }}
              >
                {t('recipients.removeShort')}
              </Button>
            </div>
          </div>
        ))}
        {step.to.length === 0 ? (
          <p data-slot="email-no-address" className="m-0 text-sm text-muted-foreground">
            {t('steps.email.none')}
          </p>
        ) : null}
        <ErrorList errors={[...new Set(whole.map((i) => issueText(t, i)))]} />
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-slot="address-add"
            aria-disabled={full || undefined}
            onClick={() => {
              if (full) return;
              setKeys((now) => [...now.slice(0, step.to.length), nextKey.current++]);
              setTo([...step.to, { formula: '' }]);
            }}
          >
            {t('steps.email.add')}
          </Button>
        </div>
        {full ? (
          <p data-slot="email-full" role="status" className="m-0 text-sm text-muted-foreground">
            {t('steps.email.full', { max })}
          </p>
        ) : null}
        <p data-slot="email-note" className="m-0 text-sm text-muted-foreground">
          {t('steps.email.note')}
        </p>
        <div className="flex items-center gap-2">
          <Switch
            id={`${id}-unconfirmed`}
            // A step made before the setting sends to them, so it is shown as on.
            checked={step.sendToUnconfirmed !== false}
            aria-describedby={`${id}-unconfirmed-note`}
            onCheckedChange={(on) => onChange({ ...step, sendToUnconfirmed: on })}
          />
          <Label htmlFor={`${id}-unconfirmed`}>{t('steps.email.unconfirmed')}</Label>
        </div>
        <p
          id={`${id}-unconfirmed-note`}
          data-slot="email-unconfirmed-note"
          className="m-0 text-sm text-muted-foreground"
        >
          {t(
            step.sendToUnconfirmed === undefined
              ? 'steps.email.unconfirmedBefore'
              : 'steps.email.unconfirmedNote',
          )}
        </p>
      </fieldset>
      <TemplateInput
        label={t('steps.email.subject')}
        value={step.subject}
        path={`steps.${step.id}.subject`}
        stepId={step.id}
        onChange={(subject) => onChange({ ...step, subject })}
      />
      <TemplateInput
        label={t('steps.email.body')}
        value={step.body}
        path={`steps.${step.id}.body`}
        stepId={step.id}
        multiline
        onChange={(text) => onChange({ ...step, body: text })}
      />
    </FormBodyProvider>
  );
}
