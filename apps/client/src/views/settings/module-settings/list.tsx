// The module settings pages (TUI08, QU08.12), `/settings/modules` and `/settings/modules/$module`:
// for a user who holds `customize`, in a workspace with `settings.module`; everyone else gets the
// not-found page and no call is made. Who could buy the module gets the shell's page of it
// (`/module/modules`) in their place (`screens.tsx`). A module with a page of its own is not listed,
// and its address leads to that page (`own-pages.ts`).
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, Card, CardContent } from '@erp/ui';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { Link, Navigate, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { api, meQuery, queryClient } from '../../../api';
import type { PageMe } from '../../../page-chunk';
import { loadFresh } from '../../../page-data';
import { PlanPage, Refused } from '../../plan-pages/parts';
import { LIST_KEY, ModuleForm, moduleQuery, ONCE, useRetry } from './form';
import { ownPageOf } from './own-pages';

const listQuery = () => ({ queryKey: LIST_KEY, queryFn: () => api.settings.module.list() });

const mayOpen = (me: Pick<PageMe, 'features' | 'grants'>): boolean =>
  me.grants.customize === true && me.features.includes('settings.module');

/** Fresh data before the page shows, for the user the page lets in: the list, or one module. */
export async function loadData(me: PageMe, client: QueryClient, module?: string): Promise<void> {
  if (!mayOpen(me) || (module !== undefined && ownPageOf(module))) return;
  const query = module === undefined ? listQuery() : moduleQuery(module);
  await loadFresh(query.queryKey, () => client.prefetchQuery(query as never));
}

function ModuleList() {
  const { t } = useTranslation('shell');
  const list = useQuery({ ...listQuery(), ...ONCE }, queryClient);
  const retry = useRetry(list.isError, list.data !== undefined && !list.isError, 'modules-title');
  const gone = useRouterState({
    select: (s) => (s.location.state as { moduleGone?: boolean }).moduleGone === true,
  });
  const modules = list.data?.modules.filter((m) => ownPageOf(m.module) === undefined);
  return (
    <>
      <p role="status" data-slot="modules-gone" className="m-0 text-sm">
        {gone ? t('moduleSettings.gone') : ''}
      </p>
      {list.isError ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-2">
            {t('moduleSettings.loadFailed')}
            <Button
              ref={retry.button}
              type="button"
              variant="outline"
              onClick={() => {
                retry.mark();
                void list.refetch();
              }}
            >
              {t('moduleSettings.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {!list.data && !list.isError ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('moduleSettings.loading')}
        </p>
      ) : null}
      {modules?.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('moduleSettings.empty')}</p>
      ) : null}
      {modules && modules.length > 0 ? (
        <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
          {modules.map((m) => (
            <li key={m.module} data-module={m.module} className="min-w-0">
              <Card className="h-full gap-0 py-4">
                <CardContent className="flex flex-col items-start gap-1 px-4">
                  <h2 className="m-0 text-base font-bold">
                    <Link
                      to={`/settings/modules/${m.module}` as string}
                      className="inline-flex items-center underline max-md:min-h-11"
                    >
                      {t(`moduleSettings.modules.${m.module}.title`, { defaultValue: m.module })}
                    </Link>
                  </h2>
                  <p className="m-0 text-sm">
                    {t(`moduleSettings.modules.${m.module}.about`, { defaultValue: '' })}
                  </p>
                  <p className="m-0 text-xs text-muted-foreground">
                    {t('moduleSettings.count', { count: m.settings, editable: m.editable })}
                  </p>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** The page around the list or one module, for a user who may open it. */
function ModulesFrame({
  children,
}: {
  children: (readOnly: boolean, userId: string) => ReactNode;
}) {
  const { t } = useTranslation('shell');
  // `me` is read from the app's client, where the sign-in check put it.
  const me = useQuery(meQuery(), queryClient);
  if (!me.data) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t('moduleSettings.loading')}
      </p>
    );
  }
  if (!mayOpen(me.data)) return <Refused />;
  // Settings of a workspace in the read-only stage cannot be saved, while billing still works.
  const readOnly = me.data.stage === 'restricted' || me.data.stage === 'shut';
  return (
    <PlanPage page="modules" intro={t('moduleSettings.intro')}>
      {children(readOnly, me.data.user.id)}
    </PlanPage>
  );
}

/** `/settings/modules` (`screens/settings.modules.tsx`). */
export const ModulesPage = () => <ModulesFrame>{() => <ModuleList />}</ModulesFrame>;

/** `/settings/modules/<module>` (`screens/settings.modules.$module.tsx`). */
export function ModulePage({ module }: { module: string }) {
  const ownPage = ownPageOf(module);
  if (ownPage) return <Navigate to={ownPage} replace />;
  return (
    <ModulesFrame>
      {/* What is typed belongs to one person and one module: another one starts anew. */}
      {(readOnly, userId) => (
        <ModuleForm key={`${userId} ${module}`} module={module} readOnly={readOnly} />
      )}
    </ModulesFrame>
  );
}
