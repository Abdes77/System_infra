// The short messages of the app. The library that draws them (`toaster-view.tsx`) is loaded once the
// browser is idle, or with the first message if that comes earlier: no first page needs it. The
// library hands a message that is still open to a `Toaster` that is drawn later, so none is lost.
import { type ComponentType, useEffect, useState } from 'react';
import type { ExternalToast, ToasterProps } from 'sonner';

type View = typeof import('./toaster-view');

/** Without `requestIdleCallback`, the library is loaded this long after the first drawing. */
const IDLE_FALLBACK_MS = 2000;

const library: { view?: View; loading?: Promise<View> } = {};
const waiting = new Set<(loaded: View) => void>();

/** Loads the library once; after a failure the next message, or the next `Toaster`, tries again. */
function load(): Promise<View> {
  library.loading ??= import('./toaster-view').then(
    (loaded) => {
      library.view = loaded;
      for (const tell of waiting) tell(loaded);
      return loaded;
    },
    (error: unknown) => {
      library.loading = undefined;
      throw error;
    },
  );
  return library.loading;
}

function say(kind: 'success' | 'error', message: string, options?: ExternalToast): void {
  if (library.view) {
    library.view.toast[kind](message, options);
    return;
  }
  load().then(
    (loaded) => loaded.toast[kind](message, options),
    (error: unknown) => console.warn('a message could not be shown', message, error),
  );
}

const toast = {
  success: (message: string, options?: ExternalToast): void => say('success', message, options),
  error: (message: string, options?: ExternalToast): void => say('error', message, options),
  /** Takes one message away, or all of them. */
  dismiss: (id?: number | string): void => void library.view?.toast.dismiss(id),
};

function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(run, { timeout: IDLE_FALLBACK_MS });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(run, IDLE_FALLBACK_MS);
  return () => clearTimeout(timer);
}

function Toaster(props: ToasterProps) {
  const [Drawn, setDrawn] = useState<ComponentType<ToasterProps> | undefined>(
    () => library.view?.Toaster,
  );
  useEffect(() => {
    if (Drawn) return;
    const draw = (loaded: View) => setDrawn(() => loaded.Toaster);
    // It may have come between the drawing and this effect.
    if (library.view) return draw(library.view);
    waiting.add(draw);
    const cancel = whenIdle(() => void load().catch(() => {}));
    return () => {
      waiting.delete(draw);
      cancel();
    };
  }, [Drawn]);
  return Drawn ? <Drawn {...props} /> : null;
}

export { Toaster, type ToasterProps, toast };
