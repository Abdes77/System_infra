// The question before a change at customers (QU19.16): `ConfirmDialog` with what it is about, the
// customers it names and, for a change that takes a reason, a field with its own bounds. The names
// are drawn here, so that no page builds its own question and loses them.
import { useTranslation } from '@erp/i18n';
import { Textarea } from '@erp/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ConfirmDialog, Field } from '../page-parts';

/** As many customers as a question names; the others are counted. */
const NAMED = 10;

/**
 * `names` are the customers (the first ten are drawn), `more` how many there are beyond the names
 * handed in. With `reason`, `onConfirm` gets what was typed without the spaces around it, else ''.
 * `onConfirm` is called once per question; it can be asked again when `busy` ends or a `problem`
 * comes.
 */
export function ConfirmCare({
  open,
  onClose,
  title,
  subject,
  names = [],
  more = 0,
  reason,
  children,
  confirm,
  cancel,
  confirmDisabled = false,
  destructive = false,
  busy,
  problem,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subject: ReactNode;
  names?: readonly string[] | undefined;
  more?: number | undefined;
  /** `refuse` says why a text within the bounds may not be given, or nothing. */
  reason?:
    | {
        label: string;
        min: number;
        max: number;
        refuse?: (why: string) => string | undefined;
      }
    | undefined;
  children?: ReactNode;
  confirm: string;
  cancel?: string | undefined;
  confirmDisabled?: boolean | undefined;
  destructive?: boolean | undefined;
  busy: boolean;
  problem?: string | undefined;
  onConfirm: (reason: string) => void;
}) {
  const { t } = useTranslation('admin');
  const [typed, setTyped] = useState('');
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    // Emptied at the opening, not at the closing: the closing dialog is still on screen.
    if (open) setTyped('');
  }
  // `busy` of a query is drawn a turn after the call: this holds the second click before that.
  const asked = useRef(false);
  useEffect(() => {
    if (open) asked.current = false;
  }, [open]);
  useEffect(() => {
    if (!busy) asked.current = false;
  }, [busy]);
  useEffect(() => {
    if (problem) asked.current = false;
  }, [problem]);

  const why = typed.trim();
  const tooShort = reason !== undefined && why.length < reason.min;
  const tooLong = reason !== undefined && why.length > reason.max;
  const refused = reason?.refuse?.(why);
  const others = more + Math.max(0, names.length - NAMED);
  return (
    <ConfirmDialog
      open={open}
      title={title}
      text={subject}
      confirm={confirm}
      {...(cancel === undefined ? {} : { cancel })}
      busy={busy}
      problem={problem}
      destructive={destructive}
      confirmDisabled={confirmDisabled || tooShort || tooLong || refused !== undefined}
      onClose={onClose}
      onConfirm={() => {
        // A question that was answered stays drawn while it fades out: `open` holds a click there.
        if (!open || asked.current) return;
        asked.current = true;
        onConfirm(reason === undefined ? '' : why);
      }}
    >
      {names.length > 0 || others > 0 ? (
        <div data-slot="care-names" className="flex min-w-0 flex-col gap-1 text-sm">
          {names.length > 0 ? (
            <ul aria-label={t('care.names')} className="m-0 list-none p-0 font-semibold">
              {names.slice(0, NAMED).map((name, at) => (
                <li key={at} className="break-words">
                  {name}
                </li>
              ))}
            </ul>
          ) : null}
          {others > 0 ? (
            <p className="m-0 text-muted-foreground">{t('care.more', { count: others })}</p>
          ) : null}
        </div>
      ) : null}
      {children}
      {reason === undefined ? null : (
        <Field
          id="care-reason"
          label={reason.label}
          required={reason.min > 0}
          help={t('care.reasonHelp', { min: reason.min, max: reason.max })}
          error={
            tooLong
              ? t('pageParts.issue.too_long')
              : tooShort && why !== ''
                ? t('care.tooShort', { count: reason.min })
                : refused
          }
        >
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
        </Field>
      )}
    </ConfirmDialog>
  );
}
