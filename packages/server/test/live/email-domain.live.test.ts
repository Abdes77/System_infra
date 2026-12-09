// Proves a real sending domain with the real provider (design part 9, section 8 "No real domain",
// and decision 020): adds the domain at Resend, prints the DNS records to create, waits until the
// provider verifies them (up to 10 minutes), sends one message from `check@<domain>` to
// LIVE_EMAIL_TO, and removes the domain again. Run with `pnpm test:live email-domain`; skipped
// without RESEND_API_KEY and LIVE_EMAIL_DOMAIN (and LIVE_EMAIL_TO, where the message goes).
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { emailProvider } from '../../src/adapters/email-provider.ts';

const ready = Boolean(
  process.env.RESEND_API_KEY && process.env.LIVE_EMAIL_DOMAIN && process.env.LIVE_EMAIL_TO,
);

const POLL_EVERY_MS = 15_000;
const WAIT_MS = 10 * 60 * 1000;

describe.skipIf(!ready)('live email domain', () => {
  it(
    'verifies a real domain and sends one message from it',
    async () => {
      const domain = (process.env.LIVE_EMAIL_DOMAIN as string).trim().toLowerCase();
      const to = process.env.LIVE_EMAIL_TO as string;
      const provider = emailProvider();
      expect(provider.name).toBe('resend');
      const region = process.env.EMAIL_REGION?.trim() || 'eu-west-1';

      const created = await provider.createDomain(domain, { region });
      try {
        console.log(`Create these DNS records for ${domain} (they are checked for 10 minutes):`);
        for (const r of created.records) {
          console.log(
            `  ${r.type} ${r.name} ${r.priority === undefined ? '' : `priority ${r.priority} `}${r.value}`,
          );
        }

        const deadline = Date.now() + WAIT_MS;
        let status = 'pending';
        while (Date.now() < deadline) {
          await provider.verifyDomain(created.providerId);
          status = (await provider.getDomain(created.providerId)).status;
          if (status !== 'pending') break;
          await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
        }
        expect(status, `${domain} was not verified within 10 minutes`).toBe('verified');

        const sent = await provider.send({
          from: `"Live check" <check@${domain}>`,
          to,
          subject: 'ERP live domain check',
          html: `<p>This message was sent from ${domain} by the live domain check.</p>`,
          text: `This message was sent from ${domain} by the live domain check.`,
          headers: {},
          idempotencyKey: randomUUID(),
          tags: {},
        });
        expect(sent.providerId).toBeTruthy();
      } finally {
        await provider.removeDomain(created.providerId);
      }
    },
    WAIT_MS + 120_000,
  );
});
