// Reads a PDF page by page (design 10.1): after each page its lines and notices are sent with the
// state to go on from, so the parent can end the call, or this process, after any of them.
import { Collector } from '../collect.ts';
import type { Reader } from '../reader.ts';
import type { DocPage } from '../types.ts';
import { pageLines } from './lines.ts';
import { type OpenPdf, openPdf } from './open.ts';
import { type PdfRest, restOf } from './resume.ts';
import { pageNotices, readPage } from './runs.ts';

/** The page with its lines; null when pdf.js cannot read it. */
async function pageOf(pdf: OpenPdf, number: number) {
  try {
    const read = await readPage(pdf, number);
    // A picture page is read from its picture: a few words over it are a part of that.
    return { ...read, lines: read.kind === 'picture' ? [] : pageLines(read) };
  } catch {
    return null;
  }
}

export const readPdf: Reader = async ({ bytes, limits, resume, emit }) => {
  // After a page that ended the process at once there is a state with nothing of this reader in it.
  const rest = resume?.rest === undefined ? null : restOf(resume.rest);
  if (resume?.rest !== undefined && !rest) return { code: 'corrupt' };
  const pdf = await openPdf(bytes, limits);
  if (typeof pdf === 'string') return { code: pdf };
  try {
    const { pages } = pdf;
    if (resume && resume.pages !== pages) return { code: 'corrupt' };
    const first = resume?.page ?? 1;
    const last = Math.min(pages, first + limits.pagesPerCall - 1);
    await emit.page(null, { page: first, pages });

    const collector = new Collector({ emit, limits, resume });
    let cutPage = rest?.cutPage;
    if (cutPage !== undefined) collector.leaveOut(cutPage, 0);
    let anyRead = false;
    for (let number = first; number <= last; number++) {
      const read = await pageOf(pdf, number);
      if (read) {
        anyRead = true;
        for (const notice of pageNotices(number, read)) collector.notice(notice);
        for (const { text, box, role } of read.lines) {
          collector.line({ page: number, text, box, role });
          if (collector.full) await collector.send();
        }
      } else collector.notice({ code: 'page_unread', page: number });
      await collector.send();
      if (collector.cut) cutPage ??= number;

      const { kind, width, height } = read ?? { kind: 'empty', width: 0, height: 0 };
      const page: DocPage = { page: number, kind, width, height };
      const state: PdfRest = {
        numbers: collector.numbers,
        ...(cutPage !== undefined && { cutPage }),
      };
      // Nothing waits after the last page, and the parent takes a state there as something that does.
      const next = { page: number + 1, pages, ...(number < pages && { rest: state }) };
      await emit.page(page, next);
    }
    // A document of which the first call reads nothing at all is none that can be read.
    if (!resume && !anyRead) return { code: 'corrupt' };
  } finally {
    await pdf.close();
  }
};
