// The line that says a new version is there: the server requires a newer build
// (`REFRESH_REQUIRED`), or a file of this one cannot be loaded. Its button loads the page anew.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { useSyncExternalStore } from 'react';
import { emitAppEvent, onAppEvent } from './api';

// It can happen before the line is mounted (the first request of the page), so it is kept here.
let required = false;
const listeners = new Set<() => void>();
onAppEvent('refresh-required', () => {
  required = true;
  for (const notify of listeners) notify();
});
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

/** The error of a dynamic import that fails without Vite's own event (`vite:preloadError`). */
const FAILED_IMPORT =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i;
window.addEventListener('unhandledrejection', ({ reason }) => {
  const message = reason instanceof Error ? reason.message : String(reason ?? '');
  if (FAILED_IMPORT.test(message)) emitAppEvent('refresh-required');
});

export function RefreshLine() {
  const { t } = useTranslation('portal');
  if (!useSyncExternalStore(subscribe, () => required)) return null;
  return (
    <Alert role="alert" data-slot="refresh-line" className="rounded-none">
      <AlertDescription className="flex items-center justify-between gap-4">
        <span>{t('newVersion.text')}</span>
        <Button size="sm" onClick={() => window.location.reload()}>
          {t('newVersion.load')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
