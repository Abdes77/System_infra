// The quiet line while a read waits long for its next try (QU23.6): said once, however many wait.
import { useTranslation } from '@erp/i18n';
import { useSyncExternalStore } from 'react';
import { onAppEvent } from './api';

let slow = false;
const listeners = new Set<() => void>();
onAppEvent('slow', (now) => {
  slow = now;
  for (const notify of listeners) notify();
});
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

export function SlowLine() {
  const { t } = useTranslation('portal');
  const shown = useSyncExternalStore(subscribe, () => slow);
  return (
    // The region is always there, so that a screen reader hears its text come. It lies over the
    // page and takes no press.
    <div
      role="status"
      data-slot="slow-line"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
    >
      {shown ? (
        <p className="rounded-md border bg-background px-3 py-1.5 text-sm text-muted-foreground shadow-sm">
          {t('slow')}
        </p>
      ) : null}
    </div>
  );
}
