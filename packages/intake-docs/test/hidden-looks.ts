// What `lookAtPage` finds on each page of a PDF, as one line of text a page. For hidden-drawn.test.ts,
// which holds what is found in a process that has drawn against what is found in one that never did.
import { type OpenPdf, openPdf } from '../src/pdf/open.ts';
import { lookAtPage } from '../src/pdf/runs.ts';

export async function openedPdf(bytes: Uint8Array): Promise<OpenPdf> {
  const pdf = await openPdf(bytes, { maxPages: 500, maxPixels: 50_000_000 });
  if (typeof pdf === 'string') throw new Error(`not opened: ${pdf}`);
  return pdf;
}

export async function linesOf(pdf: OpenPdf): Promise<string[]> {
  const lines: string[] = [];
  for (let page = 1; page <= pdf.pages; page++) {
    const { why, ...read } = await lookAtPage(pdf, page);
    const hidden = [...why].map(([{ text, show, x0, y0 }, form]) => [form, text, show, x0, y0]);
    lines.push(JSON.stringify({ ...read, hidden_glyphs: hidden }));
  }
  return lines;
}
