// The sections later steps fill: Templates (S072 and S073) and Upgrades (S074).
import { useTranslation } from '@erp/i18n';
import { EmptyState } from './shell';

export function TemplatesPage() {
  const { t } = useTranslation('admin');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('templates')}</h1>
      <EmptyState title={t('empty.templates')} text={t('empty.later')} />
    </div>
  );
}

export function UpgradesPage() {
  const { t } = useTranslation('admin');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('upgrades')}</h1>
      <EmptyState title={t('empty.upgrades')} text={t('empty.later')} />
    </div>
  );
}
