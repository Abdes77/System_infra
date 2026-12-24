// The day of a meeting (TUI17): a month in which only days with a free time can be chosen, and
// "Next free time". The grid and its keys are `react-day-picker`'s. It is used here directly and
// not through `Calendar` of `@erp/ui`: that part would land in the shell of the app (+20.84 kB),
// this way it is loaded with the block that uses it.
import { useTranslation } from '@erp/i18n';
import { Button, buttonVariants, cn } from '@erp/ui';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { type DayButtonProps, DayPicker } from 'react-day-picker';
import { firstDayOfWeek } from '../blocks/calendar/model.ts';
import { dateOfDay, dayOfDate, monthOf } from './booking-model.ts';

function DayCell({ day: _, modifiers, className, ...props }: DayButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (modifiers.focused) ref.current?.focus();
  }, [modifiers.focused]);
  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon"
      {...props}
      className={cn(
        'size-full font-normal tabular-nums',
        modifiers.today && 'border border-border',
        modifiers.selected &&
          'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground',
      )}
    />
  );
}

export function DayChoice({
  month,
  today,
  selected,
  free,
  onMonthChange,
  onSelect,
  looking,
  onNextFree,
}: {
  /** The month shown, `YYYY-MM`. */
  month: string;
  /** `YYYY-MM-DD` in the business's zone, as `selected` and `free`. */
  today: string;
  selected: string | null;
  free: ReadonlySet<string>;
  onMonthChange(month: string): void;
  onSelect(day: string): void;
  /** "Next free time" is looking: its button is busy. */
  looking: boolean;
  onNextFree(): void;
}) {
  const { t, i18n } = useTranslation('meetings');
  const lang = i18n.language;
  const id = useId();
  const word = (options: Intl.DateTimeFormatOptions, date: Date) =>
    new Intl.DateTimeFormat(lang, options).format(date);
  const caption = (date: Date) => word({ month: 'long', year: 'numeric' }, date);
  const navButton = cn(
    buttonVariants({ variant: 'ghost', size: 'icon' }),
    'aria-disabled:opacity-50 max-sm:size-11',
  );

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot size the month in a flex column.
    <div role="group" aria-labelledby={id} className="flex flex-col items-start gap-2">
      <p id={id} className="font-semibold text-sm">
        {t('book.day')}
      </p>
      <DayPicker
        mode="single"
        required
        dir={i18n.dir(lang)}
        lang={lang}
        month={dateOfDay(`${month}-01`)}
        startMonth={dateOfDay(today)}
        today={dateOfDay(today)}
        weekStartsOn={(firstDayOfWeek('locale', lang) % 7) as 0 | 1 | 2 | 3 | 4 | 5 | 6}
        selected={selected ? dateOfDay(selected) : undefined}
        onSelect={(date) => onSelect(dayOfDate(date))}
        onMonthChange={(date) => onMonthChange(monthOf(dayOfDate(date)))}
        disabled={(date) => !free.has(dayOfDate(date))}
        formatters={{
          formatCaption: caption,
          formatDay: (date) => new Intl.NumberFormat(lang).format(date.getDate()),
          formatWeekdayName: (date) => word({ weekday: 'short' }, date),
        }}
        labels={{
          labelNav: () => t('book.day'),
          labelPrevious: () => t('book.previousMonth'),
          labelNext: () => t('book.nextMonth'),
          labelGrid: caption,
          labelWeekday: (date) => word({ weekday: 'long' }, date),
          labelDayButton: (date) =>
            word({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, date),
        }}
        components={{
          DayButton: DayCell,
          Chevron: ({ orientation }) =>
            orientation === 'left' ? (
              <ChevronLeftIcon className="size-4 rtl:rotate-180" />
            ) : (
              <ChevronRightIcon className="size-4 rtl:rotate-180" />
            ),
        }}
        classNames={{
          root: 'w-full max-w-80',
          months: 'relative',
          nav: 'absolute inset-x-0 top-0 flex items-center justify-between',
          button_previous: navButton,
          button_next: navButton,
          month_caption: 'flex h-9 items-center justify-center font-medium text-sm max-sm:h-11',
          month_grid: 'mt-2 w-full table-fixed border-collapse',
          weekday: 'h-8 font-normal text-muted-foreground text-xs',
          day: 'h-9 p-0 text-center max-sm:h-11',
          disabled: 'text-muted-foreground',
        }}
      />
      <Button
        type="button"
        variant="outline"
        aria-busy={looking}
        aria-disabled={looking}
        onClick={looking ? undefined : onNextFree}
        className="aria-disabled:opacity-50 max-sm:h-11"
      >
        {t('book.nextFree')}
      </Button>
    </div>
  );
}
