// The short messages of the app. The library that draws them (`toaster-view.tsx`) is loaded once the
// browser is idle, or with the first message if that comes earlier: no first page needs it.
//
// A message may say that something was not saved, so none waits unseen: while the library is not
// there after `PLAIN_AFTER_MS`, or cannot be loaded, `Toaster` draws the message itself, plainly.
// When the library comes, it takes over what is still shown.
//
// A load that fails while no message waits is nobody's business: it is tried again when the network
// is back or with the next message. Only when a message waits does `Toaster` call `onMissing`, and
// whoever listens finds out whether the file is gone or only the network (`loadMessages` tries again).
import { type ComponentType, useEffect, useState } from 'react';
import type { ExternalToast, ToasterProps } from 'sonner';
import { cn } from '../../lib/utils';

type View = typeof import('./toaster-view');
type Kind = 'success' | 'error';
interface Waiting {
  /** Its place among the plain messages; the next one of the same `id` takes it over. */
  nr: number;
  kind: Kind;
  message: string;
  options?: ExternalToast;
}

/** Without `requestIdleCallback`, the library is loaded this long after the first drawing. */
const IDLE_FALLBACK_MS = 2000;
/** A message the library has not drawn after this long is drawn plainly. */
const PLAIN_AFTER_MS = 500;
/** How long a plain message stays. */
const PLAIN_MS = 10_000;

const library: {
  view?: View;
  loading?: Promise<boolean>;
  failed: boolean;
  waiting: Waiting[];
  next: number;
} = {
  failed: false,
  waiting: [],
  next: 0,
};
const listeners = new Set<() => void>();

const tellAll = () => {
  for (const tell of listeners) tell();
};
const draw = ({ kind, message, options }: Waiting, { toast: drawn }: View) =>
  void drawn[kind](message, options);

/** Loads the library unless it is there or on its way: whether it came. Never rejects. */
export function loadMessages(): Promise<boolean> {
  if (library.loading) return library.loading;
  library.failed = false;
  library.loading = import('./toaster-view').then(
    (view) => {
      library.view = view;
      for (const one of library.waiting) draw(one, view);
      library.waiting = [];
      tellAll();
      return true;
    },
    () => {
      library.loading = undefined;
      library.failed = true;
      tellAll();
      window.addEventListener('online', () => void loadMessages(), { once: true });
      return false;
    },
  );
  return library.loading;
}

function say(kind: Kind, message: string, options?: ExternalToast): void {
  const { waiting, view } = library;
  // The next message of the same id takes the place of the one before, as in the library.
  const before = waiting.find((one) => options?.id !== undefined && one.options?.id === options.id);
  const one = { nr: before?.nr ?? library.next++, kind, message, options };
  if (view) {
    draw(one, view);
    return;
  }
  library.waiting = before
    ? waiting.map((other) => (other === before ? one : other))
    : [...waiting, one];
  void loadMessages();
  tellAll();
}

const toast = {
  success: (message: string, options?: ExternalToast): void => say('success', message, options),
  error: (message: string, options?: ExternalToast): void => say('error', message, options),
  /** Takes one message away, or all of them. */
  dismiss: (id?: number | string): void => {
    library.view?.toast.dismiss(id);
    library.waiting = library.waiting.filter((one) => id !== undefined && one.options?.id !== id);
    tellAll();
  },
};

function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(run, { timeout: IDLE_FALLBACK_MS });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(run, IDLE_FALLBACK_MS);
  return () => clearTimeout(timer);
}

/**
 * A message without the library. It is drawn after `PLAIN_AFTER_MS`, counted from the first message
 * in this place, and goes `PLAIN_MS` after the last one; not while the tab is hidden, as in the
 * library.
 */
function Plain({ one }: { one: Waiting }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), PLAIN_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!shown) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const count = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      timer = setTimeout(() => {
        library.waiting = library.waiting.filter((other) => other !== one);
        tellAll();
      }, PLAIN_MS);
    };
    count();
    document.addEventListener('visibilitychange', count);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', count);
    };
  }, [one, shown]);
  return shown ? (
    <p
      data-slot="plain-message"
      className="m-0 rounded-lg border bg-popover p-4 text-sm text-popover-foreground shadow-lg"
    >
      {one.message}
    </p>
  ) : null;
}

/**
 * The place of the messages. It is a live region from the first drawing on: a screen reader hears
 * only what is put into one it knows, and an open dialog hides everything else of the page from it.
 * `onMissing`: a message waits and the library that draws it could not be loaded.
 */
function Toaster({ onMissing, ...props }: ToasterProps & { onMissing?: () => void }) {
  const [Drawn, setDrawn] = useState<ComponentType<ToasterProps> | undefined>(
    () => library.view?.Toaster,
  );
  const [waiting, setWaiting] = useState(library.waiting);
  useEffect(() => {
    if (Drawn) return;
    const look = () => {
      setWaiting(library.waiting);
      const { view, failed } = library;
      if (view) setDrawn(() => view.Toaster);
      else if (failed && library.waiting.length > 0) onMissing?.();
    };
    listeners.add(look);
    // Something may have come between the drawing and this effect.
    look();
    const cancel = whenIdle(() => void loadMessages());
    return () => {
      listeners.delete(look);
      cancel();
    };
  }, [Drawn, onMissing]);
  return (
    <div aria-live="polite" data-slot="messages">
      {Drawn ? <Drawn {...props} /> : null}
      {!Drawn && waiting.length > 0 ? (
        <div
          dir={props.dir}
          // Above every dialog, where the library draws too.
          className={cn(
            'fixed start-4 end-4 z-[999999999] flex flex-col gap-2 md:start-auto md:w-89',
            props.position?.startsWith('top')
              ? 'top-[calc(env(safe-area-inset-top,0px)+1rem)]'
              : 'bottom-6',
          )}
        >
          {waiting.map((one) => (
            <Plain key={one.nr} one={one} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export { Toaster, type ToasterProps, toast };
