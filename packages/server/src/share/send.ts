// The job `screens.share.send` (docs/design/part-46.md, step TAS5S07r): mails one share, a link or
// a copy, one mail for each address. Payload `{ shareId }`; `createShare` queues it.
//
// One run: the row, the question below, and what the mails hold: for a copy the PDF, for a link its
// address. Then each recipient in order: ask again, take, send, record.
//
// The question (`ask`): is the sender still a member, does the share still stand, is the account of
// the workspace open (`accountOpen` of `@erp/jobs`: one that does not pay mails nothing, and the
// share ends at once instead of going out weeks later), has it still the two features
// `screens.share` asks for, less what a trial's offer takes away; and for a copy, may the workspace still export and has the sender still the rights
// they shared with. Every time it reads anew and with caches of its own. A change between its answer
// and the provider's is not seen: that is the claim and one call, and it is accepted.
//
// A run that gets to no address because its time is up fails and uses up an attempt: `again` would
// start the count of attempts anew, so a question that is always slow would never end.
//
// Each address gets the mail once, whatever dies:
// - `takeRecipient` commits a lease before anything is sent; while it runs nobody else sends to
//   that address, and only its holder writes what became of the mail.
// - Every attempt has the same key, message id and audience, so the message log or the provider
//   answers a mail that is out with the first one. A PDF is made anew and differs; the provider
//   then says that the key was used with another payload, and that counts as sent only when the
//   earlier attempt is known to be dead (`keyTaken`), which is what the end of the lease says.
// - What nobody can tell is `unconfirmed`, never sent again.
// - Killed, or a call nobody answered (a time out, a cut connection, a 5xx), and then refused (429,
//   a refusal, a pause): `unconfirmed`. The refusal speaks of the later attempt only, so the
//   recipient stays marked (`unanswered`) and ends as `sent` or `unconfirmed`, never as not sent.
//
// A feature that is off ends the job in `@erp/jobs`. Who knows the shape of a checked screen hands
// in `cut`; no process defines the job without it.
import { type Json, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  accountOpen,
  defineJob,
  type JobContext,
  type JobResult,
  jobByName,
  RUN_LIMIT_MS,
} from '@erp/jobs';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { textDir } from '@erp/print';
import { type EmailAttachment, EmailSendError, sendEmail } from '../adapters/email.ts';
import { createAuth } from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import { tenantMemberByEmail } from '../auth/members.ts';
import { type MemberAccess, permissionsVersion } from '../context.ts';
import { screenShareMessage } from '../emails/index.ts';
import { shareTitle } from '../emails/screen-share-title.tsx';
import { waitsForDatabase } from '../hosting/waits.ts';
import { TenantLinkError, tenantLink } from '../jobs/tenant-link.ts';
import { allowanceIn } from '../middleware/allowance.ts';
import { type Recipient, recipientAccess } from '../notifications/recipient.ts';
import { exportAccess } from '../print/access.ts';
import { mayExport, mayExportTypes } from '../reports/may-export.ts';
import { makeScreenCopy, ScreenCopyError } from './copy.ts';
import type { ScreenTree } from './page.ts';
import { hasSomethingToSee, holdsWebAddress } from './plain-line.ts';
import {
  endShare,
  giveUpRecipient,
  type MailState,
  outcomeOf,
  overCode,
  readShare,
  recipientTurn,
  recordRecipient,
  releaseRecipient,
  SCREENS_SHARE_SEND_JOB,
  type ShareEnd,
  type ShareRecipient,
  type ShareRow,
  shareMailKey,
  type TakenRecipient,
  takeRecipient,
} from './store.ts';

/** Cuts the stored screen to what the sender may see now; null when nothing is left. */
export type CutForSender = (
  access: MemberAccess,
  features: readonly string[],
  screen: Json,
) => Promise<{
  screen: ScreenTree | null;
  removed: number;
  /** The record types the cut screen names. */
  typeIds: string[];
}>;

export interface SendDeps {
  cut: CutForSender;
  /** How long a claim holds; default 60,000. Longer than a run, so a call has ended before it. */
  leaseMs?: number;
  /** Until when, from the start of the run, the PDF must be made; default 13,000. */
  copyMs?: number;
}

const LEASE_MS = 60_000;
const COPY_MS = 13_000;
/** With less of the run left no recipient is claimed. */
const MIN_LEFT_MS = 5_000;
/** The provider call ends this long before the run, so that its outcome can be written. */
const RESERVE_MS = 2_000;
const FILE_NAME = 'shared-screen.pdf';

/** What `screens.share` asks for: without both nobody could open the link or share a copy. */
const SHARE_FEATURES = ['assistant.share', 'assistant.screens'] as const;

/** The code of a share whose workspace may not write: unpaid, or its trial has ended. */
const ACCOUNT_NOT_OPEN = 'account_not_open';

/** Codes of a copy that another attempt would answer the same. */
const COPY_ENDS: ReadonlySet<string> = new Set([
  'too_large',
  'renderer_refused',
  'renderer_missing',
]);
/** The code of a copy that failed for no known reason, on the last attempt. */
const COPY_FAILED = 'copy_failed';
/** The codes of a run that got to no address in time, and of a question that failed; as above. */
const TOO_SLOW = 'too_slow';
const CHECK_FAILED = 'check_failed';

/** A run that ended before it could claim anybody. */
class TooSlowError extends Error {
  readonly code = TOO_SLOW;
  constructor() {
    super('share send: no time was left to claim a recipient');
    this.name = 'TooSlowError';
  }
}

/** One run on one share. */
interface Run {
  ctx: JobContext;
  deps: SendDeps;
  share: ShareRow;
  startedAt: number;
  /**
   * The features of `tenant_runtime` as last read, null before. Who is told of an end depends on
   * these, not on what the bill leaves of them.
   */
  told: readonly string[] | null;
}
/** The sender and the workspace's features at one moment. */
interface Standing {
  sender: Recipient;
  /** As `allowanceIn` leaves them. */
  features: readonly string[];
}
/** What every mail of the share holds. */
interface Contents {
  link: string | null;
  attachments: EmailAttachment[];
  missing: number;
}
/** How the share ends; with `error` the run still fails after that, so the failure is seen. */
type Ending = ShareEnd & { error?: unknown };

const again = (afterSeconds: number): JobResult => ({ again: { afterSeconds } });
const untilTime = (iso: string): JobResult =>
  again(Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 1000)));

/** Ends the share; continues after the lease when another run's call may still be at work. */
async function end(run: Run, { error, ...how }: Ending): Promise<JobResult> {
  const { ctx, share } = run;
  // Read before the change: under the lock of the share nothing outside its database is waited for.
  const features = run.told ?? (await platformApi().tenant_runtime(ctx.tenantId))?.features ?? [];
  const left = await endShare((change) => ctx.commit(change), ctx.actor, share.id, how, {
    features,
  });
  if (left) return untilTime(left.waitUntil);
  if (error !== undefined) throw error;
}

/** What the sender and the workspace have now, or how the share ends; see `ask`. */
async function standingNow(run: Run, mailsLeft: boolean): Promise<Standing | ShareEnd> {
  const { ctx, share } = run;
  // Caches of this question alone: the shared ones keep what was true up to 30 seconds ago.
  const sender = await recipientAccess(ctx.db, ctx.tenantId, share.ownerId, newId(), null, {
    roles: createRoleCache(),
    attributes: createAttributeCache(),
  });
  if (!sender) return { state: 'failed', code: 'member_missing' };
  const over = overCode(share, new Date());
  if (over) return { state: 'done', code: over };
  if (!mailsLeft) return { sender, features: [] };

  const platform = platformApi();
  const runtime = await platform.tenant_runtime(ctx.tenantId);
  run.told = runtime?.features ?? [];
  if (!runtime) return { state: 'failed', code: 'feature_off' };
  const billing = await platform.billing_state(ctx.tenantId);
  if (!accountOpen({ status: runtime.status, stage: billing.stage })) {
    return { state: 'failed', code: ACCOUNT_NOT_OPEN };
  }
  const { features } = allowanceIn({ features: runtime.features, limits: runtime.limits }, billing);
  if (!SHARE_FEATURES.every((key) => features.includes(key))) {
    return { state: 'failed', code: 'feature_off' };
  }
  // A link holds nothing and needs neither right.
  if (share.kind === 'copy') {
    if (!mayExport({ features })) return { state: 'failed', code: 'no_export' };
    const { config, configVersion, attributesHash } = sender.access;
    const version = permissionsVersion(config.heldRoleIds, configVersion, attributesHash);
    if (version !== share.permissionsVersion) {
      return { state: 'rights_changed', code: 'rights_changed' };
    }
  }
  return { sender, features };
}

/**
 * The one question, at the start and again before each claim: may mails of this share go out now?
 * Without `mailsLeft` it asks for the membership only: a share whose mails are all out ends `done`
 * whatever changed since. An error is no answer: it is thrown, on the last attempt after the end.
 */
async function ask(run: Run, mailsLeft: boolean): Promise<Standing | Ending> {
  try {
    return await standingNow(run, mailsLeft);
  } catch (error) {
    // The database lets the tenant in later: the runner comes back and uses no attempt. A run whose
    // time is up can end nothing.
    const { lastAttempt, signal } = run.ctx;
    if (waitsForDatabase(error) || !lastAttempt || signal.aborted) throw error;
    return mailsLeft
      ? { state: 'failed', code: CHECK_FAILED, error }
      : { state: 'done', code: null, error };
  }
}

/** How a run stops before the end of the share. */
type Stop = { result: JobResult } | { over: Ending };

/**
 * Whether the run stops because it is cut off or has less than `needMs` left. One that `gotOn`,
 * claimed or gave up somebody, comes again; one that did not fails.
 */
function outOfTime({ ctx, startedAt }: Run, gotOn: boolean, needMs = MIN_LEFT_MS): Stop | null {
  // The runner fails a run whose time is up, whatever it answers.
  if (ctx.signal.aborted) return { result: again(1) };
  if (startedAt + RUN_LIMIT_MS - Date.now() >= needMs) return null;
  if (gotOn) return { result: again(1) };
  const error = new TooSlowError();
  if (!ctx.lastAttempt) throw error;
  return { over: { state: 'failed', code: TOO_SLOW, error } };
}

/** The screen as the sender may export it now, as the attachment; or how the share ends. */
async function copyContents(run: Run, now: Standing): Promise<Contents | ShareEnd> {
  const { ctx, deps, share } = run;
  const { sender, features } = now;
  const cut = await deps.cut(sender.access, features, share.screen);
  if (!cut.screen) return { state: 'failed', code: 'nothing_left' };
  const exporting = exportAccess(ctx.db, sender.access, {
    userId: share.ownerId,
    staffId: null,
    requestId: newId(),
  });
  if (!(await mayExportTypes(exporting, cut.typeIds)))
    return { state: 'failed', code: 'no_export' };
  const { pdf, missing } = await makeScreenCopy({
    db: ctx.db,
    tenantId: ctx.tenantId,
    userId: share.ownerId,
    access: sender.access,
    features,
    screen: cut.screen,
    title: shareTitle(share.title, share.lang),
    lang: share.lang,
    timeZone: share.timeZone,
    deadline: run.startedAt + (deps.copyMs ?? COPY_MS),
    signal: ctx.signal,
  });
  return {
    link: null,
    attachments: [{ filename: FILE_NAME, contentType: 'application/pdf', content: pdf }],
    missing: missing + cut.removed,
  };
}

/** The address of the live screen; or how the share ends. */
async function linkContents({ ctx, share }: Run): Promise<Contents | ShareEnd> {
  try {
    const link = await tenantLink(ctx.tenantId, `/shared/${share.id}`);
    return { link, attachments: [], missing: 0 };
  } catch (error) {
    if (error instanceof TenantLinkError) return { state: 'failed', code: error.code };
    throw error;
  }
}

/** The name of the workspace, read now. */
async function workspaceName(tenantId: string): Promise<string> {
  const { adapter } = await instanceOf(createAuth()).$context;
  const organization = await adapter.findOne<{ name: string }>({
    model: 'organization',
    where: [{ field: 'id', value: tenantId }],
  });
  return organization?.name ?? '';
}

/** `work` with a signal that ends with the run's, or `RESERVE_MS` before the run's time is up. */
async function inTime<T>(run: Run, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  const abort = () => stop.abort();
  const left = run.startedAt + RUN_LIMIT_MS - RESERVE_MS - Date.now();
  const timer = setTimeout(abort, Math.max(left, 0));
  run.ctx.signal.addEventListener('abort', abort, { once: true });
  if (run.ctx.signal.aborted) abort();
  try {
    return await work(stop.signal);
  } finally {
    clearTimeout(timer);
    run.ctx.signal.removeEventListener('abort', abort);
  }
}

/** Whether a name can stand in the sentences of the mail: it shows something and no web address. */
const mayNameSender = (name: string) => hasSomethingToSee(name) && !holdsWebAddress(name);

/** Sends the mail of a recipient this run holds, and writes what became of it. */
async function sendTaken(
  run: Run,
  sender: Recipient,
  recipient: ShareRecipient,
  taken: Extract<TakenRecipient, { taken: true }>,
  contents: Contents,
  workspace: string,
): Promise<void> {
  const { ctx, share } = run;
  const ref = { id: share.id, n: recipient.n };
  let state: MailState;
  try {
    const message = await screenShareMessage(recipient.address, {
      kind: share.kind,
      sender: mayNameSender(sender.name) ? sender.name : sender.email,
      workspace,
      title: shareTitle(share.title, share.lang),
      note: share.note,
      link: contents.link,
      external: taken.audience === 'external',
      missing: contents.missing,
      lang: share.lang,
      dir: textDir(share.lang),
    });
    const result = await inTime(run, (signal) =>
      sendEmail({
        ...message,
        attachments: contents.attachments,
        tenant: {
          id: ctx.tenantId,
          audience: taken.audience,
          kind: 'screen_share',
          ref: { kind: 'shared_screen', id: share.id },
        },
        tenantId: ctx.tenantId,
        messageId: taken.messageId,
        idempotencyKey: shareMailKey(share.id, recipient.n),
        signal,
        // The lease of the attempt before is over, so that attempt is dead.
        ...(taken.takeUp ? { keyTaken: 'sent' as const } : {}),
      }),
    );
    state = result.status;
  } catch (error) {
    // The next run mails with the same key, once the lease of this one is over.
    if (waitsForDatabase(error)) throw error;
    const code = error instanceof EmailSendError ? error.code : '';
    if (error instanceof EmailSendError && !error.transient) {
      state = 'failed';
    } else if (ctx.lastAttempt) {
      // 429: the provider took nothing. Of everything else nobody knows.
      state = code === 'provider_429' ? 'failed' : 'unconfirmed';
    } else {
      // After an answer the next run may act at once. After none the lease runs on: the call may
      // still be at work, and what it does must not be taken for a dead attempt's.
      if (/^provider_(429|5\d\d)$/.test(code)) {
        await releaseRecipient(ctx.db, ctx.actor, ref, {
          leaseId: taken.leaseId,
          tookNothing: code === 'provider_429',
        });
      }
      throw error;
    }
  }
  await recordRecipient(ctx.db, ctx.actor, ref, {
    leaseId: taken.leaseId,
    state: outcomeOf(taken, state),
  });
}

/**
 * Step 5: each recipient that is not final, in order; the question stands before every claim.
 * Resolves to how the run ends when it does not go on to the end of the share.
 */
async function sendAll(run: Run, contents: Contents | null): Promise<Stop | null> {
  const { ctx, deps, share, startedAt } = run;
  const workspace = contents ? await workspaceName(ctx.tenantId) : '';
  /** This run has claimed or given up somebody. */
  let gotOn = false;
  for (const recipient of share.recipients) {
    const turn = recipientTurn(recipient, new Date(startedAt));
    if (turn === 'final' || turn === 'wait') continue;
    const ref = { id: share.id, n: recipient.n };
    if (turn === 'give_up') {
      // Nothing is mailed here, so the first one needs no time to be left.
      const stop = gotOn || ctx.signal.aborted ? outOfTime(run, true) : null;
      if (stop) return stop;
      await giveUpRecipient(ctx.db, ctx.actor, ref);
      gotOn = true;
      continue;
    }
    if (!contents) continue;
    const isMember =
      recipient.audience === undefined &&
      (await tenantMemberByEmail(ctx.tenantId, recipient.address)) !== null;
    // The question may wait for a place of the tenant, so the time is looked at after it: a claim
    // with none left would leave an address `unconfirmed` that was never mailed.
    const now = await ask(run, true);
    if (ctx.signal.aborted) return { result: again(1) };
    if ('state' in now) return { over: now };
    const stop = outOfTime(run, gotOn);
    if (stop) return stop;
    const taken = await takeRecipient(ctx.db, ctx.actor, ref, {
      audience: isMember ? 'member' : 'external',
      leaseMs: deps.leaseMs ?? LEASE_MS,
    });
    if (taken.taken) {
      gotOn = true;
      await sendTaken(run, now.sender, recipient, taken, contents, workspace);
    } else if (taken.why === 'gone') return { result: undefined };
    else if (taken.why !== 'later') return { over: { state: 'done', code: taken.why } };
  }
  return null;
}

/** Step 4: the contents of the mails, or how the share ends. */
async function contentsOf(run: Run, now: Standing): Promise<Contents | Ending> {
  if (run.share.kind === 'link') return linkContents(run);
  try {
    return await copyContents(run, now);
  } catch (error) {
    // The database lets the tenant in later: the runner comes back after a wait and uses no attempt,
    // so the share does not end here, also not on the last one.
    if (waitsForDatabase(error)) throw error;
    const code = error instanceof ScreenCopyError ? error.code : COPY_FAILED;
    if (COPY_ENDS.has(code)) return { state: 'failed', code };
    if (run.ctx.lastAttempt) return { state: 'failed', code, error };
    throw error;
  }
}

/** One run of the job. */
export async function shareSendRun(ctx: JobContext, deps: SendDeps): Promise<JobResult> {
  const startedAt = Date.now();
  const { shareId } = (ctx.event?.payload ?? {}) as { shareId?: unknown };
  const share = typeof shareId === 'string' ? await readShare(ctx.db, shareId) : null;
  if (share?.state !== 'queued') return;

  const run: Run = { ctx, deps, share, startedAt, told: null };
  const turns = share.recipients.map((r) => recipientTurn(r, new Date(startedAt)));
  const mailsLeft = turns.some((turn) => turn !== 'final');
  const standing = await ask(run, mailsLeft);
  if ('state' in standing) return end(run, standing);
  if (mailsLeft) {
    // Nobody to send to now: no PDF is made for a run that only waits or gives up.
    let contents: Contents | null = null;
    if (turns.some((turn) => turn === 'claim' || turn === 'take_up')) {
      // Past `COPY_MS` a copy would end as `too_large`, when only the question was slow.
      const needMs = share.kind === 'copy' ? RUN_LIMIT_MS - COPY_MS : MIN_LEFT_MS;
      const late = outOfTime(run, false, needMs);
      if (late) return 'over' in late ? end(run, late.over) : late.result;
      const made = await contentsOf(run, standing);
      if ('state' in made) return end(run, made);
      contents = made;
    }
    const stopped = await sendAll(run, contents);
    if (stopped) return 'over' in stopped ? end(run, stopped.over) : stopped.result;
  }

  // Read again: another run may have worked on the same share.
  const now = await readShare(ctx.db, share.id);
  if (now?.state !== 'queued') return;
  const open = now.recipients.filter((r) => recipientTurn(r, new Date()) !== 'final');
  if (open.length === 0) return end(run, { state: 'done', code: null });
  const leases = open.map((r) => (r.state === 'sending' && r.leaseUntil) || '').sort();
  return leases[0] ? untilTime(leases[0]) : again(1);
}

/** Defines the job `screens.share.send`, unless this process knows it already. */
export function defineScreensShareSend(deps: SendDeps): void {
  if (jobByName(SCREENS_SHARE_SEND_JOB)) return;
  defineJob({
    name: SCREENS_SHARE_SEND_JOB,
    queue: 'bulk',
    feature: 'assistant.share',
    // Runs in every stage to end the share: the handler asks the stage itself and mails nothing.
    account: 'records',
    handler: (ctx) => shareSendRun(ctx, deps),
  });
}
