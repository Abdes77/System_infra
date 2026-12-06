// The section a later step fills: Upgrades (S073 and S074). Templates are in routes/templates.
import { useTranslation } from '@erp/i18n';
import { EmptyState } from './shell';

export function UpgradesPage() {
  const { t } = useTranslation('admin');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('upgrades')}</h1>
      <EmptyState title={t('empty.upgrades')} text={t('empty.later')} />
    </div>
  );
}
