// The `whatsapp_cloud` connector (docs/design/part-36.md D7; autobuild/SPEC.md QINB.23): a
// WhatsApp Business number through Meta's Cloud API. Every call goes through `callConnector`, the
// connection's secret box and the outgoing-call gate; the tenant's token is the secret
// `accessToken`, sent only as `authorization: Bearer {{secret:accessToken}}`, never in a URL. The
// account ids are the connection's settings (`phoneNumberId`, `businessAccountId`); an inbox
// channel names its connection and repeats none of them (TINB2S04, TINB2S10).
//
// The request shapes come from the owner's repository (see THIRD_PARTY.md):
// `packages/channels/whatsapp/src/send.ts` (`readBody`; the message bodies are built by the
// adapter's port of it and checked here), `server/templates.ts` (the paged template list) and
// `server/connections.ts` (the number belongs to the business account: its `phone_numbers`). The
// source's Graph client and credential storage are not ported: the requests are the builders of
// `inbox/meta/graph.ts` and the gate sends them.
//
// This file also holds what the two Meta connectors share (`meta-messaging.ts` imports it): the
// token check, the reading of a JSON answer, the error detail and the media URL check.
import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import {
  GRAPH_HOST,
  graphRequest,
  MAX_GRAPH_JSON_BYTES,
  mediaInfoRequest,
  messagesRequest,
  templatesListRequest,
} from '../../inbox/meta/graph.ts';
import { ConnectorInputError, defineConnector } from '../registry.ts';

/** The host WhatsApp serves media from (the source's fixtures and fake Graph). */
export const WHATSAPP_MEDIA_HOST = 'lookaside.fbsbx.com';
/**
 * The largest media download: the platform's attachment limit (`MAX_ATTACHMENT_BYTES` of
 * `adapters/object-store.ts`, 25 MiB; a test holds them equal). Not imported: this module is part
 * of the registry that server-admin reads, which loads no adapter.
 */
export const META_MEDIA_MAX_BYTES = 25 * 1024 * 1024;
/** A download may take the gate's longest time and follow Meta's redirects, as the source did. */
export const META_MEDIA_POLICY = {
  maxResponseBytes: META_MEDIA_MAX_BYTES,
  maxRedirects: 3,
  timeoutMs: 15_000,
} as const;

/** Graph account ids (a phone number, a business account, a Page, a person) are digits. */
export const GRAPH_DIGITS = '[0-9]{1,30}';
const DIGITS = new RegExp(`^${GRAPH_DIGITS}$`);
/** A token: visible ASCII only (no space, no line break), as Meta issues them. */
const TOKEN = /^[\x21-\x7e]{1,4096}$/;
const MAX_URL = 4096;
/** The most characters of a message body as JSON (the gate sends at most 256 KiB). */
const MAX_MESSAGE_CHARS = 65_536;
const MESSAGE_ID = /^[A-Za-z0-9._=:+/-]{1,256}$/;
/** The message types a send takes: what the source's `send.ts` builds for text and templates. */
const SEND_TYPES: ReadonlySet<string> = new Set(['text', 'interactive', 'template']);
const MAX_TYPE = 100;
const MAX_USAGE = 1000;
const MAX_ERROR_BODY = 64 * 1024;

const L = (key: string) => `connectors:whatsapp_cloud.${key}`;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const idText = (value: unknown): string | null =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : null;
const int = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;

/** A setting or input that must be a Graph account id (digits). */
export function digitsOf(value: unknown, path: string): string {
  if (typeof value !== 'string' || !DIGITS.test(value)) {
    throw new ConnectorInputError('invalid_id', path);
  }
  return value;
}

/** Refuses a token Meta never issues (a space, a control character); derives nothing. */
export function checkToken(
  values: Readonly<Record<string, string>>,
  name: string,
): Record<string, string> {
  const value = values[name];
  if (value === undefined || value === '') return {};
  if (!TOKEN.test(value)) throw new ConnectorInputError('invalid_secret', `secrets.${name}`);
  return {};
}

/** The JSON of an answer; null when it is too large or not JSON. */
export function graphJson(res: EgressResponse): unknown {
  if (res.body.byteLength > MAX_GRAPH_JSON_BYTES) return null;
  try {
    return JSON.parse(new TextDecoder().decode(res.body)) as unknown;
  } catch {
    return null;
  }
}

/**
 * The detail of a Graph error answer: Meta's `code`, `error_subcode` and `type`, and the usage
 * header (for the wait of a rate limit), as `inbox/meta/errors.ts` judges them
 * (`classifyGraphError({ code, subcode: error_subcode, httpStatus, usageHeader: usage })`). Null
 * when the answer holds none of them. Meta's own message is left out.
 */
export function graphErrorDetail(res: EgressResponse): JsonObject | null {
  let error: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(
      new TextDecoder().decode(res.body.subarray(0, MAX_ERROR_BODY)),
    ) as unknown;
    if (isObject(parsed) && isObject(parsed.error)) error = parsed.error;
  } catch {
    error = null;
  }
  const usage = res.headers['x-business-use-case-usage'] ?? res.headers['x-app-usage'] ?? null;
  const detail = {
    code: int(error?.code),
    error_subcode: int(error?.error_subcode),
    type: text(error?.type)?.slice(0, MAX_TYPE) ?? null,
    usage: usage === null ? null : usage.slice(0, MAX_USAGE),
  };
  return Object.values(detail).every((v) => v === null) ? null : detail;
}

/**
 * A media URL Meta handed out, checked before anything is sent: `https`, no user, password or
 * port, no `{` or `}` (a placeholder would make the gate put a secret into it), and a host
 * `allowed` accepts. The gate checks every hop against the connector's hosts again.
 */
export function mediaUrlOf(value: unknown, allowed: (host: string) => boolean): string {
  if (typeof value !== 'string' || value.length > MAX_URL || /[{}\s]/.test(value)) {
    throw new ConnectorInputError('invalid_media_url', 'url');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConnectorInputError('invalid_media_url', 'url');
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    url.hash !== '' ||
    !allowed(host) ||
    /[{}]/.test(url.href)
  ) {
    throw new ConnectorInputError('invalid_media_url', 'url');
  }
  return url.href;
}

/** What a byte answer reads besides its bytes: their number. */
export const readSize = (res: EgressResponse): Record<string, Json> => ({
  size: res.body.byteLength,
});

/** The body of a read receipt; with `typing`, also the typing indicator (source `readBody`). */
export function readBody(messageId: string, typing: boolean): Record<string, unknown> {
  return {
    messaging_product: 'whatsapp',
    status: 'read',
    message_id: messageId,
    ...(typing ? { typing_indicator: { type: 'text' } } : {}),
  };
}

/**
 * A message body the adapter built (the source's `textBody` or `templateBody`): the WhatsApp
 * product, a text, interactive or template type, one recipient (`to` or `recipient`) and nothing
 * larger than the gate sends.
 */
function messageOf(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new ConnectorInputError('invalid_message', 'message');
  const recipient = value.to ?? value.recipient;
  if (
    value.messaging_product !== 'whatsapp' ||
    typeof value.type !== 'string' ||
    !SEND_TYPES.has(value.type) ||
    !isObject(value[value.type]) ||
    typeof recipient !== 'string' ||
    recipient === '' ||
    (value.to !== undefined && value.recipient !== undefined) ||
    JSON.stringify(value).length > MAX_MESSAGE_CHARS
  ) {
    throw new ConnectorInputError('invalid_message', 'message');
  }
  return value;
}

const accountIds = (settings: JsonObject) => ({
  phoneNumberId: digitsOf(settings.phoneNumberId, 'settings.phoneNumberId'),
  businessAccountId: digitsOf(settings.businessAccountId, 'settings.businessAccountId'),
});

const SECRET = 'accessToken';

/** One template of a page, as the source's sync keeps it; null for an item it skips. */
function templateOf(item: unknown): Record<string, Json> | null {
  if (!isObject(item)) return null;
  const id = idText(item.id);
  const name = text(item.name);
  const language = text(item.language);
  const status = text(item.status);
  if (id === null || name === null || language === null || status === null) return null;
  return {
    id,
    name,
    language,
    status,
    category: text(item.category),
    components: Array.isArray(item.components) ? (item.components as Json[]) : [],
    rejectedReason: text(item.rejected_reason),
  };
}

export const whatsappCloud = defineConnector({
  key: 'whatsapp_cloud',
  feature: 'inbox.whatsapp',
  nameKey: L('name'),
  // The Graph API first: the host a connection is shown with and its box is sealed for.
  hosts: { fixed: [GRAPH_HOST, WHATSAPP_MEDIA_HOST] },
  settings: [
    {
      name: 'phoneNumberId',
      type: 'text',
      labelKey: L('settings.phoneNumberId'),
      required: true,
      max: 30,
      pattern: GRAPH_DIGITS,
    },
    {
      name: 'businessAccountId',
      type: 'text',
      labelKey: L('settings.businessAccountId'),
      required: true,
      max: 30,
      pattern: GRAPH_DIGITS,
    },
  ],
  secrets: [{ name: SECRET, labelKey: L('secrets.accessToken') }],
  operations: [
    {
      key: 'send_message',
      labelKey: L('operations.send_message.label'),
      input: [
        {
          name: 'message',
          type: 'json',
          labelKey: L('operations.send_message.message'),
          required: true,
        },
      ],
      output: [
        { name: 'messageId', type: 'text', labelKey: L('operations.send_message.messageId') },
      ],
      build(conn, input) {
        const { phoneNumberId } = accountIds(conn.settings);
        return messagesRequest({
          accountId: phoneNumberId,
          body: messageOf(input.message),
          secret: SECRET,
        });
      },
      read(res) {
        const json = graphJson(res);
        const first = isObject(json) && Array.isArray(json.messages) ? json.messages[0] : null;
        return { messageId: isObject(first) ? text(first.id) : null };
      },
      readError: graphErrorDetail,
    },
    {
      key: 'mark_read',
      labelKey: L('operations.mark_read.label'),
      input: [
        {
          name: 'messageId',
          type: 'text',
          labelKey: L('operations.mark_read.messageId'),
          required: true,
          max: 256,
        },
        { name: 'typing', type: 'boolean', labelKey: L('operations.mark_read.typing') },
      ],
      output: [{ name: 'success', type: 'boolean', labelKey: L('operations.mark_read.success') }],
      build(conn, input) {
        const { phoneNumberId } = accountIds(conn.settings);
        const messageId = input.messageId;
        if (typeof messageId !== 'string' || !MESSAGE_ID.test(messageId)) {
          throw new ConnectorInputError('invalid_message_id', 'messageId');
        }
        if (input.typing !== undefined && typeof input.typing !== 'boolean') {
          throw new ConnectorInputError('invalid_typing', 'typing');
        }
        return messagesRequest({
          accountId: phoneNumberId,
          body: readBody(messageId, input.typing === true),
          secret: SECRET,
        });
      },
      read(res) {
        const json = graphJson(res);
        return { success: isObject(json) && json.success === true };
      },
      readError: graphErrorDetail,
    },
    {
      key: 'media_info',
      labelKey: L('operations.media_info.label'),
      input: [
        {
          name: 'mediaId',
          type: 'text',
          labelKey: L('operations.media_info.mediaId'),
          required: true,
          max: 200,
        },
      ],
      output: [
        { name: 'url', type: 'text', labelKey: L('operations.media_info.url') },
        { name: 'mimeType', type: 'text', labelKey: L('operations.media_info.mimeType') },
        { name: 'fileSize', type: 'number', labelKey: L('operations.media_info.fileSize') },
        { name: 'sha256', type: 'text', labelKey: L('operations.media_info.sha256') },
      ],
      build(conn, input) {
        const { phoneNumberId } = accountIds(conn.settings);
        return mediaInfoRequest({
          mediaId: input.mediaId as string,
          secret: SECRET,
          phoneNumberId,
        });
      },
      read(res) {
        const json = graphJson(res);
        const info = isObject(json) ? json : {};
        const size = info.file_size;
        const fileSize =
          typeof size === 'number' && Number.isFinite(size) && size >= 0
            ? size
            : typeof size === 'string' && /^\d{1,15}$/.test(size.trim())
              ? Number(size.trim())
              : null;
        return {
          id: idText(info.id),
          url: text(info.url),
          mimeType: text(info.mime_type),
          fileSize,
          sha256: text(info.sha256),
        };
      },
      readError: graphErrorDetail,
    },
    {
      key: 'media_download',
      labelKey: L('operations.media_download.label'),
      input: [
        {
          name: 'url',
          type: 'text',
          labelKey: L('operations.media_download.url'),
          required: true,
          max: MAX_URL,
        },
      ],
      output: [{ name: 'size', type: 'number', labelKey: L('operations.media_download.size') }],
      raw: true,
      // Only to WhatsApp's media host, with the token in the header (as the source downloads).
      build(_conn, input) {
        return {
          method: 'GET',
          url: mediaUrlOf(input.url, (host) => host === WHATSAPP_MEDIA_HOST),
          headers: { authorization: `Bearer {{secret:${SECRET}}}` },
          policy: { ...META_MEDIA_POLICY },
        };
      },
      read: readSize,
      readError: graphErrorDetail,
    },
    {
      key: 'templates_list',
      labelKey: L('operations.templates_list.label'),
      input: [
        {
          name: 'after',
          type: 'text',
          labelKey: L('operations.templates_list.after'),
          max: 512,
        },
      ],
      // Also `templates`: the page's templates (id, name, language, status, category,
      // components, rejectedReason), a list no output type names.
      output: [{ name: 'after', type: 'text', labelKey: L('operations.templates_list.after') }],
      build(conn, input) {
        const { businessAccountId } = accountIds(conn.settings);
        const after = input.after;
        if (after !== undefined && after !== null && typeof after !== 'string') {
          throw new ConnectorInputError('invalid_cursor', 'after');
        }
        return {
          ...templatesListRequest({
            businessAccountId,
            secret: SECRET,
            ...(typeof after === 'string' && after !== '' ? { after } : {}),
          }),
          policy: { maxResponseBytes: MAX_GRAPH_JSON_BYTES },
        };
      },
      read(res) {
        const json = graphJson(res);
        const page = isObject(json) ? json : {};
        const templates = (Array.isArray(page.data) ? page.data : [])
          .map(templateOf)
          .filter((t): t is Record<string, Json> => t !== null);
        // The next page's cursor only while Meta names a next page (the source's sync).
        const paging = isObject(page.paging) ? page.paging : {};
        const cursors = isObject(paging.cursors) ? paging.cursors : {};
        const after = paging.next === undefined ? null : text(cursors.after);
        return { templates, after };
      },
      readError: graphErrorDetail,
    },
    {
      key: 'account_check',
      labelKey: L('operations.account_check.label'),
      input: [],
      // Also `phoneNumbers`: the account's numbers (id, displayPhoneNumber, verifiedName,
      // qualityRating), read with this token, so the channel can prove its number is one.
      output: [{ name: 'count', type: 'number', labelKey: L('operations.account_check.count') }],
      build(conn) {
        const { businessAccountId } = accountIds(conn.settings);
        return graphRequest({
          method: 'GET',
          path: `/${businessAccountId}/phone_numbers`,
          query: { fields: 'id,display_phone_number,verified_name,quality_rating' },
          secret: SECRET,
        });
      },
      read(res) {
        const json = graphJson(res);
        const data = isObject(json) && Array.isArray(json.data) ? json.data : [];
        const phoneNumbers: Json[] = [];
        for (const item of data) {
          if (!isObject(item)) continue;
          const id = idText(item.id);
          if (id === null) continue;
          phoneNumbers.push({
            id,
            displayPhoneNumber: text(item.display_phone_number),
            verifiedName: text(item.verified_name),
            qualityRating: text(item.quality_rating),
          });
        }
        return { phoneNumbers, count: phoneNumbers.length };
      },
      readError: graphErrorDetail,
    },
  ],
  test: {
    operation: 'account_check',
    input: {},
    ok: (status) => status >= 200 && status < 300,
  },
  deriveSecrets: (values) => checkToken(values, SECRET),
});
