// `/limits`: which workspaces ran into which limit of their plan and how often, over 1, 7 or 30
// days (`limits.report`, the range is in the address). A workspace's name leads to its plan tab.
// Nothing is changed here. Seen with `usage.read`; without it nothing is asked.
import { useTranslation } from '@erp/i18n';
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { PageState, StaffPage, TableBox } from '../../views/page-parts';
import { countedName } from './counted-name';
import {
  DEFAULT_RANGE,
  dayText,
  MAX_ROWS,
  RANGES,
  type Range,
  reportQuery,
  validateLimitsSearch,
} from './queries';

export function LimitsPage() {
  const { t } = useTranslation('admin');
  return (
    <StaffPage title={t('limitsPage.title')} intro={t('limitsPage.intro')} permission="usage.read">
      <Report />
    </StaffPage>
  );
}

function Report() {
  const { t, i18n } = useTranslation('admin');
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const days = validateLimitsSearch(search).days ?? DEFAULT_RANGE;
  // Each range has its own entry, so a late answer of another range is never drawn here.
  const report = useQuery(reportQuery(days));
  const number = new Intl.NumberFormat(i18n.language);
  const choose = (next: Range) =>
    void navigate({ to: '/limits', search: () => ({ days: next }), replace: true });

  return (
    <>
      <fieldset data-filter="days" className="flex min-w-0 flex-wrap items-center gap-2">
        <legend className="sr-only">{t('limitsPage.range')}</legend>
        {RANGES.map((range) => (
          <Button
            key={range}
            type="button"
            size="sm"
            variant={range === days ? 'default' : 'outline'}
            aria-pressed={range === days}
            data-value={range}
            onClick={() => choose(range)}
          >
            {t(`limitsPage.days.${range}`)}
          </Button>
        ))}
      </fieldset>
      <PageState
        query={report}
        loading={t('limitsPage.loading')}
        failed={t('limitsPage.failed')}
        empty={(data) =>
          data.rows.length === 0
            ? { title: t('limitsPage.empty'), text: t('limitsPage.emptyText') }
            : null
        }
      >
        {({ rows }) => (
          <>
            {rows.length >= MAX_ROWS ? (
              <p data-slot="limits-capped" className="m-0 text-sm text-muted-foreground">
                {t('limitsPage.capped', { max: number.format(MAX_ROWS) })}
              </p>
            ) : null}
            <TableBox wide label={t('limitsPage.title')}>
              <Table data-slot="limits">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('limitsPage.workspace')}</TableHead>
                    <TableHead>{t('limitsPage.plan')}</TableHead>
                    <TableHead>{t('limitsPage.limit')}</TableHead>
                    <TableHead className="text-end">{t('limitsPage.times')}</TableHead>
                    <TableHead>{t('limitsPage.lastDay')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={`${row.tenantId} ${row.key}`} data-limit={row.key}>
                      <th scope="row" className="px-3 py-2 text-start align-middle font-bold">
                        <Link
                          to="/tenants/$tenantId"
                          params={{ tenantId: row.tenantId }}
                          search={() => ({ tab: 'plan' as const })}
                          className="inline-flex items-center underline max-md:min-h-11"
                        >
                          {row.name}
                        </Link>
                      </th>
                      <TableCell data-label={t('limitsPage.plan')}>{row.planKey}</TableCell>
                      <TableCell data-label={t('limitsPage.limit')}>
                        {countedName(t, row.key)}
                      </TableCell>
                      <TableCell
                        data-label={t('limitsPage.times')}
                        className="text-end tabular-nums"
                      >
                        {number.format(row.over)}
                      </TableCell>
                      <TableCell data-label={t('limitsPage.lastDay')}>
                        {dayText(row.lastDay, i18n.language)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableBox>
          </>
        )}
      </PageState>
    </>
  );
}
