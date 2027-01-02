// Ending the subscription and taking that back on `/billing` (TUI26), for the person who pays:
// "Keep the subscription" stands above the payment part, "End subscription" quiet at the end of the
// page. Both are lock-exempt on the server, so they are offered in a locked workspace too.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { EndSaid, useEndCall } from './end-call';
import { EndDialog, type EndStep } from './end-dialog';
import { type BillingStatus, cancelledOf, endableOf } from './end-state';

const toTitle = () => document.getElementById('billing-title')?.focus();

export function Subscription({
  status,
  children,
}: {
  status: BillingStatus;
  /** The payment part, between the two buttons. */
  children: ReactNode;
}) {
  const { t } = useTranslation('billing');
  const call = useEndCall();
  const [step, setStep] = useState<EndStep>();
  const endButton = useRef<HTMLButtonElement>(null);
  const endable = endableOf(status);
  const cancelled = cancelledOf(status);
  // A button that held the focus and is gone: the focus goes to the heading of the page.
  const shown = useRef({ endable, cancelled });
  useEffect(() => {
    const before = shown.current;
    shown.current = { endable, cancelled };
    if (!(before.endable && !endable) && !(before.cancelled && !cancelled)) return;
    const active = document.activeElement;
    if (!active?.isConnected || active === document.body) toTitle();
  }, [endable, cancelled]);

  const open = () => {
    if (!status.cancelEndsAt || call.busy) return;
    setStep({
      endsAt: status.cancelEndsAt,
      keptUntil: status.keptUntil,
      trial: status.state === 'trialing',
      debt: status.pastDueSince !== null,
      next: status.offerAfterEnd && { offer: status.offerAfterEnd, used: status.seats.used },
    });
  };
  const confirm = ({ endsAt }: EndStep) =>
    void call.send(
      'cancel',
      () => call.api.billing.cancel({ endsAt }),
      () => setStep(undefined),
    );
  const kind = call.outcome?.kind;

  return (
    <>
      {cancelled ? (
        <div className="flex flex-col items-start gap-2">
          <Button
            type="button"
            variant="outline"
            className="max-md:min-h-11 aria-disabled:opacity-50"
            aria-disabled={call.busy || undefined}
            onClick={() => void call.send('resume', () => call.api.billing.resume())}
          >
            {t('end.keep')}
          </Button>
        </div>
      ) : null}
      {kind === 'resume' ? <EndSaid call={call} status={status} /> : null}
      {children}
      {endable ? (
        <div className="flex flex-col items-start">
          <Button
            ref={endButton}
            type="button"
            variant="ghost"
            className="max-md:min-h-11"
            onClick={open}
          >
            {t(status.state === 'trialing' ? 'end.trialAction' : 'end.action')}
          </Button>
        </div>
      ) : null}
      {kind === 'cancel' ? <EndSaid call={call} status={status} /> : null}
      <EndDialog
        step={step}
        busy={call.busy}
        onConfirm={confirm}
        onClose={() => setStep(undefined)}
        onClosed={() => (endButton.current ? endButton.current.focus() : toTitle())}
      />
    </>
  );
}
