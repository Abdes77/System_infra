// `/money`: advertising money for staff: the fee of each plan, the way to one workspace's money and
// the comparison with the invoices of the platforms. Needs `advertising.read` (without it nothing
// is asked for); changes need `advertising.money`, the search by name needs `tenants.read`.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { StatusBadge } from '../../views/tenants/list';
import { Toast, type ToastMessage } from '../operations/toast';
import type { Notify } from './actions';
import { CompareSection } from './compare';
import { FeesSection } from './fees';
import { searchQuery, useMoneyAccess } from './queries';

export function useToast(): { notify: Notify; toast: ReactNode } {
  const [message, setMessage] = useState<ToastMessage | null>(null);
  const counter = useRef(0);
  const notify = useCallback<Notify>((next) => {
    counter.current += 1;
    setMessage({ ...next, id: counter.current });
  }, []);
  const done = useCallback(() => setMessage(null), []);
  return { notify, toast: <Toast toast={message} onDone={done} /> };
}

/** What both money pages show while they may not yet, or never will, show money. */
export function Gate({ state }: { state: 'error' | 'loading' | 'denied' }) {
  const { t } = useTranslation('admin');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('moneyPage.title')}</h1>
      {state === 'loading' ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('common:loading')}
        </p>
      ) : (
        <p role="alert" className="m-0 text-sm">
          {t(state === 'denied' ? 'moneyPage.notAllowed' : 'moneyPage.failed')}
        </p>
      )}
    </div>
  );
}

export function MoneyPage() {
  const { t } = useTranslation('admin');
  const { state, canMoney, canTenants } = useMoneyAccess();
  const { notify, toast } = useToast();
  if (state !== 'ok') return <Gate state={state} />;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold">{t('moneyPage.title')}</h1>
      <FeesSection canMoney={canMoney} notify={notify} />
      {canTenants ? <FindByName /> : <FindById />}
      <CompareSection />
      {toast}
    </div>
  );
}

function Find({ children }: { children: ReactNode }) {
  const { t } = useTranslation('admin');
  return (
    <section className="flex flex-col gap-3" data-slot="money-find" aria-labelledby="money-find">
      <h2 id="money-find" className="m-0 text-lg font-semibold">
        {t('moneyPage.find.title')}
      </h2>
      {children}
    </section>
  );
}

function FindByName() {
  const { t } = useTranslation('admin');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const found = useQuery({ ...searchQuery(search), enabled: search !== '' });
  return (
    <Find>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(typed.trim());
        }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="money-search">{t('moneyPage.find.name')}</Label>
          <Input
            id="money-search"
            className="w-64"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <Button type="submit">{t('moneyPage.find.search')}</Button>
      </form>
      {search === '' ? null : found.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('moneyPage.find.failed')}
        </p>
      ) : !found.data ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('common:loading')}
        </p>
      ) : found.data.tenants.length === 0 ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('moneyPage.find.none')}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
          {found.data.tenants.map((tenant) => (
            <li key={tenant.id} className="flex flex-wrap items-center gap-2">
              <Link
                to="/money/$tenantId"
                params={{ tenantId: tenant.id }}
                className="font-medium underline underline-offset-4"
              >
                {tenant.name}
              </Link>
              <span className="text-muted-foreground">{tenant.subdomain}</span>
              <StatusBadge status={tenant.status} />
            </li>
          ))}
        </ul>
      )}
      {found.data?.nextCursor ? (
        <p className="m-0 text-sm text-muted-foreground">{t('moneyPage.find.more')}</p>
      ) : null}
    </Find>
  );
}

function FindById() {
  const { t } = useTranslation('admin');
  const router = useRouter();
  const [id, setId] = useState('');
  return (
    <Find>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const tenantId = id.trim();
          if (tenantId) router.history.push(`/money/${encodeURIComponent(tenantId)}`);
        }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="money-id">{t('moneyPage.find.id')}</Label>
          <Input
            id="money-id"
            className="w-80"
            autoComplete="off"
            value={id}
            onChange={(e) => setId(e.target.value)}
          />
        </div>
        <Button type="submit">{t('moneyPage.find.open')}</Button>
      </form>
    </Find>
  );
}
