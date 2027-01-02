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
// The end of a cancelled subscription (autobuild/SPEC.md D10; the keys are of migration 5991): `ending`
// names the day the workspace is open until, `ended` says that access ended. What was mailed decides about
// access, so the order is fixed: every mail, then `billing_end_told` with the day they named, then
// `billing_notice_sent`. A hold without a day becomes that day only there: while a mail failed, or with
// nobody to mail, the workspace stays open. A process that dies before `billing_end_told` leaves a notice
// that is mailed again with the same words under the same keys (its day is fixed in the notice,
// `billing_notice_day`); one that dies after it, a notice that no longer holds: he was told.
//
// The mail before the end of a card-less offer and the one that says read-only also name the offer the
// company can go on with (TOF1S09b), when staff named one that can be taken, it has a title, and the company
// has the feature `billing.offers`. So do `ending`, with the day it can be taken from, and `ended`, when staff named
// one for the plan that ends (TOF3S10). When that cannot be read, the mail goes without it; so does the mail of
// a workspace that is held open without a day, since none can be named for the offer either.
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
  type WorkspaceEnd,
} from '@erp/db';
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { sendEmail } from '../adapters/email.ts';
import { scrubError } from '../adapters/scrub.ts';
import { createAuth, listTenantMembers } from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import type { ClientAuth } from '../auth/types.ts';
import { mayGoOn } from '../billing/next-offer.ts';
import { storedSubscription } from '../billing/store.ts';
import type { BillingNoticeMailKind } from '../emails/billing-notice.tsx';
import { billingNoticeMessage } from '../emails/index.ts';
import { pickText } from '../notifications/render.ts';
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

const DAY_MS = 86_400_000;

/** A claimed notice: its key (unique per tenant) and its kind. */
export interface BillingNoticeRef {
  key: string;
  kind: BillingNoticeKind;
}

const DATE = '(\\d{4}-\\d{2}-\\d{2})';
/** The key of each kind (`billing_notices_claim`, migrations 0644 and 5991); the date is its first group. */
const KEY_OF: Record<BillingNoticeKind, RegExp> = {
  payment_failed: new RegExp(`^past_due:${DATE}:d\\d{1,4}$`),
  trial_ending: new RegExp(`^trial:${DATE}:b\\d{1,4}$`),
  restricted: new RegExp(`^restricted:${DATE}$`),
  shut: new RegExp(`^shut:${DATE}$`),
  closed: new RegExp(`^closed:${DATE}$`),
  // Of a subscription that runs, the day it is cancelled to. Of one that is over, its last paid day, and
  // `held` while the workspace is open without a day, or the day it is open until.
  ending: new RegExp(`^ending:${DATE}(?:(:held)|:open:${DATE})?$`),
  ended: new RegExp(`^ended:${DATE}$`),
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

/** The parts of the key of an `ending` (`KEY_OF`); `openDay` null: it names no day it is open until. */
function endingKeyOf(key: string): { day: string; held: boolean; openDay: string | null } {
  const [, day = '', held, openDay] = KEY_OF.ending.exec(key) ?? [];
  return { day, held: held !== undefined, openDay: openDay ?? null };
}

/** Whether an `ending` is still so; a debt that decides meanwhile has mails of its own. */
function endingHolds(
  notice: BillingNoticeRef,
  state: BillingState,
  end: WorkspaceEnd,
  now: Date,
): boolean {
  if (state.state !== 'active') return false;
  const { day, held, openDay } = endingKeyOf(notice.key);
  // Given a day meanwhile, by a mail or by staff: told, or told by a notice of that day.
  if (held) return end.held && end.endedAt !== null && dayOf(end.endedAt) === day;
  const opensUntil = (on: string): boolean =>
    end.endedAt !== null &&
    end.openUntil !== null &&
    now.getTime() < end.openUntil.getTime() &&
    dayOf(end.openUntil) === on;
  // Only the day it is open until counts: the last paid day may move, and the claim tells a day once.
  if (openDay !== null) return opensUntil(openDay);
  if (end.endsAt !== null) return now.getTime() < end.endsAt.getTime() && dayOf(end.endsAt) === day;
  // Over since the claim and open until that very day: the claim counts on this mail and sends no other.
  return opensUntil(day);
}

/** True while what the notice is about is still so: else it is marked sent without a mail. */
export function noticeHolds(
  notice: BillingNoticeRef,
  state: BillingState,
  end: WorkspaceEnd,
  runtime: TenantRuntime,
  now: Date,
): boolean {
  // Shut because its subscription ended, not for a debt: only a debt has a read-only date there. Such a
  // customer reads in no mail that a payment is missing.
  const shutByEnd = state.state === 'shut' && state.restrictedAt === null;
  switch (notice.kind) {
    case 'payment_failed':
      return (
        !shutByEnd &&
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
    case 'ending':
      return endingHolds(notice, state, end, now);
    case 'ended':
      return (
        shutByEnd &&
        end.endedAt !== null &&
        state.shutAt !== null &&
        dayOf(state.shutAt) === dateOfKey(notice)
      );
    case 'shut':
      return state.state === 'shut' && !shutByEnd;
    default:
      return state.state === notice.kind;
  }
}

/** The date the mail of the kind names (see `BillingNoticeEmailProps.date`); of `ending`: `tellsUntil`. */
function dateFor(kind: BillingNoticeKind, state: BillingState): Date | null {
  if (kind === 'payment_failed') return state.restrictedAt;
  if (kind === 'trial_ending') return state.trialEndsAt;
  if (kind === 'restricted' || kind === 'ended') return state.shutAt;
  return null;
}

/**
 * The day access ends while each current subscription is cancelled, without a date staff gave: staff, or a
 * debt that is paid before the end (migration 5985), take such a date away again, and the key of the notice
 * does not change with it, so nobody would be told. A date that is still there when the subscription is over
 * has a notice of its own (`...:open:<day>`). Null while none is cancelled.
 */
const plannedUntil = (end: WorkspaceEnd): Date | null => end.endsAt && (end.ownUntil ?? end.endsAt);

/** The day the data is kept until, by the day the mail names; staff's dates left out as there. */
function keptUntil(end: WorkspaceEnd): Date | null {
  const planned = plannedUntil(end);
  return planned ? new Date(planned.getTime() + end.keepDays * DAY_MS) : end.keepUntil;
}

/**
 * The day an `ending` tells: until when the workspace is open. Of a held one the day stored with the
 * notice, the same in every repeat; without one, or once it passed, nothing true can be said, so it
 * fails and the workspace stays open.
 */
async function tellsUntil(
  tenantId: string,
  notice: BillingNoticeRef,
  end: WorkspaceEnd,
  platform: PlatformApi,
  now: Date,
): Promise<Date> {
  const day = endingKeyOf(notice.key).held
    ? await platform.billing_notice_day(tenantId, notice.key)
    : (plannedUntil(end) ?? end.openUntil);
  if (!day || day.getTime() <= now.getTime()) {
    throw new Error('billing.notice: an ending has no day to come that it can name');
  }
  return day;
}

/** Whether a trial with a card goes on into a paid time: not cancelled, or to a day after the trial. */
async function chargedAfterTrial(tenantId: string, platform: PlatformApi): Promise<boolean> {
  for (const { subscriptionId } of await platform.billing_current_subscriptions(tenantId)) {
    const sub = await storedSubscription(subscriptionId);
    if (sub?.status !== 'trialing' || !sub.trialEnd || sub.cancelAtPeriodEnd) continue;
    if (!sub.cancelAt || sub.cancelAt.getTime() > sub.trialEnd.getTime()) return true;
  }
  return false;
}

/**
 * The texts of the mail. A trial that has a subscription (no read-only date) is charged at its end, or
 * was cancelled and is not: its reader is not asked for a payment method. An `ending` has the text of its
 * key, whatever became of the subscription since, so that a repeat has the same words.
 */
async function mailKindOf(
  tenantId: string,
  notice: BillingNoticeRef,
  state: BillingState,
  end: WorkspaceEnd,
  platform: PlatformApi,
): Promise<BillingNoticeMailKind> {
  if (notice.kind === 'ending') {
    const { held, openDay } = endingKeyOf(notice.key);
    return held || openDay !== null ? 'ending_open' : 'ending';
  }
  if (notice.kind !== 'trial_ending' || state.restrictedAt) return notice.kind;
  if (!end.endsAt) return 'trial_card';
  // It ends later than the trial: cancelled to such a day, or an earlier subscription is paid for longer.
  const later = state.trialEndsAt !== null && end.endsAt.getTime() > state.trialEndsAt.getTime();
  return later && (await chargedAfterTrial(tenantId, platform)) ? 'trial_card' : 'trial_cancelled';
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

/** The mails that name the offer the company can go on with: before and after an offer ends, and a plan. */
const NAMES_OFFER: ReadonlySet<BillingNoticeMailKind> = new Set([
  'trial_ending',
  'restricted',
  'ending',
  'ending_open',
  'ended',
]);

/**
 * The offer the company can go on with, for the mails that name it: its title and, when it cannot be taken yet, the
 * day it can be taken from; null: they name none. That day is the one the mail says access stops on (`stops`), which
 * leaves out a date staff gave (`plannedUntil`): one mail names one day.
 */
async function nextOfferNamed(
  tenantId: string,
  kind: BillingNoticeMailKind,
  runtime: TenantRuntime,
  state: BillingState,
  stops: Date | null,
  platform: PlatformApi,
): Promise<{ title: string; from: Date | null } | null> {
  if (!NAMES_OFFER.has(kind) || !mayGoOn(runtime.features, state)) return null;
  try {
    const offer = await platform.tenant_next_offer(tenantId);
    const title = offer?.title && pickText(offer.title, MAIL_LANG);
    return title ? { title, from: offer.from ? (stops ?? new Date(offer.from)) : null } : null;
  } catch (error) {
    console.error('billing.notice: the next offer could not be read', scrubError(error));
    return null;
  }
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
 * Mails the notice of tenant `tenantId`, says that an open-until day was told, and marks it sent. A failed
 * send is thrown after every recipient was tried (the notice stays unsent and no day counts as told; a
 * retry sends nothing twice: the keys).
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
  let end: WorkspaceEnd;
  try {
    state = await platform.billing_state(tenantId);
    end = await platform.workspace_end(tenantId);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'TENANT_NOT_FOUND') {
      return done({ outcome: 'none', recipients: [] });
    }
    throw error;
  }
  if (!noticeHolds(notice, state, end, runtime, now)) {
    return done({ outcome: 'lapsed', recipients: [] });
  }

  const recipients = await recipientsOf(tenantId, runtime, opts.auth);
  if (recipients.length === 0) return done({ outcome: 'none', recipients: [] });
  const { adapter } = await instanceOf(opts.auth ?? createAuth()).$context;
  const organization = await adapter.findOne<{ id: string; name: string }>({
    model: 'organization',
    where: [{ field: 'id', value: tenantId }],
  });
  if (!organization) return done({ outcome: 'none', recipients: [] });
  const link = await linkOf(tenantId, notice, runtime, opts.auth);
  const until =
    notice.kind === 'ending' ? await tellsUntil(tenantId, notice, end, platform, now) : null;
  const date = until ?? dateFor(notice.kind, state);
  const kind = await mailKindOf(tenantId, notice, state, end, platform);
  const nextOffer = await nextOfferNamed(tenantId, kind, runtime, state, until, platform);

  // Every recipient is tried; one failure does not keep the others from their mail.
  const failures: unknown[] = [];
  for (const recipient of recipients) {
    try {
      const message = await billingNoticeMessage(recipient.email, {
        kind,
        workspace: organization.name,
        link,
        date,
        keepUntil: keptUntil(end),
        payOpensDays: end.payOpensDays,
        // Only the billing user can take it; without one these mails go to the administrators.
        ...(nextOffer && recipient.userId === runtime.billingUserId
          ? { nextOffer: nextOffer.title, nextOfferFrom: nextOffer.from }
          : {}),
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
  if (until) await platform.billing_end_told(tenantId, until);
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
