// The money actions of the staff. Each asks first in a dialog that says what will change; the
// confirmation is off while its call runs, and no call is sent again by itself.
import type { AdminContract } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
} from '@erp/ui';
import type { ContractRouterClient } from '@orpc/contract';
import { useMutation } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { api, issuesOf } from '../../api';
import { formatMinor } from '../credits/queries';
import type { ToastMessage } from '../operations/toast';
import {
  CHARGEABLE_CURRENCIES,
  isRefusal,
  parseAmount,
  parsePercent,
  percentText,
  refusalKey,
} from './queries';

export type Funds = Awaited<
  ReturnType<ContractRouterClient<AdminContract>['advertisingFunds']['funds']['get']>
>;
export type Notify = (message: Omit<ToastMessage, 'id'>) => void;

const SELECT_CLASS = 'h-9 rounded-md border border-input bg-background px-2 text-sm';

type ConfirmProps = {
  /** The text of the button that opens the dialog. */
  open: string;
  /** Its name for a screen reader, when the text alone does not say what it acts on. */
  name?: string;
  /** Nothing to do now: the button stays focusable and says why through `describedBy`. */
  off?: boolean;
  describedBy?: string | undefined;
  title: string;
  confirm: string;
  /** The fields hold something that can be sent. */
  ready: boolean;
  /**
   * The call with what the dialog shows now; answers the text of the toast. `requestId` is one id
   * from the opening of the dialog to its end, however often the button is pressed: what the server
   * books once for each id is booked once.
   */
  send: (requestId: string) => Promise<string>;
  /** Called when the dialog opens: fields start from the data as it is then. */
  onOpen?: () => void;
  /** Reads the page's data again, after every call. */
  reread: () => Promise<unknown>;
  notify: Notify;
  /** The dialog closed after an answer was lost and none that is clear came: it may be done. */
  onUnknown?: () => void;
  /**
   * `isLost`: an answer was lost, so the fields must stay as they were sent. The same id with other
   * values would book nothing and look like a success.
   */
  children: (error: unknown, isLost: boolean) => ReactNode;
};

export function ConfirmAction(props: ConfirmProps) {
  const { t } = useTranslation('admin');
  const [shown, setShown] = useState(false);
  const [requestId, setRequestId] = useState('');
  const [isLost, setIsLost] = useState(false);
  const running = useRef(false);
  // The content stays on the page while it fades out: from then on its button sends nothing.
  const closed = useRef(true);
  const show = (next: boolean) => {
    closed.current = !next;
    setShown(next);
  };
  const call = useMutation({
    mutationFn: (send: ConfirmProps['send']) => send(requestId),
    // Never held back while offline and sent later: the person decides again.
    networkMode: 'always',
    retry: false,
    onSuccess: async (text) => {
      await props.reread();
      show(false);
      props.notify({ kind: 'ok', text });
    },
    onError: async (error) => {
      if (!isRefusal(error)) setIsLost(true);
      await props.reread();
    },
    onSettled: () => {
      running.current = false;
    },
  });
  const change = (next: boolean) => {
    // A dialog that waits for its answer stays: closing it would offer the same action again.
    if (running.current || (next && props.off)) return;
    if (next) {
      call.reset();
      setRequestId(newId());
      setIsLost(false);
      props.onOpen?.();
    } else if (shown && isLost) {
      props.onUnknown?.();
    }
    show(next);
  };
  return (
    <Dialog open={shown} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="w-fit aria-disabled:opacity-50"
          aria-disabled={props.off || undefined}
          aria-describedby={props.describedBy}
          {...(props.name ? { 'aria-label': props.name } : {})}
        >
          {props.open}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t('common:close')}>
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription className="sr-only">{t('moneyPage.askFirst')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-sm">
          {props.children(call.error, isLost)}
          {call.isError ? (
            <p role="alert" className="m-0 text-sm text-destructive">
              {t(isRefusal(call.error) ? refusalKey(call.error) : 'moneyPage.refusal.noAnswer')}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => change(false)}>
            {t('moneyPage.cancel')}
          </Button>
          <Button
            type="button"
            data-slot="confirm"
            disabled={!props.ready || call.isPending || !shown}
            onClick={() => {
              // A second click before the button is drawn as off, or gone, sends nothing.
              if (running.current || closed.current) return;
              running.current = true;
              call.mutate(props.send);
            }}
          >
            {props.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A percentage as text, "not set" for null (which is not 0). */
export function usePercent() {
  const { t, i18n } = useTranslation('admin');
  return (bp: number | null) =>
    bp === null
      ? t('moneyPage.notSet')
      : t('moneyPage.pct', {
          value: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(
            bp / 100,
          ),
        });
}

/** Types a fee and confirms it, for a plan or for one workspace. */
export function FeeDialog(props: {
  open: string;
  name?: string;
  title: string;
  /** Whose fee it is, as the sentence names it. */
  subject: string;
  /** The fee now; null: not set. */
  current: number | null;
  /** The current fee is already the one set here, so the same value changes nothing. */
  isOwn: boolean;
  /** Answers the fee as the server has it now. */
  save: (feeBp: number) => Promise<{ feeBp: number | null }>;
  reread: () => Promise<unknown>;
  notify: Notify;
}) {
  const { t } = useTranslation('admin');
  const percent = usePercent();
  const [text, setText] = useState('');
  const bp = parsePercent(text);
  const ready = bp !== null && !(props.isOwn && bp === props.current);
  return (
    <ConfirmAction
      open={props.open}
      {...(props.name ? { name: props.name } : {})}
      title={props.title}
      confirm={t('moneyPage.fee.confirm')}
      ready={ready}
      onOpen={() => setText(props.current === null ? '' : percentText(props.current))}
      reread={props.reread}
      notify={props.notify}
      send={async () => {
        const { feeBp } = await props.save(bp as number);
        return t('moneyPage.fee.saved', { subject: props.subject, fee: percent(feeBp) });
      }}
    >
      {() => (
        <>
          <div className="flex flex-col gap-1">
            <Label htmlFor="money-fee">{t('moneyPage.fee.label')}</Label>
            <Input
              id="money-fee"
              className="w-32"
              inputMode="decimal"
              autoComplete="off"
              aria-describedby="money-fee-help"
              aria-invalid={text !== '' && bp === null}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <span id="money-fee-help" className="text-muted-foreground">
              {t('moneyPage.fee.help')}
            </span>
          </div>
          {ready ? (
            <p className="m-0 font-medium" data-slot="money-change">
              {t('moneyPage.fee.change', {
                subject: props.subject,
                old: percent(props.current),
                new: percent(bp),
              })}
            </p>
          ) : null}
          <p className="m-0 text-muted-foreground">{t('moneyPage.fee.untouched')}</p>
        </>
      )}
    </ConfirmAction>
  );
}

type TenantAction = {
  tenantId: string;
  workspace: string;
  funds: Funds;
  reread: () => Promise<unknown>;
  notify: Notify;
};

export function CorrectDialog({
  tenantId,
  workspace,
  funds,
  reread,
  notify,
  onUnknown,
}: TenantAction & { onUnknown: () => void }) {
  const { t, i18n } = useTranslation('admin');
  const [direction, setDirection] = useState<'up' | 'down'>('up');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [chosen, setChosen] = useState('');
  const currency = funds.currency ?? chosen;
  const minor = currency ? parseAmount(amount, currency, i18n.language) : null;
  const length = [...reason.trim()].length;
  const valid = minor !== null && minor > 0;
  const money = valid ? formatMinor(minor, currency, i18n.language) : '';
  return (
    <ConfirmAction
      open={t('moneyPage.correct.open')}
      title={t('moneyPage.correct.title', { name: workspace })}
      confirm={t('moneyPage.correct.confirm')}
      ready={valid && length >= 3 && length <= 500}
      onOpen={() => {
        setDirection('up');
        setAmount('');
        setReason('');
        setChosen('');
      }}
      reread={reread}
      notify={notify}
      onUnknown={onUnknown}
      send={async (requestId) => {
        const { leftMinor } = await api.advertisingFunds.funds.adjust(
          {
            tenantId,
            mediaMinor: direction === 'up' ? (minor as number) : -(minor as number),
            reason: reason.trim(),
            ...(funds.currency === null ? { currency } : {}),
          },
          { context: { requestId } },
        );
        return t('moneyPage.correct.done', {
          amount: formatMinor(leftMinor, currency, i18n.language),
        });
      }}
    >
      {(error, isLost) => {
        const wrongCurrency = issuesOf(error).some((issue) => issue.path === 'currency');
        // Someone else gave the workspace its currency meanwhile: the field is gone, the amount stays.
        const hasOther = wrongCurrency && funds.currency !== null;
        return (
          <>
            {funds.currency === null ? (
              <div className="flex flex-col gap-1">
                <Label htmlFor="money-currency">{t('moneyPage.correct.currency')}</Label>
                <select
                  id="money-currency"
                  disabled={isLost}
                  className={SELECT_CLASS}
                  required
                  aria-invalid={wrongCurrency}
                  aria-describedby={wrongCurrency ? 'money-currency-error' : undefined}
                  value={chosen}
                  onChange={(e) => setChosen(e.target.value)}
                >
                  <option value="">{t('moneyPage.correct.chooseCurrency')}</option>
                  {CHARGEABLE_CURRENCIES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
                {wrongCurrency ? (
                  <span id="money-currency-error" className="text-destructive">
                    {t('moneyPage.correct.currencyRefused')}
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-col gap-1">
              <Label htmlFor="money-direction">{t('moneyPage.correct.direction')}</Label>
              <select
                id="money-direction"
                disabled={isLost}
                className={SELECT_CLASS}
                value={direction}
                onChange={(e) => setDirection(e.target.value === 'down' ? 'down' : 'up')}
              >
                <option value="up">{t('moneyPage.correct.up')}</option>
                <option value="down">{t('moneyPage.correct.down')}</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="money-amount">
                {currency
                  ? t('moneyPage.correct.amountIn', { currency })
                  : t('moneyPage.correct.amount')}
              </Label>
              <Input
                id="money-amount"
                disabled={isLost}
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={amount !== '' && currency !== '' && !valid}
                aria-describedby={hasOther ? 'money-currency-error' : undefined}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              {hasOther ? (
                <span id="money-currency-error" className="text-destructive">
                  {t('moneyPage.correct.currencyNow', { currency })}
                </span>
              ) : null}
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="money-reason">{t('moneyPage.correct.reason')}</Label>
              <Input
                id="money-reason"
                disabled={isLost}
                autoComplete="off"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            {valid ? (
              <p className="m-0 font-medium" data-slot="money-change">
                {t(`moneyPage.correct.change.${direction}`, {
                  amount: money,
                  currency,
                  name: workspace,
                })}
              </p>
            ) : null}
            <p className="m-0 text-muted-foreground">
              {t(isLost ? 'moneyPage.correct.lost' : 'moneyPage.correct.ledgerOnly')}
            </p>
          </>
        );
      }}
    </ConfirmAction>
  );
}

/** `funds.refund`, from "Pay back what is left" and from "Try again" of a failed refund. */
export function PayBackDialog({
  tenantId,
  workspace,
  funds,
  reread,
  notify,
  open,
  name,
  off,
  describedBy,
}: TenantAction & { open: string; name?: string; off: boolean; describedBy?: string }) {
  const { t, i18n } = useTranslation('admin');
  const currency = funds.currency ?? '';
  const money = (minor: number) => formatMinor(minor, currency, i18n.language);
  return (
    <ConfirmAction
      open={open}
      {...(name ? { name } : {})}
      off={off}
      describedBy={describedBy}
      title={t('moneyPage.payBack.title', { name: workspace })}
      confirm={t('moneyPage.payBack.confirm')}
      ready
      reread={reread}
      notify={notify}
      send={async (requestId) => {
        const { refundMinor } = await api.advertisingFunds.funds.refund(
          { tenantId },
          { context: { requestId } },
        );
        return refundMinor === 0
          ? t('moneyPage.payBack.nothingNew')
          : t('moneyPage.payBack.done', { amount: money(refundMinor) });
      }}
    >
      {() => (
        <p className="m-0 font-medium" data-slot="money-change">
          {funds.refundableMinor === 0
            ? t('moneyPage.payBack.resend', { name: workspace })
            : t('moneyPage.payBack.change', {
                amount: money(funds.refundableMinor),
                currency,
                name: workspace,
              })}
        </p>
      )}
    </ConfirmAction>
  );
}
