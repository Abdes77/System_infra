// Real documents come out right (T10PS09; docs/design/part-10.md sections 5 and 9, "T10P"): the
// samples `twoPage` and `arabic` of packages/print/test/fixtures/samples.ts, built with
// `buildDocument`, rendered through `renderPdf` and the stand-in (tools/print/renderer.mjs on
// 127.0.0.1:3120) and read back with pdfjs-dist. Test 6 measures KPI KP1 (a two-page sample in at
// most 3 s at p95 of 10 runs) and writes .tmp/print-kpi/KP1.json; it asserts that the renders
// succeeded, not the target: a miss is reported in the file, not hidden. Node only.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { buildDocument } from '../../packages/print/src/html/index';
import { ARABIC_LINE, arabic, twoPage } from '../../packages/print/test/fixtures/samples';
import { renderPdf } from '../../packages/server/src/adapters/pdf';
import { comparable, readPdf } from './pdf';

process.env.PDF_RENDERER_URL = 'http://127.0.0.1:3120';

const KP1_RUNS = 10;
const KP1_TARGET_MS = 3000;

test('4: the two-page sample has two pages and the text of both sections', async () => {
  const { pdf } = await renderPdf({ document: buildDocument(twoPage) });
  const reading = await readPdf(pdf);
  expect(reading.pages).toBe(2);
  // Chromium writes ligatures such as "fi" as one glyph; NFKC gives the letters back.
  const [first, second] = reading.text.map(comparable);
  expect(first).toContain(comparable('First page'));
  expect(first).toContain(comparable('This section fits on the first page.'));
  expect(second).toContain(comparable('Second page'));
  expect(second).toContain(comparable('This section fits on the second page.'));
  expect(first).not.toContain(comparable('Second page'));
});

test('5: the Arabic sample holds its line', async () => {
  const { pdf } = await renderPdf({ document: buildDocument(arabic) });
  const text = comparable((await readPdf(pdf)).text.join(''));
  const line = comparable(ARABIC_LINE);
  // Chromium writes Arabic as presentation forms (NFKC maps them back to the letters), one glyph
  // per text item in visual order, so pdfjs reads the line right to left: either reading counts.
  const reversed = [...line].reverse().join('');
  expect(text.includes(line) || text.includes(reversed), `read: ${text}`).toBe(true);
});

test('6: KP1, the two-page sample renders in at most 3 s at p95 of 10 runs', async () => {
  test.setTimeout(10 * 30_000);
  const document = buildDocument(twoPage);
  const runs: number[] = [];
  for (let n = 0; n < KP1_RUNS; n++) {
    const started = performance.now();
    const { pdf } = await renderPdf({ document, timeoutMs: 30_000 });
    runs.push(Math.round(performance.now() - started));
    expect(Buffer.from(pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
  }
  expect(runs).toHaveLength(KP1_RUNS);
  // p95 by nearest rank: the ceil(0.95 * 10) = 10th of the ten times sorted.
  const p95 = [...runs].sort((a, b) => a - b)[Math.ceil(0.95 * KP1_RUNS) - 1];
  mkdirSync('.tmp/print-kpi', { recursive: true });
  const reading = { value: p95, target: '<= 3000 ms', pass: p95 <= KP1_TARGET_MS, runs };
  writeFileSync('.tmp/print-kpi/KP1.json', `${JSON.stringify(reading, null, 2)}\n`);
});
