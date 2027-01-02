// The outbox handler of `tenant.exported` (autobuild/SPEC.md Q12.96), which the end of an export that staff asked
// for writes in the tenant (`packages/server-admin/src/lifecycle/export.ts`): each admin of the tenant gets one
// email with the workspace, the time the data is of and where to read more. It never holds a link to the file or
// who of the staff asked. Each in the language of the person's notification settings.
//
// A tenant that is closed or gone gets none, and the event ends: a deletion runs only on a closed one. Every
// admin is tried; a failed send makes the outbox repeat the event, and the key of the message (event and person)
// keeps a second copy from those who have theirs. An address the provider refuses for good is over.
import { getTenantDb, type OutboxDelivery, platformApi } from '@erp/db';
import { EmailSendError, sendEmail } from './adapters/email.ts';
import { cleanName } from './email/sender.ts';
import { tenantExportedMessage } from './emails/index.ts';
import { readUserSettings } from './notifications/prefs.ts';
import { tenantAdmins } from './tenant-admins.ts';

export async function tenantExported(event: OutboxDelivery): Promise<void> {
  const { tenantId } = event;
  const at = (event.payload as { exportedAt?: unknown } | null)?.exportedAt;
  const exportedAt = new Date(typeof at === 'string' ? at : Number.NaN);
  if (Number.isNaN(exportedAt.getTime())) {
    throw new Error(`tenant.exported ${event.id}: the payload has no time`);
  }
  if ((await platformApi().tenant_runtime(tenantId))?.status !== 'active') return;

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
  for (const admin of admins) {
    try {
      const message = await tenantExportedMessage(admin.email, {
        tenant,
        exportedAt,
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
      if (error instanceof EmailSendError && !error.transient) continue;
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `tenant.exported ${event.id}: ${failures.length} of ${admins.length} emails failed`,
      { cause: failures[0] },
    );
  }
}
