// The job `screens.share.send` (docs/design/part-46.md, step TAS5S07r): mails one share, a link or
// a copy, one mail for each address. Payload `{ shareId }`; `createShare` queues it.
//
// One run: the row, the sender's rights as they are now, whether the share still stands; for a copy
// whether the sender may still export and still has the rights they shared with, and the PDF; for a
// link its address. Then each recipient in order: take, send, record.
//
// Each address gets the mail once, whatever dies:
// - `takeRecipient` commits a lease before anything is sent; while it runs nobody else sends to
//   that address, and only its holder writes what became of the mail.
// - Every attempt has the same key, message id and audience, so the message log or the provider
//   answers a mail that is out with the first one. A PDF is made anew and differs; the provider
//   then says that the key was used with another payload, and that counts as sent only when the
//   earlier attempt is known to be dead (`keyTaken`), which is what the end of the lease says.
// - What nobody can tell is `unconfirmed`, never sent again.
//
// A feature that is off ends the job in `@erp/jobs`. Who knows the shape of a checked screen hands
// in `cut`; no process defines the job without it.
import { type Json, platformApi, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { defineJob, type JobContext, type JobResult, jobByName, RUN_LIMIT_MS } from '@erp/jobs';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { textDir } from '@erp/print';
import { type EmailAttachment, EmailSendError, sendEmail } from '../adapters/email.ts';
import { createAuth } from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import { tenantMemberByEmail } from '../auth/members.ts';
import { type MemberAccess, permissionsVersion } from '../context.ts';
import { screenShareMessage } from '../emails/index.ts';
import { shareTitle } from '../emails/screen-share-title.tsx';
import { TenantLinkError, tenantLink } from '../jobs/tenant-link.ts';
import { type Recipient, recipientAccess } from '../notifications/recipient.ts';
import { exportAccess } from '../print/access.ts';
import { mayExport, mayExportTypes } from '../reports/may-export.ts';
import { makeScreenCopy, ScreenCopyError } from './copy.ts';
import type { ScreenTree } from './page.ts';
import {
  endShare,
  giveUpRecipient,
  type MailState,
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
/** With less of the run left no further recipient is begun. */
const MIN_LEFT_MS = 5_000;
/** The provider call ends this long before the run, so that its outcome can be written. */
const RESERVE_MS = 2_000;
const FILE_NAME = 'shared-screen.pdf';

/** Codes of a copy that another attempt would answer the same. */
const COPY_ENDS: ReadonlySet<string> = new Set([
  'too_large',
  'renderer_refused',
  'renderer_missing',
]);
/** The code of a copy that failed for no known reason, on the last attempt. */
const COPY_FAILED = 'copy_failed';

/** One run on one share. */
interface Run {
  ctx: JobContext;
  deps: SendDeps;
  share: ShareRow;
  sender: Recipient;
  features: readonly string[];
  startedAt: number;
}
/** What every mail of the share holds. */
interface Contents {
  link: string | null;
  attachments: EmailAttachment[];
  missing: number;
}

const again = (afterSeconds: number): JobResult => ({ again: { afterSeconds } });
const untilTime = (iso: string): JobResult =>
  again(Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 1000)));

/** Ends the share; continues after the lease when another run's call may still be at work. */
async function end(ctx: JobContext, id: string, how: ShareEnd): Promise<JobResult> {
  const left = await endShare((change) => ctx.commit(change), ctx.actor, id, how);
  if (left) return untilTime(left.waitUntil);
}

/** Why a copy may not be sent any more, or null; a link holds nothing and needs neither right. */
function refusedCopy({ share, sender, features }: Run): ShareEnd | null {
  if (share.kind !== 'copy') return null;
  if (!mayExport({ features })) return { state: 'failed', code: 'no_export' };
  const { config, configVersion, attributesHash } = sender.access;
  const version = permissionsVersion(config.heldRoleIds, configVersion, attributesHash);
  return version === share.permissionsVersion
    ? null
    : { state: 'rights_changed', code: 'rights_changed' };
}

/** The screen as the sender may export it now, as the attachment; or how the share ends. */
async function copyContents(run: Run): Promise<Contents | ShareEnd> {
  const { ctx, deps, share, sender, features } = run;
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

/** Sends the mail of a recipient this run holds, and writes what became of it. */
async function sendTaken(
  run: Run,
  recipient: ShareRecipient,
  taken: Extract<TakenRecipient, { taken: true }>,
  contents: Contents,
  workspace: string,
): Promise<void> {
  const { ctx, share, sender } = run;
  const ref = { id: share.id, n: recipient.n };
  let state: MailState;
  try {
    const message = await screenShareMessage(recipient.address, {
      kind: share.kind,
      sender: sender.name || sender.email,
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
        await releaseRecipient(ctx.db, ctx.actor, ref, { leaseId: taken.leaseId });
      }
      throw error;
    }
  }
  await recordRecipient(ctx.db, ctx.actor, ref, { leaseId: taken.leaseId, state });
}

/**
 * Step 5: each recipient that is not final, in order. Resolves to how the run ends when it does not
 * go on to the end of the share.
 */
async function sendAll(
  run: Run,
  contents: Contents | null,
): Promise<{ result: JobResult } | { over: ShareEnd } | null> {
  const { ctx, deps, share, startedAt } = run;
  const workspace = contents ? await workspaceName(ctx.tenantId) : '';
  let begun = 0;
  for (const recipient of share.recipients) {
    const turn = recipientTurn(recipient, new Date(startedAt));
    if (turn === 'final' || turn === 'wait') continue;
    // The runner fails a run whose time is up, whatever it answers.
    if (ctx.signal.aborted) return { result: again(1) };
    if (begun > 0 && startedAt + RUN_LIMIT_MS - Date.now() < MIN_LEFT_MS) {
      return { result: again(1) };
    }
    begun += 1;
    const ref = { id: share.id, n: recipient.n };
    if (turn === 'give_up') {
      await giveUpRecipient(ctx.db, ctx.actor, ref);
      continue;
    }
    if (!contents) continue;
    const isMember =
      recipient.audience === undefined &&
      (await tenantMemberByEmail(ctx.tenantId, recipient.address)) !== null;
    const taken = await takeRecipient(ctx.db, ctx.actor, ref, {
      audience: isMember ? 'member' : 'external',
      leaseMs: deps.leaseMs ?? LEASE_MS,
    });
    if (taken.taken) await sendTaken(run, recipient, taken, contents, workspace);
    else if (taken.why === 'gone') return { result: undefined };
    else if (taken.why !== 'later') return { over: { state: 'done', code: taken.why } };
  }
  return null;
}

/**
 * Step 4: the contents of the mails, or how the share ends; with `error`, the run still fails after
 * that, so the failure is seen.
 */
async function contentsOf(run: Run): Promise<Contents | (ShareEnd & { error?: unknown })> {
  if (run.share.kind === 'link') return linkContents(run);
  try {
    return await copyContents(run);
  } catch (error) {
    // Every place of the tenant's database was taken: the runner comes back after a wait and uses
    // no attempt, so the share does not end here, also not on the last one.
    if (error instanceof TenantBusyError) throw error;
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
  const finish = (how: ShareEnd) => end(ctx, share.id, how);

  const features = (await platformApi().tenant_runtime(ctx.tenantId))?.features ?? [];
  // Caches of this run alone: the shared ones keep what was true up to 30 seconds ago.
  const sender = await recipientAccess(ctx.db, ctx.tenantId, share.ownerId, newId(), {
    roles: createRoleCache(),
    attributes: createAttributeCache(),
  });
  if (!sender) return finish({ state: 'failed', code: 'member_missing' });
  const over = overCode(share, new Date());
  if (over) return finish({ state: 'done', code: over });

  const run: Run = { ctx, deps, share, sender, features, startedAt };
  const turns = share.recipients.map((r) => recipientTurn(r, new Date(startedAt)));
  if (turns.some((turn) => turn !== 'final')) {
    const refused = refusedCopy(run);
    if (refused) return finish(refused);
    // Nobody to send to now: no PDF is made for a run that only waits or gives up.
    let contents: Contents | null = null;
    if (turns.some((turn) => turn === 'claim' || turn === 'take_up')) {
      const made = await contentsOf(run);
      if ('state' in made) {
        const later = await finish(made);
        if (!later && made.error !== undefined) throw made.error;
        return later;
      }
      contents = made;
    }
    const stopped = await sendAll(run, contents);
    if (stopped) return 'over' in stopped ? finish(stopped.over) : stopped.result;
  }

  // Read again: another run may have worked on the same share.
  const now = await readShare(ctx.db, share.id);
  if (now?.state !== 'queued') return;
  const open = now.recipients.filter((r) => recipientTurn(r, new Date()) !== 'final');
  if (open.length === 0) return finish({ state: 'done', code: null });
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
    handler: (ctx) => shareSendRun(ctx, deps),
  });
}
