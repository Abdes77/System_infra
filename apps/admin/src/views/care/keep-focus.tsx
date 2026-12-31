// The one place where the care pages keep the focus when what had it goes away (QU19.14): "Try
// again" of an old answer, "Load more" on the last page, "Show every customer" of an empty choice,
// an action that a newer state no longer offers, "Next page" that stays and is disabled on the last
// page. A browser then leaves the focus on nothing, and whoever works by keyboard or screen reader
// starts again at the top of the page.
import { Button, cn } from '@erp/ui';
import { type FocusEvent, type RefObject, useEffect, useRef } from 'react';

/** On the page and not disabled: a browser takes the focus from a button that becomes disabled. */
const usable = (el: Element) => el.isConnected && !el.matches(':disabled');
const nowhere = () => {
  const now = document.activeElement;
  return now === null || now === document.body || !usable(now);
};

/**
 * Spread what it answers on the element around the buttons, in a component that is drawn again when
 * one of them goes or is disabled. The focus then goes to `next()`, else to the closest part around the button that
 * still stands and takes the focus by program (`tabIndex={-1}`: the box of a list, a section), else
 * to the page's title. A dialog or drawer that is drawn elsewhere on the page keeps its own focus.
 */
export function useKeepFocus(next?: () => HTMLElement | null | undefined) {
  const last = useRef<{ el: HTMLElement; around: HTMLElement[] } | null>(null);
  useEffect(() => {
    const gone = last.current;
    if (gone === null || usable(gone.el)) return;
    last.current = null;
    const title = document.querySelector<HTMLElement>('[data-slot="page-title"]');
    for (const to of [next?.(), ...gone.around, title]) {
      if (!nowhere()) return;
      if (to?.isConnected) to.focus();
    }
  });
  return {
    onFocus: ({ currentTarget, target }: FocusEvent<HTMLElement>) => {
      if (!currentTarget.contains(target)) return;
      const around: HTMLElement[] = [];
      for (let el = target.parentElement; el; el = el.parentElement) {
        if (el.getAttribute('tabindex') === '-1') around.push(el);
        if (el === currentTarget) break;
      }
      last.current = { el: target, around };
    },
    onBlur: () => {
      if (last.current && usable(last.current.el)) last.current = null;
    },
  };
}

/**
 * "Load more" under a list; `more` is null when there is no further page. Draw it always, also
 * without a further page: with the last one the focus goes on at the first new entry of `rows`, or
 * at the last entry when nothing new came, because a refresh can take the button away too.
 */
export function LoadMore({
  more,
  label,
  failed,
  rows,
  className,
}: {
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
  label: string;
  /** Said when the page could not be read. */
  failed: string;
  rows: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const had = useRef<number | null>(null);
  const keepFocus = useKeepFocus(() => {
    const list = rows.current;
    const row = (list?.children[had.current ?? -1] ?? list?.lastElementChild) as
      | HTMLElement
      | null
      | undefined;
    return row?.querySelector<HTMLElement>('a[href], button') ?? row;
  });
  if (more === null) return null;
  return (
    <div {...keepFocus} className={cn('flex flex-col items-center gap-2', className)}>
      {more.failed ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {failed}
        </p>
      ) : null}
      {/* Stays enabled while it loads: a disabled button would lose the focus. */}
      <Button
        type="button"
        variant="outline"
        aria-disabled={more.busy || undefined}
        aria-busy={more.busy}
        onClick={() => {
          if (more.busy) return;
          had.current = rows.current?.children.length ?? 0;
          more.onLoad();
        }}
      >
        {label}
      </Button>
    </div>
  );
}
