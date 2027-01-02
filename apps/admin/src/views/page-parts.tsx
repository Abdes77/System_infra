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
import {
  type FormEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { errorCode, issuesOf, meQuery } from '../api';
import { EmptyState } from './shell';
import { TOUCH } from './touch';

export { TOUCH };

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
 * when a later refresh fails, and the page says so; a refusal (`FORBIDDEN`) takes it away.
 * `ownNotice`: the children say that themselves, with the time of the answer that they draw.
 */
export function PageState<T>({
  query,
  loading,
  failed,
  empty,
  ownNotice = false,
  children,
}: {
  query: { data: T | undefined; error: unknown; isError: boolean; refetch: () => unknown };
  loading: string;
  failed: string;
  empty?: (data: T) => Empty | null;
  ownNotice?: boolean;
  children: (data: T) => ReactNode;
}) {
  const { t } = useTranslation('admin');
  const box = useRef<HTMLDivElement>(null);
  const none = query.data === undefined ? null : (empty?.(query.data) ?? null);
  const retry = (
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
  );
  return (
    <div ref={box} tabIndex={-1} className="flex min-w-0 flex-col gap-3 outline-none">
      {query.isError && errorCode(query.error) === 'FORBIDDEN' ? (
        // Also when there is old data: whoever may no longer read it does not see it.
        <NotAllowed />
      ) : query.data !== undefined ? (
        <>
          {query.isError && (none || !ownNotice) ? (
            <div
              role="alert"
              data-slot="refresh-failed"
              className="flex flex-wrap items-center gap-3"
            >
              <p className="m-0 text-sm text-destructive">{t('pageParts.refreshFailed')}</p>
              {retry}
            </div>
          ) : null}
          {none ? <EmptyBox {...none} /> : children(query.data)}
        </>
      ) : query.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="m-0 text-sm text-destructive">{failed}</p>
          {retry}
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
 * Of a table with more columns than fit: its texts and buttons wrap, and on a phone each row is a
 * block (board 19) with the cells below each other. The header is then only read out, and a cell
 * with `data-label` shows that before its value.
 */
const WIDE = [
  '[&_td]:whitespace-normal [&_thead_th]:whitespace-normal',
  'max-md:[&_table]:block max-md:[&_thead]:sr-only max-md:[&_tbody]:block',
  'max-md:[&_tbody_tr]:flex max-md:[&_tbody_tr]:flex-col max-md:[&_tbody_tr]:gap-1.5 max-md:[&_tbody_tr]:p-3',
  'max-md:[&_tbody_tr>*]:block max-md:[&_tbody_tr>*]:min-w-0 max-md:[&_tbody_tr>*]:p-0 max-md:[&_tbody_tr>*]:text-start max-md:[&_tbody_tr>*]:break-words',
  'max-md:[&_td>div]:justify-start',
  'max-md:[&_td[data-label]]:before:me-2 max-md:[&_td[data-label]]:before:text-muted-foreground max-md:[&_td[data-label]]:before:content-[attr(data-label)]',
].join(' ');

/**
 * The card around a `Table` (board 13). It scrolls sideways in itself, never the page; `label`
 * names it for a reader who reaches it with the keyboard to scroll it. `wide`: see `WIDE`.
 */
export function TableBox({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      data-slot="table-box"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls must be reachable by keyboard
      tabIndex={0}
      className={cn(
        'w-full min-w-0 overflow-x-auto rounded-xl border bg-card contain-inline-size outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>[data-slot=table-container]]:overflow-visible [&_td]:px-3 [&_thead]:bg-background [&_thead_th]:px-3 [&_thead_th]:text-xs [&_thead_th]:font-bold [&_thead_th]:tracking-wider [&_thead_th]:text-muted-foreground [&_thead_th]:uppercase',
        wide && WIDE,
      )}
    >
      {children}
    </section>
  );
}

const canFocus = (el: HTMLElement): boolean => el.isConnected && !el.matches(':disabled');

/** Where the focus goes when its old place is gone: an open dialog, else the title of the page. */
function focusElsewhere(): void {
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"]');
  const to =
    [...dialogs].at(-1) ??
    document.querySelector<HTMLElement>('[data-slot="page-title"]') ??
    document.querySelector<HTMLElement>('main h1') ??
    document.querySelector<HTMLElement>('h1');
  // The title of a page that is no `StaffPage` cannot take the focus by itself.
  if (to && !to.hasAttribute('tabindex')) to.tabIndex = -1;
  to?.focus();
}

/** How long a button that got the focus back is watched: a list that is read again may drop it. */
const WATCH_MS = 10_000;
let stopWatching = (): void => {};

/** Moves the focus on when `el`, which has it, is taken away or disabled a moment later. */
function watchFocus(el: HTMLElement): void {
  stopWatching();
  const moved = () => {
    const at = document.activeElement;
    return at !== null && at !== document.body && at !== el;
  };
  const observer = new MutationObserver(() => {
    if (moved()) stopWatching();
    else if (!canFocus(el)) {
      stopWatching();
      // A turn later: a drawer that closes at the same time gives the focus back itself.
      setTimeout(() => (moved() ? undefined : focusElsewhere()), 0);
    }
  });
  const timer = setTimeout(() => stopWatching(), WATCH_MS);
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    document.removeEventListener('pointerdown', stop, true);
  };
  stopWatching = stop;
  // Whoever clicks somewhere has chosen a new place, also when nothing there takes the focus.
  document.addEventListener('pointerdown', stop, true);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled'],
  });
}

/**
 * Gives the focus back to what had it before a drawer or dialog opened; when that is gone, is
 * disabled or goes away soon after, to the title of the page (any `h1`) or the dialog around it.
 */
function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      // Safari does not focus a clicked button: then nothing had the focus, and the title gets it.
      const at = document.activeElement as HTMLElement | null;
      opener.current = at === document.body ? null : at;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      // While it closed the focus went on, to a field that was refused after the question, say: that
      // is the place to be, and not the button the question was asked from. A title or a dialog itself
      // is no such place: only `focusElsewhere` puts the focus there, for want of a better one.
      const at = document.activeElement;
      const closed = event.target instanceof Node ? event.target : null;
      const stopgap = at === null || at === document.body || at.matches('h1, [role="dialog"]');
      if (!stopgap && !closed?.contains(at)) return;
      const back = opener.current;
      if (back && canFocus(back)) {
        back.focus();
        if (document.activeElement === back) {
          watchFocus(back);
          return;
        }
      }
      // A question that closed together with its drawer: the drawer has given the focus back.
      if (document.activeElement === null || document.activeElement === document.body) {
        focusElsewhere();
      }
    },
  };
}

/** What a page's handler returns; one that does something before its call returns its promise. */
export type Send = ReturnType<() => void> | Promise<unknown>;

/**
 * Lets an answer through once. `busy` of a query is drawn a turn after the call, so a second click
 * comes before it; and a closed window stays on screen, its buttons working, while it fades out.
 * No clock opens it again: a page may ask or read something before its call begins. The next answer
 * is let through when `busy` or the promise of the last one ends, when the page has refused it
 * (`refused`), after `again` (something was changed), and at the next opening. `working` is `busy`
 * or a promise that runs.
 */
function useOnce(open: boolean, busy: boolean, refused: boolean) {
  const asked = useRef(false);
  /** The promise of the last answer, until it ends. */
  const [promised, setPromised] = useState<Promise<unknown> | null>(null);
  const working = busy || promised !== null;
  const now = useRef({ working, refused });
  useEffect(() => {
    now.current = { working, refused };
  }, [working, refused]);
  useEffect(() => {
    if (!open) return;
    asked.current = false;
    setPromised(null);
  }, [open]);
  useEffect(() => {
    if (!working) asked.current = false;
  }, [working]);
  useEffect(() => {
    if (refused) asked.current = false;
  }, [refused]);
  return {
    working,
    once: (run: () => Send) => {
      if (!open || working || asked.current) return;
      asked.current = true;
      const sent = run();
      if (sent instanceof Promise) {
        setPromised(sent);
        // A turn after its end: a call that it began last is `busy` by then, without a gap.
        const end = () => setTimeout(() => setPromised((is) => (is === sent ? null : is)), 0);
        void sent.finally(end);
      } else {
        // A turn later a call that began at once is `busy`. When it is not and a refusal stands
        // there, that is the answer, also when it is the same one as before.
        setTimeout(() => {
          if (now.current.refused && !now.current.working) asked.current = false;
        }, 0);
      }
    },
    again: () => {
      asked.current = false;
    },
  };
}

/** A switch, checkbox or radio button is a button: choosing it is no `input` event. */
const onButton = (run: () => void) => (event: MouseEvent) => {
  if ((event.target as Element).closest('button')) run();
};

/**
 * A form in a drawer at the inline end (board 25). `dirty`: something was typed, so closing asks
 * first. `problem`: what the whole form was refused for; a field shows its own (`Field`), and the
 * first refused field (`aria-invalid`, or `data-invalid` on a radio button) gets the focus.
 * `readOnly`: why nothing can be changed; fields are disabled. While `busy` they are too, so that
 * nothing typed during a save is lost with the drawer. A form is sent once, however often clicked:
 * `onSubmit` makes `busy` true at once, or sets a `problem`, or returns its promise when it asks or
 * reads something before it saves; while that runs the drawer is busy too. `submit`: what the button
 * that sends it is called, when that is not "Save". `second`: another way to send it, as the main
 * button beside that one; Enter in a field still sends it the first way. `note`: what a save will
 * do, above the buttons where it is seen wherever the fields are scrolled to ('': nothing now).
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
  submit,
  second,
  note,
  children,
}: {
  open: boolean;
  title: string;
  onSubmit: () => Send;
  onClose: () => void;
  dirty: boolean;
  busy: boolean;
  problem?: ReactNode;
  readOnly?: string | undefined;
  submit?: string | undefined;
  second?: { label: string; onSubmit: () => Send } | undefined;
  note?: string | undefined;
  children: ReactNode;
}) {
  const { t } = useTranslation('admin');
  const [asking, setAsking] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  /** Sent, and not yet known whether a field was refused. */
  const sent = useRef(false);
  const saving = useRef(false);
  /** What had the focus when the form was sent. */
  const before = useRef<HTMLElement | null>(null);
  const focus = useReturnFocus();
  const { once, again, working } = useOnce(open, busy, Boolean(problem));
  const close = () => {
    if (working || !open) return;
    if (dirty && !readOnly) setAsking(true);
    else onClose();
  };
  // After every draw. While a save runs the fields are disabled, so the focus waits on "Save".
  // Afterwards the first refused field gets it, else the field that had it. That is looked at once
  // per save: a field that turns invalid later, while somebody types elsewhere, takes nothing.
  useEffect(() => {
    if (!open || !sent.current) return;
    const at = document.activeElement;
    if (working) {
      saving.current = true;
      if (at === null || at === document.body || at.matches('fieldset:disabled *')) {
        save.current?.focus();
      }
      return;
    }
    const refused = form.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"], [data-invalid="true"]',
    );
    if (refused) {
      refused.focus();
      // The field with its label and the message below it, not only the control.
      refused.closest('[data-field]')?.scrollIntoView?.({ block: 'nearest' });
    } else if (saving.current && at === save.current && before.current?.isConnected) {
      before.current.focus();
    }
    if (refused || saving.current) sent.current = false;
    saving.current = false;
  });
  // Something else is typed or chosen: a new try, and nothing of the last one takes the focus.
  const changed = () => {
    if (working) return;
    sent.current = false;
    again();
  };
  const send = (how: () => Send) => {
    if (readOnly) return;
    once(() => {
      before.current = document.activeElement as HTMLElement | null;
      sent.current = true;
      saving.current = false;
      return how();
    });
  };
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
          aria-busy={working}
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            send(onSubmit);
          }}
          onInput={changed}
        >
          {problem ? (
            <div
              role="alert"
              data-slot="form-problem"
              className="flex flex-col items-start gap-2 border-b px-6 py-3 text-sm text-destructive"
            >
              {problem}
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-y-auto p-6" tabIndex={readOnly ? 0 : undefined}>
            <fieldset
              disabled={working || Boolean(readOnly)}
              onClickCapture={onButton(changed)}
              className="flex min-w-0 flex-col gap-4"
            >
              {children}
            </fieldset>
          </div>
          {note === undefined || readOnly ? null : (
            // Always there, so that a reader is told when it gets its text.
            <p
              role="status"
              data-slot="form-note"
              className={cn('m-0 text-sm', note === '' ? 'sr-only' : 'border-t px-6 pt-3')}
            >
              {note}
            </p>
          )}
          <div className={cn('flex flex-wrap justify-end gap-2 px-6 py-4', note ? '' : 'border-t')}>
            <Button type="button" variant="outline" onClick={close}>
              {readOnly ? t('common:close') : t('common:cancel')}
            </Button>
            {readOnly ? null : (
              // Stays enabled while it saves: a disabled button would lose the focus.
              <Button
                ref={save}
                type="submit"
                variant={second ? 'outline' : 'default'}
                aria-disabled={working || undefined}
                aria-busy={working}
              >
                {submit ?? t('common:save')}
              </Button>
            )}
            {second && !readOnly ? (
              <Button
                type="button"
                aria-disabled={working || undefined}
                aria-busy={working}
                onClick={() => send(second.onSubmit)}
              >
                {second.label}
              </Button>
            ) : null}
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
 * for; `destructive` draws the answer as the one that destroys something. An answer is taken once:
 * the next one when `busy` ends, a `problem` comes or something is changed. An `onConfirm` that does
 * something before its call returns its promise, as `onSubmit` of a `FormDrawer` does.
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
  onConfirm: (reason: string) => Send;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const focus = useReturnFocus();
  const { once, again, working } = useOnce(open, busy, Boolean(problem));
  return (
    <Dialog open={open} onOpenChange={(next) => (next || working ? undefined : onClose())}>
      <DialogContent
        showCloseButton={false}
        // Taller than a small phone with names, fields and a reason: it scrolls in itself.
        // `rtl:`: the shared part centres with a physical shift, which right to left moves it out
        // of the window.
        className={cn(
          'max-h-[calc(100dvh-2rem)] overflow-y-auto bg-card rtl:translate-x-[50%]',
          TOUCH,
        )}
        {...focus}
      >
        <DialogHeader>
          <DialogTitle className="font-bold">{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        {children ? (
          // Disabled while the change runs, as the fields of a drawer are.
          <fieldset
            disabled={working}
            onInput={again}
            onClickCapture={onButton(again)}
            className="contents"
          >
            {children}
          </fieldset>
        ) : null}
        {/* Drawn anew at each opening, so an earlier reason never stands in it. */}
        <ConfirmBody
          confirm={confirm}
          cancel={cancel ?? t('common:cancel')}
          reason={reason}
          busy={working}
          problem={problem}
          confirmDisabled={confirmDisabled}
          destructive={destructive}
          onConfirm={(why) => once(() => onConfirm(why))}
          onTyped={again}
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
  onTyped,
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
  /** Another reason was typed: what was asked before is no longer the same question. */
  onTyped: () => void;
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
              disabled={busy}
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                onTyped();
              }}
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

/**
 * A refusal in words: catalog keys for `t()`, by field and for the whole form (null: none); `more`
 * are further lines for the whole form.
 */
export type IssueText = {
  fields: Record<string, string[]>;
  problem: string[] | null;
  more?: string[][];
};

/** The lines of a refusal for the whole form, for `problem` of a `FormDrawer`. */
export function ProblemText({ issue }: { issue: IssueText }) {
  const { t } = useTranslation('admin');
  if (!issue.problem) return null;
  return [issue.problem, ...(issue.more ?? [])].map((keys) => (
    <p key={keys.join()} className="m-0">
      {t(keys)}
    </p>
  ));
}

/** The keys `t()` tries in turn: the page's text for the field, for the code, then the shared one. */
export const issueKeys = (ns: string, code: string, field?: string): string[] => [
  ...(field ? [`${ns}.issue.${field}.${code}`] : []),
  `${ns}.issue.${code}`,
  `pageParts.issue.${code}`,
  'pageParts.issue.unknown',
];

/** The answers that say for certain that nothing was written. */
export const REFUSALS = new Set([
  'VALIDATION',
  'CONFLICT',
  'FORBIDDEN',
  'NOT_FOUND',
  'UNAUTHENTICATED',
]);

/** The `reason` of a `CONFLICT` answer. */
export function conflictReason(error: unknown): string | null {
  if (errorCode(error) !== 'CONFLICT') return null;
  const reason = (error as { data?: { reason?: unknown } }).data?.reason;
  return typeof reason === 'string' ? reason : 'unknown';
}

/**
 * The words for a refused call, from `admin.<ns>.issue`: each field of a `VALIDATION` with its
 * first issue (`days.2` belongs to `days`), the reason of a `CONFLICT`, or that nothing was saved.
 * `drawn`: the fields the form draws. An issue of another field, or of none (an empty path), has no
 * place at a field: its text stands for the whole form.
 */
export function issueText(ns: string, error: unknown, drawn?: readonly string[]): IssueText {
  const fields: Record<string, string[]> = {};
  const lines = new Map<string, string[]>();
  for (const { path, code } of issuesOf(error)) {
    const field = path.split('.')[0] ?? '';
    if (field !== '' && (drawn?.includes(field) ?? true)) {
      fields[field] ??= issueKeys(ns, code, field);
    } else {
      const keys = issueKeys(ns, code, field || undefined);
      lines.set(keys.join(), keys);
    }
  }
  const check = ['pageParts.issue.check'];
  const marked = Object.keys(fields).length > 0;
  const [first, ...rest] = lines.values();
  if (first) return { fields, problem: first, more: marked ? [...rest, check] : rest };
  if (marked) return { fields, problem: check };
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

/**
 * After `stale`: what was typed since the form opened stays, every other field gets the newest.
 * `also`: fields typed before an earlier `stale`, which stay even where they equalled its newest.
 */
export function mergeNewest<T extends object>(
  typed: T,
  opened: T,
  newest: T,
  also: (keyof T)[] = [],
): T {
  const merged = { ...newest };
  for (const field of [...changedFields(typed, opened), ...also]) merged[field] = typed[field];
  return merged;
}
