// Sends one real portal sign-in code through Resend. Run with `pnpm test:live portal`; skipped
// without RESEND_API_KEY and LIVE_EMAIL_TO.
import { describe, expect, it } from 'vitest';
import { sendPortalCode } from '../../src/portal/emails.ts';

const ready = Boolean(process.env.RESEND_API_KEY && process.env.LIVE_EMAIL_TO);

describe.skipIf(!ready)('live portal email', () => {
  it('sends one portal sign-in code through Resend', async () => {
    await expect(
      sendPortalCode(
        {
          tenantId: '00000000-0000-4000-8000-000000000000',
          to: process.env.LIVE_EMAIL_TO as string,
          code: '123456',
          portalName: 'Live check portal',
        },
        // The tenant above does not exist: nothing is counted.
        { usage: async () => {} },
      ),
    ).resolves.toMatchObject({ status: 'sent', messageId: null });
  });
});
