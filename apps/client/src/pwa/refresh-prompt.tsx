// The refresh prompt: shown when the server requires a newer build (`REFRESH_REQUIRED`) or a
// file of the build cannot be loaded; its button reloads the page.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { useSyncExternalStore } from 'react';
import { onAppEvent } from '../api';

// The event can come before the prompt is mounted (the first request of the page fails), so what
// happened is kept here, from the moment this module loads.
let required = false;
const subscribers = new Set<() => void>();
onAppEvent('refresh-required', () => {
  required = true;
  for (const notify of subscribers) notify();
});
const subscribe = (notify: () => void) => {
  subscribers.add(notify);
  return () => void subscribers.delete(notify);
};

export function RefreshPrompt() {
  const { t } = useTranslation('shell');
  const shown = useSyncExternalStore(
    subscribe,
    () => required,
    () => false,
  );
  if (!shown) return null;
  return (
    <Alert role="alert" data-slot="refresh-prompt" className="rounded-none">
      <AlertDescription className="flex items-center justify-between gap-4">
        <span>{t('refreshRequired')}</span>
        <Button size="sm" onClick={() => window.location.reload()}>
          {t('refresh')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
