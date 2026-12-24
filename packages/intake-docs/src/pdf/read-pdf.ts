// Reads a PDF page by page (design 10.1): after each page its lines, tables and notices are sent with
// the state to go on from, so the parent can end the call, or this process, after any of them.
import { Collector } from '../collect.ts';
import type { Reader } from '../reader.ts';
import type { DocPage } from '../types.ts';
import { type OpenPdf, openPdf } from './open.ts';
import { type PdfRest, restOf } from './resume.ts';
import { type PageRead, pageNotices, readPage } from './runs.ts';
import { endOf, givePage, type Kept } from './table-pages.ts';

/** The part of a page's time after which nothing more goes into telling hidden text. What comes after
 * it, joining the letters and looking for tables, has the rest: enough on a machine half as fast. */
const LOOK_SHARE = 0.3;

/** Null when pdf.js cannot read the page. */
async function pageOf(pdf: OpenPdf, number: number, lookMs: number): Promise<PageRead | null> {
  try {
    return await readPage(pdf, number, lookMs);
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
    let kept: Kept = rest?.tables ?? {};
    // The page before ended its process, or no page is left: what waited for the next is given.
    if (resume?.broken || first > pages) {
      kept = endOf(collector, kept);
      if (first > pages) await collector.send();
    }
    let anyRead = false;
    for (let number = first; number <= last; number++) {
      const read = await pageOf(pdf, number, LOOK_SHARE * limits.maxPageMs);
      if (read) {
        anyRead = true;
        for (const notice of pageNotices(number, read)) collector.notice(notice);
        kept = await givePage(collector, { number, read, isLast: number === pages }, kept);
      } else {
        kept = endOf(collector, kept);
        collector.notice({ code: 'page_unread', page: number });
      }
      await collector.send();
      if (collector.cut) cutPage ??= number;

      const { kind, width, height } = read ?? { kind: 'empty', width: 0, height: 0 };
      const page: DocPage = { page: number, kind, width, height };
      const state: PdfRest = {
        numbers: collector.numbers,
        ...(cutPage !== undefined && { cutPage }),
        ...((kept.open || kept.waiting) && { tables: kept }),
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
