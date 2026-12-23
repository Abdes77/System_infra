// What stands in a page's place while it loads: grey bars, and a sentence for screen readers.
// The routes' pending view (`SetupPending` in `../routes.tsx`) is drawn alike but stands apart: one
// component for both would be a chunk of its own in the app's first load (K6).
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
