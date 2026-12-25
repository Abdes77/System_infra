// The `meta_messaging` connector (docs/design/part-36.md D7; autobuild/SPEC.md QINB.23): a
// Facebook Page and its linked Instagram professional account, both messaged through the Page
// (the Send API on `/{page-id}/messages` with the Page's token, as the owner's repository does).
// The tenant's Page access token is the secret `pageAccessToken`, sent only as
// `authorization: Bearer {{secret:pageAccessToken}}`; media links are Meta's signed CDN links and
// get no token. The account ids are the connection's settings (`pageId`, `instagramAccountId`).
//
// The request shapes come from the owner's repository (see THIRD_PARTY.md):
// `packages/channels/messenger-instagram/src/send.ts` (the envelope with `messaging_type`
// `RESPONSE`, or `MESSAGE_TAG` with the `HUMAN_AGENT` tag for a person's reply after the standard
// window; sender actions) and the media host list `META_MEDIA_HOST_SUFFIXES` of
// `packages/channels/meta/src/graph.ts`. `user_profile` (a new lead's name, QINB.35) is new.
import type { JsonObject } from '@erp/config';
import { GRAPH_HOST, graphRequest, messagesRequest } from '../../inbox/meta/graph.ts';
import { ConnectorInputError, defineConnector } from '../registry.ts';
import {
  checkToken,
  digitsOf,
  GRAPH_DIGITS,
  graphErrorDetail,
  graphJson,
  META_MEDIA_POLICY,
  mediaUrlOf,
  readSize,
} from './whatsapp-cloud.ts';

/**
 * The CDN domains Messenger and Instagram attachments come from (the source's suffixes that serve
 * attachments). A link must name a host below one of them: the gate never matches an apex with a
 * wildcard, and neither does `isMetaCdnHost`.
 */
export const META_CDN_DOMAINS = ['fbcdn.net', 'fbsbx.com', 'cdninstagram.com'] as const;

/** Whether `host` (lower case) lies below one of Meta's CDN domains. */
export function isMetaCdnHost(host: string): boolean {
  return META_CDN_DOMAINS.some((domain) => host.endsWith(`.${domain}`) && host !== `.${domain}`);
}

/** The two ways a message is sent (the source's `RESPONSE` and `HUMAN_AGENT_TAG`). */
export const RESPONSE = { messaging_type: 'RESPONSE' } as const;
export const HUMAN_AGENT_TAG = { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' } as const;

export const SENDER_ACTIONS = ['typing_on', 'typing_off', 'mark_seen'] as const;
/** The keys of a Send API `message` the adapter builds (text, quick replies, attachment). */
const MESSAGE_KEYS: ReadonlySet<string> = new Set([
  'text',
  'quick_replies',
  'attachment',
  'metadata',
]);
const MAX_MESSAGE_CHARS = 65_536;
const SECRET = 'pageAccessToken';
/** The fields `user_profile` reads, per platform (Messenger and Instagram User Profile APIs). */
const PROFILE_FIELDS = { messenger: 'name', instagram: 'name,username' } as const;

const L = (key: string) => `connectors:meta_messaging.${key}`;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const idText = (value: unknown): string | null =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : null;

/** The `message` of a send: a text or an attachment, with the keys the source sets only. */
function messageOf(value: unknown): JsonObject {
  if (
    !isObject(value) ||
    Object.keys(value).some((key) => !MESSAGE_KEYS.has(key)) ||
    (typeof value.text !== 'string' && !isObject(value.attachment)) ||
    (typeof value.text === 'string' && value.text === '') ||
    JSON.stringify(value).length > MAX_MESSAGE_CHARS
  ) {
    throw new ConnectorInputError('invalid_message', 'message');
  }
  return value as JsonObject;
}

/** The Send API body: a message with its messaging type, or a sender action alone. */
function sendBody(input: JsonObject): Record<string, unknown> {
  const recipient = { id: digitsOf(input.recipientId, 'recipientId') };
  const action = input.senderAction;
  const hasMessage = input.message !== undefined && input.message !== null;
  if (input.humanAgent !== undefined && typeof input.humanAgent !== 'boolean') {
    throw new ConnectorInputError('invalid_human_agent', 'humanAgent');
  }
  if (action !== undefined && action !== null) {
    if (hasMessage || !(SENDER_ACTIONS as readonly unknown[]).includes(action)) {
      throw new ConnectorInputError('invalid_sender_action', 'senderAction');
    }
    return { recipient, sender_action: action };
  }
  if (!hasMessage) throw new ConnectorInputError('invalid_message', 'message');
  return {
    recipient,
    ...(input.humanAgent === true ? HUMAN_AGENT_TAG : RESPONSE),
    message: messageOf(input.message),
  };
}

const pageIdOf = (settings: JsonObject) => digitsOf(settings.pageId, 'settings.pageId');

export const metaMessaging = defineConnector({
  key: 'meta_messaging',
  feature: 'inbox.meta',
  nameKey: L('name'),
  // The Graph API first: the host a connection is shown with and its box is sealed for.
  hosts: { fixed: [GRAPH_HOST, ...META_CDN_DOMAINS.map((domain) => `*.${domain}`)] },
  settings: [
    {
      name: 'pageId',
      type: 'text',
      labelKey: L('settings.pageId'),
      required: true,
      max: 30,
      pattern: GRAPH_DIGITS,
    },
    {
      name: 'instagramAccountId',
      type: 'text',
      labelKey: L('settings.instagramAccountId'),
      max: 30,
      pattern: GRAPH_DIGITS,
    },
  ],
  secrets: [{ name: SECRET, labelKey: L('secrets.pageAccessToken') }],
  operations: [
    {
      key: 'send_message',
      labelKey: L('operations.send_message.label'),
      input: [
        {
          name: 'recipientId',
          type: 'text',
          labelKey: L('operations.send_message.recipientId'),
          required: true,
          max: 30,
          pattern: GRAPH_DIGITS,
        },
        { name: 'message', type: 'json', labelKey: L('operations.send_message.message') },
        {
          name: 'senderAction',
          type: 'choice',
          labelKey: L('operations.send_message.senderAction'),
          options: [...SENDER_ACTIONS],
        },
        {
          name: 'humanAgent',
          type: 'boolean',
          labelKey: L('operations.send_message.humanAgent'),
        },
      ],
      output: [
        { name: 'messageId', type: 'text', labelKey: L('operations.send_message.messageId') },
      ],
      build(conn, input) {
        return messagesRequest({
          accountId: pageIdOf(conn.settings),
          body: sendBody(input),
          secret: SECRET,
        });
      },
      read(res) {
        const json = graphJson(res);
        const answer = isObject(json) ? json : {};
        return {
          messageId: text(answer.message_id),
          recipientId: idText(answer.recipient_id),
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
          max: 4096,
        },
      ],
      output: [{ name: 'size', type: 'number', labelKey: L('operations.media_download.size') }],
      raw: true,
      // A signed CDN link: no token goes with it (the source downloads it with none).
      build(_conn, input) {
        return {
          method: 'GET',
          url: mediaUrlOf(input.url, isMetaCdnHost),
          policy: { ...META_MEDIA_POLICY },
        };
      },
      read: readSize,
      readError: graphErrorDetail,
    },
    {
      key: 'account_check',
      labelKey: L('operations.account_check.label'),
      input: [],
      output: [
        { name: 'pageId', type: 'text', labelKey: L('operations.account_check.pageId') },
        { name: 'name', type: 'text', labelKey: L('operations.account_check.name') },
        {
          name: 'instagramAccountId',
          type: 'text',
          labelKey: L('operations.account_check.instagramAccountId'),
        },
        {
          name: 'instagramUsername',
          type: 'text',
          labelKey: L('operations.account_check.instagramUsername'),
        },
      ],
      // `/me` with the Page token answers the Page itself and its Instagram business account.
      build() {
        return graphRequest({
          method: 'GET',
          path: '/me',
          query: { fields: 'id,name,instagram_business_account{id,username}' },
          secret: SECRET,
        });
      },
      read(res) {
        const json = graphJson(res);
        const page = isObject(json) ? json : {};
        const ig = isObject(page.instagram_business_account) ? page.instagram_business_account : {};
        return {
          pageId: idText(page.id),
          name: text(page.name),
          instagramAccountId: idText(ig.id),
          instagramUsername: text(ig.username),
        };
      },
      readError: graphErrorDetail,
    },
    {
      key: 'user_profile',
      labelKey: L('operations.user_profile.label'),
      input: [
        {
          name: 'userId',
          type: 'text',
          labelKey: L('operations.user_profile.userId'),
          required: true,
          max: 30,
          pattern: GRAPH_DIGITS,
        },
        {
          name: 'platform',
          type: 'choice',
          labelKey: L('operations.user_profile.platform'),
          required: true,
          options: ['messenger', 'instagram'],
        },
      ],
      output: [
        { name: 'name', type: 'text', labelKey: L('operations.user_profile.name') },
        { name: 'username', type: 'text', labelKey: L('operations.user_profile.username') },
      ],
      // The name of a page-scoped (Messenger) or Instagram-scoped id, for a new lead's name.
      build(_conn, input) {
        const userId = digitsOf(input.userId, 'userId');
        const platform = input.platform;
        if (platform !== 'messenger' && platform !== 'instagram') {
          throw new ConnectorInputError('invalid_platform', 'platform');
        }
        return graphRequest({
          method: 'GET',
          path: `/${userId}`,
          query: { fields: PROFILE_FIELDS[platform] },
          secret: SECRET,
        });
      },
      read(res) {
        const json = graphJson(res);
        const profile = isObject(json) ? json : {};
        return { name: text(profile.name), username: text(profile.username) };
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
