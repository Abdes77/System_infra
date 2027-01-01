// The frame of a page (board 21 v2): its head, and what stands under it while the data loads, when
// it could not be loaded and when there is none yet. A page of several lists gives each of them its
// own `PageStateView`. Every text is a prop: the app gives them from its catalog.
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { Alert, AlertDescription } from '../ui/alert';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';

export type PageFrameTexts = {
  /** Said to a screen reader while the data loads. */
  loading: string;
  /** The general sentence of an error without a `text` of its own. */
  loadFailed: string;
  tryAgain: string;
};

type Failed = {
  kind: 'error';
  onRetry: () => void;
  /** What failed, in our words; `texts.loadFailed` when left out. */
  text?: string;
};

export type PageState =
  | { kind: 'ready' }
  | { kind: 'loading' }
  | Failed
  | { kind: 'empty'; text: string; action?: ReactNode };

/** The children once the state is `ready`, else what the state has to say. */
export function PageStateView({
  state,
  texts,
  children,
}: {
  state: PageState;
  texts: PageFrameTexts;
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The failure a retry was pressed for. It stays in place while the data loads again, so the
  // button that was pressed keeps the focus.
  const [retried, setRetried] = useState<Failed | null>(null);
  const waiting = state.kind === 'loading' && retried !== null;
  const shown = waiting ? retried : state;
  const over = state.kind === 'ready' || state.kind === 'empty';

  useEffect(() => {
    if (!over || retried === null) return;
    setRetried(null);
    // The button is gone and took the focus with it: go on where it stood.
    if (document.activeElement === null || document.activeElement === document.body)
      box.current?.focus();
  }, [over, retried]);

  // The retry failed as well: it is over, and a later load is an ordinary one again.
  useEffect(() => {
    if (state.kind === 'error') setRetried(null);
  }, [state.kind]);

  return (
    <div
      ref={box}
      tabIndex={-1}
      data-slot="page-state"
      data-state={shown.kind}
      className="outline-none"
    >
      {shown.kind === 'ready' ? children : null}
      {shown.kind === 'loading' ? (
        <div role="status" className="flex flex-col gap-3">
          <span className="sr-only">{texts.loading}</span>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : null}
      {shown.kind === 'error' ? (
        <div className="flex flex-col items-start gap-3">
          <Alert variant="destructive">
            <AlertDescription>{shown.text ?? texts.loadFailed}</AlertDescription>
          </Alert>
          <Button
            type="button"
            variant="outline"
            aria-disabled={waiting || undefined}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (waiting) return;
              setRetried(shown);
              shown.onRetry();
            }}
          >
            {texts.tryAgain}
          </Button>
          <span role="status" className="sr-only">
            {waiting ? texts.loading : ''}
          </span>
        </div>
      ) : null}
      {shown.kind === 'empty' ? (
        <div className="flex flex-col items-start gap-4 rounded-xl border bg-card p-6 text-card-foreground">
          <p className="text-sm text-muted-foreground">{shown.text}</p>
          {shown.action}
        </div>
      ) : null}
    </div>
  );
}

export function PageFrame({
  title,
  help,
  action,
  state = { kind: 'ready' },
  titleSlot,
  texts,
  children,
}: {
  title: string;
  /** A `data-slot` for the title, which may then take the focus when what held it is gone. */
  titleSlot?: string;
  /** One line that says what the page is for. */
  help?: string;
  /** The page's main button. */
  action?: ReactNode;
  state?: PageState;
  texts: PageFrameTexts;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    // Its width never follows what stands in it: a wide table scrolls in its box and does not widen
    // the window.
    <section
      className="flex w-full min-w-0 max-w-[936px] flex-col gap-6 [contain:inline-size]"
      aria-labelledby={id}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1
            id={id}
            data-slot={titleSlot}
            tabIndex={titleSlot === undefined ? undefined : -1}
            className={cn(
              // A title a person wrote may hold one word wider than a phone.
              'text-[26px] leading-8 font-bold wrap-anywhere',
              titleSlot && 'outline-none',
            )}
          >
            {title}
          </h1>
          {help === undefined ? null : <p className="text-sm text-muted-foreground">{help}</p>}
        </div>
        {action}
      </div>
      <PageStateView state={state} texts={texts}>
        {children}
      </PageStateView>
    </section>
  );
}
