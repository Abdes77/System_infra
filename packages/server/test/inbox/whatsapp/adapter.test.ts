// The WhatsApp adapter (TINB2S04; QINB.24, QINB.35; design D7, D11, 13 L2/L6). Ported from the
// owner's repository (`packages/channels/whatsapp/src/adapter.test.ts`, see THIRD_PARTY.md): every
// recorded fixture parsed to the source's expected result, the statuses, the coexistence echoes,
// the account events, and the sends. Changed: the signature and the handshake are checked by the
// Meta route with `verifyMetaWebhook` (the adapter has no `verify`), so those two cases call it
// directly; sends go through the `whatsapp_cloud` connector and the real outgoing-call gate to the
// fake Graph (`graphTransport`), so the adapter is shown never to hold the token; the source's
// `contactExternalId` is `identityExternalId`; Meta's own error text is no longer the failure's
// message (catalog text is); an account event that ends our access also gives
// `connection_revoked`. Outbound media uploads and the media download are out of scope (TINB2S08b):
// the upload case became "media is refused before anything is sent".
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type ChannelContext,
  ParsedWebhook,
  type SendParts,
} from '../../../src/inbox/channels/contract.ts';
import { channelAdapter } from '../../../src/inbox/channels/registry.ts';
import { verifyMetaWebhook } from '../../../src/inbox/meta/signature.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import {
  connectorSendFailure,
  createWhatsAppAdapter,
  WHATSAPP_CAPABILITIES,
  WhatsAppCallError,
  whatsappAdapter,
} from '../../../src/inbox/whatsapp/adapter.ts';
import { revokesAccess } from '../../../src/inbox/whatsapp/events.ts';
import { recipientOf, textBody } from '../../../src/inbox/whatsapp/send.ts';
import { e164, parseWhatsAppEntry } from '../../../src/inbox/whatsapp/webhook.ts';
import {
  type FakeGraph,
  type FakeGraphServer,
  graphTransport,
  startFakeGraph,
} from './fake-graph.ts';
import {
  accountUpdateFixture,
  echoFixture,
  FIXTURE_CUSTOMER_BSUID,
  FIXTURE_PHONE_NUMBER_ID,
  FIXTURE_WABA_ID,
  INBOUND_FIXTURES,
  qualityFixture,
  signedWhatsAppRequest,
  statusFixture,
  templateStatusFixture,
} from './fixtures.ts';

const APP_SECRET = 'whatsapp-app-secret';
const VERIFY_TOKEN = 'verify-me';
const TOKEN = 'EAAG-token';
const NOW = new Date('2026-11-12T15:00:00.000Z');
const KEY = 'inbox.send:44444444-4444-4444-8444-444444444444:0';

const adapter = createWhatsAppAdapter({ now: () => NOW });

let fake: FakeGraphServer;
let graph: FakeGraph;

beforeAll(async () => {
  fake = await startFakeGraph();
});
afterAll(async () => {
  await fake.close();
});
beforeEach(() => {
  graph = fake.reset();
});

/** The channel as the send job gives it: a connector transport, never a token. */
function channel(credentials?: unknown): ChannelContext {
  return {
    channelId: '11111111-1111-4111-8111-111111111111',
    tenantId: '22222222-2222-4222-8222-222222222222',
    kind: 'whatsapp',
    externalId: FIXTURE_PHONE_NUMBER_ID,
    credentials:
      credentials === undefined
        ? graphTransport(
            fake.gate,
            { phoneNumberId: FIXTURE_PHONE_NUMBER_ID, businessAccountId: FIXTURE_WABA_ID },
            { accessToken: TOKEN },
          )
        : credentials,
    settings: {},
  };
}

function target(
  message: SendParts['message'],
  overrides: Partial<Omit<SendParts, 'message'>> = {},
): SendParts {
  return {
    message,
    conversationId: '33333333-3333-4333-8333-333333333333',
    recipientExternalId: FIXTURE_CUSTOMER_BSUID,
    externalThreadId: null,
    replyToExternalMessageId: null,
    window: { open: true, closesAt: '2026-11-13T15:00:00.000Z' },
    email: null,
    sentByHuman: false,
    ...overrides,
  };
}

const send = (message: SendParts['message'], overrides = {}, credentials?: unknown) =>
  adapter.send(channel(credentials), target(message, overrides), KEY);

async function parse(body: unknown) {
  const request = signedWhatsAppRequest(APP_SECRET, body);
  const parsed = await adapter.parse(request);
  // Every result must satisfy the pipeline's contract.
  expect(ParsedWebhook.safeParse(parsed).success).toBe(true);
  return parsed;
}

describe('webhook verification (I1), by the Meta route', () => {
  it("verifies Meta's signature and refuses a forged one", () => {
    const body = INBOUND_FIXTURES.text();
    const secrets = { appSecret: APP_SECRET, verifyToken: VERIFY_TOKEN };
    expect(verifyMetaWebhook(signedWhatsAppRequest(APP_SECRET, body), secrets).outcome).toBe(
      'verified',
    );
    expect(verifyMetaWebhook(signedWhatsAppRequest('someone-else', body), secrets).outcome).toBe(
      'rejected',
    );
    // The adapter checks nothing per channel: the platform's app secret is checked before parsing.
    expect(whatsappAdapter.verify).toBeUndefined();
  });

  it('answers the subscription handshake', () => {
    const verification = verifyMetaWebhook(
      {
        method: 'GET',
        url: 'https://app.example.com/api/webhooks/whatsapp',
        headers: {},
        query: { 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY_TOKEN, 'hub.challenge': '42' },
        rawBody: '',
      },
      { appSecret: APP_SECRET, verifyToken: VERIFY_TOKEN },
    );
    expect(verification).toMatchObject({ outcome: 'challenge', body: '42' });
  });
});

describe('inbound fixtures, every type', () => {
  it('text', async () => {
    const { messages } = await parse(INBOUND_FIXTURES.text());
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      channel: 'whatsapp',
      externalAccountId: FIXTURE_PHONE_NUMBER_ID,
      kind: 'text',
      text: 'Hi, my roof is leaking over the kitchen',
      sender: {
        externalId: FIXTURE_CUSTOMER_BSUID,
        displayName: 'Sheena Nelson',
        phone: '+16505551234',
        email: null,
      },
      sentAt: new Date(1794496000 * 1000).toISOString(),
      externalThreadId: null,
    });
  });

  it('image, video, document, sticker and audio become attachments fetched by media id', async () => {
    const image = (await parse(INBOUND_FIXTURES.image())).messages[0];
    expect(image).toMatchObject({
      kind: 'media',
      text: 'Here is the ceiling',
      attachments: [
        {
          kind: 'image',
          mimeType: 'image/jpeg',
          source: { type: 'provider_media', mediaId: '1003383421387256' },
        },
      ],
    });
    const video = (await parse(INBOUND_FIXTURES.video())).messages[0];
    expect(video?.attachments[0]).toMatchObject({ kind: 'video', mimeType: 'video/mp4' });
    expect(video?.text).toBeNull();
    const document = (await parse(INBOUND_FIXTURES.document())).messages[0];
    expect(document?.attachments[0]).toMatchObject({ kind: 'file', fileName: 'quote.pdf' });
    expect(document?.text).toBe('The old quote');
    const sticker = (await parse(INBOUND_FIXTURES.sticker())).messages[0];
    expect(sticker?.attachments[0]).toMatchObject({ kind: 'image', mimeType: 'image/webp' });
    expect(sticker?.metadata).toMatchObject({ sticker: true });
    const audio = (await parse(INBOUND_FIXTURES.audio())).messages[0];
    expect(audio?.attachments[0]).toMatchObject({
      kind: 'audio',
      mimeType: 'audio/ogg',
      source: { type: 'provider_media', mediaId: '1066587198580138' },
    });
    expect(audio?.metadata).toMatchObject({ voice: true });
  });

  it('location', async () => {
    const message = (await parse(INBOUND_FIXTURES.location())).messages[0];
    expect(message).toMatchObject({
      kind: 'location',
      location: {
        latitude: 44.97776,
        longitude: -93.26501,
        name: 'Home',
        address: '100 Main St, Minneapolis, MN 55401',
      },
    });
  });

  it('button and list replies, and template quick-reply buttons', async () => {
    const button = (await parse(INBOUND_FIXTURES.buttonReply())).messages[0];
    expect(button).toMatchObject({
      kind: 'interactive_reply',
      text: 'This week',
      interactiveReply: { id: 'qr_2', title: 'This week' },
      replyToExternalMessageId: 'wamid.BOT-QUESTION',
    });
    const list = (await parse(INBOUND_FIXTURES.listReply())).messages[0];
    expect(list).toMatchObject({
      kind: 'interactive_reply',
      interactiveReply: { id: 'qr_4', title: 'Tue 9:00' },
    });
    const template = (await parse(INBOUND_FIXTURES.templateButton())).messages[0];
    expect(template).toMatchObject({
      kind: 'interactive_reply',
      text: 'Yes, still interested',
      interactiveReply: { id: 'Yes, still interested', title: 'Yes, still interested' },
    });
  });

  it('reactions, added and removed', async () => {
    const added = (await parse(INBOUND_FIXTURES.reaction())).messages[0];
    expect(added).toMatchObject({
      kind: 'reaction',
      reaction: { targetExternalMessageId: 'wamid.BOT-REPLY', emoji: '👍', removed: false },
    });
    const removed = (await parse(INBOUND_FIXTURES.reactionRemoved())).messages[0];
    expect(removed?.reaction).toEqual({
      targetExternalMessageId: 'wamid.BOT-REPLY',
      emoji: null,
      removed: true,
    });
  });

  it('contact cards become text, unknown types are kept as unsupported', async () => {
    const contacts = (await parse(INBOUND_FIXTURES.contacts())).messages[0];
    expect(contacts).toMatchObject({
      kind: 'text',
      text: 'Shared a contact: Mark Nelson: +1 (650) 555-9876',
    });
    const unsupported = (await parse(INBOUND_FIXTURES.unsupported())).messages[0];
    expect(unsupported).toMatchObject({
      kind: 'unsupported',
      text: null,
      metadata: { type: 'unsupported', errorCode: 131051 },
    });
  });

  it('identifies a customer by BSUID, and by phone in payloads without one', async () => {
    const hidden = (await parse(INBOUND_FIXTURES.usernameOnly())).messages[0];
    expect(hidden?.sender).toEqual({
      externalId: FIXTURE_CUSTOMER_BSUID,
      displayName: 'Sheena Nelson',
      phone: null,
      email: null,
    });
    const older = (await parse(INBOUND_FIXTURES.phoneOnly())).messages[0];
    expect(older?.sender.externalId).toBe('16505551234');
    expect(older?.sender.phone).toBe('+16505551234');
    // The phone is the E.164 form, the key WhatsApp proves; anything else is no phone.
    expect(e164('1 (650) 555-1234')).toBe('+16505551234');
    expect(e164('US.123')).toBeNull();
  });

  it('skips system notices', async () => {
    expect((await parse(INBOUND_FIXTURES.system())).messages).toEqual([]);
  });

  it('reads several messages and statuses of one delivery', async () => {
    const first = INBOUND_FIXTURES.text() as {
      entry: { changes: { value: { messages: unknown[] } }[] }[];
    };
    const second = INBOUND_FIXTURES.image() as typeof first;
    first.entry[0]?.changes[0]?.value.messages.push(
      ...(second.entry[0]?.changes[0]?.value.messages ?? []).map((item) => ({
        ...(item as object),
        id: 'wamid.SECOND',
      })),
    );
    const parsed = await parse(first);
    expect(parsed.messages.map((message) => message.kind)).toEqual(['text', 'media']);
  });

  it('refuses what is not a WhatsApp webhook, ignores other objects', async () => {
    await expect(
      adapter.parse(signedWhatsAppRequest(APP_SECRET, 'not json')),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      adapter.parse(signedWhatsAppRequest(APP_SECRET, { hello: 'world' })),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await parse({ object: 'page', entry: [] })).toEqual({
      messages: [],
      statuses: [],
      signals: [],
    });
  });

  it('parses one entry at a time for the Meta route, skipping what it cannot read', () => {
    const body = INBOUND_FIXTURES.text() as { entry: unknown[] };
    const one = parseWhatsAppEntry(body.entry[0], NOW);
    expect(ParsedWebhook.safeParse(one).success).toBe(true);
    expect(one.messages.map((m) => m.externalMessageId)).toHaveLength(1);
    expect(parseWhatsAppEntry({ nothing: true }, NOW)).toEqual({
      messages: [],
      statuses: [],
      signals: [],
    });
    expect(parseWhatsAppEntry('not an entry', NOW).messages).toEqual([]);
  });
});

describe('statuses and signals', () => {
  it('maps sent, delivered, read and failed', async () => {
    for (const status of ['sent', 'delivered', 'read'] as const) {
      const parsed = await parse(statusFixture(status, 'wamid.OUT-1'));
      expect(parsed.statuses).toEqual([
        {
          channel: 'whatsapp',
          externalAccountId: FIXTURE_PHONE_NUMBER_ID,
          externalMessageId: 'wamid.OUT-1',
          status,
          occurredAt: new Date(1794496000 * 1000).toISOString(),
          error: null,
        },
      ]);
    }
    const failed = await parse(statusFixture('failed', 'wamid.OUT-2'));
    expect(failed.statuses[0]).toMatchObject({
      status: 'failed',
      error: { code: 'meta_131026', message: 'Message could not be delivered to the recipient.' },
    });
  });

  it('turns a reply from the WhatsApp Business app into a human-agent signal', async () => {
    const parsed = await parse(echoFixture("I'll call you in 5 minutes"));
    expect(parsed.signals).toEqual([
      {
        type: 'human_agent_replied',
        channel: 'whatsapp',
        externalAccountId: FIXTURE_PHONE_NUMBER_ID,
        identityExternalId: '16505551234',
        externalMessageId: 'wamid.ECHO-1',
        text: "I'll call you in 5 minutes",
        occurredAt: new Date(1794496000 * 1000).toISOString(),
      },
    ]);
  });

  it('passes template, account and quality updates on as provider events of the WABA, and a removed app as connection_revoked', async () => {
    const template = await parse(templateStatusFixture('APPROVED'));
    expect(template.signals).toEqual([
      expect.objectContaining({
        type: 'provider_event',
        externalAccountId: FIXTURE_WABA_ID,
        event: 'template_status',
        data: {
          templateId: '806312974732579',
          name: 'follow_up_check_in',
          language: 'en_US',
          status: 'APPROVED',
          reason: 'NONE',
          category: 'UTILITY',
        },
      }),
    ]);
    const removed = await parse(accountUpdateFixture('PARTNER_REMOVED'));
    expect(removed.signals[0]).toMatchObject({
      event: 'account_update',
      data: { event: 'PARTNER_REMOVED' },
    });
    expect(removed.signals[1]).toMatchObject({
      type: 'connection_revoked',
      channel: 'whatsapp',
      externalAccountId: FIXTURE_WABA_ID,
      reason: 'PARTNER_REMOVED',
    });
    // Meta's example of DISABLED_UPDATE: the account was reinstated.
    const reinstated = await parse(
      accountUpdateFixture('DISABLED_UPDATE', undefined, {
        ban_info: { waba_ban_state: 'REINSTATE', waba_ban_date: 'April 17, 2025' },
      }),
    );
    expect(reinstated.signals).toHaveLength(1);
    expect(reinstated.signals[0]).toMatchObject({
      event: 'account_update',
      data: { event: 'DISABLED_UPDATE', banState: 'REINSTATE' },
    });
    expect(revokesAccess('DISABLED_UPDATE', 'DISABLE')).toBe(true);
    expect(revokesAccess('DISABLED_UPDATE', 'SCHEDULE_FOR_DISABLE')).toBe(false);
    expect(revokesAccess('ACCOUNT_DELETED', null)).toBe(true);
    const quality = await parse(qualityFixture('FLAGGED'));
    expect(quality.signals[0]).toMatchObject({
      event: 'phone_quality',
      data: { event: 'FLAGGED' },
    });
  });
});

describe('sending', () => {
  it('is registered as the whatsapp adapter with the contract capabilities', () => {
    expect(channelAdapter('whatsapp')).toBe(whatsappAdapter);
    expect(whatsappAdapter.capabilities).toBe(WHATSAPP_CAPABILITIES);
    expect(WHATSAPP_CAPABILITIES.maxTextLength).toBe(4096);
  });

  it('sends text to a BSUID or a phone number, without link previews, through the connector', async () => {
    const result = await send({ kind: 'text', text: "Thanks! What's your ZIP?" });
    expect(result).toEqual({
      ok: true,
      externalMessageId: 'wamid.SENT-1',
      sentAt: NOW.toISOString(),
    });
    expect(graph.calls[0]?.path).toBe(`/${FIXTURE_PHONE_NUMBER_ID}/messages`);
    // The gate put the token in; the part's key went with the call.
    expect(graph.calls[0]?.token).toBe(TOKEN);
    expect(graph.calls[0]?.idempotencyKey).toBe(KEY);
    expect(graph.sent()[0]).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      recipient: FIXTURE_CUSTOMER_BSUID,
      type: 'text',
      text: { body: "Thanks! What's your ZIP?", preview_url: false },
    });
    await send({ kind: 'text', text: 'Hi' }, { recipientExternalId: '16505551234' });
    expect(graph.sent()[1]).toMatchObject({ to: '+16505551234' });
    expect(graph.sent()[1]).not.toHaveProperty('recipient');
  });

  it('offers up to three short options as reply buttons', async () => {
    await send({
      kind: 'text',
      text: 'When would you like us out?',
      quickReplies: ['This week', 'Next week', 'Not sure'],
    });
    expect(graph.sent()[0]).toMatchObject({
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: 'When would you like us out?' },
        action: {
          buttons: [
            { type: 'reply', reply: { id: 'qr_1', title: 'This week' } },
            { type: 'reply', reply: { id: 'qr_2', title: 'Next week' } },
            { type: 'reply', reply: { id: 'qr_3', title: 'Not sure' } },
          ],
        },
      },
    });
  });

  it('uses a list for more options or longer titles, and text when nothing fits', () => {
    const recipient = recipientOf(FIXTURE_CUSTOMER_BSUID);
    const list = textBody(
      {
        kind: 'text',
        text: 'Which time works?',
        quickReplies: ['Tue 9:00', 'Tue 13:00', 'Wed 9:00', 'Thursday morning between 8 and 10'],
      },
      recipient,
      null,
    );
    expect(list).toMatchObject({
      type: 'interactive',
      interactive: {
        type: 'list',
        action: {
          button: 'Choose',
          sections: [
            {
              rows: [
                { id: 'qr_1', title: 'Tue 9:00' },
                { id: 'qr_2', title: 'Tue 13:00' },
                { id: 'qr_3', title: 'Wed 9:00' },
                {
                  id: 'qr_4',
                  title: 'Thursday morning betwee…',
                  description: 'Thursday morning between 8 and 10',
                },
              ],
            },
          ],
        },
      },
    });
    const tooMany = textBody(
      {
        kind: 'text',
        text: 'Pick',
        quickReplies: Array.from({ length: 11 }, (_, i) => `Option ${i}`),
      },
      recipient,
      null,
    );
    expect(tooMany).toMatchObject({ type: 'text' });
    expect((tooMany.text as { body: string }).body).toContain('• Option 10');
    const duplicate = textBody(
      { kind: 'text', text: 'Pick', quickReplies: ['Yes', 'Yes'] },
      recipient,
      null,
    );
    expect(duplicate).toMatchObject({ type: 'interactive', interactive: { type: 'list' } });
  });

  it('refuses media before anything is sent (outbound uploads are not part of the inbox yet)', async () => {
    const result = await send({
      kind: 'media',
      mediaKind: 'image',
      storage: { bucket: 'attachments', path: 'a/b/c/d/photo.jpg' },
      mimeType: 'image/jpeg',
      caption: "Our crew's last job",
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'media_unavailable', retryable: false },
    });
    expect(graph.calls).toEqual([]);
  });

  it('sends templates with named or positional parameters', async () => {
    await send(
      {
        kind: 'template',
        templateName: 'follow_up_check_in',
        languageCode: 'en_US',
        variables: [],
        namedVariables: { first_name: 'Sheena', business_name: 'Summit Roofing' },
      },
      { window: { open: false, closesAt: '2026-11-10T00:00:00.000Z' } },
    );
    expect(graph.sent()[0]).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      recipient: FIXTURE_CUSTOMER_BSUID,
      type: 'template',
      template: {
        name: 'follow_up_check_in',
        language: { code: 'en_US' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', parameter_name: 'first_name', text: 'Sheena' },
              { type: 'text', parameter_name: 'business_name', text: 'Summit Roofing' },
            ],
          },
        ],
      },
    });
    await send({
      kind: 'template',
      templateName: 'hello_world',
      languageCode: 'en_US',
      variables: [],
    });
    expect(graph.sent()[1]).toMatchObject({
      template: { name: 'hello_world', language: { code: 'en_US' } },
    });
    expect(
      (graph.sent()[1]?.template as Record<string, unknown> | undefined)?.components,
    ).toBeUndefined();
    expect(graph.sent()[1]?.template).toBeDefined();
    await send({
      kind: 'template',
      templateName: 'legacy',
      languageCode: 'en_US',
      variables: ['A', 'B'],
    });
    expect(graph.sent()[2]).toMatchObject({
      template: {
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'A' },
              { type: 'text', text: 'B' },
            ],
          },
        ],
      },
    });
  });

  it("reports Meta's refusals as the pipeline expects", async () => {
    graph.failNext(/messages$/, { code: 131047, details: 'More than 24 hours have passed' });
    expect(await send({ kind: 'text', text: 'Hi' })).toEqual({
      ok: false,
      error: {
        code: 'meta_131047',
        message: inboxText('whatsapp.failure.window_closed'),
        retryable: false,
        retryAfterSeconds: null,
        windowClosed: true,
      },
    });
    // Meta's own text (with what it may echo) never becomes the failure's message.
    graph.failNext(/messages$/, { code: 131047, details: `token ${TOKEN}` });
    expect(JSON.stringify(await send({ kind: 'text', text: 'Hi' }))).not.toMatch(
      /Test failure|EAAG/,
    );
    graph.failNext(/messages$/, { code: 130429 });
    expect(await send({ kind: 'text', text: 'Hi' })).toMatchObject({
      ok: false,
      error: { code: 'meta_130429', retryable: true, retryAfterSeconds: 5, windowClosed: false },
    });
    graph.failNext(/messages$/, { code: 131056 });
    expect(await send({ kind: 'text', text: 'Hi' })).toMatchObject({
      ok: false,
      error: { code: 'meta_131056', retryable: true, retryAfterSeconds: 30 },
    });
    graph.failNext(/messages$/, { code: 190, status: 401 });
    expect(await send({ kind: 'text', text: 'Hi' })).toMatchObject({
      ok: false,
      error: {
        code: 'meta_190',
        retryable: false,
        message: inboxText('whatsapp.failure.connection_revoked'),
      },
    });
    graph.failNext(/messages$/, { code: 131000, status: 500 });
    expect(await send({ kind: 'text', text: 'Hi' })).toMatchObject({
      ok: false,
      error: { code: 'meta_131000', retryable: true },
    });
    expect(await send({ kind: 'email', subject: 's', text: 't', html: '<p>t</p>' })).toMatchObject({
      ok: false,
      error: { code: 'unsupported_message' },
    });
    // Opened secrets are never taken for a transport: nothing is sent without the connector.
    const before = graph.calls.length;
    expect(await send({ kind: 'text', text: 'Hi' }, {}, { accessToken: TOKEN })).toMatchObject({
      ok: false,
      error: { code: 'missing_credentials', retryable: false },
    });
    expect(await send({ kind: 'text', text: 'Hi' }, {}, null)).toMatchObject({
      ok: false,
      error: { code: 'missing_credentials' },
    });
    expect(graph.calls).toHaveLength(before);
    // No answer: the gate's code, passing only when the connector says a retry may help.
    expect(
      connectorSendFailure({ ok: false, code: 'timeout', ms: 1, transient: true }),
    ).toMatchObject({ code: 'timeout', retryable: true, windowClosed: false });
    expect(
      connectorSendFailure({ ok: false, code: 'connection_disabled', ms: 1, transient: false }),
    ).toMatchObject({ code: 'connection_disabled', retryable: false });
  });

  it('marks messages read and shows typing on the newest customer message', async () => {
    const parts = target({ kind: 'text', text: 'x' });
    await adapter.markRead?.(channel(), parts, 'wamid.IN-1');
    const replying = target(
      { kind: 'text', text: 'x' },
      { replyToExternalMessageId: 'wamid.IN-1' },
    );
    await adapter.sendTyping?.(channel(), replying, 'on');
    await adapter.sendTyping?.(channel(), replying, 'off');
    await adapter.sendTyping?.(channel(), parts, 'on');
    expect(graph.receipts()).toEqual([
      { messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.IN-1' },
      {
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: 'wamid.IN-1',
        typing_indicator: { type: 'text' },
      },
    ]);
    expect(graph.calls.every((call) => call.token === TOKEN)).toBe(true);
    graph.failNext(/messages$/, { code: 100, details: 'Unknown message' });
    await expect(adapter.markRead?.(channel(), parts, 'wamid.GONE')).rejects.toBeInstanceOf(
      WhatsAppCallError,
    );
  });
});
