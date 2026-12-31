// The Messenger and Instagram adapters (TINB2S05; QINB.27, QINB.35; design D7, D11, 13 L2). Ported
// from the owner's repository (`packages/channels/messenger-instagram/src/adapter.test.ts`, see
// THIRD_PARTY.md): every recorded fixture parsed to the source's expected result, the echoes and
// app ids, the delivery and read watermarks, story replies, the account events, the sends with and
// without the `HUMAN_AGENT` tag, and the text limits. Changed: the signature and the handshake are
// checked by the Meta route with `verifyMetaWebhook` (the adapters have no `verify`), so those two
// cases call it directly; sends go through the `meta_messaging` connector and the real
// outgoing-call gate to the fake Graph (`metaTransport`), so the adapter is shown never to hold
// the token; the source's `contactExternalId` is `identityExternalId`; our marker is the part's
// idempotency key (`inbox.send:`), not the source's `hsrb:`; Meta's own error text is no longer
// the failure's message (catalog text is). Outbound media uploads and the attachment download are
// out of scope (TINB2S08b): the upload case became "media is refused before anything is sent",
// the download case is left out. Added: the registry, `parseMetaMessagingEntry`, `profileName`
// and the guard (`guard.ts`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectorTransportFrom } from '../../../src/inbox/channels/connector-transport.ts';
import {
  type ChannelContext,
  ParsedWebhook,
  type SendParts,
} from '../../../src/inbox/channels/contract.ts';
import { channelAdapter } from '../../../src/inbox/channels/registry.ts';
import {
  createMetaMessagingAdapter,
  INSTAGRAM_CAPABILITIES,
  instagramAdapter,
  MESSENGER_CAPABILITIES,
  MetaMessagingCallError,
  messagingTypeFor,
  messengerAdapter,
} from '../../../src/inbox/messenger/adapter.ts';
import { metaAppIdFromEnv } from '../../../src/inbox/messenger/credentials.ts';
import { metaChannelGuard } from '../../../src/inbox/messenger/guard.ts';
import { fitText, HUMAN_AGENT_TAG, RESPONSE } from '../../../src/inbox/messenger/send.ts';
import { parseMetaMessagingEntry } from '../../../src/inbox/messenger/webhook.ts';
import { verifyMetaWebhook } from '../../../src/inbox/meta/signature.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import {
  type FakeMetaGraph,
  type FakeMetaGraphServer,
  metaTransport,
  startFakeMetaGraph,
} from './fake-graph.ts';
import {
  deliveryFixture,
  echoMessage,
  FIXTURE_APP_ID,
  FIXTURE_IG_ACCOUNT_ID,
  FIXTURE_IGSID,
  FIXTURE_PAGE_ID,
  FIXTURE_PSID,
  FIXTURE_TIME_MS,
  INBOUND_FIXTURES,
  metaEnvelope,
  mid,
  PAGE_INBOX_APP_ID,
  policyFixture,
  readFixture,
  signedMetaRequest,
} from './fixtures.ts';

const APP_SECRET = 'app-secret-for-tests';
const VERIFY_TOKEN = 'verify';
const TOKEN = 'EAAPage-token';
const NOW = new Date('2026-11-12T10:00:05.000Z');
const KEY = 'inbox.send:44444444-4444-4444-8444-444444444444:0';

let fake: FakeMetaGraphServer;
let graph: FakeMetaGraph;

beforeAll(async () => {
  fake = await startFakeMetaGraph();
});
afterAll(async () => {
  await fake.close();
});
beforeEach(() => {
  graph = fake.reset();
});

function adapters(appId: string | null = FIXTURE_APP_ID, now: () => Date = () => NOW) {
  return {
    messenger: createMetaMessagingAdapter('messenger', { now, appId: () => appId }),
    instagram: createMetaMessagingAdapter('instagram', { now, appId: () => appId }),
  };
}

async function parse(
  body: unknown,
  kind: 'messenger' | 'instagram' = 'messenger',
  appId: string | null = FIXTURE_APP_ID,
) {
  const request = signedMetaRequest(APP_SECRET, body);
  const parsed = await adapters(appId)[kind].parse?.(request);
  // Whatever the adapter returns must be what the pipeline accepts.
  expect(ParsedWebhook.safeParse(parsed).success).toBe(true);
  if (parsed === undefined) throw new Error('the adapter has no parse');
  return parsed;
}

const first = async (body: unknown, kind: 'messenger' | 'instagram' = 'messenger') => {
  const message = (await parse(body, kind)).messages[0];
  if (message === undefined) throw new Error('no message');
  return message;
};

/** The channel as the send job gives it: a connector transport, never a token. */
function channel(
  kind: 'messenger' | 'instagram' = 'messenger',
  credentials?: unknown,
): ChannelContext {
  return {
    channelId: '11111111-1111-4111-8111-111111111111',
    tenantId: '22222222-2222-4222-8222-222222222222',
    kind,
    externalId: kind === 'instagram' ? FIXTURE_IG_ACCOUNT_ID : FIXTURE_PAGE_ID,
    credentials:
      credentials === undefined
        ? metaTransport(
            fake.gate,
            FIXTURE_PAGE_ID,
            TOKEN,
            kind === 'instagram' ? FIXTURE_IG_ACCOUNT_ID : undefined,
          )
        : credentials,
    settings: {},
  };
}

function target(
  message: SendParts['message'],
  overrides: Partial<Omit<SendParts, 'message'>> & { kind?: 'messenger' | 'instagram' } = {},
): SendParts {
  const { kind, ...rest } = overrides;
  return {
    message,
    conversationId: '33333333-3333-4333-8333-333333333333',
    recipientExternalId: kind === 'instagram' ? FIXTURE_IGSID : FIXTURE_PSID,
    externalThreadId: null,
    replyToExternalMessageId: null,
    window: { open: true, closesAt: '2026-11-13T09:00:00.000Z' },
    email: null,
    sentByHuman: false,
    ...rest,
  };
}

const text = (value: string): SendParts['message'] => ({ kind: 'text', text: value });

const send = (
  message: SendParts['message'],
  overrides: Partial<Omit<SendParts, 'message'>> & { kind?: 'messenger' | 'instagram' } = {},
  credentials?: unknown,
) => {
  const kind = overrides.kind ?? 'messenger';
  return adapters()[kind].send(channel(kind, credentials), target(message, overrides), KEY);
};

describe('webhook verification (I1), by the Meta route', () => {
  it('refuses a body signed with another secret or changed after signing', () => {
    const secrets = { appSecret: APP_SECRET, verifyToken: VERIFY_TOKEN };
    const body = INBOUND_FIXTURES.text();
    expect(verifyMetaWebhook(signedMetaRequest(APP_SECRET, body), secrets).outcome).toBe(
      'verified',
    );
    expect(verifyMetaWebhook(signedMetaRequest('someone-else', body), secrets).outcome).toBe(
      'rejected',
    );
    const tampered = {
      ...signedMetaRequest(APP_SECRET, body),
      rawBody: `${JSON.stringify(body)} `,
    };
    expect(verifyMetaWebhook(tampered, secrets).outcome).toBe('rejected');
    // The adapters check nothing per channel: the platform's app secret is checked before parsing.
    expect(messengerAdapter.verify).toBeUndefined();
    expect(instagramAdapter.verify).toBeUndefined();
  });

  it('answers the subscription handshake only with the right token', () => {
    const secrets = { appSecret: APP_SECRET, verifyToken: VERIFY_TOKEN };
    const handshake = (token: string) => ({
      method: 'GET' as const,
      url: 'https://app.example.com/api/webhooks/meta',
      headers: {},
      query: { 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '1158201444' },
      rawBody: '',
    });
    expect(verifyMetaWebhook(handshake(VERIFY_TOKEN), secrets)).toMatchObject({
      outcome: 'challenge',
      body: '1158201444',
    });
    expect(verifyMetaWebhook(handshake('wrong'), secrets).outcome).toBe('rejected');
  });
});

describe('inbound fixtures, every kind', () => {
  it('reads a text message: Page, PSID, time in milliseconds', async () => {
    const parsed = await parse(INBOUND_FIXTURES.text('Hello there'));
    expect(parsed.messages).toHaveLength(1);
    expect(parsed.messages[0]).toMatchObject({
      channel: 'messenger',
      externalAccountId: FIXTURE_PAGE_ID,
      sender: { externalId: FIXTURE_PSID, displayName: null, phone: null, email: null },
      kind: 'text',
      text: 'Hello there',
      sentAt: new Date(FIXTURE_TIME_MS).toISOString(),
    });
  });

  it('reads quick-reply taps and postbacks as interactive replies', async () => {
    expect(await first(INBOUND_FIXTURES.quickReply())).toMatchObject({
      kind: 'interactive_reply',
      text: 'This week',
      interactiveReply: { id: 'qr_1', title: 'This week' },
    });
    expect(await first(INBOUND_FIXTURES.postback())).toMatchObject({
      kind: 'interactive_reply',
      text: 'Get Started',
      interactiveReply: { id: 'GET_STARTED', title: 'Get Started' },
      metadata: { postback: true },
    });
  });

  it.each(['image', 'video', 'audio', 'file'] as const)(
    'reads a %s as a downloadable attachment',
    async (kind) => {
      const message = await first(INBOUND_FIXTURES[kind]());
      expect(message.kind).toBe('media');
      expect(message.attachments).toHaveLength(1);
      expect(message.attachments[0]).toMatchObject({ kind, source: { type: 'url' } });
    },
  );

  it("turns Messenger's like sticker into a thumbs-up, once, during the sticker transition", async () => {
    expect(await first(INBOUND_FIXTURES.likeSticker())).toMatchObject({
      kind: 'text',
      text: '👍',
      attachments: [],
    });
  });

  it('keeps shared links as metadata and the text as the message', async () => {
    const message = await first(INBOUND_FIXTURES.share());
    expect(message.kind).toBe('text');
    expect(message.metadata.shares).toEqual([
      { type: 'fallback', url: 'https://example.com/roof', title: 'Slate roofs' },
    ]);
  });

  it('keeps the message a customer replied to and an ad referral', async () => {
    const reply = await first(INBOUND_FIXTURES.inlineReply('m_original'));
    expect(reply.replyToExternalMessageId).toBe('m_original');
    const ad = await first(INBOUND_FIXTURES.adReferral());
    expect(ad.metadata.referral).toEqual({
      ref: 'spring-roof',
      ad_id: '6045246247433',
      source: 'ADS',
      type: 'OPEN_THREAD',
      ad_title: 'Spring roof check',
    });
  });

  it('reads Instagram story replies and mentions as story replies', async () => {
    expect(await first(INBOUND_FIXTURES.storyReply(), 'instagram')).toMatchObject({
      channel: 'instagram',
      externalAccountId: FIXTURE_IG_ACCOUNT_ID,
      sender: { externalId: FIXTURE_IGSID },
      kind: 'story_reply',
      text: 'How much was this one?',
      metadata: { story: { reply: true, id: '17920370216031394' } },
    });
    const mention = await first(INBOUND_FIXTURES.storyMention(), 'instagram');
    expect(mention).toMatchObject({ kind: 'story_reply', metadata: { story: { mention: true } } });
    expect(mention.attachments).toHaveLength(1);
  });

  it('stores disappearing and unsupported media as unsupported, skips deleted and notices', async () => {
    expect(await first(INBOUND_FIXTURES.ephemeral(), 'instagram')).toMatchObject({
      kind: 'unsupported',
      metadata: { ephemeral: true },
    });
    expect((await first(INBOUND_FIXTURES.unsupported(), 'instagram')).kind).toBe('unsupported');
    expect((await parse(INBOUND_FIXTURES.deleted(), 'instagram')).messages).toEqual([]);
    expect((await parse(INBOUND_FIXTURES.adminText())).messages).toEqual([]);
  });

  it('reads reactions and their removal, with a stable id per event', async () => {
    const reaction = await first(INBOUND_FIXTURES.reaction('m_bot_1'));
    expect(reaction).toMatchObject({
      kind: 'reaction',
      reaction: { targetExternalMessageId: 'm_bot_1', emoji: '❤️', removed: false },
    });
    const again = await first(INBOUND_FIXTURES.reaction('m_bot_1'));
    expect(again.externalMessageId).toBe(reaction.externalMessageId);
    const removal = await first(INBOUND_FIXTURES.unreaction('m_bot_1'));
    expect(removal.reaction).toEqual({
      targetExternalMessageId: 'm_bot_1',
      emoji: null,
      removed: true,
    });
    expect(removal.externalMessageId).not.toBe(reaction.externalMessageId);
  });

  it('marks messages that arrive while another app controls the conversation', async () => {
    const parsed = await parse(INBOUND_FIXTURES.text('hello', { standby: true }));
    expect(parsed.messages[0]?.metadata.standby).toBe(true);
    expect((await first(INBOUND_FIXTURES.text('hello'))).metadata.standby).toBeUndefined();
  });

  it('reads several events of several entries in one delivery', async () => {
    const body = {
      object: 'page',
      entry: [
        (INBOUND_FIXTURES.text('one') as { entry: unknown[] }).entry[0],
        (INBOUND_FIXTURES.text('two', { from: '999' }) as { entry: unknown[] }).entry[0],
      ],
    };
    expect((await parse(body)).messages.map((item) => item.text)).toEqual(['one', 'two']);
  });

  it("ignores the other platform's object and refuses what is not a webhook", async () => {
    expect((await parse(INBOUND_FIXTURES.text(), 'instagram')).messages).toEqual([]);
    expect((await parse(INBOUND_FIXTURES.storyReply(), 'messenger')).messages).toEqual([]);
    const { messenger } = adapters();
    await expect(
      messenger.parse?.(signedMetaRequest(APP_SECRET, 'not json')),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      messenger.parse?.(signedMetaRequest(APP_SECRET, { hello: 'world' })),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('parses one entry at a time for the Meta route, skipping what it cannot read', () => {
    const body = INBOUND_FIXTURES.storyReply() as { entry: unknown[] };
    const options = { channel: 'instagram' as const, appId: FIXTURE_APP_ID, now: NOW };
    const one = parseMetaMessagingEntry(body.entry[0], options);
    expect(ParsedWebhook.safeParse(one).success).toBe(true);
    expect(one.messages.map((m) => m.kind)).toEqual(['story_reply']);
    expect(parseMetaMessagingEntry({ nothing: true }, options)).toEqual({
      messages: [],
      statuses: [],
      signals: [],
    });
    expect(parseMetaMessagingEntry('not an entry', options).messages).toEqual([]);
  });
});

describe("echoes: our sends versus a person in Meta's inbox", () => {
  it('skips Messenger echoes of our own app', async () => {
    const parsed = await parse(
      echoMessage({ mid: mid(), text: 'Hi!', app_id: Number(FIXTURE_APP_ID) }),
    );
    expect(parsed.signals).toEqual([]);
    expect(parsed.messages).toEqual([]);
  });

  it('turns a reply from the Page inbox into a human-agent signal', async () => {
    const id = mid();
    const parsed = await parse(
      echoMessage({ mid: id, text: 'Sam here', app_id: PAGE_INBOX_APP_ID }),
    );
    expect(parsed.signals).toEqual([
      {
        type: 'human_agent_replied',
        channel: 'messenger',
        externalAccountId: FIXTURE_PAGE_ID,
        identityExternalId: FIXTURE_PSID,
        externalMessageId: id,
        text: 'Sam here',
        occurredAt: new Date(FIXTURE_TIME_MS).toISOString(),
        attribution: 'external',
      },
    ]);
  });

  it("treats another app's id as external, even with our marker", async () => {
    const parsed = await parse(
      echoMessage({ mid: mid(), text: 'x', app_id: '555', metadata: 'inbox.send:spoofed' }),
    );
    expect(parsed.signals[0]).toMatchObject({ attribution: 'external' });
  });

  it('leaves an Instagram echo without app id for the pipeline to match', async () => {
    const parsed = await parse(
      echoMessage({ mid: mid(), text: 'On my way' }, { channel: 'instagram' }),
      'instagram',
    );
    expect(parsed.signals[0]).toMatchObject({
      type: 'human_agent_replied',
      channel: 'instagram',
      identityExternalId: FIXTURE_IGSID,
      attribution: 'unverified',
    });
    // Our marker (the part's idempotency key) came back: ours.
    const ours = await parse(
      echoMessage({ mid: mid(), text: 'Hi', metadata: KEY }, { channel: 'instagram' }),
      'instagram',
    );
    expect(ours.signals).toEqual([]);
  });

  it('cannot tell our app from another without META_APP_ID, except the Page inbox', async () => {
    const other = await parse(echoMessage({ mid: mid(), app_id: '555' }), 'messenger', null);
    expect(other.signals[0]).toMatchObject({ attribution: 'unverified' });
    const inbox = await parse(
      echoMessage({ mid: mid(), app_id: PAGE_INBOX_APP_ID }),
      'messenger',
      null,
    );
    expect(inbox.signals[0]).toMatchObject({ attribution: 'external' });
    // The registered adapters read META_APP_ID; unset or blank is no app id.
    expect(metaAppIdFromEnv({ META_APP_ID: FIXTURE_APP_ID })).toBe(FIXTURE_APP_ID);
    expect(metaAppIdFromEnv({ META_APP_ID: ' ' })).toBeNull();
    expect(metaAppIdFromEnv({})).toBeNull();
  });
});

describe('statuses and account events', () => {
  it('reads deliveries by id and by watermark', async () => {
    const parsed = await parse(deliveryFixture(['m_a', 'm_b'], FIXTURE_TIME_MS));
    expect(parsed.statuses.map((item) => [item.externalMessageId, item.status])).toEqual([
      ['m_a', 'delivered'],
      ['m_b', 'delivered'],
    ]);
    expect(parsed.signals).toEqual([
      expect.objectContaining({
        type: 'delivery_watermark',
        identityExternalId: FIXTURE_PSID,
        status: 'delivered',
        watermark: new Date(FIXTURE_TIME_MS).toISOString(),
      }),
    ]);
    const noMids = await parse(deliveryFixture(null, FIXTURE_TIME_MS));
    expect(noMids.statuses).toEqual([]);
    expect(noMids.signals).toHaveLength(1);
  });

  it("reads Messenger reads by watermark and Instagram's seen by message id", async () => {
    const messenger = await parse(readFixture({ watermark: FIXTURE_TIME_MS }));
    expect(messenger.signals[0]).toMatchObject({ type: 'delivery_watermark', status: 'read' });
    const instagram = await parse(
      readFixture({ mid: 'aWdf_1' }, { channel: 'instagram' }),
      'instagram',
    );
    expect(instagram.statuses).toEqual([
      expect.objectContaining({ externalMessageId: 'aWdf_1', status: 'read' }),
    ]);
  });

  it('reports policy enforcement on the Page as an account event', async () => {
    const parsed = await parse(policyFixture('block'));
    expect(parsed.signals).toEqual([
      expect.objectContaining({
        type: 'provider_event',
        externalAccountId: FIXTURE_PAGE_ID,
        event: 'policy_enforcement',
        data: { action: 'block', reason: 'The bot violated our Platform Policies.' },
      }),
    ]);
  });

  it('ignores events without a customer and events it does not know', async () => {
    const parsed = await parse(
      metaEnvelope([
        { recipient: { id: FIXTURE_PAGE_ID }, timestamp: FIXTURE_TIME_MS, optin: { ref: 'x' } },
      ]),
    );
    expect(parsed).toEqual({ messages: [], statuses: [], signals: [] });
  });
});

describe('sending', () => {
  it('is registered as the messenger and instagram adapters with the contract capabilities', () => {
    expect(channelAdapter('messenger')).toBe(messengerAdapter);
    expect(channelAdapter('instagram')).toBe(instagramAdapter);
    expect(messengerAdapter.capabilities).toBe(MESSENGER_CAPABILITIES);
    expect(instagramAdapter.capabilities).toBe(INSTAGRAM_CAPABILITIES);
    expect(MESSENGER_CAPABILITIES.maxTextLength).toBe(2000);
    expect(INSTAGRAM_CAPABILITIES.maxTextLength).toBe(1000);
  });

  it("sends the bot's text as a RESPONSE from the Page, with our marker, through the connector", async () => {
    const result = await send(text('Thanks! When did it start?'));
    expect(result).toEqual({ ok: true, externalMessageId: 'm_SENT-1', sentAt: NOW.toISOString() });
    const call = graph.calls.at(-1);
    expect(call?.path).toBe(`/${FIXTURE_PAGE_ID}/messages`);
    // The gate put the token in the header; the part's key went with the call; no query.
    expect(call?.token).toBe(TOKEN);
    expect(call?.idempotencyKey).toBe(KEY);
    expect(call?.query).toEqual({});
    expect(call?.json).toEqual({
      recipient: { id: FIXTURE_PSID },
      messaging_type: 'RESPONSE',
      message: { text: 'Thanks! When did it start?', metadata: KEY },
    });
  });

  it("dates a send from before its request, so Meta's watermark of it covers it", async () => {
    // Meta stamps the message while our request is open; the watermark that reports it
    // delivered or read is that stamp. A time taken after the answer would be later.
    let now = Date.parse('2026-11-12T10:00:00.000Z');
    const requested: number[] = [];
    const inner = metaTransport(fake.gate, FIXTURE_PAGE_ID, TOKEN);
    const slow = connectorTransportFrom(inner.connectionId, async (op, input, key) => {
      requested.push(now);
      now += 1500;
      return inner.call(op, input, key);
    });
    const { messenger } = adapters(FIXTURE_APP_ID, () => new Date(now));
    const result = await messenger.send(channel('messenger', slow), target(text('Hi')), KEY);
    expect(result.ok && Date.parse(result.sentAt)).toBe(requested[0]);
  });

  it('sends Instagram through the linked Page to the IGSID', async () => {
    await send(text('Hi'), { kind: 'instagram' });
    const call = graph.calls.at(-1);
    expect(call?.path).toBe(`/${FIXTURE_PAGE_ID}/messages`);
    expect((call?.json as { recipient?: unknown } | undefined)?.recipient).toEqual({
      id: FIXTURE_IGSID,
    });
  });

  it('offers quick replies as buttons when they fit, as text otherwise', async () => {
    await send({
      kind: 'text',
      text: 'When would suit you?',
      quickReplies: ['This week', 'Next week'],
    });
    expect(
      (graph.sent().at(-1)?.message as Record<string, unknown> | undefined)?.quick_replies,
    ).toEqual([
      { content_type: 'text', title: 'This week', payload: 'qr_1' },
      { content_type: 'text', title: 'Next week', payload: 'qr_2' },
    ]);
    await send({
      kind: 'text',
      text: 'Which?',
      quickReplies: ['An option far longer than twenty characters'],
    });
    const message = graph.sent().at(-1)?.message as Record<string, unknown> | undefined;
    expect(message?.quick_replies).toBeUndefined();
    expect(message?.text).toBe('Which?\n\n• An option far longer than twenty characters');
  });

  describe('messaging window and the human-agent tag', () => {
    it("tags a person's reply after the standard window with HUMAN_AGENT", async () => {
      await send(text('Sorry for the wait, Sam here'), {
        sentByHuman: true,
        standardWindowOpen: false,
      });
      expect(graph.sent().at(-1)).toMatchObject({
        messaging_type: 'MESSAGE_TAG',
        tag: 'HUMAN_AGENT',
      });
    });

    it("sends a person's reply inside the standard window as a plain RESPONSE", async () => {
      await send(text('Sam here'), {
        kind: 'instagram',
        sentByHuman: true,
        standardWindowOpen: true,
      });
      const body = graph.sent().at(-1);
      expect(body?.messaging_type).toBe('RESPONSE');
      expect(body?.tag).toBeUndefined();
    });

    it("never tags the bot's messages", async () => {
      await send(text('Hi'), { standardWindowOpen: false });
      expect(graph.sent().at(-1)?.tag).toBeUndefined();
      expect(graph.sent().at(-1)?.messaging_type).toBe('RESPONSE');
    });

    it('works the standard window out from the human-agent window when not told', () => {
      const lastInbound = Date.parse('2026-11-10T10:00:00.000Z');
      const human = (now: string) =>
        messagingTypeFor(
          target(text('x'), {
            sentByHuman: true,
            window: { open: true, closesAt: new Date(lastInbound + 168 * 3_600_000).toISOString() },
          }),
          new Date(now),
        );
      expect(human('2026-11-11T09:00:00.000Z')).toEqual(RESPONSE);
      expect(human('2026-11-11T11:00:00.000Z')).toEqual(HUMAN_AGENT_TAG);
      // No end known: the window's `open` decides; the bot is never tagged.
      const unknown = (open: boolean, sentByHuman = true) =>
        messagingTypeFor(target(text('x'), { sentByHuman, window: { open, closesAt: null } }), NOW);
      expect(unknown(true)).toEqual(RESPONSE);
      expect(unknown(false)).toEqual(HUMAN_AGENT_TAG);
      expect(unknown(false, false)).toEqual(RESPONSE);
    });

    it("reports Meta's window refusal as window_closed, final", async () => {
      graph.failNext(/\/messages$/, { code: 10, subcode: 2018278 });
      expect(await send(text('Hi'))).toEqual({
        ok: false,
        error: {
          code: 'meta_10_2018278',
          message: inboxText('messenger.failure.window_closed'),
          retryable: false,
          retryAfterSeconds: null,
          windowClosed: true,
        },
      });
    });
  });

  it("retries rate limits with Meta's wait and fails other errors for good", async () => {
    graph.failNext(/\/messages$/, { code: 613 });
    expect(await send(text('Hi'))).toMatchObject({
      ok: false,
      error: { code: 'meta_613', retryable: true, retryAfterSeconds: 300 },
    });
    graph.failNext(/\/messages$/, { code: 551 });
    expect(await send(text('Hi'))).toMatchObject({
      ok: false,
      error: { code: 'meta_551', retryable: false },
    });
    graph.failNext(/\/messages$/, { code: 10, subcode: 2018300 });
    expect(await send(text('Hi'))).toMatchObject({
      ok: false,
      error: { code: 'meta_10_2018300', retryable: false, windowClosed: false },
    });
    graph.failNext(/\/messages$/, { code: 190, status: 401 });
    const revoked = await send(text('Hi'));
    expect(revoked).toMatchObject({
      ok: false,
      error: {
        code: 'meta_190',
        retryable: false,
        message: inboxText('messenger.failure.connection_revoked'),
      },
    });
    // Meta's own text and the token never become the failure's message.
    expect(JSON.stringify(revoked)).not.toMatch(/Test failure|EAA/);
  });

  it('refuses media before anything is sent (outbound uploads are not part of the inbox yet)', async () => {
    const result = await send(
      {
        kind: 'media',
        mediaKind: 'image',
        storage: { bucket: 'b', path: 'a/b/c/d/roof.jpg' },
        mimeType: 'image/jpeg',
        caption: 'Here is the roof we did last week',
      },
      { kind: 'instagram' },
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'media_unavailable' } });
    expect(graph.calls).toEqual([]);
  });

  it('refuses templates, emails and connections without a transport', async () => {
    expect(
      await send({ kind: 'template', templateName: 'x', languageCode: 'en_US', variables: [] }),
    ).toMatchObject({ ok: false, error: { code: 'unsupported_message' } });
    expect(await send({ kind: 'email', subject: 's', text: 't', html: '<p>t</p>' })).toMatchObject({
      ok: false,
      error: { code: 'unsupported_message' },
    });
    // Opened secrets are never taken for a transport: nothing is sent without the connector.
    expect(await send(text('Hi'), {}, { pageAccessToken: TOKEN })).toMatchObject({
      ok: false,
      error: { code: 'missing_credentials', retryable: false },
    });
    expect(graph.calls).toEqual([]);
  });

  it('shows typing and marks messages seen with sender actions', async () => {
    const { messenger } = adapters();
    const parts = target(text('x'));
    await messenger.markRead?.(channel(), parts, 'm_1');
    await messenger.sendTyping?.(channel(), parts, 'on');
    await messenger.sendTyping?.(channel(), parts, 'off');
    expect(graph.actions()).toEqual([
      { recipient: { id: FIXTURE_PSID }, sender_action: 'mark_seen' },
      { recipient: { id: FIXTURE_PSID }, sender_action: 'typing_on' },
      { recipient: { id: FIXTURE_PSID }, sender_action: 'typing_off' },
    ]);
    expect(graph.calls.every((call) => call.token === TOKEN)).toBe(true);
    graph.failNext(/\/messages$/, { code: 551 });
    await expect(messenger.markRead?.(channel(), parts, 'm_2')).rejects.toBeInstanceOf(
      MetaMessagingCallError,
    );
  });

  it("names a new person from the Graph's profile, and nothing on a refusal", async () => {
    const { messenger, instagram } = adapters();
    expect(await messenger.profileName?.(channel(), FIXTURE_PSID)).toBe('Sheena Nelson');
    expect(graph.profileCalls()[0]).toMatchObject({
      path: `/${FIXTURE_PSID}`,
      query: { fields: 'name' },
      token: TOKEN,
    });
    expect(await instagram.profileName?.(channel('instagram'), FIXTURE_IGSID)).toBe('Sheena');
    graph.profiles.set(FIXTURE_IGSID, { username: 'sheena.roofs' });
    expect(await instagram.profileName?.(channel('instagram'), FIXTURE_IGSID)).toBe('sheena.roofs');
    // A blank name does not hide the username.
    graph.profiles.set(FIXTURE_IGSID, { name: '  ', username: 'sheena.roofs' });
    expect(await instagram.profileName?.(channel('instagram'), FIXTURE_IGSID)).toBe('sheena.roofs');
    graph.failNext(/^\/\d+$/, { code: 100, subcode: 2018218 });
    expect(await messenger.profileName?.(channel(), FIXTURE_PSID)).toBeNull();
    // Unknown to the Graph, or a channel without a transport: no name, no call.
    expect(await messenger.profileName?.(channel(), '123')).toBeNull();
    const calls = graph.calls.length;
    expect(await messenger.profileName?.(channel('messenger', null), FIXTURE_PSID)).toBeNull();
    expect(graph.calls).toHaveLength(calls);
  });
});

describe('text limits', () => {
  it('keeps Instagram text within 1,000 bytes', () => {
    const fitted = fitText('🙂'.repeat(600), 'instagram');
    expect(new TextEncoder().encode(fitted).byteLength).toBeLessThanOrEqual(1000);
    expect(fitted.endsWith('…')).toBe(true);
    expect(fitText('plain', 'instagram')).toBe('plain');
    expect([...fitText('a'.repeat(2500), 'messenger')]).toHaveLength(2000);
    // 1,000 characters at most, and the ellipsis's bytes count too.
    const long = fitText('a'.repeat(1500), 'instagram');
    expect([...long].length).toBeLessThanOrEqual(1000);
    expect(new TextEncoder().encode(long).byteLength).toBeLessThanOrEqual(1000);
  });
});

describe('the Meta channel guard (for the reply turn)', () => {
  const standby = { kind: 'text', metadata: { standby: true } };
  const plain = { kind: 'text', metadata: {} };
  const story = { kind: 'story_reply', metadata: { story: { reply: true } } };
  const reaction = { kind: 'reaction', metadata: {} };

  it('keeps quiet when every waiting message came on standby', () => {
    expect(
      metaChannelGuard({
        channel: 'messenger',
        pending: [standby, reaction],
        ignoreStoryReplies: false,
      }),
    ).toBe('another_app_in_control');
    expect(
      metaChannelGuard({
        channel: 'messenger',
        pending: [standby, plain],
        ignoreStoryReplies: false,
      }),
    ).toBeNull();
  });

  it('leaves Instagram story replies to the team when the setting says so', () => {
    expect(
      metaChannelGuard({
        channel: 'instagram',
        pending: [story, standby],
        ignoreStoryReplies: true,
      }),
    ).toBe('story_reply_ignored');
    expect(
      metaChannelGuard({ channel: 'instagram', pending: [story], ignoreStoryReplies: false }),
    ).toBeNull();
    expect(
      metaChannelGuard({ channel: 'instagram', pending: [story, plain], ignoreStoryReplies: true }),
    ).toBeNull();
    // Messenger has no stories to ignore.
    expect(
      metaChannelGuard({ channel: 'messenger', pending: [story], ignoreStoryReplies: true }),
    ).toBeNull();
  });

  it('never holds other channels, reactions alone or an empty turn', () => {
    expect(
      metaChannelGuard({ channel: 'whatsapp', pending: [standby], ignoreStoryReplies: true }),
    ).toBeNull();
    expect(
      metaChannelGuard({ channel: 'messenger', pending: [reaction], ignoreStoryReplies: false }),
    ).toBeNull();
    expect(
      metaChannelGuard({ channel: 'instagram', pending: [], ignoreStoryReplies: true }),
    ).toBeNull();
    expect(
      metaChannelGuard({
        channel: 'messenger',
        pending: [{ kind: 'text', metadata: null }],
        ignoreStoryReplies: false,
      }),
    ).toBeNull();
  });
});
