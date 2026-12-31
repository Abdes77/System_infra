// An address of the portal that has no page, with the way home.
import { useTranslation } from '@erp/i18n';
import { Button, PageHeader } from '@erp/ui';
import { Link } from '@tanstack/react-router';

export function NotFound() {
  const { t } = useTranslation(['portal', 'shell']);
  return (
    <main className="flex min-h-svh flex-col items-center justify-center px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] py-6">
      <section role="alert" className="flex w-full max-w-md flex-col gap-3">
        <PageHeader title={t('shell:notFoundTitle')} />
        <p className="text-muted-foreground">{t('shell:notFoundText')}</p>
        <Button asChild variant="outline" className="self-start max-md:h-11">
          <Link to="/">{t('notFound.home')}</Link>
        </Button>
      </section>
    </main>
  );
}
