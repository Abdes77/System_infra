// The confirm step of a change of plan and seats (TUI08, QU08.9): what the server computed, shown
// with `formatMoney` and nothing else, and the plan and seats before and after. While a call runs
// nothing closes it, because nothing can stop a change on its way; its buttons stay focusable.
import { formatMoney } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import type { api } from '../../api';

export type Preview = Awaited<ReturnType<typeof api.billing.preview>>;

export interface Terms {
  planKey: string;
  seats: number;
}

export interface Step {
  /** What the preview was asked for, and what "Confirm" sends. */
  terms: Terms;
  preview: Preview;
  before: { plan: string; seats: number };
  after: { plan: string };
  /** What the figures rest on (`basisOf`): when it moved, they are fetched again. */
  basis: string;
  /** The plan after the change does not include everything there is now. */
  lacks: boolean;
  /**
   * Why these figures replaced older ones: those expired or no longer held, the amount did, or the
   * subscription was written while the change was on its way.
   */
  renewed: false | 'newFigures' | 'amountChanged' | 'changedMeanwhile';
}

export function ConfirmChange({
  step,
  busy,
  onConfirm,
  onClose,
  onClosed,
}: {
  step: Step | undefined;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** Where the focus goes back to. */
  onClosed: () => void;
}) {
  const { t, i18n } = useTranslation('billing');
  const money = (value: { amount: number; currency: string }) =>
    formatMoney({ amount: value.amount, currency: value.currency.toUpperCase() }, i18n.language);
  const rows: [string, string, string][] = step
    ? [
        ['planBefore', t('change.planBefore'), step.before.plan],
        ['planAfter', t('change.planAfter'), step.after.plan],
        ['seatsBefore', t('change.seatsBefore'), String(step.before.seats)],
        ['seatsAfter', t('change.seatsAfter'), String(step.terms.seats)],
        ['dueNow', t('change.dueNow'), money(step.preview.dueNow)],
        // `ends` is what the server says; an amount of 0 alone does not mean that. A credit then has
        // no next invoice to be taken off.
        ...(step.preview.credit
          ? [
              [
                'credit',
                t(step.preview.ends ? 'change.creditEnds' : 'change.credit'),
                money(step.preview.credit),
              ] as [string, string, string],
            ]
          : []),
        [
          'next',
          t(step.preview.ends ? 'change.lastInvoice' : 'change.next'),
          money(step.preview.next),
        ],
        [
          'nextDate',
          t(step.preview.ends ? 'change.endsOn' : 'change.nextDate'),
          new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
            new Date(step.preview.next.at),
          ),
        ],
      ]
    : [];
  return (
    <Dialog open={step !== undefined} onOpenChange={(open) => (open || busy ? null : onClose())}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[90svh] overflow-y-auto rtl:translate-x-[50%]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('change.confirmTitle')}</DialogTitle>
          <DialogDescription>{t('change.confirmHelp')}</DialogDescription>
        </DialogHeader>
        <dl className="m-0 flex flex-col gap-1 text-sm">
          {rows.map(([key, label, value]) => (
            <div key={key} data-row={key} className="flex flex-wrap justify-between gap-x-4">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="m-0 font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {step?.preview.ends ? <p className="m-0 text-sm">{t('change.ends')}</p> : null}
        {step?.preview.openInvoice ? (
          <p data-slot="open-invoice" className="m-0 text-sm font-medium">
            {t('change.openInvoice')}
          </p>
        ) : null}
        <p className="m-0 text-sm text-muted-foreground">{t('change.tax')}</p>
        {step?.lacks ? (
          <p data-slot="plan-lacks" className="m-0 text-sm">
            {t('change.lacks')}
          </p>
        ) : null}
        <p role="status" className="m-0 text-sm">
          {busy ? t('change.changing') : step?.renewed ? t(`change.${step.renewed}`) : ''}
        </p>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="max-md:min-h-11 aria-disabled:opacity-50"
            aria-disabled={busy || undefined}
            onClick={() => (busy ? null : onClose())}
          >
            {t('page.cancel')}
          </Button>
          <Button
            type="button"
            className="max-md:min-h-11 aria-disabled:opacity-50"
            aria-disabled={busy || undefined}
            onClick={onConfirm}
          >
            {t('change.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
