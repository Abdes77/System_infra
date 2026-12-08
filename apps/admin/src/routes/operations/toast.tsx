// A short message that shows the result of an action and goes away by itself.
import { useEffect } from 'react';

export type ToastMessage = { id: number; kind: 'ok' | 'error'; text: string };

const SHOWN_MS = 6000;

export function Toast({ toast, onDone }: { toast: ToastMessage | null; onDone: () => void }) {
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(onDone, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [toast, onDone]);
  return (
    <div
      role="status"
      aria-live="polite"
      data-slot="toast"
      className="pointer-events-none fixed bottom-4 end-4 z-50 flex max-w-sm flex-col gap-2"
    >
      {toast ? (
        <p
          data-kind={toast.kind}
          className={
            toast.kind === 'ok'
              ? 'pointer-events-auto m-0 rounded-md border bg-popover p-3 text-sm text-popover-foreground shadow-md'
              : 'pointer-events-auto m-0 rounded-md border border-destructive bg-popover p-3 text-sm text-destructive shadow-md'
          }
        >
          {toast.text}
        </p>
      ) : null}
    </div>
  );
}
