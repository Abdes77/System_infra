// WhatsApp proves the sender's phone (TINB2S04; QINB.35; design 13 L2 and L6): a WhatsApp message
// from the phone that is the key of an existing lead joins that lead through the unchanged
// `resolveLead`, and the lead's `channels` then holds both kinds. The lead is made through the
// test channel with that phone; the WhatsApp message is a recorded fixture, parsed by the adapter.
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { stageInbound } from '../../../src/inbox/stage.ts';
import { parseWhatsAppWebhook } from '../../../src/inbox/whatsapp/webhook.ts';
import {
  addChannel,
  fieldValue,
  type InboxTenant,
  inboxTenant,
  jobContext,
  messageRow,
  metaChannel,
  recordsOf,
  releaseFixtureRoutes,
  testMessage,
  unique,
  uniqueGraphId,
} from '../support.ts';
import { FIXTURE_CUSTOMER_WA_ID, inboundMessage } from './fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let t: InboxTenant;

beforeAll(async () => {
  t = await inboxTenant('inwalead');
}, 60_000);

afterAll(async () => {
  await releaseFixtureRoutes();
});

describe('WhatsApp phone keys', () => {
  it("a WhatsApp message from an existing lead's phone joins that lead; its channels hold both kinds", async () => {
    // The lead, made through the test channel with the phone.
    const test = await addChannel(t, 'test');
    const first = await stageInbound(
      t.db,
      test,
      testMessage({
        from: unique('visitor-'),
        phone: `+${FIXTURE_CUSTOMER_WA_ID}`,
        name: 'Sheena',
      }),
    );
    await ingestStaged(jobContext(t, first.messageId));
    const [lead] = await recordsOf(t, 'lead');
    expect(lead).toBeDefined();
    expect(fieldValue(t, 'lead', lead, 'channels')).toEqual(['test']);

    // The same person on WhatsApp: the fixture's wa_id is that phone.
    const whatsapp = await metaChannel(t, 'whatsapp', { externalId: uniqueGraphId() });
    const body = inboundMessage(
      'text',
      { text: { body: 'Hi, my roof is leaking over the kitchen' } },
      { phoneNumberId: whatsapp.externalId },
    );
    const [message] = parseWhatsAppWebhook(JSON.stringify(body), new Date()).messages;
    expect(message?.sender.phone).toBe(`+${FIXTURE_CUSTOMER_WA_ID}`);
    if (message === undefined) throw new Error('the fixture gave no message');
    const second = await stageInbound(t.db, whatsapp, message);
    await ingestStaged(jobContext(t, second.messageId));
    expect((await messageRow(t, second.messageId))?.state).toBe('stored');

    const leads = await recordsOf(t, 'lead');
    expect(leads.map((l) => l.id)).toEqual([lead?.id]);
    // The kinds in the field's option order (WhatsApp first).
    expect(fieldValue(t, 'lead', leads[0], 'channels')).toEqual(['whatsapp', 'test']);
    const conversations = await recordsOf(t, 'inbox_conversation');
    const onWhatsApp = conversations.filter(
      (c) => fieldValue(t, 'inbox_conversation', c, 'channel') === 'whatsapp',
    );
    expect(onWhatsApp).toHaveLength(1);
    expect(fieldValue(t, 'inbox_conversation', onWhatsApp[0], 'lead')).toBe(lead?.id);
  });
});
