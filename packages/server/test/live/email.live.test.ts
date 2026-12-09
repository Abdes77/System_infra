// Sends one real message through Resend. Run with `pnpm test:live email`; skipped without
// RESEND_API_KEY and LIVE_EMAIL_TO.
import { describe, expect, it } from 'vitest';
import { sendEmail } from '../../src/adapters/email.ts';

const ready = Boolean(process.env.RESEND_API_KEY && process.env.LIVE_EMAIL_TO);

describe.skipIf(!ready)('live email', () => {
  it('sends one message through Resend', async () => {
    await expect(
      sendEmail({
        to: process.env.LIVE_EMAIL_TO as string,
        subject: 'ERP live email check',
        html: '<p>Live check from the adapter test.</p>',
        text: 'Live check from the adapter test.',
        platform: true,
      }),
    ).resolves.toMatchObject({ status: 'sent', messageId: null });
    expect(true).toBe(true);
  });
});
