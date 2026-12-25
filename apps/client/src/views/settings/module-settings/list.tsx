// The module settings pages (TUI08, QU08.12), one chunk for `/settings/modules` and
// `/settings/modules/$module`: for a user who holds `customize`; everyone else gets the not-found
// page and no call is made. Without the feature `settings.module` the page is the stand-in of
// `locked.tsx` and no `settings.module.*` call is made.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, Card, CardContent } from '@erp/ui';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { api, meQuery, queryClient } from '../../../api';
import type { PageMe } from '../../../page-chunk';
import { loadFresh } from '../../../page-data';
import { billingStatusQuery } from '../../billing/billing';
import { PLAN_ENTRIES } from '../../plan-pages/entries';
import { PlanPage, Refused } from '../../plan-pages/parts';
import { LIST_KEY, ModuleForm, moduleQuery, ONCE, useRetry } from './form';
import { Locked } from './locked';

const ENTRY = PLAN_ENTRIES[2];
const listQuery = () => ({ queryKey: LIST_KEY, queryFn: () => api.settings.module.list() });

/** Fresh data before the page shows, for the user the page lets in (its check, copied). */
export async function loadData(me: PageMe, client: QueryClient, module?: string): Promise<void> {
  if (me.grants.customize !== true) return;
  const query = !me.features.includes(ENTRY.feature)
    ? billingStatusQuery()
    : module === undefined
      ? listQuery()
      : moduleQuery(module);
  await loadFresh(query.queryKey, () => client.prefetchQuery(query as never));
}

function ModuleList() {
  const { t } = useTranslation('shell');
  const list = useQuery({ ...listQuery(), ...ONCE }, queryClient);
  const retry = useRetry(list.isError, list.data !== undefined && !list.isError, 'modules-title');
  const gone = useRouterState({
    select: (s) => (s.location.state as { moduleGone?: boolean }).moduleGone === true,
  });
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
      {list.data?.modules.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('moduleSettings.empty')}</p>
      ) : null}
      {list.data && list.data.modules.length > 0 ? (
        <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
          {list.data.modules.map((m) => (
            <li key={m.module} data-module={m.module} className="min-w-0">
              <Card className="h-full gap-0 py-4">
                <CardContent className="flex flex-col items-start gap-1 px-4">
                  <h2 className="m-0 text-base font-bold">
                    <Link
                      to="/settings/modules/$module"
                      params={{ module: m.module }}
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

export function ModuleSettingsPage({ module }: { module?: string }) {
  const { t } = useTranslation('shell');
  // `me` and the answers are read from the app's client, where the route's loader put them.
  const me = useQuery(meQuery(), queryClient);
  if (!me.data) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t('moduleSettings.loading')}
      </p>
    );
  }
  if (me.data.grants.customize !== true) return <Refused />;
  const on = me.data.features.includes(ENTRY.feature);
  // Settings of a workspace in the read-only stage cannot be saved, while billing still works.
  const readOnly = me.data.stage === 'restricted' || me.data.stage === 'shut';
  return (
    <PlanPage entry={ENTRY} intro={t('moduleSettings.intro')}>
      {!on ? (
        <Locked features={me.data.features} />
      ) : module === undefined ? (
        <ModuleList />
      ) : (
        <ModuleForm key={module} module={module} readOnly={readOnly} />
      )}
    </PlanPage>
  );
}
