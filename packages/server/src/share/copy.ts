// A screen as a PDF, as one person may see it now: the paper form of the screen (`screenPage`),
// built by `buildPrint` through that person's own store and rendered. Like every server PDF it is an
// export (`exportAccess`): a record the person may read but not export is in no row and no figure,
// and the copy says so when their right to export is narrower than their right to read.
// Nothing is stored and nothing is sent. Whether the workspace may make a copy at all is the
// caller's question (`mayExport`). The errors hold a code only: never a piece of the screen.
import { isDeepStrictEqual } from 'node:util';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { namedRule } from '@erp/permissions';
import { PrintLimitError } from '@erp/print';
import { PdfRendererError, type PdfRendererErrorCode, renderPdf } from '../adapters/pdf.ts';
import type { MemberAccess } from '../context.ts';
import { MAX_ATTACHMENT_BYTES } from '../email/limits.ts';
import { exportAccess } from '../print/access.ts';
import { type BuildNotice, buildPrint } from '../print/build.ts';
import { PrintDeadlineError } from '../print/load.ts';
import { type ScreenTree, screenPage } from './page.ts';

export interface ScreenCopyInput {
  db: TenantDb;
  tenantId: string;
  userId: string;
  access: MemberAccess;
  features: readonly string[];
  screen: ScreenTree;
  title: string;
  lang: string;
  timeZone: string;
  /** An epoch time in ms: past it the copy is `too_large`. */
  deadline: number;
  now?: Date;
  signal?: AbortSignal;
}

export type ScreenCopyCode = 'too_large' | PdfRendererErrorCode;

export class ScreenCopyError extends Error {
  readonly code: ScreenCopyCode;
  constructor(code: ScreenCopyCode) {
    super(`screen copy: ${code}`);
    this.name = 'ScreenCopyError';
    this.code = code;
  }
}

/** The notices that mean a part of the screen is not in the copy. */
const MISSING_NOTICES: ReadonlySet<string> = new Set([
  'reports:notice.leftOut',
  'reports:notice.tooSlow',
  'reports:notice.refused',
  'print:notice.error',
  'print:notice.migrate',
]);

const countMissing = (notices: readonly BuildNotice[]): number =>
  notices.reduce((sum, n) => sum + (MISSING_NOTICES.has(n.key) ? n.count : 0), 0);

/** Whether the person's right to export is not their right to read, for any type. */
function exportsLess({ types, all }: MemberAccess['policy']): boolean {
  return [...Object.values(types), ...(all ? [all] : [])].some(
    (rules) => !isDeepStrictEqual(namedRule(rules, 'export'), rules.read),
  );
}

/** The PDF of `screen` and how many of its parts are not in it. Throws `ScreenCopyError`. */
export async function makeScreenCopy(
  input: ScreenCopyInput,
): Promise<{ pdf: Uint8Array; missing: number }> {
  const { access, db, tenantId, deadline } = input;
  const { page, notPart } = screenPage(input.screen, {
    title: input.title,
    lang: input.lang,
    exportOnly: exportsLess(access.policy),
  });
  const exporting = exportAccess(db, access, {
    userId: input.userId,
    staffId: null,
    requestId: newId(),
  });
  try {
    const built = await buildPrint({
      access: {
        config: access.config,
        schema: access.schema,
        policy: exporting.policy,
        features: input.features,
      },
      store: exporting.store,
      db,
      tenantId,
      userId: input.userId,
      page,
      lang: input.lang,
      timeZone: input.timeZone,
      root: 'report',
      deadline,
      now: input.now,
    });
    if (!built.document) throw new Error('screen copy: no document was built');
    // Every read above has ended: the renderer runs with no transaction open, for the time left.
    const left = deadline - Date.now();
    if (left <= 0) throw new ScreenCopyError('too_large');
    const { pdf } = await renderPdf({
      document: built.document,
      timeoutMs: left,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    if (pdf.byteLength > MAX_ATTACHMENT_BYTES) throw new ScreenCopyError('too_large');
    return { pdf, missing: notPart.length + countMissing(built.notices) };
  } catch (error) {
    if (error instanceof PrintDeadlineError || error instanceof PrintLimitError) {
      throw new ScreenCopyError('too_large');
    }
    if (error instanceof PdfRendererError) throw new ScreenCopyError(error.code);
    throw error;
  }
}
