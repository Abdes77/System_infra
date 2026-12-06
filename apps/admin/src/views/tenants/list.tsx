// `/tenants`: every tenant with search and paging; the staff members who may write also see the
// button that creates one.
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { meQuery, PAGE_SIZE, tenantsQuery } from '../../api';
import { CreateTenant } from './create';

export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation('admin');
  return (
    <Badge variant={status === 'active' ? 'default' : 'secondary'}>
      {t(`status.${status}`, { defaultValue: status })}
    </Badge>
  );
}

export function TenantsPage() {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const list = useQuery({
    ...tenantsQuery(search.trim(), page),
    placeholderData: keepPreviousData,
  });
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const canCreate = me.data?.permissions.includes('tenants.write') === true;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('tenants')}</h1>
        {canCreate ? <CreateTenant /> : null}
      </div>
      <Input
        type="search"
        aria-label={t('tenantsList.search')}
        placeholder={t('tenantsList.search')}
        className="max-w-sm"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(0);
        }}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('tenantsList.name')}</TableHead>
            <TableHead>{t('tenantsList.subdomain')}</TableHead>
            <TableHead>{t('tenantsList.plan')}</TableHead>
            <TableHead>{t('tenantsList.status')}</TableHead>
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
            </TableRow>
          ))}
          {list.data && list.data.tenants.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-center text-muted-foreground">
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
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            {t('tenantsList.previous')}
          </Button>
          <span>{t('tenantsList.page', { page: page + 1, pages })}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={page + 1 >= pages}
            onClick={() => setPage((p) => p + 1)}
          >
            {t('tenantsList.next')}
          </Button>
        </div>
      </div>
    </div>
  );
}
