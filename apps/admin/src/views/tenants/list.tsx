// `/tenants`: every tenant with search, filters, a sort and keyset paging (`tenants.list`); the staff
// members who may write also see the button that creates one. The state is in the address (search
// parameters of the route), so a reload or the browser's Back shows the same page.
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { meQuery, plansQuery, type TenantsFilter, tenantsQuery } from '../../api';
import { CreateTenant } from './create';

export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation('admin');
  return (
    <Badge variant={status === 'active' ? 'default' : 'secondary'}>
      {t(`status.${status}`, { defaultValue: status })}
    </Badge>
  );
}

/** The search parameters of `/tenants`; empty and unknown values are dropped. */
export type TenantsSearch = {
  search?: string;
  status?: 'active' | 'closed';
  plan?: string;
  region?: string;
  database?: string;
  sort?: 'created_desc' | 'name_asc';
  cursor?: string;
};

export function validateTenantsSearch(raw: Record<string, unknown>): TenantsSearch {
  // The router reads `?search=2024` from a hand-written address as the number 2024; keep it as text.
  const text = (value: unknown): string | undefined => {
    const v = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
    return typeof v === 'string' && v.trim() !== '' ? v : undefined;
  };
  const out: TenantsSearch = {};
  const search = text(raw.search);
  if (search) out.search = search;
  if (raw.status === 'active' || raw.status === 'closed') out.status = raw.status;
  const plan = text(raw.plan);
  if (plan) out.plan = plan;
  const region = text(raw.region);
  if (region) out.region = region;
  const database = text(raw.database);
  if (database) out.database = database;
  if (raw.sort === 'created_desc' || raw.sort === 'name_asc') out.sort = raw.sort;
  const cursor = text(raw.cursor);
  if (cursor) out.cursor = cursor;
  return out;
}

const filterOf = (search: TenantsSearch): TenantsFilter => {
  const filter: TenantsFilter = {};
  const text = search.search?.trim();
  if (text) filter.search = text;
  if (search.status) filter.status = search.status;
  if (search.plan) filter.planKey = search.plan;
  if (search.region?.trim()) filter.region = search.region.trim();
  if (search.database?.trim()) filter.databaseId = search.database.trim();
  if (search.sort) filter.sort = search.sort;
  if (search.cursor) filter.cursor = search.cursor;
  return filter;
};

const SELECT_CLASS = 'h-9 rounded-md border bg-transparent px-3 text-sm';

/** A text input whose value lives in the address: typing replaces it and clears the cursor. */
function AddressInput(props: {
  id: string;
  label: string;
  type?: 'search' | 'text';
  className?: string;
  value: string | undefined;
  onValue: (value: string) => void;
  hideLabel?: boolean;
}) {
  const [text, setText] = useState(props.value ?? '');
  // The values typed that the address has not shown yet; any other new value comes from outside
  // (the browser's Back) and replaces the text.
  const pending = useRef(new Set<string>());
  useEffect(() => {
    const value = props.value ?? '';
    if (pending.current.delete(value)) return;
    pending.current.clear();
    setText(value);
  }, [props.value]);
  return (
    <div className="flex flex-col gap-1">
      {props.hideLabel ? null : <Label htmlFor={props.id}>{props.label}</Label>}
      <Input
        id={props.id}
        type={props.type ?? 'text'}
        {...(props.hideLabel ? { 'aria-label': props.label, placeholder: props.label } : {})}
        className={props.className}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          pending.current.add(e.target.value);
          props.onValue(e.target.value);
        }}
      />
    </div>
  );
}

export function TenantsPage() {
  const { t, i18n } = useTranslation('admin');
  const me = useQuery(meQuery());
  const plans = useQuery(plansQuery());
  const navigate = useNavigate();
  const address = validateTenantsSearch(useSearch({ strict: false }) as Record<string, unknown>);
  const list = useQuery({
    ...tenantsQuery(filterOf(address)),
    placeholderData: keepPreviousData,
  });
  const total = list.data?.total ?? 0;
  const nextCursor = list.data?.nextCursor ?? null;
  const canCreate = me.data?.permissions.includes('tenants.write') === true;
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' });

  /** Changes a filter, the search or the sort: the address is replaced and the cursor cleared. */
  const change = (patch: Partial<TenantsSearch>) =>
    void navigate({
      to: '/tenants',
      search: (prev: TenantsSearch) =>
        validateTenantsSearch({ ...prev, ...patch, cursor: undefined }),
      replace: true,
    });
  const goTo = (cursor: string | undefined) =>
    void navigate({
      to: '/tenants',
      search: (prev: TenantsSearch) => validateTenantsSearch({ ...prev, cursor }),
    });

  const planKeys = plans.data?.plans ?? [];
  const planUnknown = address.plan !== undefined && !planKeys.some((p) => p.key === address.plan);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('tenants')}</h1>
        {canCreate ? <CreateTenant /> : null}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <AddressInput
          id="tenants-search"
          type="search"
          label={t('tenantsList.search')}
          hideLabel
          className="w-64"
          value={address.search}
          onValue={(search) => change({ search })}
        />
        <div className="flex flex-col gap-1">
          <Label htmlFor="tenants-status">{t('tenantsList.statusFilter')}</Label>
          <select
            id="tenants-status"
            className={SELECT_CLASS}
            value={address.status ?? ''}
            onChange={(e) =>
              change({
                status:
                  e.target.value === 'active' || e.target.value === 'closed'
                    ? e.target.value
                    : undefined,
              })
            }
          >
            <option value="">{t('tenantsList.statusAll')}</option>
            <option value="active">{t('tenantsList.statusActive')}</option>
            <option value="closed">{t('tenantsList.statusClosed')}</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="tenants-plan">{t('tenantsList.planFilter')}</Label>
          <select
            id="tenants-plan"
            className={SELECT_CLASS}
            value={address.plan ?? ''}
            onChange={(e) => change({ plan: e.target.value })}
          >
            <option value="">{t('tenantsList.planAll')}</option>
            {planUnknown && address.plan ? (
              <option value={address.plan}>{address.plan}</option>
            ) : null}
            {planKeys.map((plan) => (
              <option key={plan.key} value={plan.key}>
                {plan.name || plan.key}
              </option>
            ))}
          </select>
        </div>
        <AddressInput
          id="tenants-region"
          label={t('tenantsList.region')}
          className="w-32"
          value={address.region}
          onValue={(region) => change({ region })}
        />
        <AddressInput
          id="tenants-database"
          label={t('tenantsList.database')}
          className="w-32"
          value={address.database}
          onValue={(database) => change({ database })}
        />
        <div className="flex flex-col gap-1">
          <Label htmlFor="tenants-sort">{t('tenantsList.sort')}</Label>
          <select
            id="tenants-sort"
            className={SELECT_CLASS}
            value={address.sort ?? 'created_desc'}
            onChange={(e) =>
              change({ sort: e.target.value === 'name_asc' ? 'name_asc' : 'created_desc' })
            }
          >
            <option value="created_desc">{t('tenantsList.sortCreated')}</option>
            <option value="name_asc">{t('tenantsList.sortName')}</option>
          </select>
        </div>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('tenantsList.name')}</TableHead>
            <TableHead>{t('tenantsList.subdomain')}</TableHead>
            <TableHead>{t('tenantsList.plan')}</TableHead>
            <TableHead>{t('tenantsList.status')}</TableHead>
            <TableHead>{t('tenantsList.created')}</TableHead>
            <TableHead>{t('tenantsList.lastActive')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.data?.tenants.map((tenant) => (
            <TableRow key={tenant.id} data-tenant={tenant.subdomain}>
              <TableCell>
                <Link
                  to="/tenants/$tenantId"
                  params={{ tenantId: tenant.id }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {tenant.name}
                </Link>
              </TableCell>
              <TableCell>{tenant.subdomain}</TableCell>
              <TableCell>{tenant.planKey}</TableCell>
              <TableCell>
                <StatusBadge status={tenant.status} />
              </TableCell>
              <TableCell>
                {tenant.createdAt ? date.format(new Date(tenant.createdAt)) : ''}
              </TableCell>
              <TableCell>{tenant.lastActiveDay ?? ''}</TableCell>
            </TableRow>
          ))}
          {list.data && list.data.tenants.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="text-center text-muted-foreground">
                {t('tenantsList.none')}
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>{t('tenantsList.total', { count: total })}</span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={address.cursor === undefined}
            onClick={() => goTo(undefined)}
          >
            {t('tenantsList.firstPage')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={nextCursor === null}
            onClick={() => goTo(nextCursor ?? undefined)}
          >
            {t('tenantsList.nextPage')}
          </Button>
        </div>
      </div>
    </div>
  );
}
