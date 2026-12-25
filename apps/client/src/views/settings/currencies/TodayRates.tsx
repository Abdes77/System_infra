// Today's rates of the usable currencies against one base (`money.rates.table`): 1 unit of the
// currency is `rate` units of the base.
import { formatDate } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { Badge, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { queryClient } from '../../../api';
import { currencyName } from '../parts/countries';
import { type PageState, PageStateView } from '../parts/PageFrame';
import { tableQuery } from './queries';
import { Rows } from './Rows';
import { formatRate } from './rate-input';
import { SECTION_HELP, SECTION_TITLE } from './texts';

export function TodayRates({
  allowed,
  onEnter,
}: {
  allowed: boolean;
  /** "Enter a rate" of a currency without one. */
  onEnter: (base: string, quote: string) => void;
}) {
  const { t, i18n } = useTranslation('money');
  const lang = i18n.language;
  const id = useId();
  const table = useQuery(
    { ...tableQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  const data = table.data;
  const rated = data ? Object.entries(data.rates).sort(([a], [b]) => a.localeCompare(b)) : [];
  const state: PageState = data
    ? rated.length + data.missing.length === 0
      ? { kind: 'empty', text: t('rates.todayEmpty') }
      : { kind: 'ready' }
    : table.isError
      ? { kind: 'error', text: t('rates.todayFailed'), onRetry: () => void table.refetch() }
      : { kind: 'loading' };

  const named = (code: string) => t('currencies.name', { name: currencyName(code, lang), code });

  return (
    <section data-slot="today-rates" aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 id={id} className={SECTION_TITLE}>
          {t('rates.today')}
        </h2>
        <p className={SECTION_HELP}>{t('rates.todayHelp')}</p>
      </div>
      <PageStateView state={state}>
        {data ? (
          <Rows
            label={t('rates.today')}
            columns={[
              t('rates.columns.currency'),
              t('rates.columns.rate'),
              t('rates.columns.day'),
              t('rates.columns.source'),
            ]}
            rows={[
              ...rated.map(([code, row]) => ({
                key: code,
                head: named(code),
                cells: [
                  <bdi key="rate">
                    {t('rates.reads', {
                      base: code,
                      rate: formatRate(row.rate, lang),
                      quote: data.base,
                    })}
                  </bdi>,
                  <span key="day" className="flex flex-wrap items-center gap-2">
                    {formatDate(row.day, lang)}
                    {row.stale ? <Badge variant="outline">{t('rates.old')}</Badge> : null}
                  </span>,
                  t(row.source === 'manual' ? 'rates.byHand' : 'rates.ecb'),
                ],
              })),
              ...data.missing.map((code) => ({
                key: code,
                head: named(code),
                cells: [
                  <span key="none" className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground">{t('rates.none')}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`${t('rates.enter')}: ${named(code)}`}
                      onClick={() => onEnter(code, data.base)}
                    >
                      {t('rates.enter')}
                    </Button>
                  </span>,
                  null,
                  null,
                ],
              })),
            ]}
          />
        ) : null}
      </PageStateView>
    </section>
  );
}
