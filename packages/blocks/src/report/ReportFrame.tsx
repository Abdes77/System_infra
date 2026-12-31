// The frame of a report block: its heading, one of the states loading, empty, error and ready, and
// "Figures as of" under figures that were computed ahead. It keeps no figure of its own: while the
// last read failed it says so, and the block's children are not drawn.
import { Button, Skeleton } from '@erp/ui';
import { type ReactNode, useRef, useState } from 'react';
import { type BlockDataError, useBlockRuntime } from '../hooks.ts';
import { NO_ANSWERS, reportContext, useReportPage } from './context.ts';
import { reportErrorText } from './errors.ts';

export type ReportState =
  | { is: 'loading' }
  | { is: 'empty' }
  | { is: 'ready' }
  /** `typeId`: the record type the error's field belongs to. */
  | { is: 'error'; error: BlockDataError | null; typeId?: string };

export interface ReportFrameProps {
  /** The heading; `''` for none. */
  title: string;
  state: ReportState;
  /** Asks again; "Try again" is offered only with it, and waits for the promise. */
  onRetry?: (() => Promise<void>) | undefined;
  /** The instant up to which stored totals are complete (`TotalsState.computedAt`). */
  computedAt?: string | undefined;
  /** What the empty state says instead of "Nothing to show for this choice.". */
  emptyText?: string | undefined;
  children?: ReactNode;
}

/** The place of figures that are on their way. */
export function ReportLoading() {
  const { i18n } = useReportPage();
  return (
    <div data-slot="report-loading" className="grid gap-2">
      <span className="sr-only">{i18n.t('reports:screen.loading')}</span>
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
    </div>
  );
}

const NOTE = 'rounded-xl border bg-card p-4.5 text-sm';

export function ReportFrame(props: ReportFrameProps) {
  const { title, state, onRetry, computedAt, emptyText, children } = props;
  const page = useReportPage();
  const building = useBlockRuntime('ReportFrame').building === true;
  const box = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const { t } = page.i18n;
  const ctx = reportContext(page, NO_ANSWERS);
  const is = asking ? 'loading' : state.is;

  const retry = async () => {
    // The button goes while it is asked: the focus stays with the block.
    box.current?.focus();
    setAsking(true);
    try {
      await onRetry?.();
    } finally {
      setAsking(false);
    }
  };

  return (
    <div
      ref={box}
      tabIndex={-1}
      data-slot="report-frame"
      data-state={is}
      className="flex min-w-0 flex-col gap-3 outline-none"
    >
      {title ? <h2 className="text-[15px] font-bold wrap-anywhere">{title}</h2> : null}
      {/* Always there, so that a reader hears what comes into it. */}
      <div role="status" className="empty:hidden">
        {is === 'loading' ? <ReportLoading /> : null}
        {is === 'empty' ? (
          <p data-slot="report-empty" className={`${NOTE} text-muted-foreground`}>
            {emptyText ?? t('reports:screen.empty')}
          </p>
        ) : null}
      </div>
      {is === 'error' && state.is === 'error' ? (
        <div data-slot="report-error" className={`${NOTE} flex flex-col items-start gap-3.5`}>
          <p role="alert">
            {reportErrorText(state.error, ctx, { building, typeId: state.typeId })}
          </p>
          {onRetry ? (
            <Button
              type="button"
              variant="outline"
              className="max-sm:h-11"
              onClick={() => void retry()}
            >
              {t('reports:screen.tryAgain')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {is === 'ready' ? children : null}
      {computedAt !== undefined && (is === 'ready' || is === 'empty') ? (
        <p data-slot="report-as-of" className="text-xs text-muted-foreground">
          {ctx.t('reports:asOf', { time: ctx.format({ type: 'dateTime' }, computedAt) })}
        </p>
      ) : null}
    </div>
  );
}
