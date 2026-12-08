// Renders through the real PDF renderer (Gotenberg) and checks the lock-down by eye and by text.
// Run with `pnpm test:live pdf`; skipped unless ERP_LIVE=1 (set by `pnpm test:live`) and
// PDF_RENDERER_URL is an http(s) address, so a plain `pnpm test` never calls a renderer.
// LIVE_PDF_CANARY_URL: an address you watch (for example a request-bin); the hostile document
// points every way out at it and the renderer must never reach it.
import { mkdirSync, writeFileSync, writeSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readPdf } from '../../../../e2e/print/pdf.ts';
import { hostileDocument, LOCKDOWN_TEXT } from '../../../../tools/print/hostile.mjs';
import { buildDocument } from '../../../print/src/html/index.ts';
import type { BuiltDocument } from '../../../print/src/model.ts';
import { twoPage } from '../../../print/test/fixtures/samples.ts';
import { renderPdf } from '../../src/adapters/pdf.ts';

const ready =
  process.env.ERP_LIVE === '1' && /^https?:\/\//i.test((process.env.PDF_RENDERER_URL ?? '').trim());
const OUT = '.tmp/live-pdf';

/** Chromium may write ligatures as one glyph; NFKC gives the letters back. */
const flat = (text: string): string => text.normalize('NFKC').replace(/\s/g, '');

describe.skipIf(!ready)('live pdf renderer', () => {
  it('renders the hostile document and the two-page sample', async () => {
    const canaryUrl = (process.env.LIVE_PDF_CANARY_URL ?? '').trim();
    const hostile = hostileDocument(canaryUrl ? { canaryUrl } : {});
    const hostileDoc: BuiltDocument = {
      html: hostile.index,
      headerHtml: hostile.header,
      footerHtml: hostile.footer,
      paper: {
        widthMm: 210,
        heightMm: 297,
        marginsMm: { top: 25, end: 15, bottom: 25, start: 15 },
        landscape: false,
      },
      dir: 'ltr',
    };

    const lockdown = await renderPdf({ document: hostileDoc, timeoutMs: 60_000 });
    const sample = await renderPdf({ document: buildDocument(twoPage), timeoutMs: 60_000 });

    for (const { pdf } of [lockdown, sample]) {
      expect(Buffer.from(pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    }
    const hostileText = (await readPdf(lockdown.pdf)).text.join('\n');
    expect(flat(hostileText)).toContain(flat(LOCKDOWN_TEXT.body));
    const sampleReading = await readPdf(sample.pdf);
    expect(sampleReading.pages).toBe(2);
    const sampleText = flat(sampleReading.text.join('\n'));
    expect(sampleText).toContain(flat('First page'));
    expect(sampleText).toContain(flat('This section fits on the second page.'));

    mkdirSync(OUT, { recursive: true });
    writeFileSync(`${OUT}/hostile.pdf`, lockdown.pdf);
    writeFileSync(`${OUT}/twoPage.pdf`, sample.pdf);

    // Written to the terminal itself: the reporter of an agent shell hides what a test logs.
    const report = [
      '',
      'LIVE PDF CHECK: what you check now',
      canaryUrl
        ? `  1. LIVE_PDF_CANARY_URL (${canaryUrl}) must have received no connection at all.`
        : '  1. LIVE_PDF_CANARY_URL was not set, so only the PDFs were checked (set it to an address you watch to prove the lock-down).',
      `  2. Open ${OUT}/hostile.pdf: it must show ${LOCKDOWN_TEXT.body}, ${LOCKDOWN_TEXT.header} and ${LOCKDOWN_TEXT.footer}, no image from the network.`,
      `  3. Open ${OUT}/twoPage.pdf: two pages, "First page" and "Second page".`,
      '',
    ].join('\n');
    writeFileSync(`${OUT}/CHECK.txt`, report);
    writeSync(1, report);
  }, 180_000);
});
