// The confirm step of ending the subscription (TUI26): the last day, what happens then and to the
// data, all with the server's days. While the call runs nothing closes it, as `ConfirmChange`.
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
import { useRef } from 'react';
import { AfterEnd, type NextOffer } from './next-offer';

/** What the customer reads, held as it was when the dialog opened: that day is what is sent. */
export interface EndStep {
  endsAt: string;
  keptUntil: string | undefined;
  trial: boolean;
  debt: boolean;
  /** What the company could go on with after that day, and how many people are here now; absent: not said. */
  next?: { offer: NextOffer; used: number } | undefined;
}

export function EndDialog({
  step: asked,
  busy,
  onConfirm,
  onClose,
  onClosed,
}: {
  step: EndStep | undefined;
  busy: boolean;
  onConfirm: (step: EndStep) => void;
  onClose: () => void;
  /** Where the focus goes back to. */
  onClosed: () => void;
}) {
  const { t, i18n } = useTranslation('billing');
  // While it fades out it says what it said, not the same sentences without their days.
  const last = useRef(asked);
  if (asked) last.current = asked;
  const step = last.current;
  const day = (iso: string | undefined) =>
    iso
      ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso))
      : '';
  const date = day(step?.endsAt);
  const kept = day(step?.keptUntil);
  return (
    <Dialog open={asked !== undefined} onOpenChange={(open) => (open || busy ? null : onClose())}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[90svh] overflow-y-auto rtl:translate-x-[50%]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(step?.trial ? 'end.trialTitle' : 'end.title')}</DialogTitle>
          <DialogDescription>{t('end.help')}</DialogDescription>
        </DialogHeader>
        <ul className="m-0 flex list-disc flex-col gap-1 ps-5 text-sm">
          <li data-point="day">{t(step?.trial ? 'end.trialDay' : 'end.day', { date })}</li>
          <li data-point="access">{t('end.access')}</li>
          <li data-point="data">{kept ? t('end.data', { date: kept }) : t('end.dataNoDay')}</li>
          <li data-point="back">{t(kept ? 'end.back' : 'end.backNoDay')}</li>
          {step?.debt ? <li data-point="debt">{t('end.debt')}</li> : null}
          {step?.next ? (
            <li data-point="next">
              <AfterEnd {...step.next} />
            </li>
          ) : null}
        </ul>
        <p role="status" className="m-0 text-sm">
          {busy ? t('change.changing') : ''}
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
            variant="destructive"
            className="h-auto whitespace-normal max-md:min-h-11 aria-disabled:opacity-50"
            aria-disabled={busy || undefined}
            onClick={() => (asked ? onConfirm(asked) : null)}
          >
            {t(step?.trial ? 'end.trialConfirm' : 'end.confirm', { date })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
