// What the strip above the customer list draws (QU19.3): the active customers by their health, the
// open alerts by severity, the age of the oldest measurement and the last isolation check.
// Everything comes by props (QU19.20): this file and what it imports know neither the staff API nor
// the router, so that it can become the block `console.fleetHealth`.
import type { FleetOverview } from '@erp/api-contract-admin';
import { type Figure, FigureStrip } from '@erp/blocks-staff/parts';
import { useTranslation } from '@erp/i18n';
import { useFormat } from '../../../routes/operations/format';
import { PageState } from '../../page-parts';

/** Where each figure leads. */
export interface FigureLinks {
  ok: string;
  watch: string;
  bad: string;
  critical: string;
  warning: string;
  info: string;
  isolation: string;
}

export interface FiguresViewProps {
  /** One read of the server, as `PageState` takes it. */
  overview: {
    data: FleetOverview | undefined;
    error: unknown;
    isError: boolean;
    refetch: () => unknown;
  };
  links: FigureLinks;
  /** Opens an address of the app; other clicks on a link stay with the browser. */
  onNavigate: (href: string) => void;
}

export function FiguresView({ overview, links, onNavigate }: FiguresViewProps) {
  const { t, i18n } = useTranslation('admin');
  const format = useFormat();
  const number = new Intl.NumberFormat(i18n.language);

  /** A count; its sign stands only when there is something to count. */
  const count = (
    key: string,
    value: number,
    href?: string,
    tone?: NonNullable<Figure['tone']>,
  ): Figure => ({
    key,
    label: t(`figures.${key}`),
    value: number.format(value),
    ...(href ? { href } : {}),
    ...(tone && value > 0 ? { tone } : {}),
  });

  const customers = ({ states }: FleetOverview): Figure[] => [
    count('ok', states.ok, links.ok, 'good'),
    count('watch', states.watch, links.watch, 'warning'),
    count('bad', states.bad, links.bad, 'bad'),
    // The list has no filter for customers without a measurement.
    count('unknown', states.unknown),
  ];

  const platform = ({ openAlerts, oldestRefresh, lastIsolationCheck }: FleetOverview): Figure[] => [
    count('critical', openAlerts.critical, links.critical, 'bad'),
    count('warning', openAlerts.warning, links.warning, 'warning'),
    count('info', openAlerts.info, links.info),
    {
      key: 'oldest',
      label: t('figures.oldest'),
      ...(oldestRefresh
        ? {
            value: format.age(
              Math.max(0, Math.floor((Date.now() - Date.parse(oldestRefresh)) / 1000)),
            ),
            note: t('figures.at', { time: format.when(oldestRefresh) }),
          }
        : { value: t('figures.noMeasurement') }),
    },
    {
      key: 'isolation',
      label: t('figures.isolation'),
      href: links.isolation,
      ...(lastIsolationCheck
        ? {
            value: t(lastIsolationCheck.ok ? 'figures.isolationGood' : 'figures.isolationBad'),
            note: t('figures.at', { time: format.when(lastIsolationCheck.checkedAt) }),
            tone: lastIsolationCheck.ok ? ('good' as const) : ('bad' as const),
          }
        : { value: t('figures.isolationNone') }),
    },
  ];

  return (
    <PageState query={overview} loading={t('figures.loading')} failed={t('figures.failed')}>
      {(data) => {
        const { ok, watch, bad, unknown } = data.states;
        return (
          <div className="flex min-w-0 flex-col gap-3">
            {ok + watch + bad + unknown === 0 ? (
              <p data-slot="no-customers" className="m-0 text-sm text-muted-foreground">
                {t('figures.noCustomers')}
              </p>
            ) : null}
            <FigureStrip
              label={t('figures.customers')}
              figures={customers(data)}
              onNavigate={onNavigate}
            />
            <FigureStrip
              label={t('figures.platform')}
              figures={platform(data)}
              onNavigate={onNavigate}
            />
          </div>
        );
      }}
    </PageState>
  );
}
