// The Meta shared code (autobuild/SPEC.md QINB.22): the cases of the owner's
// `packages/channels/meta/src/meta.test.ts` that cover what was ported (signature, handshake,
// errors, media type and size), with its client and download cases turned into request-builder
// and error-class cases (see THIRD_PARTY.md). Pure unit tests: nothing is sent.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ConnectorInputError } from '../../../src/connectors/registry.ts';
import type { WebhookRequest } from '../../../src/inbox/channels/contract.ts';
import {
  classifyGraphError,
  graphFailure,
  graphFailureKind,
  regainAccessSeconds,
  usageHeaderOf,
} from '../../../src/inbox/meta/errors.ts';
import {
  DEFAULT_GRAPH_API_VERSION,
  graphRequest,
  graphUrl,
  mediaInfoRequest,
  messagesRequest,
  readGraphAnswer,
  secretPlaceholder,
  templatesListRequest,
} from '../../../src/inbox/meta/graph.ts';
import {
  checkDeclaredSize,
  cleanMimeType,
  MAX_ATTACHMENT_BYTES,
  MediaInfo,
  mediaTypeOf,
} from '../../../src/inbox/meta/media.ts';
import {
  META_SIGNATURE_HEADER,
  metaSignature,
  metaWebhookSecretsFromEnv,
  safeEqual,
  verifyMetaSignature,
  verifyMetaWebhook,
} from '../../../src/inbox/meta/signature.ts';
import { inboxText } from '../../../src/inbox/text.ts';

const SECRETS = {
  appSecret: 'app-secret-for-tests',
  verifyToken: 'verify-token-123',
};

function post(rawBody: string, signature?: string): WebhookRequest {
  return {
    method: 'POST',
    url: 'https://app.example.com/api/inbox/hooks/meta',
    headers: signature === undefined ? {} : { [META_SIGNATURE_HEADER]: signature },
    query: {},
    rawBody,
  };
}

function get(query: Record<string, string>): WebhookRequest {
  return {
    method: 'GET',
    url: 'https://app.example.com/x',
    headers: {},
    query,
    rawBody: '',
  };
}

describe('webhook verification', () => {
  const body = '{"object":"whatsapp_business_account","entry":[{"id":"1","changes":[]}]}';

  it('accepts the signature Meta computes over the raw body', () => {
    const signature = metaSignature(SECRETS.appSecret, body);
    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(verifyMetaWebhook(post(body, signature), SECRETS)).toEqual({
      outcome: 'verified',
    });
    // The case of the hex digits does not matter.
    expect(verifyMetaWebhook(post(body, signature.toUpperCase()), SECRETS).outcome).toBe(
      'verified',
    );
    expect(verifyMetaSignature(SECRETS.appSecret, body, ` ${signature} `)).toBe(true);
  });

  it('rejects a missing, malformed, foreign or tampered signature', () => {
    const good = metaSignature(SECRETS.appSecret, body);
    expect(verifyMetaWebhook(post(body), SECRETS)).toEqual({
      outcome: 'rejected',
      reason: 'bad_signature',
    });
    expect(verifyMetaWebhook(post(body, 'sha1=abc'), SECRETS).outcome).toBe('rejected');
    expect(verifyMetaWebhook(post(body, good.slice(0, -2)), SECRETS).outcome).toBe('rejected');
    expect(verifyMetaWebhook(post(body, `${good}00`), SECRETS).outcome).toBe('rejected');
    expect(verifyMetaWebhook(post(body, good.slice('sha256='.length)), SECRETS).outcome).toBe(
      'rejected',
    );
    expect(
      verifyMetaWebhook(post(body, metaSignature('other-secret', body)), SECRETS).outcome,
    ).toBe('rejected');
    // One changed byte in the body, the same signature.
    expect(verifyMetaWebhook(post(body.replace('"1"', '"2"'), good), SECRETS).outcome).toBe(
      'rejected',
    );
    // Re-serialized JSON is not the raw body.
    const pretty = JSON.stringify(JSON.parse(body), null, 2);
    expect(verifyMetaWebhook(post(pretty, good), SECRETS).outcome).toBe('rejected');
  });

  it('refuses every POST when the app secret is unset', () => {
    expect(verifyMetaSignature('', body, metaSignature('', body))).toBe(false);
    const noSecret = { appSecret: '', verifyToken: SECRETS.verifyToken };
    expect(verifyMetaWebhook(post(body, metaSignature('', body)), noSecret)).toEqual({
      outcome: 'rejected',
      reason: 'bad_signature',
    });
    expect(metaWebhookSecretsFromEnv({})).toEqual({
      appSecret: '',
      verifyToken: '',
    });
    expect(
      metaWebhookSecretsFromEnv({
        META_APP_SECRET: 's',
        META_WEBHOOK_VERIFY_TOKEN: 't',
      }),
    ).toEqual({ appSecret: 's', verifyToken: 't' });
  });

  it('signs unicode exactly as received, as a string or as bytes', () => {
    const unicode = '{"text":"Caf\\u00e9 été 😀"}';
    const signature = metaSignature(SECRETS.appSecret, unicode);
    expect(verifyMetaSignature(SECRETS.appSecret, unicode, signature)).toBe(true);
    const bytes = new TextEncoder().encode(unicode);
    expect(metaSignature(SECRETS.appSecret, bytes)).toBe(signature);
    expect(verifyMetaSignature(SECRETS.appSecret, bytes, signature)).toBe(true);
    // The same text with the escape decoded is other bytes.
    expect(verifyMetaSignature(SECRETS.appSecret, '{"text":"Café été 😀"}', signature)).toBe(false);
  });

  it('answers the subscription handshake only with the right verify token', () => {
    expect(
      verifyMetaWebhook(
        get({
          'hub.mode': 'subscribe',
          'hub.verify_token': SECRETS.verifyToken,
          'hub.challenge': '1158201444',
        }),
        SECRETS,
      ),
    ).toEqual({
      outcome: 'challenge',
      status: 200,
      contentType: 'text/plain',
      body: '1158201444',
    });
    expect(
      verifyMetaWebhook(
        get({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'wrong',
          'hub.challenge': '1',
        }),
        SECRETS,
      ),
    ).toEqual({ outcome: 'rejected', reason: 'verify_token_mismatch' });
    expect(verifyMetaWebhook(get({}), SECRETS).outcome).toBe('rejected');
    expect(
      verifyMetaWebhook(
        get({
          'hub.mode': 'unsubscribe',
          'hub.verify_token': SECRETS.verifyToken,
          'hub.challenge': '1',
        }),
        SECRETS,
      ).outcome,
    ).toBe('rejected');
    expect(
      verifyMetaWebhook(
        get({
          'hub.mode': 'subscribe',
          'hub.verify_token': SECRETS.verifyToken,
          'hub.challenge': '<script>alert(1)</script>',
        }),
        SECRETS,
      ).outcome,
    ).toBe('rejected');
  });

  it('refuses every handshake when the verify token is unset', () => {
    expect(
      verifyMetaWebhook(
        get({
          'hub.mode': 'subscribe',
          'hub.verify_token': '',
          'hub.challenge': '1',
        }),
        { appSecret: SECRETS.appSecret, verifyToken: '' },
      ),
    ).toEqual({ outcome: 'rejected', reason: 'verify_token_mismatch' });
  });

  it('compares strings in constant time without leaking the length', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(true);
    expect(safeEqual('', 'a')).toBe(false);
  });
});

describe('error classification', () => {
  it("maps Meta's codes to retry, window and auth decisions", () => {
    expect(classifyGraphError({ code: 131047, httpStatus: 400 })).toMatchObject({
      windowClosed: true,
      retryable: false,
    });
    expect(classifyGraphError({ code: 130429, httpStatus: 400 })).toMatchObject({
      retryable: true,
      rateLimited: true,
      retryAfterSeconds: 5,
    });
    expect(classifyGraphError({ code: 131056, httpStatus: 400 })).toMatchObject({
      retryable: true,
      retryAfterSeconds: 30,
    });
    expect(classifyGraphError({ code: 190, httpStatus: 401 })).toMatchObject({
      authFailed: true,
      retryable: false,
    });
    expect(classifyGraphError({ code: 131026, httpStatus: 400 }).retryable).toBe(false);
    expect(classifyGraphError({ code: 131000, httpStatus: 500 }).retryable).toBe(true);
    expect(classifyGraphError({ code: 131057, httpStatus: 500 }).retryAfterSeconds).toBe(60);
    expect(classifyGraphError({ code: null, httpStatus: null }).retryable).toBe(true);
    expect(classifyGraphError({ code: null, httpStatus: 503 }).retryable).toBe(true);
    expect(classifyGraphError({ code: null, httpStatus: 408 }).retryable).toBe(true);
    expect(classifyGraphError({ code: 100, httpStatus: 400 }).retryable).toBe(false);
    expect(classifyGraphError({ code: null, httpStatus: 429 })).toMatchObject({
      retryable: true,
      retryAfterSeconds: 60,
    });
  });

  it("tells Messenger's and Instagram's situations apart by subcode", () => {
    for (const subcode of [2534022, 2018278]) {
      expect(classifyGraphError({ code: 10, subcode, httpStatus: 400 })).toMatchObject({
        windowClosed: true,
        authFailed: false,
        retryable: false,
      });
    }
    expect(classifyGraphError({ code: 10, subcode: 2018300, httpStatus: 400 })).toMatchObject({
      threadControlled: true,
      authFailed: false,
    });
    expect(classifyGraphError({ code: 100, subcode: 2534037, httpStatus: 400 })).toMatchObject({
      threadControlled: true,
    });
    expect(classifyGraphError({ code: 551, httpStatus: 400 })).toMatchObject({
      recipientUnavailable: true,
      retryable: false,
    });
    expect(classifyGraphError({ code: 200, subcode: 1545041, httpStatus: 400 })).toMatchObject({
      recipientUnavailable: true,
      authFailed: false,
    });
    // Code 10 without a known subcode is still a permission problem; 613 a rate limit.
    expect(classifyGraphError({ code: 10, subcode: 1, httpStatus: 400 }).authFailed).toBe(true);
    expect(classifyGraphError({ code: 613, subcode: 2534040, httpStatus: 400 })).toMatchObject({
      retryable: true,
      rateLimited: true,
    });
  });

  it('waits as long as the usage header says', () => {
    const header = JSON.stringify({
      '1234': [
        {
          type: 'whatsapp',
          call_count: 100,
          estimated_time_to_regain_access: 7,
        },
      ],
    });
    expect(regainAccessSeconds(header)).toBe(420);
    expect(classifyGraphError({ code: 80007, httpStatus: 400, usageHeader: header })).toMatchObject(
      { retryAfterSeconds: 420 },
    );
    expect(regainAccessSeconds('not json')).toBeNull();
    expect(regainAccessSeconds(null)).toBeNull();
    expect(
      regainAccessSeconds(JSON.stringify({ a: [{ estimated_time_to_regain_access: 0 }] })),
    ).toBeNull();
    // Never more than a day.
    expect(
      regainAccessSeconds(JSON.stringify({ a: [{ estimated_time_to_regain_access: 99_999 }] })),
    ).toBe(24 * 3600);
    expect(usageHeaderOf({ 'x-app-usage': '{}' })).toBe('{}');
    expect(
      usageHeaderOf({
        'x-business-use-case-usage': header,
        'x-app-usage': '{}',
      }),
    ).toBe(header);
  });

  it('sorts every class into revoked, window closed, passing or lasting', () => {
    expect(graphFailureKind(classifyGraphError({ code: 190, httpStatus: 401 }))).toBe(
      'connection_revoked',
    );
    expect(graphFailureKind(classifyGraphError({ code: 131047, httpStatus: 400 }))).toBe(
      'window_closed',
    );
    expect(graphFailureKind(classifyGraphError({ code: 130429, httpStatus: 400 }))).toBe('passing');
    expect(graphFailureKind(classifyGraphError({ code: 131026, httpStatus: 400 }))).toBe('lasting');
  });

  it('turns a Graph error answer into a judged failure without the token', () => {
    const failure = graphFailure({
      httpStatus: 400,
      body: JSON.stringify({
        error: {
          message: '(#131047) Re-engagement message',
          type: 'OAuthException',
          code: 131047,
          error_data: {
            messaging_product: 'whatsapp',
            details: 'Message failed to send because more than 24 hours have passed',
          },
          fbtrace_id: 'Az8or2yhqkZfEZ-_4Qn_Bam',
        },
      }),
    });
    expect(failure).toMatchObject({
      code: 'meta_131047',
      graphCode: 131047,
      httpStatus: 400,
      fbtraceId: 'Az8or2yhqkZfEZ-_4Qn_Bam',
      kind: 'window_closed',
    });
    expect(failure.classification.retryable).toBe(false);
    expect(failure.detail).toContain('24 hours');
    expect(JSON.stringify(failure)).not.toContain('{{secret:');
  });

  it("keeps Meta's subcode and reads the usage header of the answer", () => {
    const outside = graphFailure({
      httpStatus: 400,
      body: new TextEncoder().encode(
        JSON.stringify({
          error: {
            message: '(#10) Outside of allowed window.',
            code: 10,
            error_subcode: 2018278,
          },
        }),
      ),
    });
    expect(outside).toMatchObject({ subcode: 2018278, kind: 'window_closed' });
    const limited = graphFailure({
      httpStatus: 400,
      body: JSON.stringify({ error: { code: 80007 } }),
      headers: {
        'x-business-use-case-usage': JSON.stringify({
          '1': [{ estimated_time_to_regain_access: 2 }],
        }),
      },
    });
    expect(limited).toMatchObject({
      kind: 'passing',
      classification: { retryAfterSeconds: 120 },
    });
  });

  it('treats no answer as passing and an unreadable error body by its status', () => {
    expect(graphFailure({ httpStatus: null })).toMatchObject({
      code: 'meta_network',
      graphCode: null,
      kind: 'passing',
    });
    expect(graphFailure({ httpStatus: 502, body: '<html>bad gateway</html>' })).toMatchObject({
      code: 'meta_http_502',
      kind: 'passing',
    });
    expect(graphFailure({ httpStatus: 400, body: '{"error":"text"}' })).toMatchObject({
      code: 'meta_http_400',
      kind: 'lasting',
    });
    // An expired authorization code is a lasting refusal (code 100).
    expect(
      graphFailure({
        httpStatus: 400,
        body: JSON.stringify({
          error: { message: 'This code has expired.', code: 100 },
        }),
      }),
    ).toMatchObject({ graphCode: 100, kind: 'lasting' });
    expect(
      graphFailure({
        httpStatus: 401,
        body: JSON.stringify({ error: { code: 190 } }),
      }).kind,
    ).toBe('connection_revoked');
  });
});

describe('Graph requests', () => {
  it('puts the version in the path and the token only as a placeholder in the header', () => {
    const request = messagesRequest({
      accountId: '106540352242922',
      body: { messaging_product: 'whatsapp', to: '15551234567', type: 'text' },
      secret: 'accessToken',
    });
    expect(request).toEqual({
      method: 'POST',
      url: `https://graph.facebook.com/${DEFAULT_GRAPH_API_VERSION}/106540352242922/messages`,
      headers: {
        accept: 'application/json',
        authorization: 'Bearer {{secret:accessToken}}',
        'content-type': 'application/json',
      },
      body: '{"messaging_product":"whatsapp","to":"15551234567","type":"text"}',
    });
    expect(DEFAULT_GRAPH_API_VERSION).toBe('v27.0');
    expect(new URL(request.url).search).toBe('');
    expect('secrets' in request).toBe(false);
    expect(
      messagesRequest({
        accountId: '1',
        body: {},
        secret: 'pageAccessToken',
        version: 'v28.0',
      }),
    ).toMatchObject({
      url: 'https://graph.facebook.com/v28.0/1/messages',
      headers: { authorization: 'Bearer {{secret:pageAccessToken}}' },
    });
  });

  it('looks a media id up with the phone number it belongs to', () => {
    const request = mediaInfoRequest({
      mediaId: '987',
      secret: 'accessToken',
      phoneNumberId: '106540352242922',
    });
    expect(request.method).toBe('GET');
    expect(request.body).toBeUndefined();
    const url = new URL(request.url);
    expect(url.pathname).toBe('/v27.0/987');
    expect(url.searchParams.get('phone_number_id')).toBe('106540352242922');
    expect(request.headers?.['authorization']).toBe('Bearer {{secret:accessToken}}');
    expect(() => mediaInfoRequest({ mediaId: '../x', secret: 'accessToken' })).toThrow(
      ConnectorInputError,
    );
  });

  it('pages the template list with the fields the sync reads', () => {
    const first = new URL(
      templatesListRequest({
        businessAccountId: '102290129340398',
        secret: 'accessToken',
      }).url,
    );
    expect(first.pathname).toBe('/v27.0/102290129340398/message_templates');
    expect(first.searchParams.get('limit')).toBe('100');
    expect(first.searchParams.get('fields')).toContain('rejected_reason');
    expect(first.searchParams.has('after')).toBe(false);
    const next = new URL(
      templatesListRequest({
        businessAccountId: '1',
        secret: 'accessToken',
        after: 'QVFIUk1',
      }).url,
    );
    expect(next.searchParams.get('after')).toBe('QVFIUk1');
    expect(() =>
      templatesListRequest({
        businessAccountId: '1',
        secret: 'accessToken',
        after: 'a&b=c',
      }),
    ).toThrow(ConnectorInputError);
  });

  it('refuses paths that could escape the API, odd versions and odd secret names', () => {
    for (const path of ['/../me', '/1?x=1', '/1#x', 'me', '/a b', '/%2e%2e/me', '/a\\b']) {
      expect(() => graphUrl(path)).toThrow(ConnectorInputError);
    }
    // The host stays Graph's: a second slash is only an empty segment of Graph's path.
    expect(new URL(graphUrl('//evil.example/x')).hostname).toBe('graph.facebook.com');
    expect(() => graphUrl('/1', undefined, '27')).toThrow(ConnectorInputError);
    expect(() => graphUrl('/1', { 'a&b': 'x' })).toThrow(ConnectorInputError);
    expect(() => graphUrl('/1', { fields: '{{secret:accessToken}}' })).toThrow(ConnectorInputError);
    expect(() => messagesRequest({ accountId: '1/2', body: {}, secret: 'accessToken' })).toThrow(
      ConnectorInputError,
    );
    expect(() => secretPlaceholder('a}}{{secret:b')).toThrow(ConnectorInputError);
    expect(() => graphRequest({ method: 'GET', path: '/1', json: {}, secret: null })).toThrow(
      ConnectorInputError,
    );
    expect(graphRequest({ method: 'GET', path: '/1', secret: null }).headers).toEqual({
      accept: 'application/json',
    });
  });

  it('reads an accepted answer against its schema', () => {
    const schema = z.object({
      messages: z.array(z.object({ id: z.string() })),
    });
    const answer = readGraphAnswer(
      {
        status: 200,
        body: new TextEncoder().encode('{"messages":[{"id":"wamid.1"}]}'),
      },
      schema,
    );
    expect(answer).toEqual({
      ok: true,
      data: { messages: [{ id: 'wamid.1' }] },
    });
    const refused = readGraphAnswer(
      {
        status: 400,
        body: JSON.stringify({
          error: { code: 131047, message: 'Re-engagement' },
        }),
      },
      schema,
    );
    expect(refused).toMatchObject({
      ok: false,
      failure: { code: 'meta_131047', kind: 'window_closed' },
    });
  });

  it('never retries a request Meta accepted but answered unexpectedly', () => {
    const schema = z.object({
      messages: z.array(z.object({ id: z.string() })),
    });
    const wrongShape = readGraphAnswer(
      { status: 200, body: JSON.stringify({ messaging_product: 'whatsapp' }) },
      schema,
    );
    expect(wrongShape).toMatchObject({
      ok: false,
      failure: {
        code: 'meta_unexpected',
        kind: 'lasting',
        classification: { retryable: false },
      },
    });
    const notJson = readGraphAnswer({ status: 200, body: 'not json' }, schema);
    expect(notJson).toMatchObject({
      ok: false,
      failure: { code: 'meta_unreadable', kind: 'lasting' },
    });
  });
});

describe('media', () => {
  it('keeps only a plain media type', () => {
    expect(cleanMimeType('audio/ogg; codecs=opus')).toBe('audio/ogg');
    expect(cleanMimeType('Image/JPEG')).toBe('image/jpeg');
    expect(
      cleanMimeType('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    ).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    for (const junk of [null, undefined, '', 'text', 'text/html\r\nx-evil: 1', 'a/b/c', ' /x']) {
      expect(cleanMimeType(junk)).toBe('application/octet-stream');
    }
  });

  it("prefers the type Meta recorded over the CDN's header", () => {
    expect(mediaTypeOf('image/jpeg', 'application/octet-stream')).toBe('image/jpeg');
    expect(mediaTypeOf(undefined, 'image/png')).toBe('image/png');
    expect(mediaTypeOf('junk', null)).toBe('application/octet-stream');
  });

  it('refuses media declared over the attachment limit before any download', () => {
    expect(MAX_ATTACHMENT_BYTES).toBe(25 * 1024 * 1024);
    const info = MediaInfo.parse({
      messaging_product: 'whatsapp',
      url: 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=987',
      mime_type: 'image/jpeg',
      sha256: 'abc',
      file_size: 4,
      id: '987',
    });
    expect(checkDeclaredSize(info)).toEqual({ ok: true, bytes: 4 });
    expect(checkDeclaredSize({ file_size: MAX_ATTACHMENT_BYTES })).toEqual({
      ok: true,
      bytes: MAX_ATTACHMENT_BYTES,
    });
    expect(checkDeclaredSize({ file_size: MAX_ATTACHMENT_BYTES + 1 })).toEqual({
      ok: false,
      code: 'inbox_media_too_large',
      bytes: MAX_ATTACHMENT_BYTES + 1,
    });
    expect(checkDeclaredSize({ file_size: '999' }, 10)).toMatchObject({
      ok: false,
      bytes: 999,
    });
    // No size, or nothing readable: the download's own bound decides.
    expect(checkDeclaredSize({})).toEqual({ ok: true, bytes: null });
    expect(checkDeclaredSize({ file_size: 'lots' }, 10)).toEqual({
      ok: true,
      bytes: null,
    });
    expect(checkDeclaredSize({ file_size: ' ' }, 10)).toEqual({
      ok: true,
      bytes: null,
    });
    expect(MediaInfo.safeParse({ mime_type: 'image/jpeg' }).success).toBe(false);
  });
});

describe('catalog', () => {
  it('holds the kinds, the errors, the greeting and the note of this track', () => {
    for (const kind of ['whatsapp', 'messenger', 'instagram', 'widget']) {
      expect(inboxText(`channelKind.${kind}`).length).toBeGreaterThan(0);
    }
    for (const key of [
      'inbox_template_not_approved',
      'inbox_connection_invalid',
      'inbox_account_unproven',
      'inbox_media_refused',
      'inbox_widget_refused',
      'inbox_widget_limited',
    ]) {
      expect(inboxText(`error.${key}`).length).toBeGreaterThan(0);
    }
    expect(inboxText('error.inbox_window_closed')).toContain('template');
    // Beside the job's own code, not instead of it.
    expect(inboxText('error.window_closed')).not.toBe(inboxText('error.inbox_window_closed'));
    expect(inboxText('error.inbox_template_params', { expected: 2, given: 1 })).toContain('2');
    expect(inboxText('error.inbox_media_too_large', { max: 25 })).toContain('25');
    expect(inboxText('widget.greeting').length).toBeGreaterThan(0);
    expect(inboxText('message.attachmentNotStored').length).toBeGreaterThan(0);
  });
});
