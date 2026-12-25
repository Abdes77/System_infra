// The job `billing.notice` (docs/design/part-06.md 4.3 "Background", Q6.43, Q6.44): the
// platform's own billing reminder of one claimed notice. The sweep `billing-advance`
// (`../billing/advance-job.ts`) claims the due notices (`billing_notices_claim`) and writes, for
// each, one change of its tenant whose event `billing.notice` (`{ key, kind }`) starts this job.
//
// The job reads the payload and nothing else of it: the tenant is the job's own. It re-reads the
// tenant's billing state; a notice whose condition no longer holds (paid meanwhile, the trial
// bought, the state moved on) is marked sent without a mail. Otherwise the mail goes to the
// person responsible for payment (`tenant_runtime.billingUserId`, while a member of the
// tenant), or, when there is none, to `tenantAdmins(tenantId)`: one platform mail per recipient
// (`sendEmail` with `platform: true` and the tenant for its `emails_sent`), each with the key
// `billing-notice:<tenantId>:<notice key>:<user id>`. The key is not the job's: a notice claimed
// again after an hour (a worker died between the send and `billing_notice_sent`) makes a new
// event and job, and must not mail again. Then `billing_notice_sent`.
//
// The link leads to the billing page on the tenant's host (`tenantLink`). A `closed` notice, and
// any notice of a tenant whose status is not `active`, is mailed without the link; so is one of
// a tenant whose host no longer resolves to it. The job queue skips the jobs of a closed tenant,
// so the sweep calls `sendBillingNotice` itself for those (see `../billing/advance-job.ts`).
import {
  BILLING_NOTICE_KINDS,
  type BillingNoticeKind,
  type BillingState,
  type PlatformApi,
  PlatformApiError,
  platformApi,
  type TenantRuntime,
} from '@erp/db';
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { sendEmail } from '../adapters/email.ts';
import { createAuth, listTenantMembers } from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import type { ClientAuth } from '../auth/types.ts';
import { subscriptionEndsAt } from '../billing/store.ts';
import type { BillingNoticeMailKind } from '../emails/billing-notice.tsx';
import { billingNoticeMessage } from '../emails/index.ts';
import { type TenantAdmin, tenantAdmins } from '../tenant-admins.ts';
import { TenantLinkError, tenantLink } from './tenant-link.ts';

export const BILLING_NOTICE_JOB = 'billing.notice';
/** The topic of the event the sweep writes with each claimed notice. */
export const BILLING_NOTICE_TOPIC = 'billing.notice';
/** The billing page of the client app. */
export const BILLING_PAGE_PATH = '/billing';
/**
 * The language of the mail. No tenant stores a default language yet, and the catalog has only
 * English; `emailText` falls back to English for any other (docs/DECISIONS.md, T06BS09).
 */
const MAIL_LANG = 'en';

/** A claimed notice: its key (unique per tenant) and its kind. */
export interface BillingNoticeRef {
  key: string;
  kind: BillingNoticeKind;
}

const DATE = '(\\d{4}-\\d{2}-\\d{2})';
/** The key of each kind (`billing_notices_claim`, migration 0644); the date is its first group. */
const KEY_OF: Record<BillingNoticeKind, RegExp> = {
  payment_failed: new RegExp(`^past_due:${DATE}:d\\d{1,4}$`),
  trial_ending: new RegExp(`^trial:${DATE}:b\\d{1,4}$`),
  restricted: new RegExp(`^restricted:${DATE}$`),
  shut: new RegExp(`^shut:${DATE}$`),
  closed: new RegExp(`^closed:${DATE}$`),
};

/** The notice of an event's payload; null when the payload is not one (nothing is done then). */
export function noticeOf(payload: unknown): BillingNoticeRef | null {
  if (!payload || typeof payload !== 'object') return null;
  const { key, kind } = payload as { key?: unknown; kind?: unknown };
  if (typeof kind !== 'string' || !(BILLING_NOTICE_KINDS as readonly string[]).includes(kind)) {
    return null;
  }
  if (typeof key !== 'string' || !KEY_OF[kind as BillingNoticeKind].test(key)) return null;
  return { key, kind: kind as BillingNoticeKind };
}

const dayOf = (at: Date): string => at.toISOString().slice(0, 10);
const dateOfKey = (notice: BillingNoticeRef): string =>
  KEY_OF[notice.kind].exec(notice.key)?.[1] ?? '';

/** True while what the notice is about is still so: else it is marked sent without a mail. */
export function noticeHolds(
  notice: BillingNoticeRef,
  state: BillingState,
  runtime: TenantRuntime,
  now: Date,
): boolean {
  switch (notice.kind) {
    case 'payment_failed':
      return (
        (state.state === 'past_due' || state.state === 'restricted' || state.state === 'shut') &&
        runtime.pastDueSince !== null &&
        dayOf(runtime.pastDueSince) === dateOfKey(notice)
      );
    case 'trial_ending':
      return (
        state.state === 'trialing' &&
        state.trialEndsAt !== null &&
        now.getTime() < state.trialEndsAt.getTime() &&
        dayOf(state.trialEndsAt) === dateOfKey(notice)
      );
    default:
      return state.state === notice.kind;
  }
}

/** The date the mail of the kind names (see `BillingNoticeEmailProps.date`). */
function dateFor(kind: BillingNoticeKind, state: BillingState): Date | null {
  if (kind === 'payment_failed') return state.restrictedAt;
  if (kind === 'trial_ending') return state.trialEndsAt;
  if (kind === 'restricted') return state.shutAt;
  return null;
}

/**
 * The texts of the mail. A trial that has a subscription (no read-only date) is charged at its end, or
 * was cancelled and is not: its reader is not asked for a payment method.
 */
async function mailKindOf(
  tenantId: string,
  kind: BillingNoticeKind,
  state: BillingState,
): Promise<BillingNoticeMailKind> {
  if (kind !== 'trial_ending' || state.restrictedAt) return kind;
  return (await subscriptionEndsAt(tenantId)) ? 'trial_cancelled' : 'trial_card';
}

/** The person responsible for payment while a member of the tenant, else the tenant's admins. */
async function recipientsOf(
  tenantId: string,
  runtime: TenantRuntime,
  auth: ClientAuth | undefined,
): Promise<TenantAdmin[]> {
  if (runtime.billingUserId) {
    const members = await listTenantMembers(tenantId, auth);
    const billing = members.find((m) => m.userId === runtime.billingUserId);
    if (billing?.email)
      return [{ userId: billing.userId, email: billing.email, name: billing.name }];
  }
  return (await tenantAdmins(tenantId, auth)).filter((a) => a.email);
}

/** The billing page on the tenant's host, or null for a mail without the link. */
async function linkOf(
  tenantId: string,
  notice: BillingNoticeRef,
  runtime: TenantRuntime,
  auth: ClientAuth | undefined,
): Promise<string | null> {
  if (notice.kind === 'closed' || runtime.status !== 'active') return null;
  try {
    return await tenantLink(tenantId, BILLING_PAGE_PATH, auth);
  } catch (error) {
    if (error instanceof TenantLinkError) return null;
    throw error;
  }
}

/** The idempotency key of one recipient's mail of one notice. */
export const billingNoticeMailKey = (tenantId: string, key: string, userId: string): string =>
  `billing-notice:${tenantId}:${key}:${userId}`;

export interface SendBillingNoticeOptions {
  /** The sign-in instance whose store holds the members (default: shared). */
  auth?: ClientAuth;
  /** The platform functions; default `platformApi()`. */
  platform?: PlatformApi;
  /** The clock; default the real time. */
  now?: () => Date;
}

/** What one notice came to. */
export interface BillingNoticeOutcome {
  /** `mailed`: sent to every recipient; `lapsed`: the condition no longer holds; `none`: nobody to mail. */
  outcome: 'mailed' | 'lapsed' | 'none';
  /** The recipients' user ids, oldest member first. */
  recipients: string[];
}

/**
 * Mails the notice of tenant `tenantId` and marks it sent. A failed send is thrown after every
 * recipient was tried (the notice stays unsent; a retry sends nothing twice: the keys).
 */
export async function sendBillingNotice(
  tenantId: string,
  notice: BillingNoticeRef,
  opts: SendBillingNoticeOptions = {},
): Promise<BillingNoticeOutcome> {
  const platform = opts.platform ?? platformApi();
  const now = (opts.now ?? (() => new Date()))();
  const done = async (outcome: BillingNoticeOutcome): Promise<BillingNoticeOutcome> => {
    await platform.billing_notice_sent(tenantId, notice.key);
    return outcome;
  };
  const runtime = await platform.tenant_runtime(tenantId);
  if (!runtime) return done({ outcome: 'none', recipients: [] });
  let state: BillingState;
  try {
    state = await platform.billing_state(tenantId);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'TENANT_NOT_FOUND') {
      return done({ outcome: 'none', recipients: [] });
    }
    throw error;
  }
  if (!noticeHolds(notice, state, runtime, now)) return done({ outcome: 'lapsed', recipients: [] });

  const recipients = await recipientsOf(tenantId, runtime, opts.auth);
  if (recipients.length === 0) return done({ outcome: 'none', recipients: [] });
  const { adapter } = await instanceOf(opts.auth ?? createAuth()).$context;
  const organization = await adapter.findOne<{ id: string; name: string }>({
    model: 'organization',
    where: [{ field: 'id', value: tenantId }],
  });
  if (!organization) return done({ outcome: 'none', recipients: [] });
  const link = await linkOf(tenantId, notice, runtime, opts.auth);
  const date = dateFor(notice.kind, state);
  const kind = await mailKindOf(tenantId, notice.kind, state);

  // Every recipient is tried; one failure does not keep the others from their mail.
  const failures: unknown[] = [];
  for (const recipient of recipients) {
    try {
      const message = await billingNoticeMessage(recipient.email, {
        kind,
        workspace: organization.name,
        link,
        date,
        lang: MAIL_LANG,
      });
      // The owner's billing mail (docs/HOWTO.md "Send email"): platform mail from EMAIL_FROM,
      // counted for the tenant's `emails_sent`.
      await sendEmail({
        ...message,
        platform: true,
        tenantId,
        idempotencyKey: billingNoticeMailKey(tenantId, notice.key, recipient.userId),
      });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(`billing.notice: ${failures.length} of ${recipients.length} emails failed`, {
      cause: failures[0],
    });
  }
  return done({ outcome: 'mailed', recipients: recipients.map((r) => r.userId) });
}

/** The handler of `billing.notice`; `opts` are the seams of `sendBillingNotice`. */
export async function billingNoticeJob(
  ctx: JobContext,
  opts: SendBillingNoticeOptions = {},
): Promise<void> {
  const notice = noticeOf(ctx.event?.payload);
  if (!notice) return;
  await sendBillingNotice(ctx.tenantId, notice, opts);
}

/** Defines `billing.notice` on the event `billing.notice`, unless this process knows it already. */
export function registerBillingNoticeJob(): void {
  if (jobByName(BILLING_NOTICE_JOB)) return;
  const job = defineJob({
    name: BILLING_NOTICE_JOB,
    queue: 'interactive',
    feature: 'core',
    handler: (ctx) => billingNoticeJob(ctx),
  });
  onEvent(BILLING_NOTICE_TOPIC, job);
}
