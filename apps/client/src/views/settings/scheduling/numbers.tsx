// The lengths and the limits of meetings.
import { useTranslation } from '@erp/i18n';
import { Checkbox, Input, Label } from '@erp/ui';
import { CHECK_LABEL, CONTROL, FieldError, fieldId, invalidProps, type ProblemAt } from './fields';
import { type Form, LENGTH_KEYS, LIMIT_KEYS, type NumberKey } from './model';

const LABELS: Record<NumberKey, string> = {
  meetingMinutes: 'settings.lengths.meeting',
  slotStepMinutes: 'settings.lengths.step',
  bufferBeforeMinutes: 'settings.lengths.bufferBefore',
  bufferAfterMinutes: 'settings.lengths.bufferAfter',
  minLeadHours: 'settings.limits.notice',
  maxDaysAhead: 'settings.limits.ahead',
  maxPerDay: 'settings.limits.perDay',
};

export function NumberFields({
  group,
  form,
  onChange,
  problemAt,
}: {
  group: 'lengths' | 'limits';
  form: Form;
  onChange(form: Form): void;
  problemAt: ProblemAt;
}) {
  const { t } = useTranslation('meetings');
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {(group === 'lengths' ? LENGTH_KEYS : LIMIT_KEYS).map((key) => {
        const unlimited = key === 'maxPerDay' && form.noLimit;
        return (
          <div key={key} className="flex flex-col gap-1.5">
            <Label htmlFor={fieldId(key)}>{t(LABELS[key])}</Label>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                id={fieldId(key)}
                inputMode="numeric"
                autoComplete="off"
                className={`${CONTROL} w-32`}
                value={unlimited ? '' : form.numbers[key]}
                disabled={unlimited}
                onChange={(e) =>
                  onChange({ ...form, numbers: { ...form.numbers, [key]: e.target.value } })
                }
                {...invalidProps(problemAt(key))}
              />
              {key === 'maxPerDay' ? (
                <span className="flex min-h-9 items-center gap-2 max-md:min-h-11">
                  <Checkbox
                    id={fieldId('noLimit')}
                    checked={form.noLimit}
                    onCheckedChange={(checked) => onChange({ ...form, noLimit: checked === true })}
                  />
                  <Label htmlFor={fieldId('noLimit')} className={CHECK_LABEL}>
                    {t('settings.limits.noLimit')}
                  </Label>
                </span>
              ) : null}
            </div>
            <FieldError problem={problemAt(key)} />
          </div>
        );
      })}
    </div>
  );
}
