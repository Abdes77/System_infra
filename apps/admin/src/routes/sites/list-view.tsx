// The list of `/sites`: the filters, which are the page's address, and the websites found. Everything
// comes by props (QU19.20). The name of a company and every address are foreign text.
import type { StaffSite } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { LoadMore, useKeepFocus } from '../../views/care/keep-focus';
import { SITE_STATES } from '../../views/care/site-states';
import { Field, PageState, TableBox } from '../../views/page-parts';
import { type Read, Stale } from '../catalogue/parts';
import { useFormat } from '../operations/format';
import { PageLink, SiteAddress, SiteStatus } from './parts';
import { type SiteFilters, siteHref, siteKey, stopWords, typedAddress } from './words';

export interface SitesListViewProps {
  filters: SiteFilters;
  onFilter: (filters: SiteFilters) => void;
  /** Opens a page of the console. */
  onNavigate: (href: string) => void;
  /** The page of a company is open to this reader; else its name is no link. */
  mayTenants: boolean;
  list: Read<readonly StaffSite[]>;
  /** What was typed is no address; the list is then not drawn. */
  addressRefused: string | undefined;
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
}

export function SitesListView(props: SitesListViewProps) {
  const { t } = useTranslation('admin');
  const { filters, onFilter, list, addressRefused } = props;
  const rows = useRef<HTMLTableSectionElement>(null);
  const keepFocus = useKeepFocus();
  const set = Object.values(filters).filter(Boolean).length;
  const count = addressRefused ? undefined : list.data?.length;
  return (
    <section
      {...keepFocus}
      tabIndex={-1}
      aria-label={t('sites.title')}
      data-slot="sites-list"
      className="flex min-w-0 flex-col gap-4 outline-none"
    >
      <Filters filters={filters} onFilter={onFilter} refused={addressRefused} list={list.data} />
      {/* A filter keeps the focus, so what it found is said. */}
      <p role="status" data-slot="sites-found" className="sr-only">
        {count === undefined ? '' : t('sites.found', { count })}
      </p>
      {addressRefused ? null : (
        <PageState
          query={list}
          ownNotice
          loading={t('sites.loading')}
          failed={t('sites.failed')}
          empty={(sites) =>
            sites.length > 0
              ? null
              : set > 0
                ? {
                    title: t('sites.emptyFilter'),
                    text: t(
                      filters.address && set === 1 ? 'sites.emptyAddress' : 'sites.emptyFilterText',
                    ),
                    action: { label: t('sites.showAll'), onSelect: () => onFilter({}) },
                  }
                : { title: t('sites.empty'), text: t('sites.emptyText') }
          }
        >
          {(sites) => (
            <>
              <Stale read={list} />
              <TableBox wide label={t('sites.listLabel')}>
                <Table data-slot="sites">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('sites.column.address')}</TableHead>
                      <TableHead>{t('sites.column.tenant')}</TableHead>
                      <TableHead>{t('sites.column.status')}</TableHead>
                      <TableHead>{t('sites.column.waits')}</TableHead>
                      <TableHead>{t('sites.column.live')}</TableHead>
                      <TableHead>{t('sites.column.changed')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody ref={rows}>
                    {sites.map((site) => (
                      <SiteRow
                        key={siteKey(site)}
                        site={site}
                        mayTenants={props.mayTenants}
                        onNavigate={props.onNavigate}
                      />
                    ))}
                  </TableBody>
                </Table>
              </TableBox>
            </>
          )}
        </PageState>
      )}
      <LoadMore
        more={list.data && !addressRefused ? props.more : null}
        label={t('sites.more')}
        failed={t('sites.moreFailed')}
        rows={rows}
      />
    </section>
  );
}

const SELECT =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

function Filters({
  filters,
  onFilter,
  refused,
  list,
}: {
  filters: SiteFilters;
  onFilter: (filters: SiteFilters) => void;
  refused: string | undefined;
  list: readonly StaffSite[] | undefined;
}) {
  const { t } = useTranslation('admin');
  const shown = filters.address ?? '';
  const [typed, setTyped] = useState(shown);
  // Back and "Show every website" change the address without the field.
  useEffect(() => setTyped(shown), [shown]);
  const find = (event: FormEvent) => {
    event.preventDefault();
    onFilter({ ...filters, address: typedAddress(typed) || undefined });
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[0_1_12rem]">
          <Field id="sites-status" label={t('sites.filter.status')}>
            {(control) => (
              <select
                {...control}
                className={SELECT}
                value={filters.status ?? ''}
                onChange={(event) =>
                  onFilter({
                    ...filters,
                    status: SITE_STATES.find((one) => one === event.target.value),
                  })
                }
              >
                <option value="">{t('sites.filter.anyStatus')}</option>
                {SITE_STATES.map((status) => (
                  <option key={status} value={status}>
                    {t(`sites.status.${status}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <form noValidate onSubmit={find} className="min-w-0 flex-[1_1_18rem] sm:max-w-lg">
          <Field
            id="sites-address"
            label={t('sites.filter.address')}
            help={t('sites.filter.addressHelp')}
            error={refused}
          >
            {(control) => (
              <div className="flex min-w-0 gap-2">
                <Input
                  {...control}
                  dir="ltr"
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                />
                <Button type="submit" variant="outline">
                  {t('sites.filter.find')}
                </Button>
              </div>
            )}
          </Field>
        </form>
        <label className="flex min-h-9 items-center gap-2 text-sm max-md:min-h-11 md:mt-6">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={filters.flagged === 1}
            onChange={(event) =>
              onFilter({ ...filters, flagged: event.target.checked ? 1 : undefined })
            }
          />
          {t('sites.filter.flagged')}
        </label>
      </div>
      {filters.tenant ? (
        <div data-slot="one-tenant" className="flex min-w-0 flex-wrap items-center gap-3 text-sm">
          <span className="min-w-0 wrap-anywhere">
            {t('sites.filter.oneTenant')}{' '}
            <bdi className="font-semibold">{list?.[0]?.tenantName ?? filters.tenant}</bdi>
          </span>
          <Button
            type="button"
            variant="outline"
            onClick={() => onFilter({ ...filters, tenant: undefined })}
          >
            {t('sites.filter.allTenants')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function SiteRow({
  site,
  mayTenants,
  onNavigate,
}: {
  site: StaffSite;
  mayTenants: boolean;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const { mainAddress, freeAddress, status, flagged, stoppedCode } = site;
  const main = mainAddress ?? freeAddress;
  return (
    <TableRow data-site={site.siteId} tabIndex={-1} className="outline-none">
      <th scope="row" className="px-3 py-2 text-start align-middle font-bold">
        {main === null ? t('sites.noAddress') : <SiteAddress hostname={main} site={site} />}
        {freeAddress === null || freeAddress === main ? null : (
          <div className="text-[13px] font-normal text-muted-foreground">
            <SiteAddress hostname={freeAddress} site={site} />
          </div>
        )}
        <div className="text-[13px] font-normal">
          <PageLink
            href={siteHref(site.tenantId, site.siteId)}
            onNavigate={onNavigate}
            // Every row has the same word: the name says of which website it is.
            label={t('sites.openOne', { name: main ?? site.tenantName })}
          >
            {t('sites.open')}
          </PageLink>
        </div>
      </th>
      <TableCell data-label={t('sites.column.tenant')}>
        {mayTenants ? (
          <PageLink href={`/tenants/${encodeURIComponent(site.tenantId)}`} onNavigate={onNavigate}>
            <bdi>{site.tenantName}</bdi>
          </PageLink>
        ) : (
          <bdi className="wrap-anywhere">{site.tenantName}</bdi>
        )}
      </TableCell>
      <TableCell data-label={t('sites.column.status')}>
        <SiteStatus status={status} />
        {stoppedCode === null ? null : (
          <span className="block pt-1 text-[13px]">{stopWords(stoppedCode, t)}</span>
        )}
      </TableCell>
      <TableCell data-label={t('sites.column.waits')} data-waits={flagged}>
        {flagged ? (
          <span className="font-bold">{t('sites.waits.flagged')}</span>
        ) : (
          t('sites.waits.no')
        )}
      </TableCell>
      <TableCell data-label={t('sites.column.live')}>
        {site.liveAt === null ? t('sites.neverLive') : when(site.liveAt)}
      </TableCell>
      <TableCell data-label={t('sites.column.changed')}>{when(site.changedAt)}</TableCell>
    </TableRow>
  );
}
