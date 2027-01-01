import { useTranslation } from '@erp/i18n';

export { ConnectionsPage as default, loadData } from '../views/settings/connections';

/** The loading text of the page while its data is slow. */
export function Pending() {
  const { t } = useTranslation('connectors');
  return <p className="text-sm text-muted-foreground">{t('loading')}</p>;
}
