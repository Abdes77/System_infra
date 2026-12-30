// The layout of every page of a signed-in person: who they are is known before anything is drawn,
// and all of it stands under a key of the company and the person, so nothing of one is ever drawn
// beside another (QU23.11). When the session is over it draws nothing and leads to the sign-in page.
import { useTranslation } from '@erp/i18n';
import { PageHeader } from '@erp/ui';
import { Link, Outlet, useRouter, useRouterState } from '@tanstack/react-router';
import { type ReactNode, useEffect } from 'react';
import { portalTitle } from '../head';
import { safeNext } from '../next';
import { usePortal } from '../portal';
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
      <Frame>
        <Outlet />
      </Frame>
    </MeContext>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation('portal');
  const portal = usePortal();
  const link =
    'flex min-h-11 items-center rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';
  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex items-center justify-between gap-4 border-b bg-card px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] pt-[env(safe-area-inset-top,0px)]">
        <Link to="/" className={`${link} min-w-0 py-2 font-semibold wrap-anywhere`}>
          {portal ? portalTitle(portal, i18n.language) : null}
        </Link>
        <Link to="/profile" className={`${link} shrink-0 text-sm font-medium`}>
          {t('profile.title')}
        </Link>
      </header>
      <main className="flex flex-1 flex-col gap-6 px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
        {children}
      </main>
    </div>
  );
}

/** The first page of a signed-in person. */
export function Home() {
  const { t } = useTranslation(['portal', 'common']);
  const { portalUser, tenant } = useMe();
  return (
    <section className="flex max-w-md flex-col gap-3">
      <PageHeader title={t('common:greeting', { name: portalUser.name })} />
      <p className="text-muted-foreground wrap-break-word">
        {t('portal:home.text', { name: tenant.name })}
      </p>
    </section>
  );
}
