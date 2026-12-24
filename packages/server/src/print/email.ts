// `renderEmailTemplate` (design part 10, 2.4 and 10.1): the subject, the HTML and the plain text of
// one e-mail template for one record, exactly as one person may export it. The person's access is
// built by `printAccess` (null for someone who is no longer a member: `print_member_missing`), the
// e-mail by `buildPrint` with root `email.document` (it resolves the `{= }` segments of the subject
// and the preheader through the loader: there is no second formula path here, and a hidden field
// prints blank), and its two bodies by `buildEmail` of `@erp/print/email`. This file only makes
// the subject and the preheader plain text. It sends nothing and stores nothing: parts 8 and 15
// call it and send themselves; `print.emailPreview` shares `emailOf` with it.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { buildEmail } from '@erp/print/email';
import { exportAccess, printAccess } from './access.ts';
import { type BuiltPrint, buildPrint } from './build.ts';
import { PrintRenderError } from './load.ts';

/** The longest subject or preheader, in characters. */
export const EMAIL_LINE_MAX = 200;

export interface RenderEmailInput {
  /** The tenant of `db`. */
  tenantId: string;
  /** Whose permissions apply: the person the e-mail is built for. */
  userId: string;
  /** The template: a page whose root is `email.document`. */
  pageId: string;
  /** The e-mail's record, of the template's `typeId`; none gives empty `{= }` segments. */
  recordId?: string | undefined;
  /** The e-mail's language; default the person's language, then `en`. */
  lang?: string | undefined;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Control characters, line and paragraph separators, and the next-line character. */
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]+/gu;

/**
 * `value` as one line of plain text: every run of control characters and line breaks becomes one
 * space, spaces are folded and trimmed, and at most `EMAIL_LINE_MAX` characters are kept (never
 * half of a character that takes two code units).
 */
export function plainLine(value: string): string {
  const line = value.replace(BREAKS, ' ').replace(/ {2,}/g, ' ').trim();
  return [...line].slice(0, EMAIL_LINE_MAX).join('').trim();
}

/** The subject, HTML and text of a built e-mail (`buildPrint` with root `email.document`). */
export function emailOf(built: BuiltPrint, lang: string): RenderedEmail {
  const { parts } = built;
  if (built.document !== null || parts.subject === undefined) {
    throw new PrintRenderError('print_template_missing');
  }
  const preheader = parts.preheader === undefined ? '' : plainLine(parts.preheader);
  const { html, text } = buildEmail({
    body: parts.body,
    lang,
    ...(preheader !== '' ? { preheader } : {}),
  });
  return { subject: plainLine(parts.subject), html, text };
}

/**
 * Renders the e-mail template `pageId` for `recordId` as `userId` may export it. Throws
 * `PrintRenderError` (`print_member_missing`, `print_template_missing`, `print_record_missing`)
 * and `PrintLimitError` of `buildEmail` for a tree over the print limits.
 */
export async function renderEmailTemplate(
  db: TenantDb,
  input: RenderEmailInput,
): Promise<RenderedEmail> {
  const { tenantId, userId } = input;
  if (db.tenantId !== tenantId) {
    throw new Error('renderEmailTemplate: the database is not of the tenant');
  }
  // The design's signature carries no request id: each render is a request of its own.
  const requestId = newId();
  const found = await printAccess(db, tenantId, userId, requestId);
  if (!found) throw new PrintRenderError('print_member_missing');
  const lang = input.lang || found.locale || 'en';
  // An e-mail leaves the product like a server PDF (design part 12, 2.14): built with the person's
  // access under their `export` rules, as `renderDocumentPdf` is.
  const exporting = exportAccess(db, found.access, { userId, staffId: null, requestId });
  const built = await buildPrint({
    access: { ...found.access, policy: exporting.policy },
    store: exporting.store,
    db,
    tenantId,
    userId,
    pageId: input.pageId,
    recordId: input.recordId,
    lang,
    timeZone: 'UTC',
    root: 'email.document',
  });
  return emailOf(built, lang);
}
