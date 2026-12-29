// The refunds of a closed tenant that its deletion waits for: they were asked for, and nobody knows
// what became of them. The list is read on a button, for each reading leaves a row in the tenant's
// own log. Cancelling one asks for a reason; when the payment provider could not be asked, the
// server refuses it once and staff have to say that they looked there themselves.
import type { OpenRefund } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@erp/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode } from '../../api';

const MOST_REASON = 500;

const reasonOf = (error: unknown): unknown =>
  (error as { data?: { reason?: unknown } } | null)?.data?.reason;

const fieldsOf = (error: unknown): unknown[] => {
  const fields = (error as { data?: { fields?: unknown } } | null)?.data?.fields;
  return Array.isArray(fields) ? fields : [];
};

/** An amount in the smallest unit of its currency, in the words of the language. */
function money(amountMinor: number, currency: string, lang: string): string {
  const format = new Intl.NumberFormat(lang, { style: 'currency', currency });
  return format.format(amountMinor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

function CancelDialog(props: {
  tenantId: string;
  refund: OpenRefund;
  onClose: () => void;
  onDone: (outcome: 'cancelled' | 'settled' | 'settling') => void;
}) {
  const { tenantId, refund, onClose, onDone } = props;
  const { t, i18n } = useTranslation('admin');
  const [reason, setReason] = useState('');
  const [looked, setLooked] = useState(false);
  /** The provider has the refund, and nobody here can record that any more. */
  const [isMade, setIsMade] = useState(false);
  const cancel = useMutation({
    mutationFn: () =>
      api.payments.refunds.cancel({
        ...{ tenantId, refundId: refund.id, reason: reason.trim() },
        ...(looked ? { withoutProvider: true } : {}),
      }),
    onSuccess: ({ outcome }) => onDone(outcome),
    onError: (error) => setIsMade(fieldsOf(error).includes('cannot_settle')),
  });
  const unasked = reasonOf(cancel.error) === 'provider_unasked';
  // The box stays while a second try runs.
  const mustLook = unasked || looked;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent closeLabel={t('common:close')}>
        <DialogHeader>
          <DialogTitle>
            {t('refunds.cancelTitle', {
              amount: money(refund.amountMinor, refund.currency, i18n.language),
            })}
          </DialogTitle>
          <DialogDescription>{t('refunds.cancelDescription')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="refund-reason">{t('refunds.reason')}</Label>
          <Input
            id="refund-reason"
            value={reason}
            maxLength={MOST_REASON}
            autoComplete="off"
            onChange={(event) => setReason(event.target.value)}
          />
          {cancel.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {unasked
                ? t(isMade ? 'refunds.made' : 'refunds.unasked')
                : errorCode(cancel.error) === 'SIGNIN_REQUIRED'
                  ? t('refunds.signInAgain')
                  : t('refunds.cancelFailed')}
            </p>
          ) : null}
          {mustLook ? (
            <div className="flex items-center gap-2">
              <Checkbox
                id="refund-looked"
                checked={looked}
                onCheckedChange={(checked) => setLooked(checked === true)}
              />
              <Label htmlFor="refund-looked">
                {t(isMade ? 'refunds.madeSeen' : 'refunds.looked')}
              </Label>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('refunds.keep')}
          </Button>
          <Button
            variant="destructive"
            disabled={cancel.isPending || reason.trim() === '' || (unasked && !looked)}
            onClick={() => cancel.mutate()}
          >
            {t('refunds.cancelConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** For a closed tenant, and staff with `payments.refunds`. */
export function OpenRefunds({ tenantId }: { tenantId: string }) {
  const { t, i18n } = useTranslation('admin');
  const [chosen, setChosen] = useState<OpenRefund | null>(null);
  const [outcome, setOutcome] = useState<'cancelled' | 'settled' | 'settling' | null>(null);
  const list = useMutation({ mutationFn: () => api.payments.refunds.open({ tenantId }) });
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">{t('refunds.title')}</h2>
      <p className="text-sm text-muted-foreground">{t('refunds.description')}</p>
      <Button
        variant="outline"
        className="w-fit"
        disabled={list.isPending}
        onClick={() => {
          setOutcome(null);
          list.mutate();
        }}
      >
        {t('refunds.show')}
      </Button>
      {outcome ? <p role="status">{t(`refunds.outcome.${outcome}`)}</p> : null}
      {list.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('refunds.failed')}
        </p>
      ) : null}
      {list.data ? (
        list.data.total === 0 ? (
          <p>{t('refunds.none')}</p>
        ) : (
          <>
            <p>{t('refunds.total', { count: list.data.total })}</p>
            <ul className="flex flex-col gap-2">
              {list.data.refunds.map((refund) => (
                <li key={refund.id} className="flex flex-wrap items-center gap-3">
                  <span>{money(refund.amountMinor, refund.currency, i18n.language)}</span>
                  <span className="text-sm text-muted-foreground">
                    {t('refunds.asked', {
                      when: new Date(refund.askedAt).toLocaleString(i18n.language),
                    })}
                  </span>
                  {refund.code ? <code className="text-sm">{refund.code}</code> : null}
                  <Button variant="outline" size="sm" onClick={() => setChosen(refund)}>
                    {t('refunds.cancelOpen')}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )
      ) : null}
      {chosen ? (
        <CancelDialog
          tenantId={tenantId}
          refund={chosen}
          onClose={() => setChosen(null)}
          onDone={(done) => {
            setChosen(null);
            setOutcome(done);
            list.mutate();
          }}
        />
      ) : null}
    </section>
  );
}
