// Sends one signed `webhook.test` event through the gate to an address you control (a request
// bin). Run with `LIVE_WEBHOOK_URL=https://... pnpm test:live webhook`; skipped without it.
//
// It is signed with SECRET below, a test value of this file that signs nothing of any workspace.
// To check the call by hand: `webhook-signature` is `v1,` and the base64 HMAC-SHA256 of
// `<webhook-id>.<webhook-timestamp>.<body as received>`, whose key is the decoded base64 after
// `whsec_` (docs: the Standard Webhooks specification; any of its libraries verifies it too).
import { writeSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { WEBHOOK_TIMEOUT_MS } from '../../src/webhooks/deliver.ts';
import { webhookBody } from '../../src/webhooks/payload.ts';
import { signWebhook, verifyWebhookSignature, WEBHOOK_HEADERS } from '../../src/webhooks/sign.ts';
import { WEBHOOK_TEST_TOPIC } from '../../src/webhooks/store.ts';

/** The base64 of "live check of a webhook, no secret". */
const SECRET = 'whsec_bGl2ZSBjaGVjayBvZiBhIHdlYmhvb2ssIG5vIHNlY3JldA==';

const url = process.env.LIVE_WEBHOOK_URL;
if (!url) {
  writeSync(
    2,
    'live webhook: skipped, LIVE_WEBHOOK_URL is not set (docs/HUMAN_TODO.md section 9)\n',
  );
}

describe.skipIf(!url)('live webhook', () => {
  it('sends one signed test event and gets a 2xx', async () => {
    const target = url as string;
    const id = newId();
    const event = { id, topic: WEBHOOK_TEST_TOPIC, createdAt: new Date() };
    const body = webhookBody(event, { endpointId: newId(), name: 'Live check' });
    const now = Math.floor(Date.now() / 1000);
    const headers = {
      'content-type': 'application/json',
      [WEBHOOK_HEADERS.id]: id,
      [WEBHOOK_HEADERS.timestamp]: String(now),
      [WEBHOOK_HEADERS.signature]: signWebhook([SECRET], id, now, body),
    };
    expect(verifyWebhookSignature(SECRET, headers, body, now)).toBe(true);
    const { status } = await egressFromEnv().request(
      { method: 'POST', url: target, headers, body },
      { hosts: [new URL(target).hostname], timeoutMs: WEBHOOK_TIMEOUT_MS },
    );
    expect(status).toBeGreaterThanOrEqual(200);
    expect(status).toBeLessThan(300);
  }, 20_000);
});
