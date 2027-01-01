// The period of the bar: one of the seven, "All time" or two dates. Both variables are set in one
// go, so the blocks ask once. A date that does not fit sets nothing; the error says which period
// still applies, and an export sends that one.
import { useTranslation } from '@erp/i18n';
import { REPORT_PERIODS, type ReportPeriod } from '@erp/print/report/settings';
import { Input } from '@erp/ui';
import { useEffect, useId, useRef, useState } from 'react';
import {
  ALL_TIME,
  choiceOf,
  datesOf,
  isWhole,
  type Period,
  periodText,
} from '../../report/period.ts';
import { FIELD, Label, SELECT } from './look.tsx';

export interface PeriodItemProps {
  label: string;
  /** The dates the page has now. */
  value: Period;
  initial: ReportPeriod;
  onChange(period: Period): void;
  /** Whether the fields hold a date that was not set. */
  onWrong(wrong: boolean): void;
}

/** What stands in a date field: `half` when it is no date to the end. */
interface Day {
  text: string;
  half: boolean;
}
type Draft = Record<keyof Period, Day>;

const dayOf = (text: string | null): Day => ({ text: text ?? '', half: false });

function readDay({ value, validity }: HTMLInputElement): Day {
  // A date typed in part has no value: only the browser's check tells it from an empty field.
  return { text: value, half: validity.badInput || (value !== '' && !isWhole(value)) };
}

function problemOf({ from, to }: Draft): 'wrongDate' | 'wrongOrder' | null {
  if (from.half || to.half) return 'wrongDate';
  return from.text !== '' && to.text !== '' && from.text > to.text ? 'wrongOrder' : null;
}

export function PeriodItem({ label, value, initial, onChange, onWrong }: PeriodItemProps) {
  const { t, i18n } = useTranslation('reports');
  const id = useId();
  const [chosen, setChosen] = useState<ReportPeriod | null>(null);
  /** "Own dates" was chosen: it stays, also while the dates happen to be those of a period. */
  const [own, setOwn] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const mine = useRef(value);

  // Another bar or an action set the dates: they are shown, whatever stood here.
  const { from, to } = value;
  useEffect(() => {
    if (from === mine.current.from && to === mine.current.to) return;
    mine.current = { from, to };
    setOwn(false);
    setDraft(null);
    onWrong(false);
  }, [from, to]);

  const set = (next: Period) => {
    mine.current = next;
    onChange(next);
  };
  const choose = (choice: ReportPeriod | 'own') => {
    setDraft(null);
    onWrong(false);
    setOwn(choice === 'own');
    if (choice === 'own') return;
    setChosen(choice);
    set(choice === 'none' ? ALL_TIME : datesOf(choice));
  };

  const shown: Draft = draft ?? { from: dayOf(from), to: dayOf(to) };
  const edit = (which: keyof Period, input: HTMLInputElement) => {
    const day = readDay(input);
    if (day.text === shown[which].text && day.half === shown[which].half) return;
    const next = { ...shown, [which]: day };
    setOwn(true);
    setDraft(next);
    const wrong = problemOf(next) !== null;
    onWrong(wrong);
    if (!wrong) set({ from: next.from.text || null, to: next.to.text || null });
  };

  const choice = own ? 'own' : choiceOf(value, [chosen, initial]);
  const problem = choice === 'own' ? problemOf(shown) : null;
  const dateField = (which: keyof Period) => {
    const invalid = problem === 'wrongOrder' || (problem !== null && shown[which].half);
    return (
      <div className="flex w-full flex-col gap-1.5 sm:w-40">
        <Label htmlFor={`${id}-${which}`}>{t(`params.${which}Date`)}</Label>
        <Input
          id={`${id}-${which}`}
          type="date"
          className={FIELD}
          value={shown[which].text}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-problem` : undefined}
          onChange={(event) => edit(which, event.currentTarget)}
          // A date typed in part into an empty field tells nothing until it is left.
          onBlur={(event) => edit(which, event.currentTarget)}
        />
      </div>
    );
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset draws its legend outside the row
    <div
      role="group"
      aria-label={label}
      data-slot="report-params-period"
      className="flex w-full flex-col gap-1.5 sm:w-auto"
    >
      <div className="flex flex-wrap gap-2">
        <div className="flex w-full flex-col gap-1.5 sm:w-48">
          <Label htmlFor={id}>{label}</Label>
          <select
            id={id}
            className={SELECT}
            value={choice}
            onChange={(event) => choose(event.target.value as ReportPeriod | 'own')}
          >
            {[...REPORT_PERIODS, 'own'].map((option) => (
              <option key={option} value={option}>
                {t(`params.periods.${option}`)}
              </option>
            ))}
          </select>
        </div>
        {choice === 'own' ? (
          <>
            {dateField('from')}
            {dateField('to')}
          </>
        ) : null}
      </div>
      {problem ? (
        <p id={`${id}-problem`} role="alert" className="text-xs text-destructive">
          {t(`params.${problem}`, {
            period: periodText(value, i18n.language, (key, vars) => t(key, vars ?? {})),
          })}
        </p>
      ) : null}
    </div>
  );
}
