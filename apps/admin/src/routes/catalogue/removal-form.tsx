// The drawer "Take a business out" (QU19.21): the ids, where the place lies, the reason, and the
// question before it is sent, because it holds for every customer at once. It draws what it is
// handed and asks nothing; `removal-check.ts` says what is wrong.
import { useTranslation } from '@erp/i18n';
import { Input, Textarea } from '@erp/ui';
import { type ReactNode, useEffect, useRef } from 'react';
import { ConfirmCare } from '../../views/care/confirm';
import { Field, FormDrawer, issueKeys } from '../../views/page-parts';
import type { RemovalErrors, RemovalField, RemovalInput, RemovalValues } from './removal-check';
import { countryWords, placeWords, REASON } from './words';

export interface RemovalFormProps {
  open: boolean;
  values: RemovalValues;
  errors: RemovalErrors;
  onChange: (field: RemovalField, text: string) => void;
  /** Why the whole form was refused, in words. */
  problem: string | null;
  dirty: boolean;
  onSubmit: () => void;
  onClose: () => void;
  question: {
    open: boolean;
    /** What will be sent. */
    about: RemovalInput | null;
    busy: boolean;
    onClose: () => void;
    onConfirm: () => void;
  };
}

/** Runs `then` once it is gone and the closing question has given the focus back. */
function OnceGone({ then }: { then: () => void }) {
  const latest = useRef(then);
  latest.current = then;
  useEffect(
    () => () => {
      // The question gives the focus back in a timer that begins at the same moment.
      setTimeout(() => setTimeout(() => latest.current(), 0), 0);
    },
    [],
  );
  return null;
}

/** A field that the server refused after the question: it gets the focus, not the button Save. */
const focusRefused = () =>
  document
    .querySelector<HTMLElement>('[data-slot="removal-fields"] [aria-invalid="true"]')
    ?.focus();

export function RemovalForm(props: RemovalFormProps) {
  const { t } = useTranslation('admin');
  const { values, errors, onChange } = props;
  const say = (field: RemovalField | 'position'): string | undefined =>
    errors[field] ? t(issueKeys('catalogue.add', errors[field], field), REASON) : undefined;
  const position = say('position');

  const input = (field: RemovalField, more: { required?: boolean; help?: string } = {}) => (
    <Field
      id={`removal-${field}`}
      label={t(`catalogue.add.field.${field}`)}
      error={say(field)}
      {...more}
    >
      {(control) => (
        <Input
          {...control}
          value={values[field]}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => onChange(field, event.target.value)}
        />
      )}
    </Field>
  );
  const degrees = (field: 'country' | 'latitude' | 'longitude'): ReactNode => (
    <Field id={`removal-${field}`} label={t(`catalogue.add.field.${field}`)} error={say(field)}>
      {(control) => (
        <Input
          {...control}
          {...(position
            ? {
                'aria-invalid': true,
                'aria-describedby': ['removal-position-error', control['aria-describedby']]
                  .filter(Boolean)
                  .join(' '),
              }
            : {})}
          value={values[field]}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => onChange(field, event.target.value)}
        />
      )}
    </Field>
  );

  return (
    <FormDrawer
      open={props.open}
      title={t('catalogue.add.title')}
      onSubmit={props.onSubmit}
      onClose={props.onClose}
      dirty={props.dirty}
      // Also while it asks: another Save is taken once the question has gone, however it went.
      busy={props.question.open || props.question.busy}
      problem={props.problem}
    >
      <div data-slot="removal-fields" className="flex min-w-0 flex-col gap-4">
        <p className="m-0 text-sm font-semibold">{t('catalogue.everyCustomer')}</p>
        <p className="m-0 text-sm">{t('catalogue.add.withPlace')}</p>
        {input('placeId', { help: t('catalogue.add.placeIdHelp') })}
        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
          <legend className="mb-1.5 p-0 text-sm font-semibold">
            {t('catalogue.add.position')}
          </legend>
          <p className="m-0 text-[13px] text-muted-foreground">{t('catalogue.add.positionHelp')}</p>
          <div className="grid min-w-0 gap-3 sm:grid-cols-3">
            {degrees('country')}
            {degrees('latitude')}
            {degrees('longitude')}
          </div>
          {position ? (
            <p
              id="removal-position-error"
              role="alert"
              className="m-0 text-[13px] text-destructive"
            >
              {position}
            </p>
          ) : null}
        </fieldset>
        <p className="m-0 text-sm">{t('catalogue.add.recordAlone')}</p>
        {input('source', { help: t('catalogue.add.sourceHelp') })}
        {input('recordId')}
        <Field
          id="removal-reason"
          label={t('catalogue.reason.label')}
          required
          help={`${t('care.reasonHelp', REASON)} ${t('catalogue.reason.kept')}`}
          error={say('reason')}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              value={values.reason}
              onChange={(event) => onChange('reason', event.target.value)}
            />
          )}
        </Field>
      </div>
      <Question {...props.question} />
    </FormDrawer>
  );
}

function Question({ open, about, busy, onClose, onConfirm }: RemovalFormProps['question']) {
  const { t, i18n } = useTranslation('admin');
  return (
    <ConfirmCare
      open={open}
      onClose={onClose}
      title={t('catalogue.add.askTitle')}
      subject={t('catalogue.everyCustomer')}
      confirm={t('catalogue.add.confirm')}
      busy={busy}
      onConfirm={onConfirm}
    >
      <OnceGone then={focusRefused} />
      {about ? (
        <div data-slot="removal-asked" className="flex flex-col gap-2 text-sm wrap-anywhere">
          <p className="m-0 font-semibold">
            {placeWords(
              {
                placeId: about.placeId ?? null,
                source: about.source ?? null,
                recordId: about.recordId ?? null,
              },
              t,
            )}
          </p>
          {about.position ? (
            <p className="m-0">
              {t('catalogue.add.askPosition', {
                country: countryWords(about.position.country, i18n.language),
                latitude: String(about.position.latitude),
                longitude: String(about.position.longitude),
              })}
            </p>
          ) : null}
          <p className="m-0">
            {t(about.placeId ? 'catalogue.add.withPlace' : 'catalogue.add.recordAlone')}
          </p>
          {about.placeId && !about.position ? (
            <p className="m-0">{t('catalogue.add.askNoPosition')}</p>
          ) : null}
          <p className="m-0">{t('catalogue.add.askReason', { reason: about.reason })}</p>
        </div>
      ) : null}
    </ConfirmCare>
  );
}
