// "Wait": a time (entered as hours or days, stored as hours) or until a date formula; exactly one.
import { useTranslation } from '@erp/i18n';
import { Input, Label } from '@erp/ui';
import { type Step, WORKFLOW_LIMITS } from '@erp/workflow';
import { useId, useRef, useState } from 'react';
import { ErrorList, selectClass } from '../../forms/parts.tsx';
import { issueText } from '../issue-text.ts';
import { useIssues } from '../use-workflow-check.ts';
import { FormBodyProvider } from './form-body.ts';
import type { StepFormProps } from './types.ts';
import { StepFormula } from './ValuesEditor.tsx';

type WaitStep = Extract<Step, { type: 'wait' }>;
type Unit = 'hours' | 'days';
const HOURS: Record<Unit, number> = { hours: 1, days: 24 };

/** The step with a number of hours for what was typed; with none when it is no number. */
function withHours(step: WaitStep, written: string, unit: Unit): WaitStep {
  const { hours: _hours, until: _until, ...rest } = step;
  const hours = Number(written.trim()) * HOURS[unit];
  return written.trim() === '' || !Number.isFinite(hours) ? rest : { ...rest, hours };
}

export default function Wait({ step, onChange, body }: StepFormProps<WaitStep>) {
  const { t, i18n } = useTranslation('workflowEditor');
  const id = useId();
  const hoursIssues = useIssues(`steps.${step.id}.hours`);
  const [mode, setMode] = useState<'time' | 'until'>(step.until === undefined ? 'time' : 'until');
  const days = step.hours !== undefined && step.hours % HOURS.days === 0;
  const [unit, setUnit] = useState<Unit>(days ? 'days' : 'hours');
  const [amount, setAmount] = useState(() =>
    step.hours === undefined ? '' : String(step.hours / HOURS[days ? 'days' : 'hours']),
  );
  /** The formula while the time is chosen. */
  const until = useRef(step.until ?? { formula: '' });

  const max = WORKFLOW_LIMITS.waitHoursMax;
  const n = Number(amount.trim()) * HOURS[unit];
  const amountOk = amount.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= max;
  const format = new Intl.NumberFormat(i18n.language);
  const errors =
    mode === 'until'
      ? []
      : amountOk
        ? [...new Set(hoursIssues.map((i) => issueText(t, i)))]
        : [
            t('steps.wait.amountProblem', {
              max: format.format(max),
              days: format.format(max / HOURS.days),
            }),
          ];

  const choose = (next: 'time' | 'until') => {
    if (next === mode) return;
    setMode(next);
    if (next === 'time') {
      if (step.until !== undefined) until.current = step.until;
      onChange(withHours(step, amount, unit));
    } else {
      const { hours: _hours, ...rest } = step;
      onChange({ ...rest, until: until.current });
    }
  };

  return (
    <FormBodyProvider value={body}>
      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-1 p-0 text-sm font-semibold">{t('steps.wait.how')}</legend>
        {(['time', 'until'] as const).map((option) => (
          <label key={option} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-mode`}
              value={option}
              checked={mode === option}
              onChange={() => choose(option)}
            />
            {t(`steps.wait.${option}`)}
          </label>
        ))}
      </fieldset>
      {mode === 'time' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-amount`}>{t('steps.wait.amount')}</Label>
          <Input
            id={`${id}-amount`}
            inputMode="numeric"
            value={amount}
            aria-invalid={errors.length > 0 || undefined}
            aria-describedby={errors.length > 0 ? `${id}-problem` : undefined}
            onChange={(e) => {
              setAmount(e.target.value);
              onChange(withHours(step, e.target.value, unit));
            }}
          />
          <Label htmlFor={`${id}-unit`}>{t('steps.wait.unit')}</Label>
          <select
            id={`${id}-unit`}
            className={selectClass}
            value={unit}
            onChange={(e) => {
              const next = e.target.value as Unit;
              setUnit(next);
              onChange(withHours(step, amount, next));
            }}
          >
            <option value="hours">{t('steps.wait.units.hours')}</option>
            <option value="days">{t('steps.wait.units.days')}</option>
          </select>
          <ErrorList id={`${id}-problem`} errors={errors} />
        </div>
      ) : (
        <StepFormula
          label={t('steps.wait.date')}
          hint={t('steps.wait.dateHint')}
          value={step.until?.formula ?? ''}
          path={`steps.${step.id}.until`}
          stepId={step.id}
          required
          onChange={(formula) => onChange({ ...step, until: { ...step.until, formula } })}
        />
      )}
    </FormBodyProvider>
  );
}
