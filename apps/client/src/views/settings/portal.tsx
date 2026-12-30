// `/settings/portal` (autobuild/SPEC.md QU23.24 to QU23.26): the company's customer portal, its values
// (`portal/Values.tsx`) and the customers who may sign in (`portal/People.tsx`). Who may open it
// stands in `portal/access.ts`; everyone else gets the not-found page, and nothing is read. Data
// comes from `api.portalSettings.*` and `api.portalUsers.*`; each part has its own loading and error.
import { useTranslation } from '@erp/i18n';
import { Button, inAppHref } from '@erp/ui';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { PageFrame, type PageState, PageStateView } from './parts/PageFrame';
import {
  addressPage,
  linkOpen,
  linksPage,
  type PortalAccess,
  pageAllowed,
  portalPage,
} from './portal/access';
import { People } from './portal/People';
import { PersonActions, type Said, SaidLine } from './portal/PersonActions';
import { PersonDrawer } from './portal/PersonDrawer';
import {
  EVERYBODY,
  PEOPLE_KEY,
  PORTAL_KEY,
  type PortalUserRow,
  peopleQuery,
  settingsQuery,
} from './portal/queries';
import { Values } from './portal/Values';

/** The route's data loader: the fresh values and the first people, for who may open the page. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!pageAllowed(portalPage, me)) return;
  // What an earlier visit found is dropped: one page is asked for, and nothing old is drawn.
  client.removeQueries({ queryKey: PEOPLE_KEY, type: 'inactive' });
  const people = peopleQuery(EVERYBODY);
  await Promise.all([
    loadFresh(PORTAL_KEY, () => client.prefetchQuery(settingsQuery())),
    loadFresh(people.queryKey, () => client.prefetchInfiniteQuery(people)),
  ]);
}

export function PortalPage() {
  const { t } = useTranslation('portalSettings');
  const me = useQuery(meQuery(), queryClient);
  const allowed = me.data !== undefined && pageAllowed(portalPage, me.data);
  const values = useQuery(
    { ...settingsQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  /** The person the drawer is open for; `'new'` invites one. */
  const [editing, setEditing] = useState<PortalUserRow | 'new' | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const say = (text: string, failed: boolean, focus = true) =>
    setSaid((old) => ({ text, failed, focus, number: (old?.number ?? 0) + 1 }));

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const { data } = me;
  const state: PageState = values.data
    ? { kind: 'ready' }
    : values.isError
      ? { kind: 'error', onRetry: () => void values.refetch(), text: t('values.loadFailed') }
      : { kind: 'loading' };
  const links = [linksPage, addressPage].filter((page) => linkOpen(page, data));

  return (
    <div data-slot="portal-page">
      <PageFrame title={t('title')} help={t('help')}>
        <div className="flex flex-col gap-8">
          {links.length > 0 ? <PortalLinks pages={links} /> : null}
          <PageStateView state={state}>
            {values.data ? <Values read={values.data} tenantName={data.tenant.name} /> : null}
          </PageStateView>
          <SaidLine said={said} />
          <People
            invite={
              <Button
                type="button"
                className="max-md:h-11"
                onClick={() => {
                  setSaid(null);
                  setEditing('new');
                }}
              >
                {t('people.invite')}
              </Button>
            }
            actions={(user) => (
              <PersonActions
                user={user}
                onChange={(person) => {
                  setSaid(null);
                  setEditing(person);
                }}
                onSaid={say}
              />
            )}
          />
          {editing ? (
            <PersonDrawer
              user={editing === 'new' ? null : editing}
              me={data}
              onClose={() => setEditing(null)}
              onSaved={(message) => say(message, false, false)}
            />
          ) : null}
        </div>
      </PageFrame>
    </div>
  );
}

/** The ways to the other two pages of the portal. */
function PortalLinks({ pages }: { pages: readonly PortalAccess[] }) {
  const { t } = useTranslation('portalSettings');
  const router = useRouter();
  return (
    <nav aria-label={t('more')} className="flex flex-wrap gap-x-6 gap-y-2">
      {pages.map(({ path, labelKey }) => (
        <a
          key={path}
          href={path}
          className="inline-flex items-center rounded-sm text-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:min-h-11"
          onClick={(event) => {
            if (inAppHref(event) === null) return;
            event.preventDefault();
            router.history.push(path);
          }}
        >
          {t(labelKey)}
        </a>
      ))}
    </nav>
  );
}
