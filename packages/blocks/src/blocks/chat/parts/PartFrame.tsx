// What the table and the chart of an answer have in common: the element that holds the part, the
// frame its rows scroll in, "Show all", and the words of a failed reading. None of it is a live
// region: the block says an answer once (`useSaid`), and parts that load or fail with it would
// each speak again. What goes away with the focus in it hands the focus on.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef } from 'react';

/** The part itself. It takes the focus only while what it shows is read again. */
export function PartRoot({ slot, children }: { slot: string; children: ReactNode }) {
  return (
    <div
      data-slot={slot}
      data-part-root=""
      tabIndex={-1}
      className="flex w-full min-w-0 flex-col items-start gap-1.5"
    >
      {children}
    </div>
  );
}

const rootOf = (el: Element | null) => el?.closest<HTMLElement>('[data-part-root]') ?? null;

/**
 * What comes and goes with a reading hands the focus on: when it leaves with the focus in it (its
 * button was pressed, or a refresh failed under a reader) the part keeps the focus, and what comes
 * next takes it over from the part.
 */
function useHandsFocusOn(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    const part = rootOf(el);
    return () => {
      if (el?.contains(document.activeElement)) part?.focus({ preventScroll: true });
    };
  }, [ref]);
  useEffect(() => {
    const part = rootOf(ref.current);
    if (part && document.activeElement === part) ref.current?.focus({ preventScroll: true });
  }, [ref]);
}

/** The frame that scrolls sideways, so that the keyboard can; not the table's own. */
export function TableFrame({
  label,
  frame,
  children,
}: {
  label: string;
  frame: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  useHandsFocusOn(frame);
  return (
    <section
      ref={frame}
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls needs the focus.
      tabIndex={0}
      className="w-full max-w-full overflow-x-auto rounded-lg border [&>[data-slot=table-container]]:overflow-visible"
    >
      {children}
    </section>
  );
}

/** Shows the rest of the rows; the focus goes to the frame that then holds them. */
export function ShowAll({
  total,
  frame,
  onShow,
}: {
  total: number;
  frame: RefObject<HTMLElement | null>;
  onShow(): void;
}) {
  const { t } = useTranslation('records');
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => {
        onShow();
        frame.current?.focus({ preventScroll: true });
      }}
    >
      {t('chat.parts.showAll', { total })}
    </Button>
  );
}

/** A part that could not be read, and the way to read it again. */
export function PartFailed({ text, retry }: { text: string; retry(): void }) {
  const { t } = useTranslation('records');
  const textId = useId();
  const button = useRef<HTMLButtonElement>(null);
  useHandsFocusOn(button);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <p id={textId} className="text-muted-foreground">
        {text}
      </p>
      <Button
        ref={button}
        type="button"
        variant="outline"
        size="sm"
        aria-describedby={textId}
        onClick={retry}
      >
        {t('chat.history.retry')}
      </Button>
    </div>
  );
}
