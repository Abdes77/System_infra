// Telling a company's admins that staff took one of its websites off the web, ended that, or let a
// version go on that waited for them (track TWS12, autobuild/SPEC.md Q45.1202, Q45.1204). `stopSite`
// writes the event `site.stopped`, the staff API `site.stop_ended` and `site.version.cleared`, each in
// the change it tells of; the job `sites.tell` takes all three. What it says is
// what the event says and not how the site is now, so a stop that is ended soon is told like any other.
//
// Each admin gets two things for each event, however often the job runs:
// - a service mail, in every stage of the bill, like a billing notice, with the key of the event and
//   the person. A failed send does not keep the others from theirs; the run then fails and is repeated;
// - a notice in the notification centre, where the company has one; its own mail and push are off.
//
// Payloads, subjects and audit rows hold ids and the code alone. The mail, which goes to nobody but the
// company's own admins, also says which website and which workspace.
//
// Not loaded by `index.ts`, which loads nothing of the sign-in: only by `../jobs/index.ts`.
import { commitChange, type Json, platformApi } from '@erp/db';
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { EmailSendError, sendEmail } from '../adapters/email.ts';
import { tenantOrigin } from '../domain.ts';
import { cleanName } from '../email/sender.ts';
import { platformNoticeMessage } from '../emails/index.ts';
import { TenantLinkError, tenantLink } from '../jobs/tenant-link.ts';
import {
  type NotificationKind,
  SITE_CLEARED,
  SITE_STOP_ENDED,
  SITE_STOPPED,
  siteStopReason,
} from '../notifications/kinds.ts';
import { notifyAll } from '../notifications/notify.ts';
import { CHANNEL_FEATURES } from '../notifications/prefs.ts';
import { notificationText } from '../notifications/text.ts';
import { type TenantAdmin, tenantAdmins } from '../tenant-admins.ts';

export const SITE_TELL_JOB = 'sites.tell';

/** The language of the mail: no tenant stores one, and the catalog has only English. */
const MAIL_LANG = 'en';
const NAME_MAX = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-z][a-z0-9_]{0,63}$/;

interface SiteNotice {
  eventId: string;
  kind: NotificationKind;
  siteId: string;
  /** Why it was stopped; null for the two others. What was found in a version is never told. */
  code: string | null;
}

/** What the event tells; null when it is none of ours (nothing is done then). */
function noticeOf(event: JobContext['event']): SiteNotice | null {
  const { siteId, code } = (event?.payload ?? {}) as { siteId?: unknown; code?: unknown };
  if (!event || typeof siteId !== 'string' || !UUID.test(siteId)) return null;
  const notice = { eventId: event.id, siteId };
  if (event.topic === SITE_STOP_ENDED.key) return { ...notice, kind: SITE_STOP_ENDED, code: null };
  if (event.topic === 'site.version.cleared') return { ...notice, kind: SITE_CLEARED, code: null };
  if (event.topic !== SITE_STOPPED.key) return null;
  return typeof code === 'string' && CODE.test(code)
    ? { ...notice, kind: SITE_STOPPED, code }
    : null;
}

/** The name of the run's own site; null when the tenant has none of this id. */
async function siteName(ctx: JobContext, siteId: string): Promise<string | null> {
  const [row] = await ctx.db.read((tx) =>
    tx.query<{ name: string }>(
      'select name from tenant.sites where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, siteId],
    ),
  );
  return row?.name ?? null;
}

/** Every notice of the event is there already: leaves the change without a trace. */
class ToldBefore extends Error {}

/** One notice for each admin in the notification centre, where the company has one. */
async function tellInside(
  ctx: JobContext,
  { eventId, kind, siteId, code }: SiteNotice,
  admins: readonly TenantAdmin[],
): Promise<void> {
  const features = (await platformApi().tenant_runtime(ctx.tenantId))?.features ?? [];
  if (!features.includes(CHANNEL_FEATURES.inbox)) return;
  const subject: Json = code === null ? { siteId } : { siteId, code };
  const notice = {
    kind: kind.key,
    userIds: admins.map((admin) => admin.userId),
    subject,
    dedupeKey: `${kind.key}:${eventId}`,
  };
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: SITE_TELL_JOB,
    object: { kind: 'site', id: siteId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const { created } = await notifyAll(tx, notice, { features });
      if (created === 0) throw new ToldBefore();
      return created;
    },
    audit: (count) => ({ about: kind.key, count }),
    events: (count) => [{ topic: 'site.told', payload: { siteId, about: kind.key, count } }],
  }).catch((error: unknown) => {
    if (!(error instanceof ToldBefore)) throw error;
  });
}

/** The company's own address in the app; its free one while the stored one leads nowhere. */
async function workspaceLink(tenantId: string): Promise<string> {
  try {
    return await tenantLink(tenantId, '/');
  } catch (error) {
    if (error instanceof TenantLinkError) return tenantOrigin(tenantId);
    throw error;
  }
}

/**
 * Whether the provider says that it sent another mail with this key. The key is the event and the
 * person, so that was the same notice, with the name the website or the workspace had at an earlier
 * run: this person has been told.
 */
const toldBefore = (error: unknown): boolean =>
  error instanceof EmailSendError && error.keyConflict === 'other_payload';

/** One service mail to each admin; every one is tried before a failure is thrown. */
async function tellByMail(
  ctx: JobContext,
  { eventId, kind, code }: SiteNotice,
  website: string,
  admins: readonly TenantAdmin[],
): Promise<void> {
  const { tenantId } = ctx;
  const info = await platformApi().email_tenant_info(tenantId);
  const text = (key: string, record?: string): string =>
    notificationText(key, MAIL_LANG, record === undefined ? {} : { record });
  const notice = {
    title: text(kind.titleKey),
    body: [
      text(`${kind.key}.body`),
      ...(code === null ? [] : [siteStopReason(code, MAIL_LANG)]),
      text('site.mail.website', cleanName(website, NAME_MAX)),
      text('site.mail.workspace', cleanName(info.name, NAME_MAX) || info.subdomain),
    ].join(' '),
    link: await workspaceLink(tenantId),
    linkLabel: text('site.mail.link'),
    reason: text('site.mail.why'),
    lang: MAIL_LANG,
  };
  const failures: unknown[] = [];
  for (const { userId, email } of admins) {
    try {
      await sendEmail({
        ...(await platformNoticeMessage(email, notice)),
        platform: true,
        tenantId,
        idempotencyKey: `site-notice:${eventId}:${userId}`,
      });
    } catch (error) {
      if (!toldBefore(error)) failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(`sites.tell: ${failures.length} of ${admins.length} emails failed`, {
      cause: failures[0],
    });
  }
}

/** The handler of `sites.tell`. */
export async function tellOfSite(ctx: JobContext): Promise<void> {
  const notice = noticeOf(ctx.event);
  if (!notice) return;
  const website = await siteName(ctx, notice.siteId);
  if (website === null) return;
  const admins = await tenantAdmins(ctx.tenantId);
  if (admins.length === 0) {
    console.warn('sites.tell: nobody to tell', { tenantId: ctx.tenantId, siteId: notice.siteId });
    return;
  }
  // The notice first: it stands also when no mail leaves.
  await tellInside(ctx, notice, admins);
  await tellByMail(
    ctx,
    notice,
    website,
    admins.filter((admin) => admin.email),
  );
}

/** Defines `sites.tell` on its three events, unless this process knows it already. */
export function registerSiteTellJob(): void {
  if (jobByName(SITE_TELL_JOB)) return;
  const job = defineJob({
    name: SITE_TELL_JOB,
    queue: 'interactive',
    // A site whose company lost `sites.core` can still be stopped.
    feature: 'core',
    account: 'records',
    handler: (ctx) => tellOfSite(ctx),
  });
  onEvent('site.stopped', job);
  onEvent('site.stop_ended', job);
  onEvent('site.version.cleared', job);
}
