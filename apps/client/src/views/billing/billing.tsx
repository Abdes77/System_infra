// `/billing`: the state of the subscription. While the workspace is locked it is the only page
// that opens (the router redirects every other route here). The billing payer gets the button
// to the payment portal; every other member sees whom to ask.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, meQuery, queryClient, signOut } from '../../api';
import { ownWork } from '../../own-api';

const POLL_MS = 5_000;

export const billingStatusQuery = () => ({
  queryKey: ['billing-status'] as const,
  queryFn: () => api.billing.status(),
});

export function BillingPage() {
  const { t, i18n } = useTranslation('billing');
  // The route's loader has the status in the app's client (a user of a workspace that is not
  // locked sees this page inside the page runtime, which has a client of its own): read from there,
  // with no second request; an error the loader met is drawn as it is. The poll goes on.
  const status = useQuery(
    {
      ...billingStatusQuery(),
      refetchInterval: POLL_MS,
      refetchOnMount: false,
      retryOnMount: false,
    },
    queryClient,
  );
  // The address is made for the payer who asks: nobody after them is taken there.
  const [work] = useState(ownWork);
  const portal = useMutation({
    mutationFn: () => work.api.billing.portal(),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const data = status.data;

  // Paid again: the shell still holds a locked `me.get`; it is read again at once and the shell
  // takes the user to the first page.
  useEffect(() => {
    if (data && !data.locked && queryClient.getQueryData(meQuery().queryKey)?.locked) {
      void queryClient.invalidateQueries({ queryKey: meQuery().queryKey });
    }
  }, [data]);

  if (status.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{t('page.loadFailed')}</AlertDescription>
      </Alert>
    );
  }
  if (!data) {
    return (
      <p role="status" className="text-muted-foreground">
        {t('page.loading')}
      </p>
    );
  }

  const day = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso));
  const since = data.pastDueSince ? day(data.pastDueSince) : '';
  const state = data.locked
    ? t('page.stateLocked', { since })
    : data.pastDueSince && data.lockAt
      ? t('page.stateOverdue', { since, lockAt: day(data.lockAt) })
      : t('page.stateOk');
  const payer = data.payer
    ? t('page.payer', {
        name: data.payer.name || data.payer.email,
        email: data.payer.email,
      })
    : t('page.payerUnknown');

  return (
    <section className="flex max-w-xl flex-col gap-4" data-slot="billing-page">
      <h1 className="text-xl font-semibold">{t('page.title')}</h1>
      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        <p>{t('page.plan', { plan: data.plan.name })}</p>
        <p data-slot="seats">
          {data.seats.limit === null
            ? t('page.seatsUnlimited', { used: data.seats.used })
            : t('page.seats', { used: data.seats.used, limit: data.seats.limit })}
        </p>
      </div>
      <Alert variant={data.pastDueSince ? 'destructive' : 'default'} data-slot="billing-state">
        <AlertDescription>{state}</AlertDescription>
      </Alert>
      {data.billingUser ? (
        <div className="flex flex-col gap-2">
          <div>
            <Button type="button" disabled={portal.isPending} onClick={() => portal.mutate()}>
              {t('page.portal')}
            </Button>
          </div>
          {portal.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {t('page.portalFailed')}
            </p>
          ) : null}
        </div>
      ) : data.pastDueSince ? (
        <p data-slot="billing-payer">{payer}</p>
      ) : null}
    </section>
  );
}

/** The layout of a locked workspace: no sidebar and no configuration, only the way out. */
export function LockedLayout({
  name,
  headerStart,
  signOutLabel,
  onSignedOut,
  children,
}: {
  name: string;
  /** Before the sign-out button: the language switch. */
  headerStart?: React.ReactNode;
  signOutLabel: string;
  onSignedOut: () => void;
  children: React.ReactNode;
}) {
  return (
    // No frame around it: it keeps the notch and the home bar free itself.
    <div className="mx-auto flex min-h-svh max-w-3xl flex-col gap-6 px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] pt-[max(1.5rem,env(safe-area-inset-top,0px))] pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
      <header className="flex items-center justify-between gap-4">
        <span className="truncate font-semibold">{name}</span>
        <div className="flex items-center gap-2">
          {headerStart}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => {
              if (await signOut()) onSignedOut();
            }}
          >
            {signOutLabel}
          </Button>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
