// The layout of every page of a signed-in person: who they are is known before anything is drawn,
// and all of it stands under a key of the company and the person, so nothing of one is ever drawn
// beside another (QU23.11). When the session is over it draws nothing and leads to the sign-in page.
// Then what the company shares with them (`portal.config`) and the code that draws it are fetched
// side by side, and the page waits for both.
import { useQuery } from '@tanstack/react-query';
import { Outlet, useRouter, useRouterState } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { queryClient } from '../api';
import { safeNext } from '../next';
import { configQuery, loadPages, pagesNow } from '../page-data';
import { leaving, MeContext, personKey, signOutStateNow, useMe, useSession } from '../session';
import { Waiting } from './root';
import { Unavailable } from './unavailable';

/** Where a session that is over leads: after a sign-out never back to the page it was on. */
function searchAfter(here: string): { left?: 1; next?: string } {
  if (leaving()) return { left: 1 };
  if (signOutStateNow() === 'done') return {};
  const next = safeNext(here);
  return next && next !== '/' ? { next } : {};
}

export function SignedIn() {
  const router = useRouter();
  const here = useRouterState({ select: ({ location }) => location.pathname + location.searchStr });
  const { over, person, failed, asking, again } = useSession();

  // Again with every address, for a press on a link may cross it; not once it leads there.
  useEffect(() => {
    if (!over || /^\/signin\/?(?:\?|$)/i.test(here)) return;
    void router.navigate({ to: '/signin', search: searchAfter(here), replace: true });
  }, [over, here, router]);

  if (over) return null;
  if (!person) {
    return failed ? <Unavailable why="unreachable" onRetry={again} busy={asking} /> : <Waiting />;
  }
  return (
    <MeContext key={personKey(person)} value={person}>
      <Frame />
    </MeContext>
  );
}

/** The lazy entry with the runtime and the frame, asked for when it is not there yet. */
function usePages() {
  const [pages, setPages] = useState(pagesNow);
  const [failed, setFailed] = useState(false);
  const ask = useCallback(() => {
    setFailed(false);
    loadPages().then(setPages, () => setFailed(true));
  }, []);
  useEffect(() => {
    if (!pages) ask();
  }, [pages, ask]);
  return { pages, failed, ask };
}

function Frame() {
  const person = useMe();
  const { pages, failed, ask } = usePages();
  const { data: held, isError, isFetching, refetch } = useQuery(configQuery(), queryClient);

  // Other rights than the configuration was read with: it is read again, and what is on screen
  // follows it. A failure is tried again by the query itself.
  const { permissionsVersion } = person;
  const isDue = held !== undefined && held.permissionsVersion !== permissionsVersion;
  useEffect(() => {
    if (isDue) void refetch();
  }, [isDue, permissionsVersion, refetch]);

  if (failed || (isError && !held)) {
    const again = () => {
      if (failed) ask();
      if (!held) void refetch();
    };
    return <Unavailable why="unreachable" onRetry={again} busy={isFetching} />;
  }
  if (!pages || !held) return <Waiting />;
  return (
    <pages.PortalPages person={person} config={held.config}>
      <Outlet />
    </pages.PortalPages>
  );
}
