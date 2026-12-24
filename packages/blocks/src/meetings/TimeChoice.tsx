// The time of a meeting (TUI17): the free times of the chosen day as a group of radios drawn as
// buttons, in the business's zone, with the member's own time beside it when it differs.
import { useTranslation } from '@erp/i18n';
import { cn } from '@erp/ui';
import { type ReactNode, useId } from 'react';
import type { MeetingSlot } from '../meetings.ts';
import { dayInZone, sameClock, timeInZone } from './zones.ts';

export function TimeChoice({
  slots,
  day,
  zone,
  memberZone,
  selected,
  onSelect,
  hint,
  error,
}: {
  /** The free times of `day`. */
  slots: readonly MeetingSlot[];
  day: string | null;
  /** The business's zone. */
  zone: string;
  memberZone: string;
  selected: string | null;
  onSelect(slotId: string): void;
  /** Said where there is no time to choose; null for nothing. */
  hint: ReactNode;
  /** The sentence of a refusal of the time. */
  error: string | null;
}) {
  const { t, i18n } = useTranslation('meetings');
  const lang = i18n.language;
  const name = useId();

  /** The member's own time of the instant, with its date where that is another day. */
  const own = (iso: string): string | null => {
    if (sameClock(zone, memberZone, iso)) return null;
    const time = timeInZone(iso, memberZone, lang);
    const theirs = dayInZone(iso, memberZone);
    if (theirs === day) return time;
    const date = new Intl.DateTimeFormat(lang, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${theirs}T00:00:00Z`));
    return `${date}, ${time}`;
  };

  return (
    <fieldset
      tabIndex={-1}
      data-invalid={error !== null}
      aria-describedby={error === null ? undefined : `${name}-error`}
      className="min-w-0 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <legend className="mb-1.5 font-semibold text-sm">{t('book.time')}</legend>
      {slots.length === 0 ? (
        // A refusal says what to do: the hint would say it a second time.
        error === null && hint !== null && <p className="text-muted-foreground text-sm">{hint}</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {slots.map((slot) => {
            const beside = own(slot.startsAt);
            return (
              <label
                key={slot.id}
                className={cn(
                  'relative flex min-h-9 cursor-pointer flex-col items-center justify-center rounded-md border px-1 text-center font-medium text-sm tabular-nums has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 max-sm:min-h-11',
                  selected === slot.id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input bg-background hover:bg-accent hover:text-accent-foreground',
                )}
              >
                <input
                  type="radio"
                  name={name}
                  value={slot.id}
                  checked={selected === slot.id}
                  onChange={() => onSelect(slot.id)}
                  className="absolute inset-0 cursor-pointer appearance-none opacity-0"
                />
                <span>{timeInZone(slot.startsAt, zone, lang)}</span>
                {beside === null ? null : (
                  <span className="font-normal text-xs">
                    {t('book.yourTime', { time: beside })}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      )}
      {error === null ? null : (
        <p id={`${name}-error`} role="alert" className="mt-1.5 text-[13px] text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}
