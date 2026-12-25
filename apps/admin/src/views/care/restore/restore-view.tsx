// The restore tab of a customer for whom restoring is allowed (QU19.7): the form that asks for a
// preview of a past moment. A preview is asked first, with the customer's name; the moment that
// undoes a finished restore can be filled in from its run. Everything comes by props (QU19.20): this file and what it imports know
// neither the staff API nor the router, so that it can become the block `console.tenantRestore`.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Textarea } from '@erp/ui';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Field } from '../../page-parts';
import { ConfirmCare } from '../confirm';
import { Link } from './link';
import { bothZones, momentWords, type TypedMoment, typedMoment } from './moment';

const REASON_MIN = 3;
const REASON_MAX = 500;

/** Why the server refused a preview, as catalog keys for `t()`. */
export interface PreviewRefusal {
  at?: string[] | undefined;
  reason?: string[] | undefined;
  form?: string[] | undefined;
  /** The unfinished run that stands in the way. */
  runHref?: string | undefined;
}

export interface RestoreViewProps {
  tenantName: string;
  zone: string;
  /** False for a reader who may only read. */
  mayRestore: boolean;
  refusal: PreviewRefusal;
  /** Something was typed: what was refused before is gone. */
  onEdit: () => void;
  /** Settles when the server has answered. */
  onPreview: (input: { at: string; reason: string }) => Promise<unknown>;
  /** A moment to fill in, exact to the second; `onFilled` says that the fields have it. */
  fill: { at: string } | null;
  onFilled: () => void;
  onNavigate: (href: string) => void;
}

export function RestoreView(props: RestoreViewProps) {
  const { t } = useTranslation('admin');
  if (props.mayRestore) return <PreviewForm {...props} />;
  return (
    <p data-slot="restore-who" className="m-0 text-sm text-muted-foreground">
      {t('restore.who')}
    </p>
  );
}

function PreviewForm({
  tenantName,
  zone,
  refusal,
  fill,
  onFilled,
  onEdit,
  onPreview,
  onNavigate,
}: RestoreViewProps) {
  const { t } = useTranslation('admin');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);

  // The fields name a moment of a doubled hour twice: what was filled in and not touched since is
  // the filled moment itself.
  const [filled, setFilled] = useState<{ date: string; time: string; instant: Date } | null>(null);
  const dateField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (fill === null) return;
    const [day = '', clock = ''] = bothZones(fill.at, zone).local.split(' ');
    setDate(day);
    setTime(clock);
    setFilled({ date: day, time: clock, instant: new Date(fill.at) });
    dateField.current?.focus();
    onFilled();
    // As if it was typed: what was refused before was another moment.
    onEdit();
  }, [fill, zone, onFilled, onEdit]);

  const moment: TypedMoment =
    filled !== null && filled.date === date && filled.time === time
      ? { kind: 'ok', instant: filled.instant }
      : typedMoment(date, time, zone);
  const why = reason.trim();
  // Counted in characters, as the server counts them.
  const length = [...why].length;
  const reasonWrong = length < REASON_MIN || length > REASON_MAX;
  // A skipped hour is said as soon as it is typed; the rest once the form was sent.
  const atError =
    moment.kind === 'skipped'
      ? t('restore.form.skipped')
      : tried && moment.kind === 'invalid'
        ? t('restore.issue.invalid_time')
        : refusal.at
          ? t(refusal.at)
          : undefined;
  const reasonError =
    tried && reasonWrong
      ? t('restore.issue.reason_length')
      : refusal.reason
        ? t(refusal.reason)
        : undefined;
  const shown = moment.kind === 'ok' ? bothZones(moment.instant, zone) : null;
  const atProps = {
    'aria-invalid': atError ? true : undefined,
    'aria-required': true,
    'aria-describedby': atError ? 'restore-at-zone restore-at-error' : 'restore-at-zone',
  } as const;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    onEdit();
    if (moment.kind === 'ok' && !reasonWrong) setAsking(true);
  };

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label={t('restore.form.title')}
      className="flex min-w-0 max-w-xl flex-col gap-4"
    >
      <h2 className="m-0 text-base font-bold">{t('restore.form.title')}</h2>
      <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0" data-field="restore-at">
        <legend className="mb-1.5 p-0 text-sm font-semibold">{t('restore.form.moment')}</legend>
        <div className="flex flex-wrap gap-3">
          <div className="flex min-w-0 flex-col gap-1 text-sm">
            <label htmlFor="restore-at-date">{t('restore.form.date')}</label>
            <Input
              ref={dateField}
              id="restore-at-date"
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                onEdit();
              }}
              {...atProps}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1 text-sm">
            <label htmlFor="restore-at-time">{t('restore.form.time')}</label>
            <Input
              id="restore-at-time"
              type="time"
              value={time}
              onChange={(event) => {
                setTime(event.target.value);
                onEdit();
              }}
              {...atProps}
            />
          </div>
        </div>
        <p id="restore-at-zone" className="m-0 text-[13px] text-muted-foreground">
          {t('restore.form.zone', { zone })}
          {shown?.utc ? ` ${t('restore.utc', { time: shown.utc })}` : ''}
        </p>
        {atError ? (
          <p id="restore-at-error" role="alert" className="m-0 text-[13px] text-destructive">
            {atError}
          </p>
        ) : null}
      </fieldset>
      <Field
        id="restore-reason"
        label={t('restore.form.reason')}
        required
        help={t('care.reasonHelp', { min: REASON_MIN, max: REASON_MAX })}
        error={reasonError}
      >
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              onEdit();
            }}
          />
        )}
      </Field>
      {refusal.form ? (
        <div role="alert" data-slot="form-problem" className="text-sm text-destructive">
          <p className="m-0">{t(refusal.form)}</p>
          {refusal.runHref ? (
            <Link href={refusal.runHref} onNavigate={onNavigate}>
              {t('restore.openRun')}
            </Link>
          ) : null}
        </div>
      ) : null}
      <Button type="submit" className="self-start">
        {t('restore.form.show')}
      </Button>
      <ConfirmCare
        open={asking}
        onClose={() => setAsking(false)}
        title={t('restore.form.confirmTitle')}
        subject={t('restore.form.confirmText', {
          moment: moment.kind === 'ok' ? momentWords(moment.instant, zone, t) : '',
        })}
        names={[tenantName]}
        confirm={t('restore.form.show')}
        busy={sending}
        onConfirm={() => {
          if (moment.kind !== 'ok') return;
          setSending(true);
          void onPreview({ at: moment.instant.toISOString(), reason: why }).finally(() => {
            setSending(false);
            setAsking(false);
          });
        }}
      />
    </form>
  );
}
