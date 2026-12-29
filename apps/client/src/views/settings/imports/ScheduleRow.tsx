// One schedule of the table (a card on a phone) and, when it is opened, what it fills, why it
// stopped, what can be done with it and its newest imports.
import { text, useTranslation } from '@erp/i18n';
import { Badge, Button, TableCell, TableRow } from '@erp/ui';
import { useId } from 'react';
import type { Schedule } from './queries';
import { Runs } from './Runs';
import { reasonOf } from './reasons';
import type { ReaderConfig, Unseen } from './unseen';
import { instantIn, scheduleWords } from './words';

export type ScheduleAction = 'runNow' | 'pause' | 'resume' | 'takeOver' | 'remove';

export interface ScheduleRowProps {
  schedule: Schedule;
  config: ReaderConfig;
  unseen: Unseen;
  /** The connection's name, or "a connection". */
  from: string;
  ownerName: string | undefined;
  mine: boolean;
  /** The reader may read the errors of an own import (`records.csv`). */
  csv: boolean;
  phone: boolean;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onAction: (action: ScheduleAction) => void;
  onEdit: () => void;
}

/** The words of the last result: why it stopped, or the counts of the newest import. */
function useLastResult(schedule: Schedule): string {
  const { t, i18n } = useTranslation(['imports', 'datasources']);
  if (schedule.lastCode !== null) return t(reasonOf(schedule.lastCode).text);
  const [run] = schedule.runs;
  if (!run) return t('notRun');
  if (run.status !== 'done') return t(`runStatus.${run.status}`);
  const number = new Intl.NumberFormat(i18n.language);
  return t('counts', {
    created: number.format(run.created),
    updated: number.format(run.updated),
    failed: number.format(run.failed),
  });
}

/** The record type and the fields of the definition as the reader knows them. */
function Fields({ schedule, config }: { schedule: Schedule; config: ReaderConfig }) {
  const { t, i18n } = useTranslation('imports');
  const lang = i18n.language;
  const fields = config.recordTypes.find((x) => x.id === schedule.typeId)?.fields ?? [];
  const nameOf = (id: string) => {
    const field = fields.find((f) => f.id === id);
    return field ? text(field.name, lang) : t('unseenField');
  };
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
      <dt className="text-muted-foreground">{t('fields')}</dt>
      <dd>
        <ul className="flex flex-wrap gap-x-3">
          {schedule.mapping.map((m) => {
            const name = nameOf(m.fieldId);
            return (
              <li key={`${m.fieldId}:${m.part}`}>
                {m.part === 'currency' ? t('currencyOf', { field: name }) : name}
              </li>
            );
          })}
        </ul>
      </dd>
      {schedule.matchFieldId === undefined ? null : (
        <>
          <dt className="text-muted-foreground">{t('matchedBy')}</dt>
          <dd>{nameOf(schedule.matchFieldId)}</dd>
        </>
      )}
    </dl>
  );
}

/**
 * The field a column of an import fills, by name. The server names a column by the field's key
 * (`<key>`, or `<key>_currency`), or a field by its id: neither is shown, and what the reader's
 * configuration does not hold is a field they cannot see.
 */
function useColumnName({ schedule, config }: Pick<ScheduleRowProps, 'schedule' | 'config'>) {
  const { t, i18n } = useTranslation('imports');
  const fields = config.recordTypes.find((x) => x.id === schedule.typeId)?.fields ?? [];
  return (column: string): string => {
    const field = fields.find((f) => f.key === column);
    if (field) return text(field.name, i18n.language);
    const money = fields.find((f) => `${f.key}_currency` === column);
    return money ? t('currencyOf', { field: text(money.name, i18n.language) }) : t('unseenField');
  };
}

function Details({ id, ...p }: ScheduleRowProps & { id: string }) {
  const { t } = useTranslation(['imports', 'datasources']);
  const columnName = useColumnName(p);
  const { schedule: s, mine } = p;
  const reason = s.lastCode === null ? null : reasonOf(s.lastCode);
  const button = (action: ScheduleAction, label: string, variant: 'outline' | 'destructive') => (
    // Keyed by the action: a pressed button must not live on as the one that takes its place.
    <Button
      key={action}
      type="button"
      size="sm"
      variant={variant}
      aria-label={`${label}: ${s.name}`}
      aria-disabled={p.busy || undefined}
      className="aria-disabled:opacity-50"
      onClick={() => {
        if (!p.busy) p.onAction(action);
      }}
    >
      {label}
    </Button>
  );
  return (
    <div id={id} data-slot="schedule-details" className="flex min-w-0 flex-col gap-4">
      {reason ? (
        <div className="flex flex-col gap-0.5 text-sm">
          <p className="font-semibold">{t(reason.text)}</p>
          <p>{t(reason.next)}</p>
        </div>
      ) : null}
      <p className="text-[13px] text-muted-foreground">
        {mine ? t('runsAsYou') : t('runsAs', { name: p.ownerName ?? t('anotherMember') })}
      </p>
      <Fields schedule={s} config={p.config} />
      {!mine && p.unseen.any ? <p className="text-sm">{t('noTakeOver')}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`${t('edit')}: ${s.name}`}
          onClick={p.onEdit}
        >
          {t('edit')}
        </Button>
        {s.status === 'active' ? button('runNow', t('runNow'), 'outline') : null}
        {s.status === 'active' ? button('pause', t('pause'), 'outline') : null}
        {mine && s.status === 'paused' ? button('resume', t('resume'), 'outline') : null}
        {!mine && !p.unseen.any ? button('takeOver', t('takeOver'), 'outline') : null}
        {button('remove', t('delete'), 'destructive')}
      </div>
      <Runs
        runs={s.runs}
        timeZone={s.schedule.timeZone}
        phone={p.phone}
        mayReadErrors={mine && p.csv}
        columnName={columnName}
      />
    </div>
  );
}

export function ScheduleRow(p: ScheduleRowProps) {
  const { t, i18n } = useTranslation('imports');
  const lang = i18n.language;
  const details = useId();
  const { schedule: s, open } = p;
  const type = p.config.recordTypes.find((x) => x.id === s.typeId);
  const into = type ? text(type.name, lang) : t('unseenType');
  const when = scheduleWords(s.schedule, t, lang);
  const next = s.nextAt === null ? '–' : instantIn(s.nextAt, lang, s.schedule.timeZone);
  const result = useLastResult(s);
  const state = (
    <Badge variant={s.status === 'active' ? 'default' : 'outline'}>{t(`state.${s.status}`)}</Badge>
  );
  const name = (
    <button
      type="button"
      className="rounded-sm text-start font-bold wrap-anywhere underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
      aria-expanded={open}
      aria-controls={open ? details : undefined}
      onClick={p.onToggle}
    >
      {s.name}
    </button>
  );

  if (p.phone) {
    return (
      <li
        data-slot="schedule"
        className="flex flex-col gap-1.5 rounded-xl border bg-card px-4 py-3.5 wrap-anywhere text-card-foreground"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 text-base">{name}</span>
          {state}
        </div>
        <p className="text-[13px] text-muted-foreground">{t('fromInto', { from: p.from, into })}</p>
        <p className="text-[13px] text-muted-foreground">{when}</p>
        <p className="text-[13px] text-muted-foreground">{t('nextRunAt', { time: next })}</p>
        <p className="text-[13px] font-semibold">{result}</p>
        {open ? <Details {...p} id={details} /> : null}
      </li>
    );
  }
  return (
    <>
      <TableRow data-slot="schedule">
        <th scope="row" className="max-w-48 min-w-32 px-3 py-2 text-start align-middle text-sm">
          {name}
        </th>
        <TableCell className="min-w-32 px-3 whitespace-normal wrap-anywhere">{p.from}</TableCell>
        <TableCell className="px-3 whitespace-normal">{into}</TableCell>
        <TableCell className="px-3 whitespace-normal">{when}</TableCell>
        <TableCell className="px-3 whitespace-normal">{next}</TableCell>
        <TableCell className="px-3">{state}</TableCell>
        <TableCell className="px-3 whitespace-normal">{result}</TableCell>
      </TableRow>
      {open ? (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={7} className="bg-background p-4 whitespace-normal">
            <Details {...p} id={details} />
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}
