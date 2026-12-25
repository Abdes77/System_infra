// `/module/<key>` (a chunk of its own): what a module does that the workspace does not have, what
// the plans with it cost and who may buy (`shell.module`). Also drawn in the place of a locked
// module's page. It computes no right: an open module is where `me.shell` says it is, everything
// else is what the server answers.
import type { MeShell, TenantContract } from '@erp/api-contract';
import { useTranslation } from '@erp/i18n';
import { navIcon, useShellTexts } from '@erp/runtime';
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  NavLockIcon,
  PageHeader,
  Skeleton,
} from '@erp/ui';
import type { ContractRouterClient } from '@orpc/contract';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useMemo } from 'react';
import { api, errorCode, meQuery, queryClient } from '../api';
import { NotFound } from './not-found';

type ModuleAnswer = Awaited<ReturnType<ContractRouterClient<TenantContract>['shell']['module']>>;
type Price = ModuleAnswer['current'];

/** The amount of a price in the reader's language; the amount is in minor units. */
export function priceText(price: NonNullable<Price>, lang: string): string {
  const currency = price.currency.toUpperCase();
  const format = new Intl.NumberFormat(lang, { style: 'currency', currency });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(price.unitAmount / 10 ** digits);
}

/** The namespaces of the module's texts loaded as the menu's are (`useShellTexts`). */
function useModuleTexts(data: ModuleAnswer | undefined) {
  const named = useMemo<MeShell | undefined>(
    () =>
      data && {
        user: [],
        settings: [],
        menu: [],
        ask: false,
        numbers: [data.labelKey, data.aboutKey].map((textKey) => ({
          key: textKey,
          count: 1,
          textKey,
        })),
      },
    [data],
  );
  return useShellTexts(named);
}

function Loading() {
  const { t } = useTranslation('common');
  return (
    <div role="status" className="flex max-w-xl flex-col gap-4">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-7 w-1/2" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function ModulePage({ moduleKey }: { moduleKey: string }) {
  const router = useRouter();
  const me = useQuery(meQuery(), queryClient).data;
  const shell = me?.shell;
  const open = [...(shell?.menu ?? []), ...(shell?.user ?? []), ...(shell?.settings ?? [])].find(
    (entry) => entry.key === moduleKey && !entry.locked,
  );
  const to = open?.to;
  useEffect(() => {
    if (to !== undefined) router.history.replace(to);
  }, [to, router]);
  const answer = useQuery(
    {
      queryKey: ['shell-module', moduleKey],
      queryFn: () => api.shell.module({ key: moduleKey }),
      enabled: me !== undefined && to === undefined,
    },
    queryClient,
  );
  const { t, i18n } = useTranslation('shell');
  const texts = useModuleTexts(answer.data);

  if (to !== undefined) return null;
  if (answer.isError) {
    if (errorCode(answer.error) === 'NOT_FOUND') return <NotFound />;
    return (
      <div className="flex max-w-xl flex-col items-start gap-2">
        <Alert variant="destructive">
          <AlertDescription>{t('modules.loadFailed')}</AlertDescription>
        </Alert>
        <Button
          type="button"
          variant="outline"
          className="max-md:min-h-[2.75rem]"
          onClick={() => void answer.refetch()}
        >
          {t('modules.retry')}
        </Button>
      </div>
    );
  }
  const data = answer.data;
  if (
    !data ||
    !texts.ready({ labelKey: data.labelKey }) ||
    !texts.ready({ labelKey: data.aboutKey })
  ) {
    return <Loading />;
  }
  const Icon = navIcon(data.icon);
  const period = (price: NonNullable<Price>) =>
    t(price.interval === 'month' ? 'modules.perMonth' : 'modules.perYear', {
      price: priceText(price, i18n.language),
    });
  return (
    <section
      className="flex max-w-xl flex-col gap-4"
      aria-labelledby="module-title"
      data-slot="module-page"
    >
      <div className="flex flex-col gap-1">
        <PageHeader
          titleId="module-title"
          title={
            <span className="flex items-center gap-2">
              {Icon ? <Icon className="size-6 shrink-0" /> : null}
              {texts.t(data.labelKey)}
            </span>
          }
        />
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          <NavLockIcon aria-hidden="true" className="size-4 shrink-0" />
          {t(data.reason === 'trial' ? 'modules.notInTrial' : 'modules.notInPlan')}
        </p>
      </div>
      <p>{texts.t(data.aboutKey)}</p>
      {data.reason === 'trial' ? <p>{t('modules.trialNote')}</p> : null}
      {data.plans.length > 0 ? (
        <ul aria-label={t('modules.plans')} className="flex flex-col gap-2">
          {data.plans.map((plan) => (
            <li key={plan.key} data-plan={plan.key}>
              <Card>
                <CardContent className="flex flex-col gap-1">
                  <span className="font-semibold">{plan.name}</span>
                  <span className="text-sm">
                    {plan.price ? period(plan.price) : t('modules.priceOnRequest')}
                  </span>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      ) : null}
      {data.reason === 'plan' && data.current ? (
        <p className="text-sm text-muted-foreground">
          {t('modules.current', { price: period(data.current) })}
        </p>
      ) : null}
      {data.canBuy ? (
        <div>
          <Button
            type="button"
            className="max-md:min-h-[2.75rem]"
            onClick={() => router.history.push('/billing')}
          >
            {t('modules.seePlans')}
          </Button>
        </div>
      ) : data.payer ? (
        <p data-slot="module-payer">
          {t('modules.ask', { name: data.payer.name || data.payer.email })}{' '}
          <a className="underline underline-offset-4" href={`mailto:${data.payer.email}`}>
            {data.payer.email}
          </a>
        </p>
      ) : (
        <p data-slot="module-payer">{t('modules.askAdmin')}</p>
      )}
    </section>
  );
}
