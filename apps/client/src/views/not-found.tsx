import { useTranslation } from '@erp/i18n';
import { PageHeader } from '@erp/ui';

/** A page that does not exist, or that the user's roles do not show. */
export function NotFound() {
  const { t } = useTranslation('shell');
  return (
    <section role="alert" className="flex flex-col gap-2">
      <PageHeader title={t('notFoundTitle')} />
      <p className="text-muted-foreground">{t('notFoundText')}</p>
    </section>
  );
}
