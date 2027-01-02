// The kinds of notification (docs/design/part-07.md sections 2.5 and 4.1). A kind is code: its
// key, the feature a tenant needs for it, its built-in default per channel and the catalog keys
// of its texts (`notifications/locales/<lang>.json`). Preferences are rows (`prefs.ts`). A kind
// is defined once, when its module loads; a key defined twice throws there.
import type { FeatureKey } from '@erp/config';
import type { TenantDb } from '@erp/db';
import type { Grants } from '@erp/permissions';
import type { AccessPolicy, RecordStore, SchemaView } from '@erp/records';
import { meetingForMember } from '../inbox/ai/reply/meeting.ts';
import { waitingDetail } from '../sites/entries/notice.ts';
import { hasNotificationText, notificationText } from './text.ts';

/** The email channel: none, one email per notification, or the daily digest. */
export type EmailChannel = 'off' | 'instant' | 'digest';
export const EMAIL_CHANNELS: readonly EmailChannel[] = ['off', 'instant', 'digest'];

/** The three channels of one user and one kind. */
export interface Channels {
  inbox: boolean;
  email: EmailChannel;
  push: boolean;
}

/** What `link` receives: the identifiers of the stored notification, never record data. */
export interface NotificationLinkInput {
  id: string;
  kind: string;
  typeId: string | null;
  recordId: string | null;
  subject: unknown;
}

/**
 * Who reads the list now, with the rights of this moment. One object for a whole page, so a kind may
 * keep with it what several notifications of the page would ask.
 */
export interface NotificationReader {
  db: TenantDb;
  grants: Grants;
  locale: string;
  features: readonly string[];
  schema: SchemaView;
  policy: AccessPolicy;
}

export interface NotificationKindDef {
  /** Lower case, digits, `.` and `_`; at most 60 characters (the column's limit). */
  key: string;
  /** The feature a tenant needs for this kind; without it `notify` creates nothing. */
  feature: FeatureKey;
  /** The built-in default, the last step of rule 2.5. */
  defaults: Channels;
  /** Catalog key of the title; `<titleKey>.noRecord` is the title without a readable record. */
  titleKey: string;
  /** The title's catalog key for a stored `subject`, when the text depends on it; else `titleKey`. */
  titleKeyOf?: (subject: unknown) => string | undefined;
  /** Catalog key of the body, if the kind has one. */
  bodyKey?: string;
  /** The body's catalog key for a stored `subject`, when the text depends on it; else `bodyKey`. */
  bodyKeyOf?: (subject: unknown) => string | undefined;
  /**
   * A sentence after the body about what the subject names, in `locale`, made when the notification is
   * read, through the reader's `store`; null for none. Never asked for a record the reader may not
   * read.
   */
  bodyDetail?: (
    subject: unknown,
    tenantId: string,
    store: RecordStore,
    locale: string,
  ) => Promise<string | null>;
  /**
   * Text after the body that only the reader's own open page may show, made for that reader at the
   * moment the list is read (`notifications.list`); null for none. Neither the e-mail, nor the
   * digest, nor the push asks for it, so what it holds never leaves the workspace.
   */
  openDetail?: (subject: unknown, reader: NotificationReader) => Promise<string | null>;
  /** True when a caller may store author text (`text`) with the notification (part 8). */
  authorText?: boolean;
  /** The kind's own link, or null; the client builds a record link itself. */
  link?: (n: NotificationLinkInput) => string | null;
}

export type NotificationKind = Readonly<NotificationKindDef>;

/** The pattern every kind key matches. */
export const KIND_KEY = /^[a-z][a-z0-9_.]{0,59}$/;

const kinds = new Map<string, NotificationKind>();

/** Registers a kind; throws on a key that is malformed or defined before. */
export function defineNotificationKind(def: NotificationKindDef): NotificationKind {
  if (typeof def.key !== 'string' || !KIND_KEY.test(def.key)) {
    throw new Error(`defineNotificationKind: the key "${String(def.key)}" is not valid`);
  }
  if (kinds.has(def.key)) {
    throw new Error(`defineNotificationKind: the kind "${def.key}" is defined twice`);
  }
  if (!EMAIL_CHANNELS.includes(def.defaults.email)) {
    throw new Error(`defineNotificationKind: the kind "${def.key}" has no valid email default`);
  }
  const kind: NotificationKind = Object.freeze({
    ...def,
    defaults: Object.freeze({ ...def.defaults }),
  });
  kinds.set(def.key, kind);
  return kind;
}

/** Every defined kind, in the order of definition. */
export function notificationKinds(): NotificationKind[] {
  return [...kinds.values()];
}

/** The kind of `key`, or undefined. */
export function getKind(key: string): NotificationKind | undefined {
  return kinds.get(key);
}

/** The kind of `key`; throws for a key no kind has. */
export function requireKind(key: string): NotificationKind {
  const kind = kinds.get(key);
  if (!kind) throw new Error(`notifications: the kind "${String(key)}" is not defined`);
  return kind;
}

/** The "send me a test" kind of the notification settings page. */
export const SYSTEM_TEST = defineNotificationKind({
  key: 'system.test',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'instant', push: true },
  titleKey: 'system.test.title',
  bodyKey: 'system.test.body',
});

/** The `notify` step of a workflow (part 8, 2.38): author text, drawn for each recipient. */
export const WORKFLOW_NOTIFY = defineNotificationKind({
  key: 'workflow.notify',
  feature: 'workflows.core',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'workflow.notify.title',
  authorText: true,
});

/** Where an approval notification leads: `/approvals/<subject.approvalId>`, or nowhere. */
const approvalLink = (n: NotificationLinkInput): string | null => {
  const s = n.subject;
  if (typeof s !== 'object' || s === null || Array.isArray(s)) return null;
  const id = (s as { approvalId?: unknown }).approvalId;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? `/approvals/${id}` : null;
};

/** An approval a workflow asks of a person (part 8, 2.37). */
export const WORKFLOW_APPROVAL = defineNotificationKind({
  key: 'workflow.approval',
  feature: 'workflows.approvals',
  defaults: { inbox: true, email: 'instant', push: true },
  titleKey: 'workflow.approval.title',
  bodyKey: 'workflow.approval.body',
  link: approvalLink,
});

/** An approval past its due time, sent to the people it escalates to (part 8, 2.37). */
export const WORKFLOW_APPROVAL_ESCALATED = defineNotificationKind({
  key: 'workflow.approval_escalated',
  feature: 'workflows.approvals',
  defaults: { inbox: true, email: 'instant', push: true },
  titleKey: 'workflow.approval_escalated.title',
  bodyKey: 'workflow.approval_escalated.body',
  link: approvalLink,
});

/** Where the notice of an ended approval leads: the run it was part of. */
const runLink = (n: NotificationLinkInput): string | null => {
  const id = (n.subject as { runId?: unknown } | null)?.runId;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)
    ? `/settings/workflows/runs?run=${id}`
    : null;
};

/**
 * An approval counts as rejected because everybody who was asked has left the workspace: raised by
 * `settleLeft` (`workflows/approvals.ts`) in the change that rejects it, for the workflow's owner (who
 * published it, else the administrators). The subject holds the ids of the approval and the run only.
 */
export const WORKFLOW_APPROVAL_ENDED = defineNotificationKind({
  key: 'workflow.approval_ended',
  feature: 'workflows.approvals',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'workflow.approval_ended.title',
  bodyKey: 'workflow.approval_ended.body',
  link: runLink,
});

/**
 * An inbox channel stopped working (docs/design/part-36.md D14; QINB.16): a mailbox refused its
 * sign-in or its server could not be reached. Raised for the tenant's administrators by the
 * email poll (and the channels' reconcile) when the channel turns `error`, once per change of
 * state; the subject holds the channel id and the error code only.
 */
export const INBOX_CHANNEL_ERROR = defineNotificationKind({
  key: 'inbox.channel.error',
  feature: 'inbox.core',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'inbox.channel.error.title',
  bodyKey: 'inbox.channel.error.body',
});

/**
 * An outside service refused to renew a connection's access (autobuild/SPEC.md Q37.64): raised by
 * `markRefreshFailed` (`connectors/oauth/store.ts`) in the change that marks the refusal, for the
 * tenant's administrators, only when the connection turns from working to refused, so a refusal
 * found by a workflow's call and one found by the schedule `connections.oauth.refresh` notify
 * alike. The subject holds the connection id and the failure code only.
 */
export const CONNECTIONS_OAUTH_FAILED = defineNotificationKind({
  key: 'connections.oauth.failed',
  feature: 'connectors.oauth',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'connections.oauth.failed.title',
  bodyKey: 'connections.oauth.failed.body',
  link: () => '/settings/connections',
});

/**
 * A customer wrote in a conversation (docs/design/part-36.md D14; QINB.16): raised by the ingest
 * (`inbox/ingest.ts`) in the change that stores the message, for the conversation's assignee (else
 * its lead's), only when that member may read the conversation now; one per conversation and hour
 * (`dedupeKey`). The record is the conversation; the subject holds its id and the message id only.
 */
export const INBOX_MESSAGE_RECEIVED = defineNotificationKind({
  key: 'inbox.message.received',
  feature: 'inbox.core',
  defaults: { inbox: true, email: 'digest', push: true },
  titleKey: 'inbox.message.received.title',
  bodyKey: 'inbox.message.received.body',
});

const MEETING_STATES = ['stands', 'cancelled'];
/** The text's variant for `subject.meeting` (`notifyMeeting`), or undefined. */
const meetingText = (key: string, subject: unknown): string | undefined => {
  const meeting = (subject as { meeting?: unknown } | null)?.meeting;
  return typeof meeting === 'string' && MEETING_STATES.includes(meeting)
    ? `${key}.meeting_${meeting}`
    : undefined;
};

/** The text's variant for an emergency in what a stranger wrote (`tellStranger`), or undefined. */
const strangerText = (key: string, subject: unknown): string | undefined =>
  (subject as { cause?: unknown } | null)?.cause === 'other_sender'
    ? `${key}.other_sender`
    : undefined;

/**
 * The AI handed a conversation over to the team (docs/design/part-36.md D14; QINB.47, TINB3S07):
 * raised in the change that hands over (`inbox/ai/reply/commit.ts` `handOver`: the handoff tool, a
 * failed guard, the reply limit, a last failure that was not the model's). For the
 * conversation's assignee when they may read it now, else the members with the update right on
 * conversations who may read it. The record is the conversation; the subject holds its id, and the
 * id of a live booking the AI made for the lead when the handover told the customer nothing
 * (TSCH2S06b): the body names that meeting as the reader's own store gives it. Raised too for a
 * conversation the AI leaves alone because a forged message waits in it (bundle 4; `subject.cause`
 * `marked`), which has a cap of its own, of the size of the one of `inbox.unanswered` below.
 * Raised too, once per booking, when a turn that did not reach the customer left a meeting of theirs in
 * a state they do not know of (TINB4S08e; `subject.meeting`, with the booking's id).
 * Raised too, once an hour and conversation, for an emergency in a mail somebody else than the customer
 * wrote into the conversation (TINB4S08f; `subject.emergencySeq` with `subject.cause` `other_sender`):
 * no handover follows that one, and its text says so (TINB4S08g).
 */
export const INBOX_HANDOFF = defineNotificationKind({
  key: 'inbox.handoff',
  feature: 'inbox.ai.reply',
  defaults: { inbox: true, email: 'instant', push: true },
  titleKey: 'inbox.handoff.title',
  bodyKey: 'inbox.handoff.body',
  titleKeyOf: (subject) =>
    strangerText('inbox.handoff.title', subject) ?? meetingText('inbox.handoff.title', subject),
  bodyKeyOf: (subject) =>
    strangerText('inbox.handoff.body', subject) ?? meetingText('inbox.handoff.body', subject),
  bodyDetail: (subject, tenantId, store) => meetingForMember(subject, tenantId, store),
});

const UNANSWERED_CAUSES = [
  'limit',
  'unreachable',
  'account',
  'opted_out',
  'other_sender',
  'more',
  'more_messages',
];

/** The `cause` of a stored `inbox.unanswered`, or undefined. */
const unansweredCause = (subject: unknown): string | undefined => {
  const cause = (subject as { cause?: unknown } | null)?.cause;
  return typeof cause === 'string' && UNANSWERED_CAUSES.includes(cause) ? cause : undefined;
};

/**
 * A customer's message stands unanswered and why (TINB4S06d): the tenant's AI limit (day or month)
 * is used up, the AI could not be reached to the reply job's last attempt, the account does not pay, the writer opted out of the
 * AI's answers, or somebody else than the customer wrote into their thread (TINB4S08f). Raised by the reply job (`inbox/ai/reply/handoff.ts` `notifyUnanswered`) for the
 * recipients of `inbox.handoff`, at most once an hour per conversation and cause. The record is the
 * conversation; the subject holds its id, the cause's code and, as that of `inbox.handoff`, the id of
 * the lead's live booking.
 *
 * Of website chats only the first few an hour are told one by one (TINB4S08b). The cause `more` stands
 * for the others: one notice per recipient and hour, about no record, whose `count` is brought up to
 * date. `more_messages` is the same for all other channels together (TINB4S08c). The notice of a held
 * back conversation is a row with no channel on, with the hour's id as `window`.
 */
export const INBOX_UNANSWERED = defineNotificationKind({
  key: 'inbox.unanswered',
  feature: 'inbox.ai.reply',
  defaults: { inbox: true, email: 'instant', push: true },
  titleKey: 'inbox.unanswered.title',
  bodyKey: 'inbox.unanswered.body',
  titleKeyOf: (subject) => {
    const cause = unansweredCause(subject);
    return cause?.startsWith('more') ? `inbox.unanswered.title.${cause}` : undefined;
  },
  bodyKeyOf: (subject) => {
    const cause = unansweredCause(subject);
    return cause === undefined ? undefined : `inbox.unanswered.body.${cause}`;
  },
  bodyDetail: (subject, tenantId, store) => meetingForMember(subject, tenantId, store),
});

// The kinds of comments (docs/design/part-07.md 4.5, T07C): a comment's people are told once each,
// with the first kind that fits them (`../comments/recipients.ts`). The notification holds the
// comment's id only; its text never leaves the timeline (2.4).

/** Someone mentioned the recipient in a comment on a record they may read. */
export const COMMENT_MENTION = defineNotificationKind({
  key: 'comment.mention',
  feature: 'records.comments',
  defaults: { inbox: true, email: 'instant', push: true },
  titleKey: 'comment.mention.title',
});

/** Someone replied to the recipient's comment. */
export const COMMENT_REPLY = defineNotificationKind({
  key: 'comment.reply',
  feature: 'records.comments',
  defaults: { inbox: true, email: 'digest', push: false },
  titleKey: 'comment.reply.title',
});

/** Someone commented on a record the recipient owns. */
export const COMMENT_ON_OWNED = defineNotificationKind({
  key: 'comment.on_owned',
  feature: 'records.comments',
  defaults: { inbox: true, email: 'digest', push: false },
  titleKey: 'comment.on_owned.title',
});

// The kinds of report exports (docs/design/part-10.md 2.25, 4.3 "Server"): the person who asked
// for an export is told when the file is made or could not be made, in the change that marks the
// output done or failed. The notification holds the output's id only and leads to "My files".

/** Where a report notification leads: the person's files. */
const outputsLink = (): string => '/outputs';

/** A report export the person asked for is made. */
export const REPORT_READY = defineNotificationKind({
  key: 'report.ready',
  feature: 'reports.export',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'report.ready.title',
  link: outputsLink,
});

/** A report export the person asked for could not be made. */
export const REPORT_FAILED = defineNotificationKind({
  key: 'report.failed',
  feature: 'reports.export',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'report.failed.title',
  link: outputsLink,
});

// The kinds of prepaid advertising money (track TADY, Q41.525), for the tenant's administrators:
// once per try or month. The notification holds the charge's id and a code, never a payment page.

/** The payment for another month was made; media, fee and tax apart are author text. */
export const ADVERTISING_FUNDS_RENEWED = defineNotificationKind({
  key: 'advertising.funds.renewed',
  feature: 'advertising.funds',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'advertising.funds.renewed.title',
  bodyKey: 'advertising.funds.renewed.body',
  authorText: true,
});

/** A payment was refused, or the payment service had trouble. */
export const ADVERTISING_FUNDS_PAYMENT_FAILED = defineNotificationKind({
  key: 'advertising.funds.payment_failed',
  feature: 'advertising.funds',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'advertising.funds.payment_failed.title',
  bodyKey: 'advertising.funds.payment_failed.body',
});

/** A payment needs a person first: to confirm it, to save a card or to complete the address. */
export const ADVERTISING_FUNDS_ACTION_NEEDED = defineNotificationKind({
  key: 'advertising.funds.action_needed',
  feature: 'advertising.funds',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'advertising.funds.action_needed.title',
  bodyKey: 'advertising.funds.action_needed.body',
});

// The kinds of tenant payments (autobuild/SPEC.md Q45.905, Q45.907), raised by the job `payments.tell`
// (`tenant-payments/notices.ts`) for the tenant's administrators. The subject holds the payment's
// id, the code and, for a dispute that is open, the last day to answer: no payer and no sum. Their
// feature is `core`, because the payments of a tenant that was switched off are still worked off.

/** Money came in, but not the sum or the currency that was agreed. */
export const PAYMENTS_DIFFERS = defineNotificationKind({
  key: 'payments.differs',
  feature: 'core',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'payments.differs.title',
  bodyKey: 'payments.differs.body',
});

/** A payer's bank asks for the money of a payment back. */
export const PAYMENTS_DISPUTE = defineNotificationKind({
  key: 'payments.dispute',
  feature: 'core',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'payments.dispute.title',
  bodyKey: 'payments.dispute.body',
});

/** The bank has decided. */
export const PAYMENTS_DISPUTE_CLOSED = defineNotificationKind({
  key: 'payments.dispute_closed',
  feature: 'core',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'payments.dispute_closed.title',
  bodyKey: 'payments.dispute_closed.body',
});

/** A refund did not reach the payer, or nobody can find out here whether it did (Q45.907). */
export const PAYMENTS_REFUND_FAILED = defineNotificationKind({
  key: 'payments.refund_failed',
  feature: 'core',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'payments.refund_failed.title',
  bodyKey: 'payments.refund_failed.body',
});

// The kinds of what strangers send to a website (autobuild/SPEC.md Q45.806), raised by the job
// `sites.entries.tell` (`../sites/entries/tell.ts`). The subjects hold numbers alone, and no title
// names the lead: its name is a word of the sender and would leave by e-mail. Their feature is
// `core`, as the job's: what was sent before the websites were switched off is still told.

/** Entries that became leads: for who is responsible for the lead, else for the administrators. */
export const SITES_ENTRY_NEW = defineNotificationKind({
  key: 'sites.entry_new',
  feature: 'core',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'sites.entry_new.title',
  bodyKey: 'sites.entry_new.body',
});

/** Entries that wait for a person: once a day, for the administrators. */
export const SITES_ENTRIES_WAITING = defineNotificationKind({
  key: 'sites.entries_waiting',
  feature: 'core',
  defaults: { inbox: true, email: 'digest', push: false },
  titleKey: 'sites.entries_waiting.title',
  bodyKey: 'sites.entries_waiting.body',
  openDetail: (_subject, reader) => waitingDetail(reader),
});

/** More came in a day than the workspace's limit: once a day, for the administrators. */
export const SITES_ENTRIES_OVER = defineNotificationKind({
  key: 'sites.entries_over',
  feature: 'core',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'sites.entries_over.title',
  bodyKey: 'sites.entries_over.body',
});

/**
 * A member of the platform's staff looked at the tenant's own tests (design part 43; TAB1S09a): raised
 * by `commitStaffRead` (`experiments/staff-read.ts`) for the tenant's administrators, once per staff
 * member and UTC day (`dedupeKey`). Its feature is the inbox and not `experiments.core`: staff can read
 * the tests of a tenant that lost that feature. It names nobody, has no subject and leads nowhere.
 */
export const STAFF_READ_TESTS = defineNotificationKind({
  key: 'staff.read_tests',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'digest', push: false },
  titleKey: 'staff.read_tests.title',
  bodyKey: 'staff.read_tests.body',
});

// The kinds of a shared screen (docs/design/part-46.md, track TAS5): the sender is told when the
// job that mails a share could not do all of it. Neither names an address, a title or a reason; both
// lead to the page of one's own shares, which lists every share with the state of each address.

/** Where a notification about a share leads: one's own shares. */
const sharedLink = (): string => '/settings/shared';

/**
 * The sender's rights or the set-up of the workspace changed since they shared a copy, so a mail
 * that had not gone out yet was not sent; others of the same share may be out.
 */
export const SCREEN_SHARE_RIGHTS_CHANGED = defineNotificationKind({
  key: 'screens.share.rights_changed',
  feature: 'assistant.share',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'screens.share.rights_changed.title',
  bodyKey: 'screens.share.rights_changed.body',
  link: sharedLink,
});

/** Some or all mails of a share did not go out, or nobody knows whether they did. */
export const SCREEN_SHARE_NOT_SENT = defineNotificationKind({
  key: 'screens.share.not_sent',
  feature: 'assistant.share',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'screens.share.not_sent.title',
  bodyKey: 'screens.share.not_sent.body',
  link: sharedLink,
});

// How a load or an undo of the intake ended (docs/design/part-40-core.md 4.4): one notice a run to
// the person whose project it is (`loadNotice` of `intake/report.ts`). They hold ids only. No link:
// the page of an import is still to come (track TIMPSB).

/** A load or an undo came to its end. */
export const INTAKE_FINISHED = defineNotificationKind({
  key: 'intake.finished',
  feature: 'intake.core',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'intake.finished.title',
  bodyKey: 'intake.finished.body',
});

/** A load or an undo ended before it was through; what it did until then stays. */
export const INTAKE_FAILED = defineNotificationKind({
  key: 'intake.failed',
  feature: 'intake.core',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'intake.failed.title',
  bodyKey: 'intake.failed.body',
});

// The kinds of a website that staff took off the web, or that waited for them (autobuild/SPEC.md
// Q45.1202, Q45.1204), raised by the job
// `sites.tell` (`sites/tell-job.ts`) for the tenant's administrators, once per event. That job sends a
// service mail of its own in every stage of the bill, so the mail and the push of all three are off.
// Their feature is `core`: a site whose company lost `sites.core` can be stopped too. The subject
// holds the site's id and, for a stop, its code.

/** Why staff stopped a website, in words; a code without words is told as another reason. */
export function siteStopReason(code: unknown, locale: string): string {
  const key = `site.stopped.reason.${String(code)}`;
  return notificationText(hasNotificationText(key) ? key : 'site.stopped.reason.other', locale);
}

/** Staff took a website off the web. */
export const SITE_STOPPED = defineNotificationKind({
  key: 'site.stopped',
  feature: 'core',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'site.stopped.title',
  bodyKey: 'site.stopped.body',
  bodyDetail: async (subject, _tenantId, _store, locale) =>
    siteStopReason((subject as { code?: unknown } | null)?.code, locale),
});

/** Staff ended the stop; the website stays off until the company puts it online. */
export const SITE_STOP_ENDED = defineNotificationKind({
  key: 'site.stop_ended',
  feature: 'core',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'site.stop_ended.title',
  bodyKey: 'site.stop_ended.body',
});

/** Staff looked at a version that waited for them and let it go on; it is the company that says yes. */
export const SITE_CLEARED = defineNotificationKind({
  key: 'site.cleared',
  feature: 'core',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'site.cleared.title',
  bodyKey: 'site.cleared.body',
});
