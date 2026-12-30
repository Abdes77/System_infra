// `/billing-policies`: the rules for an overdue payment and an ended trial, as data. The table
// shows every policy, `default` first; the drawer creates one or changes one. Reads need
// `tenants.read`; saving needs `plans.write`, without it the drawer shows the fields disabled.
// There is no delete, because the server has none. This page is the pattern of the staff pages
// made of `views/page-parts.tsx`: the page holds the drawer, a component under `StaffPage` asks.
import type { BillingPolicy } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { EmptyBox, PageState, StaffPage, TableBox, useMay } from '../../views/page-parts';
import { PolicyForm } from './form';
import { policiesQuery } from './queries';

/** What the drawer shows: a policy, or null for a new one; `id` draws it anew at each opening. */
type Opened = { id: number; open: boolean; policy: BillingPolicy | null };

export function BillingPoliciesPage() {
  const { t } = useTranslation('admin');
  const canWrite = useMay('plans.write');
  const [opened, setOpened] = useState<Opened>({ id: 0, open: false, policy: null });
  const [said, setSaid] = useState('');
  const show = (policy: BillingPolicy | null) => {
    setSaid('');
    setOpened((last) => ({ id: last.id + 1, open: true, policy }));
  };
  const close = () => setOpened((last) => ({ ...last, open: false }));
  const create = () => show(null);
  return (
    <>
      <StaffPage
        title={t('policiesPage.title')}
        intro={t('policiesPage.intro')}
        permission="tenants.read"
        action={canWrite ? { label: t('policiesPage.create'), onSelect: create } : undefined}
        said={said}
      >
        <Policies canWrite={canWrite} onOpen={show} onCreate={create} />
      </StaffPage>
      {opened.id === 0 ? null : (
        <PolicyForm
          key={opened.id}
          open={opened.open}
          policy={opened.policy}
          canWrite={canWrite}
          onClose={close}
          onSaved={(policy) => {
            close();
            setSaid(t('policiesPage.saved', { name: policy.name }));
          }}
        />
      )}
    </>
  );
}

function Policies({
  canWrite,
  onOpen,
  onCreate,
}: {
  canWrite: boolean;
  onOpen: (policy: BillingPolicy) => void;
  onCreate: () => void;
}) {
  const { t, i18n } = useTranslation('admin');
  // The route has just loaded them, a failure included; "Try again" asks again.
  const policies = useQuery({ ...policiesQuery(), refetchOnMount: false, retryOnMount: false });
  const number = new Intl.NumberFormat(i18n.language);
  const days = (list: number[]) =>
    list.length === 0 ? t('policiesPage.noReminder') : list.map((n) => number.format(n)).join(', ');
  return (
    <PageState
      query={policies}
      loading={t('policiesPage.loading')}
      failed={t('policiesPage.failed')}
    >
      {({ policies: rows }) => (
        <>
          {canWrite ? null : (
            <p className="m-0 text-sm text-muted-foreground">{t('policiesPage.readOnly')}</p>
          )}
          <TableBox wide label={t('policiesPage.title')}>
            <Table data-slot="policies">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('policiesPage.name')}</TableHead>
                  <TableHead className="text-end">{t('policiesPage.graceDays')}</TableHead>
                  <TableHead className="text-end">{t('policiesPage.shutDays')}</TableHead>
                  <TableHead className="text-end">{t('policiesPage.trialReadonlyDays')}</TableHead>
                  <TableHead>{t('policiesPage.reminders')}</TableHead>
                  <TableHead>{t('policiesPage.plans')}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t('policiesPage.actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((policy) => (
                  <TableRow key={policy.key} data-policy={policy.key}>
                    <th scope="row" className="px-3 py-2 text-start align-middle">
                      <span className="block font-bold">{policy.name}</span>
                      <span className="block text-[13px] font-normal text-muted-foreground">
                        {policy.key}
                      </span>
                    </th>
                    <TableCell
                      data-label={t('policiesPage.graceDays')}
                      className="text-end tabular-nums"
                    >
                      {number.format(policy.graceDays)}
                    </TableCell>
                    <TableCell
                      data-label={t('policiesPage.shutDays')}
                      className="text-end tabular-nums"
                    >
                      {number.format(policy.shutDays)}
                    </TableCell>
                    <TableCell
                      data-label={t('policiesPage.trialReadonlyDays')}
                      className="text-end tabular-nums"
                    >
                      {number.format(policy.trialReadonlyDays)}
                    </TableCell>
                    <TableCell>
                      <span className="block">
                        {t('policiesPage.afterFailure', { days: days(policy.reminderDays) })}
                      </span>
                      <span className="block">
                        {t('policiesPage.beforeEnd', { days: days(policy.trialReminderDays) })}
                      </span>
                    </TableCell>
                    <TableCell
                      data-label={t('policiesPage.plans')}
                      className="min-w-40 whitespace-normal"
                    >
                      {policy.plans.length === 0
                        ? t('policiesPage.noPlans')
                        : policy.plans.join(', ')}
                    </TableCell>
                    <TableCell className="text-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={t(
                          canWrite ? 'policiesPage.changeName' : 'policiesPage.viewName',
                          {
                            name: policy.name,
                          },
                        )}
                        onClick={() => onOpen(policy)}
                      >
                        {t(canWrite ? 'policiesPage.change' : 'policiesPage.view')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableBox>
          {rows.some((policy) => policy.key !== 'default') ? null : (
            <EmptyBox
              title={t('policiesPage.emptyTitle')}
              text={t('policiesPage.emptyText')}
              action={
                canWrite ? { label: t('policiesPage.emptyAction'), onSelect: onCreate } : undefined
              }
            />
          )}
        </>
      )}
    </PageState>
  );
}
