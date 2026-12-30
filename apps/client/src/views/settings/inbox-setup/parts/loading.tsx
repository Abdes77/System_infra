// What stands in a page's place while it loads: grey bars, and a sentence for screen readers.
// Also what the shell draws while a page's data is slow (`Pending` of the files in `screens/`).
import { useTranslation } from '@erp/i18n';
import { Skeleton } from '@erp/ui';

export function Loading() {
  const { t } = useTranslation('channels');
  return (
    <div role="status" data-slot="setup-loading" className="flex flex-col gap-3">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}
