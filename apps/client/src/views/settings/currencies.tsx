// `/settings/currencies` (autobuild/SPEC.md QU06.4): the currencies in use, today's rates and the
// rates entered by hand. Who may open it stands in `data-in-access.ts`; everyone else gets the
// not-found page. Data comes from `api.money.*`; every change is a `money` mutation, so the
// runtime's amounts follow.
import { useTranslation } from '@erp/i18n';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { NotFound } from '../not-found';
import { HandRates, RateDrawer, type RateStart } from './currencies/HandRates';
import { contextQuery, loadAll } from './currencies/queries';
import { TodayRates } from './currencies/TodayRates';
import { UsedCurrencies } from './currencies/UsedCurrencies';
import { currenciesPage, pageAllowed } from './data-in-access';
import { PageFrame } from './parts/PageFrame';

/** The route's data loader: the fresh lists, before the page shows, for who may open it. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!pageAllowed(currenciesPage, me)) return;
  await loadAll(client);
}

export function CurrenciesPage() {
  const { t } = useTranslation('money');
  const me = useQuery(meQuery(), queryClient);
  const allowed = me.data !== undefined && pageAllowed(currenciesPage, me.data);
  const context = useQuery(
    { ...contextQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  // Kept after closing, so the drawer closes itself and gives the focus back.
  const [drawer, setDrawer] = useState<{
    n: number;
    open: boolean;
    start: RateStart;
    /** Opened from a currency without a rate, whose button goes with the save. */
    fromMissing: boolean;
  }>();
  const [added, setAdded] = useState<{ text: string; focus: boolean } | null>(null);
  const said = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (added?.focus) said.current?.focus();
  }, [added]);

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const open = (start: RateStart, fromMissing: boolean) => {
    setAdded(null);
    setDrawer((d) => ({ n: (d?.n ?? 0) + 1, open: true, start, fromMissing }));
  };
  const close = () => setDrawer((d) => (d ? { ...d, open: false } : d));
  // Without companies of its own the base is only the platform's fallback.
  const fallback =
    context.data &&
    (!me.data.features.includes('money.entities') || context.data.defaultEntityId === null);

  return (
    <div data-slot="currencies-page">
      <PageFrame title={t('currencies.title')} help={t('currencies.help')}>
        <div className="flex flex-col gap-6">
          {fallback ? (
            <p data-slot="base-line" className="text-sm">
              {t('rates.against', { base: context.data.baseCurrency })}
            </p>
          ) : null}
          <UsedCurrencies allowed={allowed} />
          <TodayRates allowed={allowed} onEnter={(base, quote) => open({ base, quote }, true)} />
          <HandRates
            allowed={allowed}
            onAdd={() => open({ base: '', quote: context.data?.baseCurrency ?? '' }, false)}
            notice={
              added ? (
                <p ref={said} role="status" tabIndex={-1} className="text-sm">
                  {added.text}
                </p>
              ) : null
            }
          />
        </div>
      </PageFrame>
      {drawer ? (
        <RateDrawer
          key={drawer.n}
          open={drawer.open}
          start={drawer.start}
          onClose={close}
          onSaved={(base, quote) => {
            close();
            setAdded({ text: t('rates.added', { base, quote }), focus: drawer.fromMissing });
          }}
        />
      ) : null}
    </div>
  );
}
