// `renderDocumentPdf` (design part 10, 2.13, 2.14 and 10.1): the PDF of one print template for one
// record, exactly as one person may export it (design part 12, 2.14: `exportAccess`). The person's access is built by `printAccess` (T07A's
// `recipientAccess`: null for someone who is no longer a member, `print_member_missing`), the
// document by `buildPrint` with the person's store (`print_template_missing`,
// `print_record_missing`, and with `strict` `PrintStrictError`), and the bytes by `renderPdf` of
// the renderer adapter. Every read of the person's data ends before the renderer is called: no
// transaction is open while it runs. It stores nothing; the caller keeps the bytes (the job
// `print.render` in the file store, part 15 in its own write-once store).
import { createHash } from 'node:crypto';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { renderPdf } from '../adapters/pdf.ts';
import { permissionsVersion } from '../context.ts';
import { exportAccess, printAccess } from './access.ts';
import { buildPrint } from './build.ts';
import { PrintRenderError } from './load.ts';

export interface RenderDocumentInput {
  /** The tenant of `db`. */
  tenantId: string;
  /** Whose permissions apply: the person who asked (or who posts, for part 15). */
  userId: string;
  /** The template: a page whose root is `print.document`. */
  pageId: string;
  /** The printed record, of the template's `typeId`. */
  recordId: string;
  /** The document's language; default the person's language, then `en`. */
  lang?: string | undefined;
  /** An IANA time zone; default `UTC`. */
  timeZone?: string | undefined;
  /** Refuse with `PrintStrictError` instead of printing a hidden field (legal documents). */
  strict?: boolean | undefined;
  pdfa?: 'PDF/A-3b' | undefined;
  embeds?: { name: string; contentType: string; bytes: Uint8Array }[] | undefined;
  signal?: AbortSignal | undefined;
  /**
   * The tenant's logo as the caller resolved it (a request's branding, a job's payload), so the
   * PDF shows the logo of the preview; `loadImage` re-checks it as a clean logo of this tenant.
   */
  logoFileId?: string | null | undefined;
}

export interface RenderedDocument {
  pdf: Uint8Array;
  /** Lower-case hex SHA-256 of `pdf`. */
  sha256: string;
  /** The size of `pdf` in bytes. */
  bytes: number;
  /** Whether the renderer confirmed PDF/A (the local stand-in never does). */
  pdfa: boolean;
  usedFieldIds: string[];
  /** The document's HTML as it was sent to the renderer. */
  html: string;
  /**
   * The `permissionsVersion` of the access the document was built with (the person's roles and
   * the configuration version when it was built): what the copy rule of permissions.md §5.2
   * compares a later download with (design 2.19, T10AS12).
   */
  permVersion: number;
}

/**
 * Renders the template `pageId` for `recordId` as `userId` sees it. Throws `PrintRenderError`
 * (`print_member_missing`, `print_template_missing`, `print_record_missing`), `PrintStrictError`
 * with `strict`, and `PdfRendererError` of the renderer. Call it outside any transaction.
 */
export async function renderDocumentPdf(
  db: TenantDb,
  input: RenderDocumentInput,
): Promise<RenderedDocument> {
  const { tenantId, userId } = input;
  if (db.tenantId !== tenantId) {
    throw new Error('renderDocumentPdf: the database is not of the tenant');
  }
  // The design's signature carries no request id: each render is a request of its own.
  const requestId = newId();
  const found = await printAccess(db, tenantId, userId, requestId);
  if (!found) throw new PrintRenderError('print_member_missing');
  // A server PDF is an export (design part 12, 2.14): the document is built with the person's
  // access under their `export` rules, so a record (the printed one, a related or a child one)
  // whose type they may read but not export is not in it.
  const exporting = exportAccess(db, found.access, { userId, staffId: null, requestId });
  const built = await buildPrint({
    access: { ...found.access, policy: exporting.policy },
    store: exporting.store,
    db,
    tenantId,
    userId,
    pageId: input.pageId,
    recordId: input.recordId,
    lang: input.lang || found.locale || 'en',
    timeZone: input.timeZone || 'UTC',
    strict: input.strict,
    root: 'print.document',
    logoFileId: input.logoFileId,
  });
  const document = built.document;
  if (!document) throw new PrintRenderError('print_template_missing');
  // Every read above has ended: the renderer runs with no transaction open.
  const rendered = await renderPdf({
    document,
    ...(input.pdfa ? { pdfa: input.pdfa } : {}),
    ...(input.embeds ? { embeds: input.embeds } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  });
  const pdf = rendered.pdf;
  return {
    pdf,
    sha256: createHash('sha256').update(pdf).digest('hex'),
    bytes: pdf.byteLength,
    pdfa: rendered.pdfa,
    usedFieldIds: built.usedFieldIds,
    html: document.html,
    permVersion: permissionsVersion(
      found.access.config.heldRoleIds,
      found.access.configVersion,
      found.access.attributesHash,
    ),
  };
}
