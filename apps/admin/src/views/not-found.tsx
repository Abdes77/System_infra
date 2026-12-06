import { useTranslation } from '@erp/i18n';

export function NotFound() {
  const { t } = useTranslation('shell');
  return (
    <section role="alert" className="flex flex-col gap-2 p-4">
      <h1 className="text-xl font-semibold">{t('notFoundTitle')}</h1>
      <p className="text-muted-foreground">{t('notFoundText')}</p>
    </section>
  );
}
