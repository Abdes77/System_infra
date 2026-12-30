// The fee on advertising money per plan (`fees.list`, `fees.setPlan`).
import { useTranslation } from '@erp/i18n';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { FeeDialog, type Notify, usePercent } from './actions';
import { feesQuery } from './queries';

export function FeesSection({ canMoney, notify }: { canMoney: boolean; notify: Notify }) {
  const { t } = useTranslation('admin');
  const percent = usePercent();
  const queryClient = useQueryClient();
  const fees = useQuery(feesQuery());
  const reread = () => queryClient.invalidateQueries({ queryKey: ['money'] });
  return (
    <section className="flex flex-col gap-3" data-slot="money-fees" aria-labelledby="money-fees">
      <h2 id="money-fees" className="m-0 text-lg font-semibold">
        {t('moneyPage.fees.title')}
      </h2>
      {fees.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('moneyPage.fees.failed')}
        </p>
      ) : !fees.data ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('common:loading')}
        </p>
      ) : fees.data.plans.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('moneyPage.fees.empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('moneyPage.fees.plan')}</TableHead>
              <TableHead className="text-end">{t('moneyPage.fees.fee')}</TableHead>
              {canMoney ? <TableHead>{t('moneyPage.fees.actions')}</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {fees.data.plans.map((plan) => (
              <TableRow key={plan.planKey} data-plan={plan.planKey}>
                <TableCell>{plan.planKey}</TableCell>
                <TableCell className="text-end tabular-nums" data-slot="plan-fee">
                  {percent(plan.feeBp)}
                </TableCell>
                {canMoney ? (
                  <TableCell>
                    <FeeDialog
                      open={t('moneyPage.fees.edit')}
                      name={t('moneyPage.fees.editName', { plan: plan.planKey })}
                      title={t('moneyPage.fees.editTitle', { plan: plan.planKey })}
                      subject={t('moneyPage.fees.subject', { plan: plan.planKey })}
                      current={plan.feeBp}
                      isOwn
                      save={(feeBp) =>
                        api.advertisingFunds.fees.setPlan({ planKey: plan.planKey, feeBp })
                      }
                      reread={reread}
                      notify={notify}
                    />
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
