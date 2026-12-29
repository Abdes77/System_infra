// Request bodies of `POST /{phone-number-id}/messages` (docs/design/part-36.md D7; QINB.24, QINB.35;
// TINB2S04): text, interactive reply buttons and lists, and templates. Ported from the owner's
// repository (`packages/channels/whatsapp/src/send.ts`, see THIRD_PARTY.md). Pure functions, so
// every shape is tested without a network; the body is handed to the `whatsapp_cloud` connector's
// `send_message`, which checks it again and sends it through `callConnector`.
//
// Not ported: `mediaBody` and `MEDIA_LIMITS` (outbound media uploads are out of scope; a media
// message fails with `media_unavailable`), `readBody` (the connector's `mark_read` builds it) and
// `appendOptions` (the send job's `optionsAsText` is the same rule and is reused). The list's
// button and section titles come from the inbox catalog.
//
// The shapes as documented (read 2026-11-12 by the source): reply buttons at most 3, titles up to
// 20 characters and unique, body up to 1,024; lists at most 10 rows, row titles 24, descriptions
// 72, body 4,096; text up to 4,096 characters, without link previews.
import type { OutboundMessage } from '../channels/contract.ts';
import { optionsAsText } from '../send/prepare.ts';
import { inboxText } from '../text.ts';

/** Reply buttons: at most 3, titles up to 20 characters and unique, body up to 1,024. */
export const BUTTON_LIMITS = { maxButtons: 3, maxTitle: 20, maxBody: 1024 } as const;
/** Lists: at most 10 rows, row titles 24, descriptions 72, body 4,096. */
export const LIST_LIMITS = {
  maxRows: 10,
  maxTitle: 24,
  maxDescription: 72,
  maxBody: 4096,
} as const;
/** The longest text of one message (`CHANNEL_CAPABILITIES.whatsapp.maxTextLength`). */
export const MAX_TEXT_LENGTH = 4096;

export type Recipient = { readonly to: string } | { readonly recipient: string };

/**
 * A phone number goes in `to` (with its plus sign, so no country code is prepended); any other
 * identity is a business-scoped user id (BSUID) and goes in `recipient`.
 */
export function recipientOf(externalId: string): Recipient {
  const digits = externalId.replace(/[\s()+-]/g, '');
  return /^\d{7,15}$/.test(digits) ? { to: `+${digits}` } : { recipient: externalId };
}

function envelope(recipient: Recipient, replyTo: string | null): Record<string, unknown> {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    ...recipient,
    ...(replyTo === null ? {} : { context: { message_id: replyTo } }),
  };
}

/** `text` cut to `max` characters (code points), the last one an ellipsis when cut. */
function shorten(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`;
}

const length = (text: string) => [...text].length;

/**
 * A text message: up to three short unique options as reply buttons, up to ten as a list (a
 * long option shortened in its title and kept whole in its description), otherwise the options
 * as lines under the text.
 */
export function textBody(
  message: Extract<OutboundMessage, { kind: 'text' }>,
  recipient: Recipient,
  replyTo: string | null,
): Record<string, unknown> {
  const options = (message.quickReplies ?? [])
    .map((option) => option.trim())
    .filter((option) => option.length > 0);
  const body = message.text;
  const unique = new Set(options).size === options.length;

  if (
    options.length > 0 &&
    options.length <= BUTTON_LIMITS.maxButtons &&
    unique &&
    options.every((option) => length(option) <= BUTTON_LIMITS.maxTitle) &&
    length(body) <= BUTTON_LIMITS.maxBody
  ) {
    return {
      ...envelope(recipient, replyTo),
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: body },
        action: {
          buttons: options.map((title, index) => ({
            type: 'reply',
            reply: { id: `qr_${index + 1}`, title },
          })),
        },
      },
    };
  }

  if (
    options.length > 0 &&
    options.length <= LIST_LIMITS.maxRows &&
    options.every((option) => length(option) <= LIST_LIMITS.maxDescription) &&
    length(body) <= LIST_LIMITS.maxBody
  ) {
    return {
      ...envelope(recipient, replyTo),
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: body },
        action: {
          button: inboxText('whatsapp.listButton'),
          sections: [
            {
              title: inboxText('whatsapp.listSection'),
              rows: options.map((option, index) => {
                const fits = length(option) <= LIST_LIMITS.maxTitle;
                return {
                  id: `qr_${index + 1}`,
                  title: fits ? option : shorten(option, LIST_LIMITS.maxTitle),
                  ...(fits ? {} : { description: option }),
                };
              }),
            },
          ],
        },
      },
    };
  }

  const text = options.length > 0 ? optionsAsText(body, options) : body;
  return {
    ...envelope(recipient, replyTo),
    type: 'text',
    // Links in a reply never unfold into a preview card.
    text: { body: shorten(text, MAX_TEXT_LENGTH), preview_url: false },
  };
}

/** A template message, with named body parameters when given, else positional ones. */
export function templateBody(
  message: Extract<OutboundMessage, { kind: 'template' }>,
  recipient: Recipient,
): Record<string, unknown> {
  const named = message.namedVariables;
  const parameters =
    named !== undefined && Object.keys(named).length > 0
      ? Object.entries(named).map(([name, text]) => ({
          type: 'text',
          parameter_name: name,
          text,
        }))
      : message.variables.map((text) => ({ type: 'text', text }));
  return {
    ...envelope(recipient, null),
    type: 'template',
    template: {
      name: message.templateName,
      language: { code: message.languageCode },
      ...(parameters.length === 0 ? {} : { components: [{ type: 'body', parameters }] }),
    },
  };
}
