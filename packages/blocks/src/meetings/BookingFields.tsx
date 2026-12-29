// The typed fields of a booking (TUI17): title, customer and how to reach them, place and notes,
// each with its label above and its refusal under it.
import { useTranslation } from '@erp/i18n';
import { Input, Label, Textarea } from '@erp/ui';
import { useId } from 'react';
import type { MeetingForm } from '../meetings.ts';
import type { BookingErrors, BookingField, BookingTextPatch } from './booking-model.ts';
import { meetingRefusalKey } from './refusals.ts';

/** 36 px high, 44 px on the phone. */
const INPUT = 'h-9 max-sm:h-11';

export function BookingFields({
  form,
  dropped,
  locked,
  errors,
  onChange,
}: {
  form: MeetingForm;
  /** Those the member may not write. */
  dropped: readonly BookingField[];
  /** A booking is under way. */
  locked: boolean;
  errors: BookingErrors;
  onChange(patch: BookingTextPatch): void;
}) {
  const { t } = useTranslation('meetings');
  const base = useId();
  const field = (name: BookingField, label: string, kind?: 'email' | 'tel' | 'notes') => {
    if (dropped.includes(name)) return null;
    const id = `${base}-${name}`;
    const code = errors[name];
    const props = {
      id,
      name,
      value: form[name],
      autoComplete: 'off',
      readOnly: locked,
      // What is typed keeps its own direction on a mirrored screen; a number is never turned.
      dir: kind === 'tel' ? 'ltr' : 'auto',
      'aria-invalid': code !== undefined,
      'aria-describedby': code === undefined ? undefined : `${id}-error`,
      'aria-required': name === 'title' || name === 'name' ? true : undefined,
      onChange: (event: { target: { value: string } }) => onChange({ [name]: event.target.value }),
    };
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={id} className="font-semibold">
          {label}
        </Label>
        {kind === 'notes' ? (
          <Textarea {...props} />
        ) : (
          <Input {...props} type={kind ?? 'text'} className={INPUT} />
        )}
        {code === undefined ? null : (
          <p id={`${id}-error`} className="text-[13px] text-destructive">
            {t(meetingRefusalKey(code))}
          </p>
        )}
      </div>
    );
  };
  return (
    <>
      {field('title', t('book.titleField'))}
      {field('name', t('book.name'))}
      {dropped.includes('email') && dropped.includes('phone') ? null : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {field('email', t('book.email'), 'email')}
          {field('phone', t('book.phone'), 'tel')}
        </div>
      )}
      {field('location', t('book.place'))}
      {field('notes', t('book.notes'), 'notes')}
    </>
  );
}
