// The Channels page: the channels customers write to (docs/design/part-36.md; QU18.1). An
// administrator sees at the top whether the inbox is ready and connects it, and below it every
// channel with its state and actions. Data comes only from
// `api.inbox.*`. A chunk of its own; the route's loader waits for `loadData`.
import { useTranslation } from '@erp/i18n';
import type { QueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import type { PageMe } from '../../../page-chunk';
import { loadFresh } from '../../../page-data';
import { channelsQuery } from './channel-actions';
import { ChannelList } from './channel-list';
import { mayOpen } from './parts/access';
import { PageFrame } from './parts/page-frame';
import { inboxSettingsQuery } from './parts/queries';
import { Readiness } from './readiness';
import type { SetupPage, SetupPageProps } from './routes';

/** Fresh settings before the page shows, for a member the page lets in and nobody else. */
export async function loadData(me: PageMe, client: QueryClient, entry: SetupPage): Promise<void> {
  if (!mayOpen(me, entry)) return;
  const settings = inboxSettingsQuery();
  const channels = channelsQuery();
  await Promise.all([
    loadFresh(settings.queryKey, () => client.prefetchQuery(settings)),
    loadFresh(channels.queryKey, () => client.prefetchQuery(channels)),
  ]);
}

export function ChannelsPage(props: SetupPageProps): ReactElement | null {
  const { t } = useTranslation('channels');
  return (
    <PageFrame {...props} intro={t('intro')}>
      {(me) => (
        <>
          <Readiness me={me} />
          <ChannelList me={me} />
        </>
      )}
    </PageFrame>
  );
}
