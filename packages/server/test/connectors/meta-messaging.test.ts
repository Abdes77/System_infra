// The meta_messaging connector through the real gate (TINB2S03): graph.facebook.com and two
// hosts of Meta's CDN reach the local test server through `connect`. Each operation once, the
// Page token only in the `authorization` header of Graph calls (never in a URL or the gate's
// record, never sent to a CDN link), the messaging type and HUMAN_AGENT tag of a send, the byte
// answer of a media download, the error detail, and the refusals.
import type { TestReply } from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ConnectorInputError,
  getConnector,
  graphErrorDetail,
  isMetaCdnHost,
  metaMessaging,
  policyFor,
  settingIssues,
} from '../../src/connectors/index.ts';
import { DEFAULT_GRAPH_API_VERSION } from '../../src/inbox/meta/graph.ts';
import { type Harness, startHarness } from './support.ts';

const GRAPH = 'graph.facebook.com';
const CDN = 'scontent.xx.fbcdn.net';
const IG_CDN = 'scontent-iad3-1.cdninstagram.com';
const V = DEFAULT_GRAPH_API_VERSION;
const TOKEN = 'EAAGplantedPageToken91f0aa';
const PAGE = '104512345678901';
const IG = '17841400000000001';
const PSID = '6543210987654321';
const SETTINGS = { pageId: PAGE, instagramAccountId: IG };
const BYTES = new Uint8Array(Array.from({ length: 700 }, (_, i) => (i * 7) % 256));
const CDN_URL = `https://${CDN}/v/t1.15752-9/123_n.jpg?_nc_cat=1&oh=00_AbC&oe=67AB`;

let h: Harness;

const json = (body: unknown, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

beforeAll(async () => {
  h = await startHarness([GRAPH, CDN, IG_CDN], (req) => {
    if (req.path === `/${V}/${PAGE}/messages`) {
      const body = JSON.parse(req.body) as { recipient: { id: string } };
      if (body.recipient.id === '999') {
        return json(
          {
            error: {
              message: 'This message is sent outside of allowed window.',
              type: 'OAuthException',
              code: 10,
              error_subcode: 2018278,
            },
          },
          400,
        );
      }
      return json({ recipient_id: body.recipient.id, message_id: 'm_AbCdEf123' });
    }
    if (req.path === `/${V}/me`) {
      return json({
        id: PAGE,
        name: 'Summit Roofing',
        instagram_business_account: { id: IG, username: 'summitroofing' },
      });
    }
    if (req.path === `/${V}/${PSID}`) {
      return json(
        req.query.fields === 'name,username'
          ? { name: 'Maria Lopez', username: 'maria.l', id: PSID }
          : { name: 'Maria Lopez', id: PSID },
      );
    }
    if (req.headers.host === CDN || req.headers.host === IG_CDN) {
      return { status: 200, headers: { 'content-type': 'video/mp4' }, body: BYTES };
    }
    return json({ error: { message: 'unknown path', code: 803 } }, 404);
  });
});
afterAll(async () => {
  await h.server.close();
});
beforeEach(() => {
  h.server.requests.length = 0;
});

const op = (key: string) => {
  const found = metaMessaging.operations.find((o) => o.key === key);
  if (!found) throw new Error(`no operation ${key}`);
  return found;
};
const run = (operation: string, input: Record<string, unknown>, settings = SETTINGS) =>
  h.run(metaMessaging, settings, operation, input as never, { pageAccessToken: TOKEN });

/** The token went in the header of the Graph calls only, and is in no URL and no record. */
function expectTokenInHeaderOnly(res: { call: unknown }): void {
  for (const got of h.server.requests) {
    if (got.headers.host === GRAPH) expect(got.headers.authorization).toBe(`Bearer ${TOKEN}`);
    else expect(got.headers.authorization).toBeUndefined();
    expect(got.url).not.toContain(TOKEN);
  }
  expect(JSON.stringify(res.call)).not.toContain(TOKEN);
  expect(JSON.stringify(res.call)).not.toContain('?');
}

describe('meta_messaging connector', () => {
  it('is registered with its feature key, the Graph host and the CDN wildcards', () => {
    expect(getConnector('meta_messaging')).toBe(metaMessaging);
    expect(metaMessaging.feature).toBe('inbox.meta');
    expect(metaMessaging.hosts).toEqual({
      fixed: [GRAPH, '*.fbcdn.net', '*.fbsbx.com', '*.cdninstagram.com'],
    });
    expect(policyFor(metaMessaging, SETTINGS).hosts).toEqual([
      GRAPH,
      '*.fbcdn.net',
      '*.fbsbx.com',
      '*.cdninstagram.com',
    ]);
    expect(metaMessaging.secrets.map((s) => s.name)).toEqual(['pageAccessToken']);
    expect(metaMessaging.operations.map((o) => o.key)).toEqual([
      'send_message',
      'media_download',
      'account_check',
      'user_profile',
    ]);
    expect(metaMessaging.test?.operation).toBe('account_check');
  });

  it('send_message answers inside the window with RESPONSE, through the Page', async () => {
    const message = { text: 'Hello', metadata: 'hsrb:1' };
    const req = op('send_message').build(
      { host: GRAPH, settings: SETTINGS },
      {
        recipientId: PSID,
        message,
      },
    );
    expect(req.url).toBe(`https://${GRAPH}/${V}/${PAGE}/messages`);
    expect(req.headers?.authorization).toBe('Bearer {{secret:pageAccessToken}}');
    const res = await run('send_message', { recipientId: PSID, message });
    expect(JSON.parse(h.server.requests[0]?.body ?? '')).toEqual({
      recipient: { id: PSID },
      messaging_type: 'RESPONSE',
      message,
    });
    expect(op('send_message').read(res)).toEqual({
      messageId: 'm_AbCdEf123',
      recipientId: PSID,
    });
    expect(res.call).toEqual({ method: 'POST', host: GRAPH, path: `/${V}/${PAGE}/messages` });
    expectTokenInHeaderOnly(res);
  });

  it('send_message tags a person’s reply HUMAN_AGENT, and sends a sender action alone', async () => {
    const message = {
      attachment: { type: 'image', payload: { attachment_id: '1857777774821032' } },
      metadata: 'hsrb:2',
    };
    await run('send_message', { recipientId: PSID, message, humanAgent: true });
    expect(JSON.parse(h.server.requests[0]?.body ?? '')).toEqual({
      recipient: { id: PSID },
      messaging_type: 'MESSAGE_TAG',
      tag: 'HUMAN_AGENT',
      message,
    });
    const res = await run('send_message', { recipientId: PSID, senderAction: 'typing_on' });
    expect(JSON.parse(h.server.requests[1]?.body ?? '')).toEqual({
      recipient: { id: PSID },
      sender_action: 'typing_on',
    });
    expectTokenInHeaderOnly(res);
  });

  it('readError gives the code and subcode of a refused send', async () => {
    const res = await run('send_message', { recipientId: '999', message: { text: 'late' } });
    expect(res.status).toBe(400);
    expect(op('send_message').readError?.(res)).toEqual({
      code: 10,
      error_subcode: 2018278,
      type: 'OAuthException',
      usage: null,
    });
    for (const o of metaMessaging.operations) expect(o.readError).toBe(graphErrorDetail);
  });

  it('media_download answers the bytes of a CDN link and sends it no token', async () => {
    const download = op('media_download');
    expect(download.raw).toBe(true);
    for (const [url, host] of [
      [CDN_URL, CDN],
      [`https://${IG_CDN}/v/t51.2885-15/abc.mp4?stp=dst&oh=00_X`, IG_CDN],
    ] as const) {
      h.server.requests.length = 0;
      const req = download.build({ host: GRAPH, settings: SETTINGS }, { url });
      expect(req.headers).toBeUndefined();
      expect(req.policy).toEqual({
        maxResponseBytes: 25 * 1024 * 1024,
        maxRedirects: 3,
        timeoutMs: 15_000,
      });
      const res = await run('media_download', { url });
      expect(res.status).toBe(200);
      expect(Buffer.from(res.body).equals(Buffer.from(BYTES))).toBe(true);
      expect(res.headers['content-type']).toBe('video/mp4');
      expect(h.server.requests[0]?.headers.host).toBe(host);
      expect(h.server.requests[0]?.headers.authorization).toBeUndefined();
      expect(res.call.host).toBe(host);
      expect(download.read(res)).toEqual({ size: BYTES.byteLength });
      expectTokenInHeaderOnly(res);
    }
  });

  it('account_check reads /me with the Page token: the Page and its Instagram account', async () => {
    const res = await run('account_check', {});
    const got = h.server.requests[0];
    expect(got?.method).toBe('GET');
    expect(got?.path).toBe(`/${V}/me`);
    expect(got?.query).toEqual({ fields: 'id,name,instagram_business_account{id,username}' });
    expect(op('account_check').read(res)).toEqual({
      pageId: PAGE,
      name: 'Summit Roofing',
      instagramAccountId: IG,
      instagramUsername: 'summitroofing',
    });
    expect(metaMessaging.test?.ok?.(res.status)).toBe(true);
    expectTokenInHeaderOnly(res);
  });

  it('user_profile reads the name of a Messenger or Instagram id', async () => {
    const messenger = await run('user_profile', { userId: PSID, platform: 'messenger' });
    expect(h.server.requests[0]?.query).toEqual({ fields: 'name' });
    expect(op('user_profile').read(messenger)).toEqual({ name: 'Maria Lopez', username: null });
    const instagram = await run('user_profile', { userId: PSID, platform: 'instagram' });
    expect(h.server.requests[1]?.query).toEqual({ fields: 'name,username' });
    expect(op('user_profile').read(instagram)).toEqual({
      name: 'Maria Lopez',
      username: 'maria.l',
    });
    expectTokenInHeaderOnly(instagram);
  });

  it('refuses a media URL off Meta’s CDN, an apex, a placeholder, and other bad links', () => {
    expect(isMetaCdnHost(CDN)).toBe(true);
    for (const host of ['fbcdn.net', 'cdninstagram.com', 'evilfbcdn.net', 'fbcdn.net.evil.com']) {
      expect(isMetaCdnHost(host), host).toBe(false);
    }
    const download = op('media_download');
    for (const url of [
      'https://fbcdn.net/x.jpg',
      'https://fbsbx.com/x',
      'https://cdninstagram.com/x',
      `https://${GRAPH}/${V}/me`,
      'https://lookaside.example.com/x',
      'https://evilfbcdn.net/x',
      `http://${CDN}/x`,
      `https://${CDN}:444/x`,
      `https://a:b@${CDN}/x`,
      `https://${CDN}/x?t={{secret:pageAccessToken}}`,
      '',
      null,
    ]) {
      expect(
        () => download.build({ host: GRAPH, settings: SETTINGS }, { url } as never),
        String(url),
      ).toThrow(ConnectorInputError);
    }
  });

  it('refuses a bad setting, a bad send and a bad profile input', () => {
    expect(settingIssues(metaMessaging, SETTINGS)).toEqual([]);
    expect(settingIssues(metaMessaging, { pageId: PAGE })).toEqual([]);
    expect(settingIssues(metaMessaging, { pageId: 'page', instagramAccountId: '1 2' })).toEqual([
      { path: 'settings.pageId', code: 'invalid_setting' },
      { path: 'settings.instagramAccountId', code: 'invalid_setting' },
    ]);
    expect(settingIssues(metaMessaging, {})).toEqual([
      { path: 'settings.pageId', code: 'invalid_setting' },
    ]);
    const send = op('send_message');
    expect(() =>
      send.build(
        { host: GRAPH, settings: { pageId: '../me' } },
        {
          recipientId: PSID,
          message: { text: 'x' },
        },
      ),
    ).toThrow(ConnectorInputError);
    for (const input of [
      { message: { text: 'x' } },
      { recipientId: 'abc', message: { text: 'x' } },
      { recipientId: PSID },
      { recipientId: PSID, message: { text: '' } },
      { recipientId: PSID, message: { text: 'x', messaging_type: 'UPDATE' } },
      { recipientId: PSID, message: { text: 'x' }, senderAction: 'typing_on' },
      { recipientId: PSID, senderAction: 'delete' },
      { recipientId: PSID, message: { text: 'x' }, humanAgent: 'yes' },
      { recipientId: PSID, message: { text: 'x'.repeat(70_000) } },
    ]) {
      expect(
        () => send.build({ host: GRAPH, settings: SETTINGS }, input as never),
        JSON.stringify(input).slice(0, 80),
      ).toThrow(ConnectorInputError);
    }
    const profile = op('user_profile');
    for (const input of [
      { userId: PSID },
      { userId: PSID, platform: 'whatsapp' },
      { userId: '1/../me', platform: 'messenger' },
    ]) {
      expect(() => profile.build({ host: GRAPH, settings: SETTINGS }, input as never)).toThrow(
        ConnectorInputError,
      );
    }
    expect(metaMessaging.deriveSecrets?.({ pageAccessToken: TOKEN })).toEqual({});
    expect(() => metaMessaging.deriveSecrets?.({ pageAccessToken: 'a b' })).toThrow(
      ConnectorInputError,
    );
  });
});
