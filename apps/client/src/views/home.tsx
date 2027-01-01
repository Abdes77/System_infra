// `/` of a workspace: the page the user lands on (`landingPageOf`: the home page of a role, else
// "Today", else the first page of the menu); who has no page is told so. The redirect replaces the
// history entry, so the back button does not return to `/`. It can not loop: it fires only on `/`,
// and the page it goes to is a `/p/<id>` route, which never renders `Home`; a page that fails
// to load shows the page route's own error.
// The route's loader (`indexRoute` in `router.tsx`) makes the same redirect first, from the
// configuration the sign-in check cached, so `/` draws nothing on its way (QDSN.8); this effect
// stays the fallback for a configuration that was not cached yet.
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { configQuery, queryClient } from '../api';
import { homePageId } from '../page-data';
import { Welcome } from './shell';

export function Home() {
  const router = useRouter();
  // The app's client, where the router's loader (or the device copy) put the configuration: the
  // page runtime around this view has a query client of its own, which would ask again.
  const config = useQuery(configQuery(), queryClient);
  const pageId = config.data && homePageId(config.data.config);
  useEffect(() => {
    if (pageId === undefined) return;
    void router.navigate({ to: '/p/$pageId', params: { pageId }, replace: true });
  }, [pageId, router]);
  // Nothing while the configuration loads, and nothing while the redirect happens.
  if (config.isPending || pageId !== undefined) return null;
  return <Welcome />;
}
