// The parameter bar of a report page. It never sets a variable by itself: the start values are the
// page's own (its variables and the initial periods), and "Reset" puts them back. It says nothing
// about a change, since the blocks that follow it speak for themselves.
import { text as pickText } from '@erp/i18n';
import type { ScopeValue } from '@erp/records/expr';
import { Button } from '@erp/ui';
import { useId, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { RecordSearch } from '../../document/RecordSearch.tsx';
import { hasPeople, usePageScope } from '../../hooks.ts';
import { useReportPage } from '../../report/context.ts';
import { dateIn } from '../../report/period.ts';
import { isShown, namesOf, optionsOf } from './items.ts';
import { PeriodItem } from './PeriodItem.tsx';
import type { ParamsItem, ParamsSettings } from './settings.ts';
import { startValues } from './start.ts';
import { ValueItem } from './ValueItem.tsx';

const isSet = (value: unknown): boolean => value !== null && value !== undefined && value !== '';

export default function ReportParamsBlock({ id, settings }: BlockProps<ParamsSettings>) {
  const pageScope = usePageScope();
  const { i18n, scope, recordTypes } = useReportPage();
  const people = hasPeople();
  const fold = useId();
  const bar = useRef<HTMLElement>(null);
  const [start] = useState(() => startValues(pageScope));
  const [open, setOpen] = useState(false);
  /** The items whose field holds something that was not set, by their place. */
  const [wrong, setWrong] = useState<readonly number[]>([]);
  /** Counts the resets: the fields are drawn anew and forget what was typed. */
  const [round, setRound] = useState(0);

  const vars = scope.vars ?? {};
  const items = settings.items
    .map((item, at) => ({ item, at }))
    .filter(({ item }) => isShown(item, { vars, recordTypes, people }));
  if (items.length === 0) return null;

  const { t } = i18n;
  const set = (name: string, value: ScopeValue) => pageScope.setVariable(name, value);
  const names = items.flatMap(({ item }) => namesOf(item));
  const changed =
    wrong.length > 0 || names.some((name) => (vars[name] ?? null) !== (start[name] ?? null));
  const used = items.filter(({ item }) => namesOf(item).some((name) => isSet(vars[name]))).length;

  const reset = () => {
    // The button goes: the focus stays with the bar.
    bar.current?.focus();
    for (const name of names) set(name, start[name] ?? null);
    setWrong([]);
    setRound((n) => n + 1);
  };

  const field = (item: ParamsItem, at: number) => {
    const label =
      (item.label && pickText(item.label, i18n.language)) || t(`reports:params.${item.kind}`);
    const onWrong = (is: boolean) =>
      setWrong((all) =>
        all.includes(at) === is ? all : is ? [...all, at] : all.filter((n) => n !== at),
      );
    if (item.kind === 'period') {
      return (
        <PeriodItem
          label={label}
          value={{ from: dateIn(vars[item.fromVar]), to: dateIn(vars[item.toVar]) }}
          initial={item.initial}
          onChange={({ from, to }) => {
            set(item.fromVar, from);
            set(item.toVar, to);
          }}
          onWrong={onWrong}
        />
      );
    }
    const held = vars[item.var];
    if (item.kind === 'record') {
      return (
        <div className="w-full sm:w-72">
          <RecordSearch
            typeId={item.typeId}
            recordTypes={recordTypes}
            value={typeof held === 'string' && held !== '' ? held : null}
            onChange={(value) => set(item.var, value)}
            label={label}
          />
        </div>
      );
    }
    return (
      <ValueItem
        label={label}
        kind={item.kind}
        options={item.kind === 'choice' ? optionsOf(item, recordTypes) : undefined}
        value={typeof held === 'string' || typeof held === 'number' ? held : null}
        onChange={(value) => set(item.var, value)}
        onWrong={onWrong}
      />
    );
  };

  return (
    <search
      ref={bar}
      tabIndex={-1}
      aria-label={t('reports:params.filters')}
      data-slot="report-params-block"
      data-block-id={id}
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4.5 outline-none max-sm:p-3"
    >
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full sm:hidden"
        aria-expanded={open}
        aria-controls={fold}
        onClick={() => setOpen(!open)}
      >
        {used > 0 ? t('reports:params.filtersSet', { number: used }) : t('reports:params.filters')}
      </Button>
      <div
        id={fold}
        data-slot="report-params-fields"
        className={`flex flex-wrap items-start gap-3 ${open ? '' : 'max-sm:hidden'}`}
      >
        {items.map(({ item, at }) => (
          <div key={`${round}-${at}`} className="max-sm:w-full">
            {field(item, at)}
          </div>
        ))}
        {changed ? (
          <Button
            type="button"
            variant="outline"
            // Level with the fields, whose labels stand above them.
            className="max-sm:h-11 max-sm:w-full sm:mt-6.5"
            onClick={reset}
          >
            {t('reports:params.reset')}
          </Button>
        ) : null}
      </div>
    </search>
  );
}
