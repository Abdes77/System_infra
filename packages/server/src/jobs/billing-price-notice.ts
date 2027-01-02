// The job `billing.price-notice` (Q42.304, track TOF3): a company is told by mail of another price of its plan
// that staff gave it, before anything changes at Stripe, or that the price it was told of does not come. The
// billing sweep (`../billing/price-grant.ts`) reads what the company pays now, writes one change of the company
// with the event `billing.price_notice`, and this job mails it. When that did not work the sweep calls
// `sendPriceNotice` itself an hour later, without another change: the log of the company says it once.
//
// The order is fixed: the row is read again (`tenant_price_telling`, which also says and stores from when a
// higher price may count; no answer: nothing is to be told any more), every mail goes out, and only then is the
// row told (`tenant_price_told`). While a mail fails, or there is nobody to write to, nothing is told, so nothing
// changes at Stripe, and staff get the alert `billing_price_untold`.
//
// One mail for a row, the subscription it is meant for and a person, however often this runs: the key. A company
// that was told of a price for the day it buys, and then buys at another one, is told again of its subscription.
// Who is told is who every billing mail goes to (./billing-notice.ts): the person responsible for payment while a
// member, else the administrators.
import {
  type PaidPrice,
  type PlatformApi,
  platformApi,
  type TenantPriceRow,
  type TenantRuntime,
} from '@erp/db';
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { EmailSendError, sendEmail } from '../adapters/email.ts';
import { createAuth, listTenantMembers } from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import type { ClientAuth } from '../auth/types.ts';
import { SEATED_STATUSES, storedSubscription } from '../billing/store.ts';
import { type MailPrice, type PriceChangeMailKind, priceChangeMessage } from '../emails/index.ts';
import { type TenantAdmin, tenantAdmins } from '../tenant-admins.ts';
import { BILLING_PAGE_PATH } from './billing-notice.ts';
import { TenantLinkError, tenantLink } from './tenant-link.ts';

export const BILLING_PRICE_NOTICE_JOB = 'billing.price-notice';
/** The topic of the event the sweep writes with its change. */
export const BILLING_PRICE_NOTICE_TOPIC = 'billing.price_notice';
/** The language of the mail: no tenant stores one yet (`./billing-notice.ts`). */
const MAIL_LANG = 'en';

/** What a company is to be told of. */
export interface PriceNotice {
  /** The row of `platform.tenant_prices`. */
  grantId: string;
  /** The subscription the mail speaks of; null: the company has none. */
  subscriptionId: string | null;
  /** `new`: of the price of the row. `back`: that it does not come. */
  what: 'new' | 'back';
  /** What it pays or holds now; null: none, or it cannot be said. */
  paid: PaidPrice | null;
  /** The users it pays for; null: it has no subscription. */
  users: number | null;
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 256;

function paidOf(value: unknown): PaidPrice | null {
  if (!value || typeof value !== 'object') return null;
  const { amountMinor, currency, interval, tax } = value as Record<string, unknown>;
  if (!isText(currency) || !isText(interval) || !isText(tax)) return null;
  const amount = Number.isSafeInteger(amountMinor) ? (amountMinor as number) : null;
  return { amountMinor: amount, currency, interval, tax };
}

/** The notice of an event's payload; null when it is none (nothing is done then). */
export function priceNoticeOf(payload: unknown): PriceNotice | null {
  if (!payload || typeof payload !== 'object') return null;
  const { grantId, subscriptionId, what, paid, users } = payload as Record<string, unknown>;
  if (!isText(grantId) || !UUID.test(grantId)) return null;
  if (what !== 'new' && what !== 'back') return null;
  if (subscriptionId !== null && !isText(subscriptionId)) return null;
  return {
    grantId,
    subscriptionId,
    what,
    paid: paidOf(paid),
    users: Number.isSafeInteger(users) ? (users as number) : null,
  };
}

/** The idempotency key of one person's mail. */
export const priceMailKey = (notice: PriceNotice, userId: string): string =>
  `price-change:${notice.grantId}:${notice.what === 'back' ? 'back' : (notice.subscriptionId ?? 'none')}:${userId}`;

/** A price as the mail says it; null when it cannot be said. */
function mailPriceOf(paid: PaidPrice | null): MailPrice | null {
  const interval = paid?.interval === 'month' || paid?.interval === 'year' ? paid.interval : null;
  if (!paid || paid.amountMinor === null || !interval) return null;
  const tax = paid.tax === 'inclusive' || paid.tax === 'exclusive' ? paid.tax : 'unspecified';
  return { amountMinor: paid.amountMinor, currency: paid.currency, interval, tax };
}

async function recipientsOf(
  tenantId: string,
  { billingUserId }: TenantRuntime,
  auth: ClientAuth | undefined,
): Promise<TenantAdmin[]> {
  if (billingUserId) {
    const members = await listTenantMembers(tenantId, auth);
    const person = members.find((m) => m.userId === billingUserId);
    if (person?.email) return [{ userId: person.userId, email: person.email, name: person.name }];
  }
  return (await tenantAdmins(tenantId, auth)).filter((a) => a.email);
}

/** The billing page on the tenant's host; null when no host resolves to it. */
async function linkOf(tenantId: string, auth: ClientAuth | undefined): Promise<string | null> {
  try {
    return await tenantLink(tenantId, BILLING_PAGE_PATH, auth);
  } catch (error) {
    if (error instanceof TenantLinkError) return null;
    throw error;
  }
}

/** By our row the subscription runs, and goes on after its present period: then a price is told. */
async function goesOn(subscriptionId: string): Promise<boolean> {
  const sub = await storedSubscription(subscriptionId);
  if (!sub || !(SEATED_STATUSES as readonly string[]).includes(sub.status)) return false;
  const ends =
    sub.cancelAtPeriodEnd || (sub.cancelAt && sub.periodEnd && sub.cancelAt <= sub.periodEnd);
  return !ends;
}

/**
 * Its period is over within the hour: "from your next bill" may not come true any more. The sweep does not
 * begin with such a mail (`LEFT_FOR_NEXT_BILL_MS`), but a job can have waited.
 */
async function endsSoon(subscriptionId: string): Promise<boolean> {
  const left = ((await storedSubscription(subscriptionId))?.periodEnd?.getTime() ?? 0) - Date.now();
  return left > 0 && left < 60 * 60 * 1000;
}

/** What the mail says besides the prices. Null: nothing is to be told any more, or not now. */
async function sayingOf(
  platform: PlatformApi,
  tenantId: string,
  notice: PriceNotice,
  row: TenantPriceRow,
): Promise<{ kind: PriceChangeMailKind; from: Date | null; replaces: Date | null } | null> {
  const { grantId, subscriptionId, what, paid } = notice;
  if (what === 'back') {
    return row.backDue ? { kind: 'back', from: null, replaces: row.toldAt } : null;
  }
  if (subscriptionId !== null && !(await goesOn(subscriptionId))) return null;
  const told = await platform.tenant_price_telling(tenantId, grantId, subscriptionId, paid);
  if (!told) return null;
  const { notBefore: from } = told;
  if (subscriptionId !== null && !from && (await endsSoon(subscriptionId))) return null;
  const kind = subscriptionId === null ? 'buy' : from ? 'later' : 'next_bill';
  return { kind, from, replaces: row.replacesToldAt };
}

export interface SendPriceNoticeOptions {
  /** The sign-in instance whose store holds the members (default: shared). */
  auth?: ClientAuth;
  /** The platform functions; default `platformApi()`. */
  platform?: PlatformApi;
}
/** `mailed`: to everybody, and noted. `lapsed`: it is not to be told any more. `none`: there is nobody. */
export type PriceNoticeOutcome = 'mailed' | 'lapsed' | 'none';

/**
 * Tells the company `tenantId`. A failed mail is thrown after everybody was tried: nothing counts as told
 * then, and a repeat sends nobody a second one (the key).
 */
export async function sendPriceNotice(
  tenantId: string,
  notice: PriceNotice,
  opts: SendPriceNoticeOptions = {},
): Promise<PriceNoticeOutcome> {
  const platform = opts.platform ?? platformApi();
  const { grantId, subscriptionId, what, paid, users } = notice;
  const row = await platform.tenant_price_get(tenantId, grantId);
  const line = row && (await platform.plan_price_get(row.priceId));
  const runtime = await platform.tenant_runtime(tenantId);
  if (!row || !line || !runtime || runtime.status === 'closed') return 'lapsed';
  const saying = await sayingOf(platform, tenantId, notice, row);
  if (!saying) return 'lapsed';

  const recipients = await recipientsOf(tenantId, runtime, opts.auth);
  if (recipients.length === 0) {
    await platform.tenant_price_missed(tenantId, grantId, 'nobody');
    return 'none';
  }
  const { adapter } = await instanceOf(opts.auth ?? createAuth()).$context;
  const organization = await adapter.findOne<{ id: string; name: string }>({
    model: 'organization',
    where: [{ field: 'id', value: tenantId }],
  });
  if (!organization) throw new Error('billing.price-notice: the workspace has no name');
  const link = await linkOf(tenantId, opts.auth);

  const failures: unknown[] = [];
  for (const { userId, email } of recipients) {
    try {
      const message = await priceChangeMessage(email, {
        ...saying,
        workspace: organization.name,
        link,
        now: mailPriceOf(paid),
        next: saying.kind === 'back' ? null : line,
        users,
        lang: MAIL_LANG,
      });
      const idempotencyKey = priceMailKey(notice, userId);
      await sendEmail({ ...message, platform: true, tenantId, idempotencyKey });
    } catch (error) {
      // The mail of an earlier try is out, and named the day of that try: an earlier one than what holds.
      if (error instanceof EmailSendError && error.keyConflict === 'other_payload') continue;
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    await platform.tenant_price_missed(tenantId, grantId, 'mail_failed');
    const failed = `${failures.length} of ${recipients.length} emails failed`;
    throw new Error(`billing.price-notice: ${failed}`, { cause: failures[0] });
  }
  if (what === 'back') await platform.tenant_price_back_told(tenantId, grantId);
  else await platform.tenant_price_told(tenantId, grantId, subscriptionId);
  return 'mailed';
}

/** The handler of `billing.price-notice`: the tenant is the job's own, whatever the event names. */
export async function billingPriceNoticeJob(
  ctx: JobContext,
  opts: SendPriceNoticeOptions = {},
): Promise<void> {
  const notice = priceNoticeOf(ctx.event?.payload);
  if (notice) await sendPriceNotice(ctx.tenantId, notice, opts);
}

/**
 * Defines `billing.price-notice` on its event, unless this process knows it already. `records`: billing mail
 * goes to an account that does not pay too, as `billing.notice` does (./accounts.ts).
 */
export function registerBillingPriceNoticeJob(): void {
  if (jobByName(BILLING_PRICE_NOTICE_JOB)) return;
  const job = defineJob({
    name: BILLING_PRICE_NOTICE_JOB,
    queue: 'interactive',
    feature: 'core',
    account: 'records',
    handler: (ctx) => billingPriceNoticeJob(ctx),
  });
  onEvent(BILLING_PRICE_NOTICE_TOPIC, job);
}
