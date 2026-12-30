// `/settings/data-imports` (track TIMPSC): a member's own imports, and one of them at
// `?project=<id>&step=<step>&run=<run>&table=<n>`. Who may open it stands in `data-imports/access.ts`;
// everyone else gets the not-found page, and nothing is asked. Nothing else of an import stands in the
// address, never a name.
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { meQuery, queryClient } from '../../api';
import { ownWork } from '../../own-api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { mayBringIn } from './data-imports/access';
import { Frame } from './data-imports/Frame';
import { List } from './data-imports/List';
import { LIST_KEY, listQuery, planQuery, projectQuery, readAddress } from './data-imports/queries';

/** The route's data loader: the list, or the import of the address, before the page shows. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!mayBringIn(me)) return;
  const { project } = readAddress(Object.fromEntries(new URLSearchParams(window.location.search)));
  if (project === undefined) {
    // What an earlier visit loaded is dropped, so that one page is asked for and nothing old is drawn.
    client.removeQueries({ queryKey: LIST_KEY, exact: true, type: 'inactive' });
    await loadFresh(LIST_KEY, () => client.prefetchInfiniteQuery(listQuery()));
    return;
  }
  await Promise.all(
    [projectQuery(project), planQuery(project)].map(async (query) => {
      // Another step of the import that is on the screen: the frame keeps both up to date.
      if (client.getQueryCache().find({ queryKey: query.queryKey })?.isActive()) return;
      await loadFresh(query.queryKey, () => client.prefetchQuery(query as never));
    }),
  );
}

/** The page for one person: with another one every part of it begins anew. */
function Own() {
  const [work] = useState(ownWork);
  const address = readAddress(useSearch({ strict: false }));
  if (address.project === undefined) return <List work={work} />;
  return <Frame key={address.project} projectId={address.project} address={address} work={work} />;
}

export function DataImportsPage() {
  const me = useQuery(meQuery(), queryClient).data;
  if (!me) return null;
  if (!mayBringIn(me)) return <NotFound />;
  return <Own key={`${me.tenant.id} ${me.user.id}`} />;
}
