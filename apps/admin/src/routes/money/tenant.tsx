// `/money/<tenant id>`: the advertising money of one workspace (`funds.get`, `funds.list`) with the
// actions of `advertising.money`. A workspace that is closed or has the feature off is shown like
// any other: its money still has to go back.
import { useTranslation } from '@erp/i18n';
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { api, errorCode, tenantQuery } from '../../api';
import { StatusBadge } from '../../views/tenants/list';
import { formatMinor, when } from '../credits/queries';
import {
  ConfirmAction,
  CorrectDialog,
  FeeDialog,
  type Funds,
  type Notify,
  PayBackDialog,
  usePercent,
} from './actions';
import { Gate, useToast } from './page';
import { feesQuery, fundsQuery, ledgerQuery, useMoneyAccess } from './queries';

export function MoneyTenantPage({ tenantId }: { tenantId: string }) {
  const { state, canMoney, canTenants } = useMoneyAccess();
  if (state !== 'ok') return <Gate state={state} />;
  return <Workspace tenantId={tenantId} canMoney={canMoney} canTenants={canTenants} />;
}

function Workspace({
  tenantId,
  canMoney,
  canTenants,
}: {
  tenantId: string;
  canMoney: boolean;
  canTenants: boolean;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const { notify, toast } = useToast();
  const funds = useQuery(fundsQuery(tenantId));
  const tenant = useQuery({ ...tenantQuery(tenantId), enabled: canTenants });
  const [unknown, setUnknown] = useState(false);
  const workspace = tenant.data?.name ?? tenantId;
  const reread = () => queryClient.invalidateQueries({ queryKey: ['money', 'tenant', tenantId] });

  const back = (
    <Link to="/money" className="text-sm text-muted-foreground hover:text-foreground">
      {t('moneyPage.back')}
    </Link>
  );
  if (funds.isError && !funds.data) {
    const code = errorCode(funds.error);
    return (
      <div className="flex flex-col gap-4">
        {back}
        <h1 className="text-xl font-semibold">{t('moneyPage.title')}</h1>
        <p role="alert" className="m-0 text-sm text-destructive">
          {t(
            code === 'NOT_FOUND' || code === 'VALIDATION'
              ? 'moneyPage.refusal.notFound'
              : 'moneyPage.failed',
          )}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6" data-slot="money-tenant">
      <div className="flex flex-col gap-1">
        {back}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="m-0 text-xl font-semibold break-all">
            {t('moneyPage.tenantTitle', { name: workspace })}
          </h1>
          {tenant.data ? <StatusBadge status={tenant.data.status} /> : null}
        </div>
      </div>
      {unknown ? (
        <p role="alert" data-slot="money-unknown" className="m-0 text-sm text-destructive">
          {t('moneyPage.correct.unknown')}
        </p>
      ) : null}
      {funds.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('moneyPage.stale')}
        </p>
      ) : null}
      {!funds.data ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('common:loading')}
        </p>
      ) : (
        <>
          <Alarms funds={funds.data} />
          <Budget
            tenantId={tenantId}
            workspace={workspace}
            planKey={tenant.data?.planKey}
            funds={funds.data}
            canMoney={canMoney}
            reread={reread}
            notify={notify}
          />
          {canMoney ? (
            <div className="flex flex-wrap items-center gap-3" data-slot="money-actions">
              <CorrectDialog
                tenantId={tenantId}
                workspace={workspace}
                funds={funds.data}
                reread={() => reread()}
                notify={(message) => {
                  setUnknown(false);
                  notify(message);
                }}
                onUnknown={() => setUnknown(true)}
              />
              <PayBackDialog
                tenantId={tenantId}
                workspace={workspace}
                funds={funds.data}
                reread={reread}
                notify={notify}
                open={t('moneyPage.payBack.open')}
                off={!canPayBack(funds.data)}
                {...(canPayBack(funds.data) ? {} : { describedBy: 'money-nothing' })}
              />
              {canPayBack(funds.data) ? null : (
                <span id="money-nothing" className="text-sm text-muted-foreground">
                  {t('moneyPage.payBack.nothing')}
                </span>
              )}
            </div>
          ) : null}
          <Totals funds={funds.data} />
          <Charges funds={funds.data} />
          <Refunds
            tenantId={tenantId}
            workspace={workspace}
            funds={funds.data}
            canMoney={canMoney}
            reread={reread}
            notify={notify}
          />
        </>
      )}
      <Ledger tenantId={tenantId} />
      {toast}
    </div>
  );
}

/** `funds.refund` pays what is refundable, and sends a refund whose answer was lost again. */
const canPayBack = (funds: Funds): boolean =>
  funds.refundableMinor > 0 || funds.refunds.some((refund) => refund.state === 'sending');

function Fact({ label, name, children }: { label: string; name: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5" data-fact={name}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3" data-slot={id} aria-labelledby={id}>
      <h2 id={id} className="m-0 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** What the money code told staff of an invoice, while it stands; nothing when all is right. */
function Alarms({ funds }: { funds: Funds }) {
  const { t } = useTranslation('admin');
  if (funds.alarms.length === 0) return null;
  return (
    <Section id="money-alarms" title={t('moneyPage.alarms.title')}>
      <ul className="m-0 flex list-none flex-col gap-3 p-0 text-sm">
        {funds.alarms.map(({ code, invoiceId }) => (
          <li key={`${code}:${invoiceId}`} data-alarm={code} className="flex flex-col gap-0.5">
            <span className="text-destructive">{t(`moneyPage.alarms.code.${code}`)}</span>
            <span className="break-all text-muted-foreground">
              {t('moneyPage.alarms.invoice', { invoice: invoiceId })}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function useMoney() {
  const { t, i18n } = useTranslation('admin');
  return (minor: number | null, currency: string | null) =>
    minor === null ? t('moneyPage.none') : formatMinor(minor, currency ?? '', i18n.language);
}

function Budget({
  tenantId,
  workspace,
  planKey,
  funds,
  canMoney,
  reread,
  notify,
}: {
  tenantId: string;
  workspace: string;
  planKey: string | undefined;
  funds: Funds;
  canMoney: boolean;
  reread: () => Promise<unknown>;
  notify: Notify;
}) {
  const { t, i18n } = useTranslation('admin');
  const money = useMoney();
  const percent = usePercent();
  // Only for the question "back to the plan's fee", which names the fee that will hold.
  const fees = useQuery({ ...feesQuery(), enabled: canMoney && funds.feeSource === 'tenant' });
  const plan = fees.data?.plans.find((row) => row.planKey === planKey);
  const planFee = plan ? percent(plan.feeBp) : t('moneyPage.fee.ofPlan');
  const subject = t('moneyPage.fee.subject', { name: workspace });
  const time = (iso: string | null) => (iso ? when(iso, i18n.language) : t('moneyPage.none'));
  return (
    <Section id="money-budget" title={t('moneyPage.budget.title')}>
      <dl className="m-0 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Fact name="budget" label={t('moneyPage.budget.now')}>
          {money(funds.budgetMinor, funds.currency)}
        </Fact>
        <Fact name="wanted" label={t('moneyPage.budget.wanted')}>
          {money(funds.wantedMinor, funds.currency)}
        </Fact>
        <Fact name="next" label={t('moneyPage.budget.next')}>
          {funds.nextFrom
            ? t('moneyPage.budget.nextFrom', {
                amount: money(funds.nextBudgetMinor, funds.currency),
                month: funds.nextFrom,
              })
            : t('moneyPage.none')}
        </Fact>
        <Fact name="currency" label={t('moneyPage.budget.currency')}>
          {funds.currency ?? t('moneyPage.none')}
        </Fact>
        <Fact name="fee-rate" label={t('moneyPage.budget.fee')}>
          {funds.feeSource
            ? t(`moneyPage.budget.feeFrom.${funds.feeSource}`, { fee: percent(funds.feeBp) })
            : percent(funds.feeBp)}
        </Fact>
        <Fact name="agreed" label={t('moneyPage.budget.agreed')}>
          {time(funds.agreedAt)}
        </Fact>
        <Fact name="renewal" label={t('moneyPage.budget.renewal')}>
          {funds.stoppedAt
            ? t('moneyPage.budget.stopped', { time: time(funds.stoppedAt) })
            : t(funds.renew ? 'moneyPage.budget.renews' : 'moneyPage.budget.noRenewal')}
        </Fact>
        <Fact name="refund-after" label={t('moneyPage.budget.refundAfter')}>
          {time(funds.refundAfter)}
        </Fact>
      </dl>
      {canMoney ? (
        <div className="flex flex-wrap items-center gap-3">
          <FeeDialog
            open={t('moneyPage.fee.edit')}
            title={t('moneyPage.fee.title', { name: workspace })}
            subject={subject}
            current={funds.feeBp}
            isOwn={funds.feeSource === 'tenant'}
            save={(feeBp) => api.advertisingFunds.fees.setTenant({ tenantId, feeBp })}
            reread={reread}
            notify={notify}
          />
          <ConfirmAction
            open={t('moneyPage.fee.back')}
            off={funds.feeSource !== 'tenant'}
            title={t('moneyPage.fee.backTitle', { name: workspace })}
            confirm={t('moneyPage.fee.back')}
            ready
            reread={reread}
            notify={notify}
            send={async () => {
              await api.advertisingFunds.fees.setTenant({ tenantId, feeBp: null });
              return t('moneyPage.fee.backDone', { name: workspace });
            }}
          >
            {() => (
              <p className="m-0 font-medium" data-slot="money-change">
                {t('moneyPage.fee.change', { subject, old: percent(funds.feeBp), new: planFee })}
              </p>
            )}
          </ConfirmAction>
        </div>
      ) : null}
    </Section>
  );
}

function Totals({ funds }: { funds: Funds }) {
  const { t } = useTranslation('admin');
  const money = useMoney();
  const { ledger } = funds;
  const rows = ['received', 'spent', 'left', 'absorbed', 'fee', 'tax'] as const;
  return (
    <Section id="money-totals" title={t('moneyPage.totals.title')}>
      {ledger.currency === null ? (
        <p className="m-0 text-sm text-muted-foreground">{t('moneyPage.totals.empty')}</p>
      ) : (
        <dl className="m-0 grid gap-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
          {rows.map((key) => (
            <Fact key={key} name={key} label={t(`moneyPage.totals.${key}`)}>
              {money(ledger[`${key}Minor`], ledger.currency)}
            </Fact>
          ))}
        </dl>
      )}
    </Section>
  );
}

const LONG = 'whitespace-normal break-all';

function Charges({ funds }: { funds: Funds }) {
  const { t, i18n } = useTranslation('admin');
  const money = useMoney();
  const percent = usePercent();
  return (
    <Section id="money-charges" title={t('moneyPage.charges.title')}>
      {funds.charges.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('moneyPage.charges.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('moneyPage.charges.created')}</TableHead>
              <TableHead>{t('moneyPage.charges.state')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.charges.budget')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.charges.parts')}</TableHead>
              <TableHead>{t('moneyPage.charges.tries')}</TableHead>
              <TableHead>{t('moneyPage.charges.invoice')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {funds.charges.map((charge) => (
              <TableRow key={charge.id} data-charge={charge.id}>
                <TableCell className="whitespace-normal">
                  {when(charge.createdAt, i18n.language)}
                </TableCell>
                <TableCell className="whitespace-normal">
                  <span className="block font-medium">
                    {t(`moneyPage.charges.purpose.${charge.purpose}`)}
                    {' · '}
                    {t(`moneyPage.charges.stateName.${charge.state}`)}
                  </span>
                  <span className="block">
                    {t('moneyPage.charges.through', { month: charge.throughMonth })}
                  </span>
                </TableCell>
                <TableCell className="text-end">
                  {money(charge.budgetMinor, charge.currency)}
                </TableCell>
                <TableCell className="text-end whitespace-normal">
                  <span className="block">
                    {t('moneyPage.charges.media', {
                      amount: money(charge.mediaMinor, charge.currency),
                    })}
                  </span>
                  <span className="block">
                    {t('moneyPage.charges.fee', {
                      amount: money(charge.feeMinor, charge.currency),
                      fee: percent(charge.feeBp),
                    })}
                  </span>
                  <span className="block">
                    {charge.taxMinor === null
                      ? t('moneyPage.charges.noTax')
                      : t('moneyPage.charges.tax', {
                          amount: money(charge.taxMinor, charge.currency),
                        })}
                  </span>
                </TableCell>
                <TableCell className="whitespace-normal">
                  <span className="block">
                    {t('moneyPage.charges.triesSoFar', { count: charge.tries })}
                  </span>
                  {charge.nextAt ? (
                    <span className="block">
                      {t('moneyPage.charges.next', { time: when(charge.nextAt, i18n.language) })}
                    </span>
                  ) : null}
                  {charge.errorCode ? (
                    <span className="block text-destructive">
                      {t('moneyPage.code', { code: charge.errorCode })}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className={LONG}>
                  {charge.stripeInvoiceId ?? t('moneyPage.none')}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function Refunds({
  tenantId,
  workspace,
  funds,
  canMoney,
  reread,
  notify,
}: {
  tenantId: string;
  workspace: string;
  funds: Funds;
  canMoney: boolean;
  reread: () => Promise<unknown>;
  notify: Notify;
}) {
  const { t, i18n } = useTranslation('admin');
  const money = useMoney();
  const noneLeft = funds.refundableMinor === 0;
  return (
    <Section id="money-refunds" title={t('moneyPage.refunds.title')}>
      {funds.refunds.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('moneyPage.refunds.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('moneyPage.refunds.created')}</TableHead>
              <TableHead>{t('moneyPage.refunds.state')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.refunds.parts')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.refunds.goes')}</TableHead>
              <TableHead>{t('moneyPage.refunds.stripe')}</TableHead>
              {canMoney ? <TableHead>{t('moneyPage.refunds.actions')}</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {funds.refunds.map((refund) => {
              const amount = (minor: number) => money(minor, refund.currency);
              const time = when(refund.createdAt, i18n.language);
              return (
                <TableRow key={refund.id} data-refund={refund.id} data-state={refund.state}>
                  <TableCell className="whitespace-normal">{time}</TableCell>
                  <TableCell className="whitespace-normal">
                    <span className="block font-medium">
                      {t(`moneyPage.refunds.stateName.${refund.state}`)}
                    </span>
                    <span className="block">
                      {t(`moneyPage.refunds.cause.${refund.cause}`)}
                      {' · '}
                      {t(`moneyPage.refunds.via.${refund.via}`)}
                    </span>
                    {refund.errorCode ? (
                      <span className="block text-destructive">
                        {t('moneyPage.code', { code: refund.errorCode })}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-end whitespace-normal">
                    <span className="block">
                      {t('moneyPage.charges.media', { amount: amount(refund.mediaMinor) })}
                    </span>
                    <span className="block">
                      {t('moneyPage.refunds.fee', { amount: amount(refund.feeMinor) })}
                    </span>
                    <span className="block">
                      {t('moneyPage.charges.tax', { amount: amount(refund.taxMinor) })}
                    </span>
                  </TableCell>
                  <TableCell className="text-end whitespace-normal">
                    <span className="block">
                      {t('moneyPage.refunds.card', { amount: amount(refund.refundMinor) })}
                    </span>
                    <span className="block">
                      {t('moneyPage.refunds.balance', { amount: amount(refund.creditMinor) })}
                    </span>
                  </TableCell>
                  <TableCell className={LONG}>
                    <span className="block">{refund.stripeCreditNoteId}</span>
                    <span className="block">{refund.stripeRefundId}</span>
                  </TableCell>
                  {canMoney ? (
                    <TableCell className="whitespace-normal">
                      {refund.state === 'failed' ? (
                        <>
                          <PayBackDialog
                            tenantId={tenantId}
                            workspace={workspace}
                            funds={funds}
                            reread={reread}
                            notify={notify}
                            open={t('moneyPage.refunds.again')}
                            name={t('moneyPage.refunds.againName', {
                              amount: amount(refund.mediaMinor),
                              time,
                            })}
                            off={noneLeft}
                            {...(noneLeft ? { describedBy: `again-${refund.id}` } : {})}
                          />
                          {noneLeft ? (
                            <span id={`again-${refund.id}`} className="block text-muted-foreground">
                              {t('moneyPage.refunds.nothingWaits')}
                            </span>
                          ) : null}
                        </>
                      ) : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function Ledger({ tenantId }: { tenantId: string }) {
  const { t, i18n } = useTranslation('admin');
  const money = useMoney();
  const ledger = useInfiniteQuery(ledgerQuery(tenantId));
  const rows = ledger.data?.pages.flatMap((page) => page.rows) ?? [];
  return (
    <Section id="money-ledger" title={t('moneyPage.ledger.title')}>
      {ledger.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('moneyPage.ledger.failed')}
        </p>
      ) : null}
      {!ledger.data ? (
        ledger.isError ? null : (
          <p role="status" className="m-0 text-sm text-muted-foreground">
            {t('common:loading')}
          </p>
        )
      ) : rows.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('moneyPage.ledger.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('moneyPage.ledger.booked')}</TableHead>
              <TableHead>{t('moneyPage.ledger.day')}</TableHead>
              <TableHead>{t('moneyPage.ledger.kind')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.ledger.media')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.ledger.fee')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.ledger.tax')}</TableHead>
              <TableHead>{t('moneyPage.ledger.account')}</TableHead>
              <TableHead>{t('moneyPage.ledger.note')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} data-row={row.id}>
                <TableCell className="whitespace-normal">
                  {when(row.createdAt, i18n.language)}
                </TableCell>
                <TableCell>{row.day}</TableCell>
                <TableCell data-slot="kind">
                  {row.isMarker
                    ? t('moneyPage.ledger.marker')
                    : t(`moneyPage.kind.${row.kind}`, { defaultValue: row.kind })}
                </TableCell>
                <TableCell className="text-end">{money(row.mediaMinor, row.currency)}</TableCell>
                <TableCell className="text-end">{money(row.feeMinor, row.currency)}</TableCell>
                <TableCell className="text-end">{money(row.taxMinor, row.currency)}</TableCell>
                <TableCell className={LONG}>{row.accountId}</TableCell>
                <TableCell className="whitespace-normal break-words">{row.note}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {ledger.hasNextPage ? (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={ledger.isFetchingNextPage}
          onClick={() => ledger.fetchNextPage()}
        >
          {t('moneyPage.loadMore')}
        </Button>
      ) : null}
    </Section>
  );
}
