// `/` for a person with whom nothing is shared: said kindly, with their name (QU23.14). Who has a page
// never sees this: `/` leads them to it.
import { useTranslation } from '@erp/i18n';
import { PageHeader } from '@erp/ui';
import { useMe } from '../session';

export function Home() {
  const { t } = useTranslation(['portal', 'common']);
  const { portalUser, tenant } = useMe();
  return (
    <section data-slot="no-page" className="flex max-w-md flex-col gap-3">
      <PageHeader title={t('common:greeting', { name: portalUser.name || portalUser.email })} />
      <p className="text-muted-foreground wrap-break-word">
        {t('portal:home.text', { name: tenant.name })}
      </p>
    </section>
  );
}
