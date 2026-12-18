// The whatsapp_cloud connector through the real gate (TINB2S03): graph.facebook.com and
// lookaside.fbsbx.com on port 443 reach the local test server through `connect`. Each operation
// once, the token only in the `authorization` header (never in a URL or the gate's record), the
// byte answer of a media download and its limit, the error detail, and the refusals.
import { EgressError } from '@erp/egress';
import type { TestReply } from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_ATTACHMENT_BYTES } from '../../src/adapters/object-store.ts';
import {
  ConnectorInputError,
  getConnector,
  graphErrorDetail,
  META_MEDIA_MAX_BYTES,
  policyFor,
  settingIssues,
  WHATSAPP_MEDIA_HOST,
  whatsappCloud,
} from '../../src/connectors/index.ts';
import { DEFAULT_GRAPH_API_VERSION } from '../../src/inbox/meta/graph.ts';
import { type Harness, startHarness } from './support.ts';

const GRAPH = 'graph.facebook.com';
const V = DEFAULT_GRAPH_API_VERSION;
const TOKEN = 'EAAGplantedWaToken4b7e91c2';
const PHONE = '106540352242922';
const WABA = '102290129340398';
const SETTINGS = { phoneNumberId: PHONE, businessAccountId: WABA };
const MEDIA_URL = `https://${WHATSAPP_MEDIA_HOST}/whatsapp_business/attachments/?mid=1003383421387256`;
/** Every byte value, so a byte answer is shown to come back unchanged. */
const BYTES = new Uint8Array(Array.from({ length: 1024 }, (_, i) => i % 256));
const CURSOR = 'QVFIUmNnaThPZAHRvZAk';

let h: Harness;

const json = (body: unknown, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

beforeAll(async () => {
  h = await startHarness([GRAPH, WHATSAPP_MEDIA_HOST], (req) => {
    if (req.path === `/${V}/${PHONE}/messages`) {
      const body = JSON.parse(req.body) as { status?: string };
      if (body.status === 'read') return json({ success: true });
      return json({
        messaging_product: 'whatsapp',
        contacts: [{ input: '+15550001111', wa_id: '15550001111' }],
        messages: [{ id: 'wamid.HBgLMTU1NTAwMDExMTEVAgARGBI' }],
      });
    }
    if (req.path === `/${V}/media-bad`) {
      return {
        status: 400,
        headers: { 'content-type': 'application/json', 'x-business-use-case-usage': '{"x":1}' },
        body: JSON.stringify({
          error: {
            message: '(#100) Invalid parameter',
            type: 'OAuthException',
            code: 100,
            error_subcode: 2018001,
            fbtrace_id: 'AbCdEf',
          },
        }),
      };
    }
    if (req.path === `/${V}/1003383421387256`) {
      return json({
        url: MEDIA_URL,
        mime_type: 'image/jpeg',
        sha256: 'a'.repeat(64),
        file_size: '30353',
        id: '1003383421387256',
        messaging_product: 'whatsapp',
      });
    }
    if (req.path === '/whatsapp_business/attachments/') {
      if (req.query.mid === 'huge') {
        return { status: 200, body: new Uint8Array(META_MEDIA_MAX_BYTES + 1) };
      }
      return { status: 200, headers: { 'content-type': 'image/jpeg' }, body: BYTES };
    }
    if (req.path === `/${V}/${WABA}/message_templates`) {
      const template = (name: string) => ({
        id: name === 'welcome' ? 1234 : `id-${name}`,
        name,
        language: 'en_US',
        status: 'APPROVED',
        category: 'UTILITY',
        components: [{ type: 'BODY', text: 'Hi {{first_name}}' }],
      });
      if (req.query.after === CURSOR) return json({ data: [template('second')], paging: {} });
      return json({
        data: [template('welcome'), { name: 'broken' }],
        paging: { cursors: { after: CURSOR }, next: 'https://graph.facebook.com/next' },
      });
    }
    if (req.path === `/${V}/${WABA}/phone_numbers`) {
      return json({
        data: [
          {
            id: PHONE,
            display_phone_number: '+1 555-000-1111',
            verified_name: 'Summit Roofing',
            quality_rating: 'GREEN',
          },
        ],
      });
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
  const found = whatsappCloud.operations.find((o) => o.key === key);
  if (!found) throw new Error(`no operation ${key}`);
  return found;
};
const run = (operation: string, input: Record<string, unknown>, settings = SETTINGS) =>
  h.run(whatsappCloud, settings, operation, input as never, { accessToken: TOKEN });

/** The token went in the header, and is in no URL and no record of the call. */
function expectTokenInHeaderOnly(res: { call: unknown }): void {
  for (const got of h.server.requests) {
    expect(got.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(got.url).not.toContain(TOKEN);
  }
  expect(JSON.stringify(res.call)).not.toContain(TOKEN);
  expect(JSON.stringify(res.call)).not.toContain('?');
}

const textMessage = {
  messaging_product: 'whatsapp',
  recipient_type: 'individual',
  to: '+15550001111',
  type: 'text',
  text: { body: 'Hello', preview_url: false },
};

describe('whatsapp_cloud connector', () => {
  it('is registered with its feature key, Graph and media hosts and its settings', () => {
    expect(getConnector('whatsapp_cloud')).toBe(whatsappCloud);
    expect(whatsappCloud.feature).toBe('inbox.whatsapp');
    expect(whatsappCloud.hosts).toEqual({ fixed: [GRAPH, 'lookaside.fbsbx.com'] });
    expect(policyFor(whatsappCloud, SETTINGS)).toEqual({
      hosts: [GRAPH, 'lookaside.fbsbx.com'],
      ports: [443],
    });
    expect(whatsappCloud.secrets.map((s) => s.name)).toEqual(['accessToken']);
    expect(whatsappCloud.operations.map((o) => o.key)).toEqual([
      'send_message',
      'mark_read',
      'media_info',
      'media_download',
      'templates_list',
      'account_check',
    ]);
    expect(whatsappCloud.test?.operation).toBe('account_check');
    expect(META_MEDIA_MAX_BYTES).toBe(MAX_ATTACHMENT_BYTES);
  });

  it('send_message posts the text body to /{phone}/messages with the token in the header', async () => {
    const req = op('send_message').build(
      { host: GRAPH, settings: SETTINGS },
      {
        message: textMessage,
      },
    );
    expect(req.url).toBe(`https://${GRAPH}/${V}/${PHONE}/messages`);
    expect(req.headers?.authorization).toBe('Bearer {{secret:accessToken}}');
    expect(JSON.stringify(req)).not.toContain(TOKEN);

    const res = await run('send_message', { message: textMessage });
    expect(res.status).toBe(200);
    const got = h.server.requests[0];
    expect(got?.method).toBe('POST');
    expect(got?.headers['content-type']).toBe('application/json');
    expect(JSON.parse(got?.body ?? '')).toEqual(textMessage);
    expect(res.call).toEqual({ method: 'POST', host: GRAPH, path: `/${V}/${PHONE}/messages` });
    expectTokenInHeaderOnly(res);
    expect(op('send_message').read(res)).toEqual({
      messageId: 'wamid.HBgLMTU1NTAwMDExMTEVAgARGBI',
    });
  });

  it('send_message takes a template body as the source builds it', async () => {
    const template = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '+15550001111',
      type: 'template',
      template: {
        name: 'welcome',
        language: { code: 'en_US' },
        components: [
          { type: 'body', parameters: [{ type: 'text', parameter_name: 'first_name', text: 'M' }] },
        ],
      },
    };
    const res = await run('send_message', { message: template });
    expect(res.status).toBe(200);
    expect(JSON.parse(h.server.requests[0]?.body ?? '')).toEqual(template);
    expectTokenInHeaderOnly(res);
  });

  it('mark_read sends the read receipt, with the typing indicator when asked', async () => {
    const res = await run('mark_read', { messageId: 'wamid.ABC123==', typing: true });
    expect(JSON.parse(h.server.requests[0]?.body ?? '')).toEqual({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: 'wamid.ABC123==',
      typing_indicator: { type: 'text' },
    });
    expect(op('mark_read').read(res)).toEqual({ success: true });
    await run('mark_read', { messageId: 'wamid.ABC123==' });
    expect(JSON.parse(h.server.requests[1]?.body ?? '')).not.toHaveProperty('typing_indicator');
    expectTokenInHeaderOnly(res);
  });

  it('media_info reads the link, type and size of a media id of this number', async () => {
    const res = await run('media_info', { mediaId: '1003383421387256' });
    const got = h.server.requests[0];
    expect(got?.method).toBe('GET');
    expect(got?.path).toBe(`/${V}/1003383421387256`);
    expect(got?.query).toEqual({ phone_number_id: PHONE });
    expect(op('media_info').read(res)).toEqual({
      id: '1003383421387256',
      url: MEDIA_URL,
      mimeType: 'image/jpeg',
      fileSize: 30353,
      sha256: 'a'.repeat(64),
    });
    expectTokenInHeaderOnly(res);
  });

  it('media_download answers the bytes from the media host, with the token in the header', async () => {
    const download = op('media_download');
    expect(download.raw).toBe(true);
    const req = download.build({ host: GRAPH, settings: SETTINGS }, { url: MEDIA_URL });
    expect(req.policy).toEqual({
      maxResponseBytes: MAX_ATTACHMENT_BYTES,
      maxRedirects: 3,
      timeoutMs: 15_000,
    });
    const res = await run('media_download', { url: MEDIA_URL });
    expect(res.status).toBe(200);
    expect(Buffer.from(res.body).equals(Buffer.from(BYTES))).toBe(true);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(h.server.requests[0]?.headers.host).toBe(WHATSAPP_MEDIA_HOST);
    expect(h.server.requests[0]?.query).toEqual({ mid: '1003383421387256' });
    expect(res.call).toEqual({
      method: 'GET',
      host: WHATSAPP_MEDIA_HOST,
      path: '/whatsapp_business/attachments/',
    });
    expect(download.read(res)).toEqual({ size: BYTES.byteLength });
    expectTokenInHeaderOnly(res);
  });

  it('media_download refuses an answer over 25 MiB with the gate’s response_too_large', async () => {
    const url = `https://${WHATSAPP_MEDIA_HOST}/whatsapp_business/attachments/?mid=huge`;
    const error = await run('media_download', { url }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EgressError);
    expect((error as EgressError).code).toBe('response_too_large');
  });

  it('templates_list reads a page and the cursor of the next, as the source pages', async () => {
    const list = op('templates_list');
    const first = await run('templates_list', {});
    expect(h.server.requests[0]?.query).toEqual({
      fields: 'id,name,language,status,category,components,rejected_reason',
      limit: '100',
    });
    const page = list.read(first);
    expect(page).toEqual({
      templates: [
        {
          id: '1234',
          name: 'welcome',
          language: 'en_US',
          status: 'APPROVED',
          category: 'UTILITY',
          components: [{ type: 'BODY', text: 'Hi {{first_name}}' }],
          rejectedReason: null,
        },
      ],
      after: CURSOR,
    });
    const second = await run('templates_list', { after: CURSOR });
    expect(h.server.requests[1]?.query.after).toBe(CURSOR);
    expect(list.read(second)).toMatchObject({ templates: [{ name: 'second' }], after: null });
    expect(list.build({ host: GRAPH, settings: SETTINGS }, {}).policy).toEqual({
      maxResponseBytes: 5 * 1024 * 1024,
    });
    expectTokenInHeaderOnly(second);
  });

  it('account_check lists the business account’s numbers read with this token (the test)', async () => {
    const res = await run('account_check', {});
    const got = h.server.requests[0];
    expect(got?.path).toBe(`/${V}/${WABA}/phone_numbers`);
    expect(got?.query).toEqual({ fields: 'id,display_phone_number,verified_name,quality_rating' });
    expect(op('account_check').read(res)).toEqual({
      phoneNumbers: [
        {
          id: PHONE,
          displayPhoneNumber: '+1 555-000-1111',
          verifiedName: 'Summit Roofing',
          qualityRating: 'GREEN',
        },
      ],
      count: 1,
    });
    expect(whatsappCloud.test?.ok?.(res.status)).toBe(true);
    expect(whatsappCloud.test?.ok?.(401)).toBe(false);
    expectTokenInHeaderOnly(res);
  });

  it('readError gives Graph’s code, subcode, type and usage header, never the message', async () => {
    const res = await run('media_info', { mediaId: 'media-bad' });
    expect(res.status).toBe(400);
    const detail = op('media_info').readError?.(res);
    expect(detail).toEqual({
      code: 100,
      error_subcode: 2018001,
      type: 'OAuthException',
      usage: '{"x":1}',
    });
    expect(JSON.stringify(detail)).not.toContain('Invalid parameter');
    const plain = { ...res, headers: {}, body: new TextEncoder().encode('<html>busy</html>') };
    expect(graphErrorDetail(plain)).toBeNull();
    for (const o of whatsappCloud.operations) expect(o.readError).toBe(graphErrorDetail);
  });

  it('refuses a media URL on another host, a placeholder in it, and other bad links', () => {
    const download = op('media_download');
    for (const url of [
      `https://${GRAPH}/${V}/123`,
      'https://evil.example.com/whatsapp_business/attachments/?mid=1',
      'https://fbsbx.com/x',
      'https://scontent.xx.fbcdn.net/v/t1/x.jpg',
      `http://${WHATSAPP_MEDIA_HOST}/x`,
      `https://${WHATSAPP_MEDIA_HOST}:8443/x`,
      `https://user:pw@${WHATSAPP_MEDIA_HOST}/x`,
      `https://${WHATSAPP_MEDIA_HOST}/x?t={{secret:accessToken}}`,
      `https://${WHATSAPP_MEDIA_HOST}/{{secret:accessToken}}`,
      `https://${WHATSAPP_MEDIA_HOST}/x#y`,
      'not a url',
      5,
    ]) {
      expect(
        () => download.build({ host: GRAPH, settings: SETTINGS }, { url } as never),
        String(url),
      ).toThrow(ConnectorInputError);
    }
  });

  it('refuses a bad setting, a bad message, a bad id and a token Meta never issues', () => {
    expect(settingIssues(whatsappCloud, SETTINGS)).toEqual([]);
    expect(settingIssues(whatsappCloud, { phoneNumberId: '12ab', extra: 'x' })).toEqual([
      { path: 'settings.extra', code: 'invalid_setting' },
      { path: 'settings.phoneNumberId', code: 'invalid_setting' },
      { path: 'settings.businessAccountId', code: 'invalid_setting' },
    ]);
    // A row written another way: every operation checks the ids it puts in a path again.
    for (const o of [
      'send_message',
      'mark_read',
      'media_info',
      'templates_list',
      'account_check',
    ]) {
      expect(
        () =>
          op(o).build(
            { host: GRAPH, settings: { phoneNumberId: '../x', businessAccountId: '1?a=b' } },
            { message: textMessage, messageId: 'wamid.A', mediaId: '1' },
          ),
        o,
      ).toThrow(ConnectorInputError);
    }
    const send = op('send_message');
    for (const message of [
      undefined,
      'hello',
      { ...textMessage, messaging_product: 'sms' },
      { ...textMessage, type: 'image', image: { id: '1' } },
      { ...textMessage, to: undefined },
      { ...textMessage, recipient: 'bsuid-1' },
      { ...textMessage, text: undefined },
      { ...textMessage, text: { body: 'x'.repeat(70_000) } },
    ]) {
      expect(() => send.build({ host: GRAPH, settings: SETTINGS }, { message } as never)).toThrow(
        ConnectorInputError,
      );
    }
    for (const input of [{}, { messageId: 'a b' }, { messageId: 'wamid.A', typing: 'yes' }]) {
      expect(() =>
        op('mark_read').build({ host: GRAPH, settings: SETTINGS }, input as never),
      ).toThrow(ConnectorInputError);
    }
    expect(() =>
      op('media_info').build({ host: GRAPH, settings: SETTINGS }, { mediaId: '1/../2' }),
    ).toThrow(ConnectorInputError);
    expect(() =>
      op('templates_list').build({ host: GRAPH, settings: SETTINGS }, { after: 'a&b=c' }),
    ).toThrow(ConnectorInputError);
    expect(whatsappCloud.deriveSecrets?.({ accessToken: TOKEN })).toEqual({});
    expect(whatsappCloud.deriveSecrets?.({})).toEqual({});
    for (const bad of ['two words', 'tab\there', 'é-token']) {
      expect(() => whatsappCloud.deriveSecrets?.({ accessToken: bad })).toThrow(
        ConnectorInputError,
      );
    }
  });
});
