// The route of `/billing` loads the subscription's status before the page shows (QNAV2.1). The
// page has no check of its own: the sign-in check lets a locked workspace in here and nowhere
// else. No `me` in the cache (the app host) loads nothing.
import { useTranslation } from '@erp/i18n';
import { queryClient } from '../../api';
import { cachedMe, loadFresh } from '../../page-data';
import { billingStatusQuery } from './billing';

export async function loadBillingPage(): Promise<void> {
  if (!cachedMe()) return;
  const query = billingStatusQuery();
  await loadFresh(query.queryKey, () => queryClient.prefetchQuery(query));
}

/** The page's own loading text (`billing-page.tsx`), as the route's pending view. */
export function BillingPending() {
  const { t } = useTranslation('billing');
  return (
    <p role="status" className="text-muted-foreground">
      {t('page.loading')}
    </p>
  );
}
