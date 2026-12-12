// `/settings/email`: the email of the workspace (design part 9, 4.4). The administrator verifies
// a sending domain, adds senders, sets the reply and alert addresses, reads the log and manages
// suppressions. Only for a user who holds `customize` in a workspace that has the feature
// `email.domains`; everyone else gets the not-found page. Data comes only from
// `api.emailDomains.*`, `api.emailSenders.*`, `api.emailSettings.*`, `api.emailLog.list` and
// `api.emailSuppressions.*`. The route loads this file lazily.
import { useTranslation } from '@erp/i18n';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { meQuery } from '../../api';
import type { PageMe } from '../../page-chunk';
import { NotFound } from '../not-found';
import { DomainsTab, loadDomains } from './email/domains';
import { LogTab } from './email/log';
import { SendersTab } from './email/senders';
import { SettingsTab } from './email/settings';
import { SuppressionsTab } from './email/suppressions';

const TABS = [
  ['domains', DomainsTab],
  ['senders', SendersTab],
  ['settings', SettingsTab],
  ['log', LogTab],
  ['suppressions', SuppressionsTab],
] as const;

/**
 * The route's data loader (`pageChunk` calls it once this chunk is in): the first tab's fresh
 * domains before the page shows, for the user the page lets in (its check, copied) and nobody else
 * (TNAV2S04). The other tabs load when they are opened.
 */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!(me.features.includes('email.domains') && me.grants.customize === true)) return;
  await loadDomains(client);
}

export function EmailPage() {
  const { t } = useTranslation('email');
  const me = useQuery(meQuery());
  if (!me.data) return null;
  if (!(me.data.features.includes('email.domains') && me.data.grants.customize === true)) {
    return <NotFound />;
  }
  return (
    <section className="flex max-w-5xl flex-col gap-6" aria-labelledby="email-title">
      <div className="flex flex-col gap-1">
        <h1 id="email-title" className="text-xl font-semibold">
          {t('title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </div>
      <Tabs defaultValue="domains">
        <TabsList aria-label={t('title')}>
          {TABS.map(([key]) => (
            <TabsTrigger key={key} value={key}>
              {t(`tabs.${key}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        {TABS.map(([key, Tab]) => (
          <TabsContent key={key} value={key}>
            <Tab />
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
