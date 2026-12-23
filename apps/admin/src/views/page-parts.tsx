// The parts of the staff pages (boards 13, 25 and 27 of autobuild/designs/vanyre): the page head
// with its one main button, the states of a query, the form drawer, the question before a change,
// the table's box and the words for a refusal. A page keeps its queries in `queries.ts` beside it,
// asks in a component under `StaffPage` (so a role without the permission asks for nothing) and
// writes its texts under its own object of the catalog; what every page says is `admin.pageParts`.
// The shared `Button` and `Input` are 36 px high: below `md` these parts raise what stands in them
// to 44 px. A switch, checkbox or radio button is the exception: it stands in a `label` of 44 px.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Textarea,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { errorCode, issuesOf, meQuery } from '../api';
import { EmptyState } from './shell';

/** Every button, input and select in a part is at least 44 px high on a phone. */
export const TOUCH =
  'max-md:[&_button:not([role=switch]):not([role=checkbox])]:min-h-11 max-md:[&_a[data-slot=button]]:min-h-11 max-md:[&_input:not([type=checkbox]):not([type=radio])]:min-h-11 max-md:[&_select]:min-h-11';

/** A button of a page: its text (already translated) and what it does. */
export type PageAction = { label: string; onSelect: () => void };

/** Whether the signed-in staff member holds a permission; false until `staff.me` has answered. */
export function useMay(permission: string): boolean {
  const me = useQuery(meQuery());
  return me.data?.permissions.includes(permission) ?? false;
}

/**
 * A staff page: title, what it is for, and its ONE main button. Without `permission` it says so and
 * draws no children. `said` is the result of the last change, read out as it appears.
 */
export function StaffPage({
  title,
  intro,
  action,
  permission,
  said = '',
  children,
}: {
  title: string;
  intro: string;
  action?: PageAction | undefined;
  permission: string;
  said?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const allowed = me.data?.permissions.includes(permission) ?? false;
  return (
    <div data-slot="staff-page" className={cn('flex min-w-0 flex-col gap-5', TOUCH)}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          {/* Takes the focus when the button that opened a dialog is gone after it. */}
          <h1
            data-slot="page-title"
            tabIndex={-1}
            className="m-0 text-2xl font-bold tracking-tight outline-none"
          >
            {title}
          </h1>
          {allowed ? <p className="m-0 text-sm text-muted-foreground">{intro}</p> : null}
        </div>
        {allowed && action ? (
          <Button type="button" onClick={action.onSelect}>
            {action.label}
          </Button>
        ) : null}
      </div>
      {allowed ? (
        <>
          {/* `aria-live` keeps the line readable while a closing drawer still hides the page. */}
          <p
            role="status"
            aria-live="polite"
            data-slot="page-said"
            className={cn('m-0 text-sm', said === '' && 'sr-only')}
          >
            {said}
          </p>
          {children}
        </>
      ) : (
        <PageState query={me} loading={t('common:loading')} failed={t('pageParts.meFailed')}>
          {() => <NotAllowed />}
        </PageState>
      )}
    </div>
  );
}

function NotAllowed() {
  const { t } = useTranslation('admin');
  return (
    <p role="alert" data-slot="not-allowed" className="m-0 text-sm">
      {t('pageParts.notAllowed')}
    </p>
  );
}

/** What stands where a list has no rows: what it is for and, for who may, how to begin. */
export type Empty = { title: string; text: string; action?: PageAction | undefined };

/** The empty state as a box of its own, for a list that is a part of its page. */
export function EmptyBox({ title, text, action }: Empty) {
  return (
    <div className="flex flex-col gap-3">
      <EmptyState title={title} text={text} />
      {action ? (
        <Button type="button" variant="outline" className="self-center" onClick={action.onSelect}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The states of one query: `loading` in words, `failed` in words with "Try again", `empty(data)`
 * when it answers an empty state, else the children with the data. Data that is there stays drawn
 * when a later refresh fails.
 */
export function PageState<T>({
  query,
  loading,
  failed,
  empty,
  children,
}: {
  query: { data: T | undefined; error: unknown; isError: boolean; refetch: () => unknown };
  loading: string;
  failed: string;
  empty?: (data: T) => Empty | null;
  children: (data: T) => ReactNode;
}) {
  const { t } = useTranslation('admin');
  const box = useRef<HTMLDivElement>(null);
  const none = query.data === undefined ? null : (empty?.(query.data) ?? null);
  return (
    <div ref={box} tabIndex={-1} className="flex min-w-0 flex-col gap-3 outline-none">
      {query.data !== undefined ? (
        none ? (
          <EmptyBox {...none} />
        ) : (
          children(query.data)
        )
      ) : errorCode(query.error) === 'FORBIDDEN' ? (
        <NotAllowed />
      ) : query.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="m-0 text-sm text-destructive">{failed}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              // The button goes away while the page asks again; the focus stays at its place.
              box.current?.focus();
              void query.refetch();
            }}
          >
            {t('pageParts.retry')}
          </Button>
        </div>
      ) : (
        <span role="status" className="text-sm text-muted-foreground">
          {loading}
        </span>
      )}
    </div>
  );
}

/**
 * The card around a `Table` (board 13). It scrolls sideways in itself, never the page; `label`
 * names it for a reader who reaches it with the keyboard to scroll it.
 */
export function TableBox({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      data-slot="table-box"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls must be reachable by keyboard
      tabIndex={0}
      className="w-full min-w-0 overflow-x-auto rounded-xl border bg-card contain-inline-size outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>[data-slot=table-container]]:overflow-visible [&_td]:px-3 [&_thead]:bg-background [&_thead_th]:px-3 [&_thead_th]:text-xs [&_thead_th]:font-bold [&_thead_th]:tracking-wider [&_thead_th]:text-muted-foreground [&_thead_th]:uppercase"
    >
      {children}
    </section>
  );
}

/** Gives the focus back to what had it before a drawer or dialog opened, else to the page's title. */
function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement as HTMLElement | null;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (opener.current?.isConnected) opener.current.focus();
      // A question that closed together with its drawer: the drawer has given the focus back.
      else if (document.activeElement === null || document.activeElement === document.body) {
        document.querySelector<HTMLElement>('[data-slot="page-title"]')?.focus();
      }
    },
  };
}

/**
 * A form in a drawer at the inline end (board 25). `dirty`: something was typed, so closing asks
 * first. `problem`: what the whole form was refused for; a field shows its own (`Field`), and the
 * first refused field (`aria-invalid`, or `data-invalid` on a radio button) gets the focus. `readOnly`: why nothing can be changed; fields are disabled.
 */
export function FormDrawer({
  open,
  title,
  onSubmit,
  onClose,
  dirty,
  busy,
  problem,
  readOnly,
  children,
}: {
  open: boolean;
  title: string;
  onSubmit: () => void;
  onClose: () => void;
  dirty: boolean;
  busy: boolean;
  problem?: ReactNode;
  readOnly?: string | undefined;
  children: ReactNode;
}) {
  const { t } = useTranslation('admin');
  const [asking, setAsking] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const submitted = useRef(false);
  const focus = useReturnFocus();
  const close = () => {
    if (busy) return;
    if (dirty && !readOnly) setAsking(true);
    else onClose();
  };
  // After every draw: once a sent form came back with a refused field, that field has the focus.
  useEffect(() => {
    if (!submitted.current || busy) return;
    const refused = form.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"], [data-invalid="true"]',
    );
    if (!refused) return;
    submitted.current = false;
    refused.focus();
  });
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <SheetContent
        showCloseButton={false}
        className={cn('w-full gap-0 bg-card sm:max-w-[480px]', TOUCH)}
        {...focus}
      >
        <div className="flex flex-col gap-0.5 border-b py-5 ps-6 pe-16">
          <SheetTitle className="m-0 text-lg font-bold">{title}</SheetTitle>
          <SheetDescription className="m-0">{readOnly ?? t('pageParts.required')}</SheetDescription>
        </div>
        <form
          ref={form}
          noValidate
          aria-busy={busy}
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (busy || readOnly) return;
            submitted.current = true;
            onSubmit();
          }}
        >
          <div className="min-h-0 flex-1 overflow-y-auto p-6" tabIndex={readOnly ? 0 : undefined}>
            <fieldset disabled={Boolean(readOnly)} className="flex min-w-0 flex-col gap-4">
              {children}
            </fieldset>
          </div>
          {problem ? (
            <div
              role="alert"
              data-slot="form-problem"
              className="flex flex-col items-start gap-2 border-t px-6 py-3 text-sm text-destructive"
            >
              {problem}
            </div>
          ) : null}
          <div className="flex justify-end gap-2 border-t px-6 py-4">
            <Button type="button" variant="outline" onClick={close}>
              {readOnly ? t('common:close') : t('common:cancel')}
            </Button>
            {readOnly ? null : (
              // Stays enabled while it saves: a disabled button would lose the focus.
              <Button type="submit" aria-disabled={busy || undefined} aria-busy={busy}>
                {t('common:save')}
              </Button>
            )}
          </div>
        </form>
        {/* Last in the order, so that the first field gets the focus and not this button. */}
        <SheetClose asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('pageParts.closeForm')}
            className="absolute end-4 top-4 max-md:size-11"
          >
            <CloseIcon />
          </Button>
        </SheetClose>
        <ConfirmDialog
          open={asking}
          title={t('pageParts.discardTitle')}
          text={t('pageParts.discardText')}
          confirm={t('pageParts.discard')}
          cancel={t('pageParts.keepEditing')}
          onConfirm={() => {
            setAsking(false);
            onClose();
          }}
          onClose={() => setAsking(false)}
        />
      </SheetContent>
    </Sheet>
  );
}

/** The cross of the drawer's close button. */
function CloseIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

/** The longest reason the server takes. */
export const REASON_MAX = 500;

/**
 * The question before a change. With `reason` (the label of the field) it asks for one of 1 to 500
 * characters and hands it over without the spaces around it; without, `onConfirm` gets ''. `children`
 * stand between the text and the reason; `confirmDisabled` holds the answer back for what they ask
 * for; `destructive` draws the answer as the one that destroys something.
 */
export function ConfirmDialog({
  open,
  title,
  text,
  confirm,
  cancel,
  reason,
  busy = false,
  problem,
  children,
  confirmDisabled,
  destructive,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  text: ReactNode;
  confirm: string;
  cancel?: string;
  reason?: string;
  busy?: boolean;
  problem?: string | undefined;
  children?: ReactNode;
  confirmDisabled?: boolean | undefined;
  destructive?: boolean | undefined;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const focus = useReturnFocus();
  return (
    <Dialog open={open} onOpenChange={(next) => (next || busy ? undefined : onClose())}>
      <DialogContent
        showCloseButton={false}
        // Taller than a small phone with names, fields and a reason: it scrolls in itself.
        className={cn('max-h-[calc(100dvh-2rem)] overflow-y-auto bg-card', TOUCH)}
        {...focus}
      >
        <DialogHeader>
          <DialogTitle className="font-bold">{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        {children}
        {/* Drawn anew at each opening, so an earlier reason never stands in it. */}
        <ConfirmBody
          confirm={confirm}
          cancel={cancel ?? t('common:cancel')}
          reason={reason}
          busy={busy}
          problem={problem}
          confirmDisabled={confirmDisabled}
          destructive={destructive}
          onConfirm={onConfirm}
          onClose={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}

function ConfirmBody({
  confirm,
  cancel,
  reason,
  busy,
  problem,
  confirmDisabled = false,
  destructive = false,
  onConfirm,
  onClose,
}: {
  confirm: string;
  cancel: string;
  reason: string | undefined;
  busy: boolean;
  problem: string | undefined;
  confirmDisabled: boolean | undefined;
  destructive: boolean | undefined;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const [typed, setTyped] = useState('');
  const why = typed.trim();
  const tooLong = why.length > REASON_MAX;
  const ready = reason === undefined || (why !== '' && !tooLong);
  return (
    <>
      {reason === undefined ? null : (
        <Field
          id="confirm-reason"
          label={reason}
          required
          help={t('pageParts.reasonHelp', { max: REASON_MAX })}
          error={tooLong ? t('pageParts.issue.too_long') : undefined}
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
      {problem ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          aria-disabled={busy || undefined}
          onClick={() => (busy ? undefined : onClose())}
        >
          {cancel}
        </Button>
        <Button
          type="button"
          variant={destructive ? 'destructive' : 'default'}
          disabled={!ready || confirmDisabled}
          aria-disabled={busy || undefined}
          aria-busy={busy}
          onClick={() => (busy ? undefined : onConfirm(reason === undefined ? '' : why))}
        >
          {confirm}
        </Button>
      </DialogFooter>
    </>
  );
}

/** What a `Field` gives its control, so that the label, the help and the refusal belong to it. */
export type FieldControl = {
  id: string;
  'aria-invalid': true | undefined;
  'aria-required': true | undefined;
  'aria-describedby': string | undefined;
};

/** One field of a form: label, control, help, and its refusal in words below it. */
export function Field({
  id,
  label,
  required = false,
  help,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  help?: string | undefined;
  error?: string | undefined;
  children: (control: FieldControl) => ReactNode;
}) {
  const told = [help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-field={id}>
      <Label htmlFor={id} className="gap-1 font-semibold">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-destructive">
            *
          </span>
        ) : null}
      </Label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-required': required || undefined,
        'aria-describedby': told || undefined,
      })}
      {help ? (
        <p id={`${id}-help`} className="m-0 text-[13px] text-muted-foreground">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="m-0 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The row of a switch, checkbox or radio button: a `label`, 44 px high on a phone. */
export function ChoiceRow({ control, children }: { control: ReactNode; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is handed in as `control`
    <label className="flex items-start gap-3 py-1.5 text-sm max-md:min-h-11 max-md:py-3">
      <span className="flex h-5 shrink-0 items-center">{control}</span>
      <span className="min-w-0 flex-1 break-words">{children}</span>
    </label>
  );
}

/** A refusal in words: catalog keys for `t()`, by field and for the whole form (null: none). */
export type IssueText = { fields: Record<string, string[]>; problem: string[] | null };

/** The keys `t()` tries in turn: the page's text for the field, for the code, then the shared one. */
export const issueKeys = (ns: string, code: string, field?: string): string[] => [
  ...(field ? [`${ns}.issue.${field}.${code}`] : []),
  `${ns}.issue.${code}`,
  `pageParts.issue.${code}`,
  'pageParts.issue.unknown',
];

/** The `reason` of a `CONFLICT` answer. */
export function conflictReason(error: unknown): string | null {
  if (errorCode(error) !== 'CONFLICT') return null;
  const reason = (error as { data?: { reason?: unknown } }).data?.reason;
  return typeof reason === 'string' ? reason : 'unknown';
}

/**
 * The words for a refused call, from `admin.<ns>.issue`: each field of a `VALIDATION` with its
 * first issue (`days.2` belongs to `days`), the reason of a `CONFLICT`, or that nothing was saved.
 */
export function issueText(ns: string, error: unknown): IssueText {
  const fields: Record<string, string[]> = {};
  for (const { path, code } of issuesOf(error)) {
    const field = path.split('.')[0] ?? path;
    fields[field] ??= issueKeys(ns, code, field);
  }
  if (Object.keys(fields).length > 0) return { fields, problem: ['pageParts.issue.check'] };
  const reason = conflictReason(error);
  if (reason !== null) return { fields, problem: issueKeys(ns, reason) };
  const code = errorCode(error);
  const known = code === 'FORBIDDEN' || code === 'NOT_FOUND' ? code.toLowerCase() : 'unknown';
  return { fields, problem: issueKeys(ns, known) };
}

/** The fields in which two sets of form values differ. */
export function changedFields<T extends object>(a: T, b: T): (keyof T)[] {
  return (Object.keys(a) as (keyof T)[]).filter(
    (field) => JSON.stringify(a[field]) !== JSON.stringify(b[field]),
  );
}

/** After `stale`: what was typed since the form opened stays, every other field gets the newest. */
export function mergeNewest<T extends object>(typed: T, opened: T, newest: T): T {
  const merged = { ...newest };
  for (const field of changedFields(typed, opened)) merged[field] = typed[field];
  return merged;
}
