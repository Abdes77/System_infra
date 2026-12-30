// The outbox handler `hosting.move_scheduled` (docs/design/part-30.md 2.22, the mail half): each
// admin of the tenant (`tenantAdmins`) gets one mail with the time of the read-only window in UTC
// and its expected length. The event's payload is `{ moveId, windowAt, expectedMinutes }`; no other
// field is read. The idempotency key names the move, the window and the person, so neither a repeat
// of the event nor a second event for the same window sends again, and another window does; the
// provider answers 409 when the text under a key differs, which counts as sent too. A
// window that has passed when the job runs is mailed to nobody.
import type { OutboxDelivery } from '@erp/db';
import { EmailSendError, sendEmail } from '../adapters/email.ts';
import { createAuth } from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import { hostingMoveNoticeMessage } from '../emails/index.ts';
import { tenantAdmins } from '../tenant-admins.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

interface MoveNotice {
  moveId: string;
  windowAt: Date;
  expectedMinutes: number | null;
}

/** The three fields of the payload, or null when one is missing or not valid. */
function noticeOf(payload: unknown): MoveNotice | null {
  const { moveId, windowAt, expectedMinutes } = (payload ?? {}) as Record<string, unknown>;
  if (typeof moveId !== 'string' || !UUID.test(moveId)) return null;
  if (typeof windowAt !== 'string' || !ISO_UTC.test(windowAt)) return null;
  const at = new Date(windowAt);
  // A day that does not exist (30 February) would be read as a later one.
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 19) !== windowAt.slice(0, 19)) {
    return null;
  }
  if (
    expectedMinutes !== null &&
    !(Number.isSafeInteger(expectedMinutes) && (expectedMinutes as number) >= 1)
  ) {
    return null;
  }
  return {
    moveId: moveId.toLowerCase(),
    windowAt: at,
    expectedMinutes: expectedMinutes as number | null,
  };
}

export async function hostingMoveScheduled(event: OutboxDelivery): Promise<void> {
  const notice = noticeOf(event.payload);
  if (!notice) throw new Error(`${event.topic} ${event.id}: the payload is not valid`);
  if (notice.windowAt.getTime() <= Date.now()) return;

  const admins = await tenantAdmins(event.tenantId);
  if (admins.length === 0) return;
  const { adapter } = await instanceOf(createAuth()).$context;
  const organization = await adapter.findOne<{ id: string; name: string }>({
    model: 'organization',
    where: [{ field: 'id', value: event.tenantId }],
  });
  if (!organization) return;

  // Every admin is tried; one failure does not keep the others from their mail, and the outbox
  // retries the event afterwards.
  const failures: unknown[] = [];
  for (const admin of admins) {
    if (!admin.email) continue;
    try {
      const message = await hostingMoveNoticeMessage(admin.email, {
        workspace: organization.name,
        windowAt: notice.windowAt,
        expectedMinutes: notice.expectedMinutes,
      });
      // Platform mail: the platform's own maintenance, counted for the tenant's `emails_sent`.
      await sendEmail({
        ...message,
        platform: true,
        tenantId: event.tenantId,
        idempotencyKey: `hosting-move:${notice.moveId}:${notice.windowAt.toISOString()}:${admin.userId}`,
      });
    } catch (error) {
      // 409: the provider holds this key with another text (the workspace renamed, another
      // expected length), so this person has the mail of this window.
      if (error instanceof EmailSendError && error.code === 'provider_409') continue;
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `${event.topic} ${event.id}: ${failures.length} of ${admins.length} emails failed`,
      { cause: failures[0] },
    );
  }
}
