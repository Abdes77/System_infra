// The outbox handlers of the custom-domain events (docs/design/part-01.md 2.7, item 1.10):
// `domains.expired`, `domains.failing` and `domains.deactivated` email each admin of the tenant
// (`tenantAdmins`). The job in `custom-domains.ts` writes the events, for the workspace's names
// without a `scope`, for the portal's with `scope: 'portal'` (T20ES03b: the email then speaks
// of the "portal address") and for a website's with `scope: 'site'` (TWS1: of the "website
// address"); any other scope throws, so the outbox keeps the event rather than mail it with the
// wrong text. A failed send makes the outbox retry the whole event, so an admin
// who already got the email may get a second copy (decided, as for `staff_access.started`).
import type { OutboxDelivery, OutboxHandler } from '@erp/db';
import { sendEmail } from './adapters/email.ts';
import {
  type DomainNoticeKind,
  type DomainNoticeScope,
  domainNoticeMessage,
} from './emails/index.ts';
import { tenantAdmins } from './tenant-admins.ts';

function domainNoticeHandler(kind: DomainNoticeKind, topic: string): OutboxHandler {
  return async (event: OutboxDelivery): Promise<void> => {
    const payload = (event.payload ?? {}) as {
      hostname?: unknown;
      deactivatesAt?: unknown;
      scope?: unknown;
    };
    if (typeof payload.hostname !== 'string' || payload.hostname === '') {
      throw new Error(`${topic} ${event.id}: the payload has no hostname`);
    }
    if (payload.scope !== undefined && payload.scope !== 'portal' && payload.scope !== 'site') {
      throw new Error(`${topic} ${event.id}: the payload has an unknown scope`);
    }
    const scope: DomainNoticeScope = payload.scope ?? 'workspace';
    const hostname = payload.hostname;
    const deadline =
      typeof payload.deactivatesAt === 'string' ? new Date(payload.deactivatesAt) : undefined;
    const deactivatesAt = deadline && !Number.isNaN(deadline.getTime()) ? deadline : undefined;

    const admins = await tenantAdmins(event.tenantId);
    // Every admin is tried; one failure does not keep the others from their mail, and the
    // outbox retries the event afterwards.
    const failures: unknown[] = [];
    for (const admin of admins) {
      if (!admin.email) continue;
      try {
        const message = await domainNoticeMessage(admin.email, {
          kind,
          scope,
          hostname,
          deactivatesAt,
        });
        // Platform mail (design part 9, 2.23): the platform's own notice about the custom
        // domain it hosts, from EMAIL_FROM, as the sending-domain alert. Sent for the event's
        // tenant: counted as its `emails_sent` (design part 11, 2.19).
        await sendEmail({ ...message, platform: true, tenantId: event.tenantId });
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) {
      throw new Error(
        `${topic} ${event.id}: ${failures.length} of ${admins.length} emails failed`,
        {
          cause: failures[0],
        },
      );
    }
  };
}

export const domainExpired = domainNoticeHandler('expired', 'domains.expired');
export const domainFailing = domainNoticeHandler('failing', 'domains.failing');
export const domainDeactivated = domainNoticeHandler('deactivated', 'domains.deactivated');
