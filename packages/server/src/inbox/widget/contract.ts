// The shapes of the website chat's three calls (autobuild/SPEC.md QINB.30, QINB.31): what the
// visitor's browser sends and what it is answered. The service (`service.ts`) checks every input
// with these; the routes of TINB2S18 read them from the request. Nothing here ever carries a
// secret, a staff-only field or another visitor's data.
//
// Ported in part from the owner's repository (`packages/core/src/contracts/widget.ts`, see
// THIRD_PARTY.md): the session request gains the start form (`name`, `email`, `phone`), a message
// is text up to 2,000 characters or a started upload (`fileId`), and a listed message carries only
// its body, its author kind and its time. The source's config, pre-chat, photo and realtime shapes
// are not ported (no screen, no realtime). TINB2S18 adds the upload start (`WidgetUploadStartBody`)
// in place of the source's multipart photo: the signed direct upload of `files.uploadStart`.
import { z } from 'zod';
import { MAX_ATTACHMENT_BYTES } from '../../files/detect.ts';
import { Uuid } from '../channels/contract.ts';
import { WIDGET_TOKEN_MAX_LENGTH } from './token.ts';

/** The longest text a visitor sends in one message. */
export const WIDGET_TEXT_MAX = 2000;
/** The most messages one `listMessages` answers. */
export const WIDGET_LIST_LIMIT = 100;

/**
 * True when a jsonb column can hold the text: PostgreSQL refuses U+0000 and half of a surrogate
 * pair, so such a text from a visitor is refused by the shape instead of failing in the database.
 */
export function isStorableText(text: string): boolean {
  for (const character of text) {
    const point = character.codePointAt(0) ?? 0;
    if (point === 0 || (point >= 0xd800 && point <= 0xdfff)) return false;
  }
  return true;
}

/** Whether the text holds a C0 or C1 control character (a name is one line of plain text). */
function hasControl(text: string): boolean {
  for (const character of text) {
    const point = character.codePointAt(0) ?? 0;
    if (point < 0x20 || (point >= 0x7f && point <= 0x9f)) return true;
  }
  return false;
}

/** A token as the browser holds it. */
export const WidgetToken = z.string().min(1).max(WIDGET_TOKEN_MAX_LENGTH);

/** `POST /api/inbox/widget/session`: the key, an earlier token to resume, the start form. */
export const WidgetSessionBody = z
  .object({
    key: z.string().min(1).max(64),
    token: WidgetToken.optional(),
    name: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine((name) => isStorableText(name) && !hasControl(name.replace(/\s/g, ' ')))
      .transform((name) => name.replace(/\s+/g, ' '))
      .optional(),
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()).optional(),
    phone: z
      .string()
      .trim()
      .min(5)
      .max(25)
      .regex(/^\+?[0-9 ().-]+$/)
      .optional(),
  })
  .strict();
export type WidgetSessionBody = z.infer<typeof WidgetSessionBody>;

/** The answer of a started or resumed session. */
export const WidgetSessionAnswer = z.object({
  token: z.string(),
  greeting: z.string(),
  /** When the token and its session end, unless the visitor comes back before. */
  expiresAt: z.string(),
  /** True when the token resumed an earlier session (its conversation is worth loading). */
  resumed: z.boolean(),
});
export type WidgetSessionAnswer = z.infer<typeof WidgetSessionAnswer>;

/** `POST /api/inbox/widget/messages`: text, a started upload, or both. */
export const WidgetMessageBody = z
  .object({
    text: z.string().trim().max(WIDGET_TEXT_MAX).refine(isStorableText).optional(),
    fileId: Uuid.optional(),
  })
  .strict()
  .refine((body) => (body.text !== undefined && body.text.length > 0) || body.fileId !== undefined);
export type WidgetMessageBody = z.infer<typeof WidgetMessageBody>;

/**
 * `POST /api/inbox/widget/messages` with `{ uploadStart }`: a file the visitor is about to upload
 * through a signed link (TINB2S18). The name, type and size are judged as `files.uploadStart`
 * judges them (`checkUploadStart` of `files/complete.ts`); `sha256` is the hex SHA-256 of the
 * bytes, which the link then takes exactly.
 */
export const WidgetUploadStartBody = z
  .object({
    uploadStart: z
      .object({
        name: z.string().min(1).max(1024),
        size: z.number().int().min(1).max(MAX_ATTACHMENT_BYTES),
        type: z.string().min(1).max(255),
        sha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
      })
      .strict(),
  })
  .strict();
export type WidgetUploadStartBody = z.infer<typeof WidgetUploadStartBody>;

/** What `POST /api/inbox/widget/messages` takes: a started upload, or a message. */
export const WidgetPostRequest = z.union([WidgetUploadStartBody, WidgetMessageBody]);
export type WidgetPostRequest = z.infer<typeof WidgetPostRequest>;

/** The answer of a started upload: send `upload.method` to `upload.url` with `upload.headers`. */
export const WidgetUploadAnswer = z.object({
  fileId: Uuid,
  upload: z.object({
    url: z.string(),
    method: z.literal('PUT'),
    headers: z.record(z.string(), z.string()),
  }),
  /** When the link stops working. */
  expiresAt: z.string(),
});
export type WidgetUploadAnswer = z.infer<typeof WidgetUploadAnswer>;

/** The answer of a posted message: the id of its message record. */
export const WidgetPostAnswer = z.object({ messageId: Uuid });
export type WidgetPostAnswer = z.infer<typeof WidgetPostAnswer>;

/** `GET /api/inbox/widget/messages?after=`: the cursor of the answer before. */
export const WidgetListQuery = z.object({ after: z.string().max(200).optional() }).strict();
export type WidgetListQuery = z.infer<typeof WidgetListQuery>;

/** The authors a visitor sees: themselves, the team and the assistant; never `system`. */
export const WIDGET_VISIBLE_AUTHORS = ['customer', 'member', 'ai'] as const;

/** One message as the visitor sees it: its body, its author kind and its time, nothing else. */
export const WidgetListedMessage = z.object({
  id: Uuid,
  author: z.enum(WIDGET_VISIBLE_AUTHORS),
  body: z.string(),
  at: z.string(),
});
export type WidgetListedMessage = z.infer<typeof WidgetListedMessage>;

/** The visitor's conversation after the cursor, and the cursor to pass back. */
export const WidgetMessagesAnswer = z.object({
  items: z.array(WidgetListedMessage),
  cursor: z.string(),
});
export type WidgetMessagesAnswer = z.infer<typeof WidgetMessagesAnswer>;

/** The one refusal of every widget call (wrong key, token, origin, channel or tenant). */
export const WIDGET_REFUSED = 'inbox_widget_refused';
/**
 * The chat is closed: the billing state takes one of its features away for now (`tenantAllowance`).
 * Told only where the origin and the key (or the token) are good; it names no reason.
 */
export const WIDGET_CLOSED = 'inbox_widget_closed';
/** A limit was reached. */
export const WIDGET_LIMITED = 'inbox_widget_limited';

/** What a widget call answers. */
export type WidgetOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; code: typeof WIDGET_REFUSED }
  | { ok: false; code: typeof WIDGET_CLOSED }
  | { ok: false; code: typeof WIDGET_LIMITED; retryAfter: number };
