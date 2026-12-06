import { useTranslation } from '@erp/i18n';

/** A page that does not exist, or that the user's roles do not show. */
export function NotFound() {
  const { t } = useTranslation('shell');
  return (
    <section role="alert" className="flex flex-col gap-2">
      <h1 className="text-xl font-semibold">{t('notFoundTitle')}</h1>
      <p className="text-muted-foreground">{t('notFoundText')}</p>
    </section>
  );
}
