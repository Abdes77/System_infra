import { useTranslation } from '@erp/i18n';

export { loadData, SchedulingPage as default } from '../views/settings/scheduling';

/** The loading text of the page while its data is slow. */
export function Pending() {
  const { t } = useTranslation('meetings');
  return <p className="text-sm text-muted-foreground">{t('loading')}</p>;
}
