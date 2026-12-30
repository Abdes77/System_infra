/**
 * What the administrators of a tenant are told about its advertising money (track TADY, Q41.525).
 * No message asks for money: advertising stops when the money runs out, and nothing is owed.
 */
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { currencyDigits } from '@erp/money';
import {
  ADVERTISING_FUNDS_ACTION_NEEDED,
  ADVERTISING_FUNDS_PAYMENT_FAILED,
  ADVERTISING_FUNDS_RENEWED,
} from '../../notifications/kinds.ts';
import { MAX_RECIPIENTS, type NotifyInput, notify } from '../../notifications/notify.ts';
import { tenantAdmins } from '../../tenant-admins.ts';
import type { ChargeRow } from './charges.ts';
import { changeFunds, type FundsDeps, fundsActor } from './deps.ts';
import { fundsText } from './text.ts';

export type FundsMessage = 'renewed' | 'payment_failed' | 'action_needed';

/** An amount in minor units as text, exact for every safe integer. */
function amountText(minor: number, currency: string): string {
  const digits = currencyDigits(currency);
  const all = String(minor).padStart(digits + 1, '0');
  const cut = all.length - digits;
  const decimal = digits === 0 ? all : `${all.slice(0, cut)}.${all.slice(cut)}`;
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(decimal as Intl.StringNumericLiteral);
}

const monthText = (month: string): string =>
  new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

/** Media, fee and tax apart, as on the invoice. */
function renewedText({ throughMonth, currency, ...charge }: ChargeRow): NotifyInput['text'] {
  const month = monthText(throughMonth);
  return {
    title: { en: fundsText('renewed.title', { month }) },
    body: {
      en: fundsText('renewed.body', {
        month,
        media: amountText(charge.mediaMinor, currency),
        fee: amountText(charge.feeMinor, currency),
        percent: String(charge.feeBp / 100),
        tax: amountText(charge.taxMinor ?? 0, currency),
      }),
    },
  };
}

function messageOf(kind: FundsMessage, charge: ChargeRow): Omit<NotifyInput, 'userIds'> {
  if (kind === 'renewed') {
    return {
      kind: ADVERTISING_FUNDS_RENEWED.key,
      subject: { chargeId: charge.id },
      text: renewedText(charge),
      dedupeKey: `ads-funds:renewed:${charge.throughMonth}`,
    };
  }
  const failed = {
    payment_failed: ADVERTISING_FUNDS_PAYMENT_FAILED,
    action_needed: ADVERTISING_FUNDS_ACTION_NEEDED,
  }[kind];
  return {
    kind: failed.key,
    subject: { chargeId: charge.id, code: charge.errorCode },
    dedupeKey: `ads-funds:${kind}:${charge.id}:${charge.tries}`,
  };
}

/** Whom a message goes to; read before the transaction that writes it. */
export async function fundsRecipients(
  tenantId: string,
  { auth }: Pick<FundsDeps, 'auth'>,
): Promise<string[]> {
  const admins = await tenantAdmins(tenantId, auth);
  // More than `notify` takes would undo the change that tells them.
  return admins.slice(0, MAX_RECIPIENTS).map(({ userId }) => userId);
}

/** Tells `userIds` in the caller's change, so that the message exists exactly when the change does. */
export async function tellFundsIn(
  tx: TenantWriteTx,
  kind: FundsMessage,
  charge: ChargeRow,
  userIds: string[],
): Promise<void> {
  await notify(tx, { ...messageOf(kind, charge), userIds });
}

/** Tells the administrators in a change of its own; a repeat tells nobody a second time. */
export async function tellFunds(
  db: TenantDb,
  kind: FundsMessage,
  charge: ChargeRow,
  deps: FundsDeps = {},
): Promise<void> {
  const userIds = await fundsRecipients(db.tenantId, deps);
  await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.told',
    apply: (tx) => tellFundsIn(tx, kind, charge, userIds),
    audit: () => ({ chargeId: charge.id, kind }),
  });
}
