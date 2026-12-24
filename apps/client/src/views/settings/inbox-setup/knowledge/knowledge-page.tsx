// The Knowledge page: what the AI knows about the company, by category (TUI18S11; QU18.14,
// QU18.16). Data comes only from `api.knowledge.items.*`. A chunk of its own; the route's loader
// waits for `loadData`.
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

/** Fresh facts before the page shows, for a member the page lets in and nobody else. */
export async function loadData(me: PageMe, client: QueryClient, entry: SetupPage): Promise<void> {
  if (!mayOpen(me, entry)) return;
  const facts = factsQuery();
  await loadFresh(facts.queryKey, () => client.prefetchQuery(facts));
}

function Facts({ me }: { me: PageMe }) {
  const query = useQuery({ ...factsQuery(), ...AS_LOADED }, queryClient);
  return <QueryState query={query}>{({ items }) => <FactList me={me} facts={items} />}</QueryState>;
}

export function KnowledgePage(props: SetupPageProps): ReactElement | null {
  const { t } = useTranslation('channels');
  return (
    <PageFrame {...props} intro={t('knowledge.intro')}>
      {(me) => <Facts me={me} />}
    </PageFrame>
  );
}
