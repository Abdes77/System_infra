// The outbox handler of `tenant.exported` (autobuild/SPEC.md Q12.96), which the end of an export that staff asked
// for writes in the tenant (`packages/server-admin/src/lifecycle/export.ts`): each admin of the tenant gets one
// email with the workspace, when the export was begun and, where the workspace has it, the audit log to read more
// in. It never holds a link to the file or who of the staff asked. Each in the language of the person's
// notification settings.
//
// A tenant that is closed or gone gets none (a deletion runs only on a closed one). The job queue does not even
// call the handler then: it skips the events of a closed tenant and keeps them, so the admins of a workspace that
// is opened again are told then (`sendWaitingEvents`). The look here is for one closed in between.
//
// Every admin is tried; a failed send makes the outbox repeat the event, and the key of the message (event and
// person) keeps a second copy from those who have theirs. An address the provider refuses is passed over, unless
// that leaves nobody who was told: our own sender may be what it refuses, and the failed job shows it.
import { getTenantDb, type OutboxDelivery, platformApi } from '@erp/db';
import { EmailSendError, sendEmail } from './adapters/email.ts';
import { cleanName } from './email/sender.ts';
import { tenantExportedMessage } from './emails/index.ts';
import { readUserSettings } from './notifications/prefs.ts';
import { tenantAdmins } from './tenant-admins.ts';

/**
 * What no repeat would change: the provider refuses this message or its address, or has sent the mail of this key
 * before with another text. Any other refusal (a key that was withdrawn, a sender that is not verified) is ours to
 * repair and must not pass in silence: platform mail has no row that would tell of it.
 */
const isOver = (error: unknown): error is EmailSendError =>
  error instanceof EmailSendError &&
  (error.code === 'provider_400' ||
    error.code === 'provider_422' ||
    error.keyConflict === 'other_payload');

export async function tenantExported(event: OutboxDelivery): Promise<void> {
  const { tenantId } = event;
  const at = (event.payload as { exportedAt?: unknown } | null)?.exportedAt;
  const exportedAt = new Date(typeof at === 'string' ? at : Number.NaN);
  if (Number.isNaN(exportedAt.getTime())) {
    throw new Error(`tenant.exported ${event.id}: the payload has no time`);
  }
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (runtime?.status !== 'active') return;

  const info = await platformApi().email_tenant_info(tenantId);
  const tenant = cleanName(info.name, 80) || info.subdomain;
  const admins = (await tenantAdmins(tenantId)).filter((admin) => admin.email);
  const languages = await getTenantDb(tenantId).read(async (tx) => {
    const found = new Map<string, string | null>();
    for (const { userId } of admins) {
      found.set(userId, (await readUserSettings(tx, userId)).locale);
    }
    return found;
  });

  const failures: unknown[] = [];
  const refused: EmailSendError[] = [];
  for (const admin of admins) {
    try {
      const message = await tenantExportedMessage(admin.email, {
        tenant,
        exportedAt,
        auditLog: runtime.features.includes('audit.log'),
        lang: languages.get(admin.userId) ?? 'en',
      });
      // Platform mail, as for a sign-in of support (`staff-access.ts`): the platform tells what its own staff did.
      await sendEmail({
        ...message,
        platform: true,
        tenantId,
        idempotencyKey: `tenant.exported:${event.id}:${admin.userId}`,
      });
    } catch (error) {
      if (isOver(error)) {
        console.warn('tenant.exported: an email was refused', {
          event: event.id,
          code: error.code,
        });
        // A key used with another text: that mail is out.
        if (error.keyConflict !== 'other_payload') refused.push(error);
      } else failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `tenant.exported ${event.id}: ${failures.length} of ${admins.length} emails failed`,
      { cause: failures[0] },
    );
  }
  if (refused.length > 0 && refused.length === admins.length) {
    throw new Error(`tenant.exported ${event.id}: none of ${admins.length} admins was told`, {
      cause: refused[0],
    });
  }
}
