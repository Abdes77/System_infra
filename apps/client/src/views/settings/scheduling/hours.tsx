// Hours by weekday: a row per day with up to four spans, "Closed" and "Copy to all weekdays".
import { SCHEDULE_INTERVALS_MAX, WEEKDAYS, type Weekday } from '@erp/api-contract/schedule';
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input, Label } from '@erp/ui';
import { useRef } from 'react';
import { CHECK_LABEL, CONTROL, FieldError, fieldId, invalidProps, type ProblemAt } from './fields';
import { copyToWeekdays, DEFAULT_SPAN, type Form, type Span, spanOf } from './model';

/** The day's name in the language; 1 January 2024 was a Monday. */
export const dayName = (day: Weekday, lang: string): string =>
  new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, 1 + WEEKDAYS.indexOf(day))),
  );

interface DayProps {
  day: Weekday;
  form: Form;
  onChange(form: Form): void;
  problemAt: ProblemAt;
  /** Moves the focus to the element of this id once it is drawn. */
  focus(id: string): void;
}

function DayRow({ day, form, onChange, problemAt, focus }: DayProps) {
  const { t, i18n } = useTranslation('meetings');
  const spans = form.weekly[day];
  const path = `weekly.${day}`;
  const name = dayName(day, i18n.language);
  /** The hours the day had when it was closed, to give them back. */
  const kept = useRef<Span[]>([]);

  const set = (next: Span[]) => onChange({ ...form, weekly: { ...form.weekly, [day]: next } });
  const setClosed = (closed: boolean) => {
    if (closed) {
      kept.current = spans;
      set([]);
    } else {
      set(kept.current.length > 0 ? kept.current : [spanOf(DEFAULT_SPAN.open, DEFAULT_SPAN.close)]);
    }
  };
  const add = () => {
    set([...spans, spanOf('', '')]);
    focus(fieldId(`${path}.${spans.length}.open`));
  };
  const remove = (index: number) => {
    set(spans.filter((_, i) => i !== index));
    focus(fieldId(spans.length === 1 ? `${path}-closed` : `${path}-add`));
  };

  return (
    <fieldset
      id={fieldId(path)}
      tabIndex={-1}
      data-day={day}
      className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 md:flex-row md:items-start"
    >
      <legend className="sr-only">{name}</legend>
      <span
        id={fieldId(`${path}-name`)}
        aria-hidden="true"
        className="text-sm font-semibold md:w-[120px] md:shrink-0 md:pt-2"
      >
        {name}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {spans.map((span, index) => (
          <div key={span.key} className="flex flex-col gap-1" data-span={index}>
            <div className="flex flex-wrap items-center gap-2">
              {(['open', 'close'] as const).map((end) => {
                const at = `${path}.${index}.${end}`;
                return (
                  <span key={end} className="flex items-center gap-1.5">
                    <Label htmlFor={fieldId(at)} className="text-[13px] text-muted-foreground">
                      {t(end === 'open' ? 'settings.hours.from' : 'settings.hours.to')}
                    </Label>
                    <Input
                      id={fieldId(at)}
                      type="time"
                      className={`${CONTROL} w-32 max-md:px-2`}
                      value={span[end]}
                      onChange={(e) =>
                        set(
                          spans.map((s, i) => (i === index ? { ...s, [end]: e.target.value } : s)),
                        )
                      }
                      {...invalidProps(problemAt(at))}
                    />
                  </span>
                );
              })}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="max-md:h-11"
                onClick={() => remove(index)}
              >
                {t('settings.hours.remove')}
              </Button>
            </div>
            <FieldError problem={problemAt(`${path}.${index}.open`)} />
            <FieldError problem={problemAt(`${path}.${index}.close`)} />
          </div>
        ))}
        <FieldError problem={problemAt(path)} />
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex min-h-9 items-center gap-2 max-md:min-h-11">
            <Checkbox
              id={fieldId(`${path}-closed`)}
              checked={spans.length === 0}
              onCheckedChange={(checked) => setClosed(checked === true)}
            />
            <Label htmlFor={fieldId(`${path}-closed`)} className={CHECK_LABEL}>
              {t('settings.hours.closed')}
            </Label>
          </span>
          {spans.length > 0 && spans.length < SCHEDULE_INTERVALS_MAX ? (
            <Button
              id={fieldId(`${path}-add`)}
              type="button"
              variant="outline"
              size="sm"
              className="max-md:h-11"
              onClick={add}
            >
              {t('settings.hours.add')}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="max-md:h-11"
            aria-describedby={fieldId(`${path}-name`)}
            onClick={() => onChange(copyToWeekdays(form, day))}
          >
            {t('settings.hours.copyAll')}
          </Button>
        </div>
      </div>
    </fieldset>
  );
}

export function WeekHours(props: Omit<DayProps, 'day'>) {
  return (
    <div className="flex flex-col">
      {WEEKDAYS.map((day) => (
        <DayRow key={day} day={day} {...props} />
      ))}
    </div>
  );
}
