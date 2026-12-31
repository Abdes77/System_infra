// The shell's reminder of a cancelled subscription (TUI26), from `subscriptionEndsAt` of `me.get`:
// the server decides who is told and from when. It never says that the workspace is read-only. The
// person who pays takes the cancellation back here; after the subscription is over there is nothing
// to keep, and the link goes to the plans. Everyone else is told whom to ask.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { queryClient } from '../../api';
import { billingStatusQuery } from './billing';
import { EndSaid, useEndCall } from './end-call';

function Reminder({ endsAt }: { endsAt: string | undefined }) {
  const { t, i18n } = useTranslation('billing');
  const status = useQuery(
    {
      ...billingStatusQuery(),
      enabled: endsAt !== undefined,
      refetchInterval: (query) => (query.state.data ? false : 30_000),
    },
    queryClient,
  ).data;
  const call = useEndCall();
  const banner = useRef<HTMLDivElement>(null);
  const over = status?.subscribed === false;
  const keep = status?.billingUser === true && !over;
  // The button that held the focus is gone once the cancellation is taken back.
  useEffect(() => {
    if (endsAt !== undefined || !call.outcome) return;
    const active = document.activeElement;
    if (!active?.isConnected || active === document.body) banner.current?.focus();
  }, [endsAt, call.outcome]);
  if (endsAt === undefined && !call.outcome) return null;
  const payer = status?.payer;
  const date = endsAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(endsAt))
    : '';
  return (
    <Alert
      ref={banner}
      tabIndex={-1}
      data-slot="ending-banner"
      className="mb-4"
      aria-atomic="false"
    >
      {endsAt ? (
        <AlertTitle>{t(over ? 'banner.overTitle' : 'banner.cancelledTitle')}</AlertTitle>
      ) : null}
      <AlertDescription>
        {endsAt ? (
          <p>
            {over
              ? t(status?.billingUser ? 'banner.overPayer' : 'banner.openUntil', { date })
              : t('banner.cancelled', { date })}
          </p>
        ) : null}
        {endsAt && status && !status.billingUser ? (
          <p data-slot="ending-payer">
            {payer
              ? t('page.whoToAsk', { name: payer.name || payer.email, email: payer.email })
              : t('banner.askUnknown')}
          </p>
        ) : null}
        {endsAt && status?.billingUser ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {keep ? (
              <Button
                type="button"
                size="sm"
                className="max-md:min-h-11 aria-disabled:opacity-50"
                aria-disabled={call.busy || undefined}
                onClick={() => void call.send('resume', () => call.api.billing.resume())}
              >
                {t('end.keep')}
              </Button>
            ) : null}
            <Button asChild size="sm" variant="outline" className="max-md:min-h-11">
              <Link to="/billing">{t(over ? 'banner.plans' : 'alert.action')}</Link>
            </Button>
          </div>
        ) : null}
        <EndSaid call={call} status={status} />
      </AlertDescription>
    </Alert>
  );
}

/** Nothing is asked and nothing drawn until `me.get` has named a last day. */
export function EndingBanner({ endsAt }: { endsAt: string | undefined }) {
  const told = useRef(false);
  if (endsAt !== undefined) told.current = true;
  return told.current ? <Reminder endsAt={endsAt} /> : null;
}
