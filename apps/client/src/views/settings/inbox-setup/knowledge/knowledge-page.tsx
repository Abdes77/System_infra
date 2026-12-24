// The Knowledge page: the website the facts are read from (only with `knowledge.crawl`), "Try a
// question" and what the AI knows about the company, by category (TUI18S11, TUI18S12; QU18.14,
// QU18.16). Data comes only from `api.knowledge.*`. A chunk of its own; the route's loader waits
// for `loadData`.
import { useTranslation } from '@erp/i18n';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import { loadFresh } from '../../../../page-data';
import { mayOpen } from '../parts/access';
import { PageFrame } from '../parts/page-frame';
import { AS_LOADED } from '../parts/queries';
import { QueryState } from '../parts/query-state';
import type { SetupPage, SetupPageProps } from '../routes';
import { factsQuery } from './FactForm';
import { FactList } from './FactList';
import { TryQuestion } from './TryQuestion';
import { sourcesQuery } from './use-source';
import { WebsiteSource } from './WebsiteSource';

const mayCrawl = (me: PageMe) => me.features.includes('knowledge.crawl');

/** Fresh facts before the page shows, for a member the page lets in and nobody else. */
export async function loadData(me: PageMe, client: QueryClient, entry: SetupPage): Promise<void> {
  if (!mayOpen(me, entry)) return;
  const facts = factsQuery();
  const sources = sourcesQuery();
  await Promise.all([
    loadFresh(facts.queryKey, () => client.prefetchQuery(facts)),
    mayCrawl(me)
      ? loadFresh(sources.queryKey, () => client.prefetchQuery(sources))
      : Promise.resolve(),
  ]);
}

function Facts({ me }: { me: PageMe }) {
  const query = useQuery({ ...factsQuery(), ...AS_LOADED }, queryClient);
  return <QueryState query={query}>{({ items }) => <FactList me={me} facts={items} />}</QueryState>;
}

export function KnowledgePage(props: SetupPageProps): ReactElement | null {
  const { t } = useTranslation('channels');
  return (
    <PageFrame {...props} intro={t('knowledge.intro')}>
      {(me) => (
        <>
          {mayCrawl(me) ? <WebsiteSource me={me} /> : null}
          <TryQuestion />
          <Facts me={me} />
        </>
      )}
    </PageFrame>
  );
}
