// Header, footer and body of a PDF stand between the same side margins (TUI10S18, note 3). Chromium
// puts a header and a footer into a page of its own, in which the `<html>` and `<body>` of their
// documents are gone, so what they need stands on an element of their content
// (packages/print/src/html/build.ts, `marginDocument`). Made as render.spec.ts makes its PDFs, with
// the renderer on 127.0.0.1:3120, and read back by the places of the text (`placesOf`). Node only.
import { expect, test } from '@playwright/test';
import { type BuildInput, buildDocument } from '../../packages/print/src/html/index';
import { renderPdf } from '../../packages/server/src/adapters/pdf';
import { type PlacedText, placesOf } from './pdf';

process.env.PDF_RENDERER_URL = 'http://127.0.0.1:3120';

const pt = (mm: number) => (mm * 72) / 25.4;
/** Unequal, so that a swapped side is seen. */
const marginsMm = { top: 30, end: 12, bottom: 25, start: 31 };

/** `<name>1` at the start margin, `<name>2` at the end margin, and a value in the font of the part. */
const part = (name: string): BuildInput['body'] => ({
  kind: 'stack',
  children: [
    {
      kind: 'columns',
      children: [
        { kind: 'text', text: `${name}1`, align: 'start' },
        { kind: 'text', text: `${name}2`, align: 'end' },
      ],
    },
    { kind: 'field', label: '', value: `${name}3` },
  ],
});

const CASES = [
  { name: 'left to right on A4', lang: 'en', orientation: 'portrait', widthMm: 210 },
  { name: 'right to left on a landscape page', lang: 'ar', orientation: 'landscape', widthMm: 297 },
] as const;

for (const { name, lang, orientation, widthMm } of CASES) {
  test(`header, footer and body keep the same side margins: ${name}`, async () => {
    const document = buildDocument({
      header: part('Header'),
      body: part('Body'),
      footer: part('Footer'),
      paper: { size: 'A4', orientation, marginsMm },
      lang,
      title: 'Margins',
    });
    const { pdf } = await renderPdf({ document });
    const { width, items } = await placesOf(pdf);
    expect(Math.abs(width - pt(widthMm))).toBeLessThan(1);
    const find = (text: string): PlacedText => {
      const found = items.filter((item) => item.text === text);
      expect(found, `${text} in ${JSON.stringify(items)}`).toHaveLength(1);
      return found[0] as PlacedText;
    };
    const rtl = lang === 'ar';
    for (const which of ['Header', 'Body', 'Footer']) {
      const [first, last] = [find(`${which}1`), find(`${which}2`)];
      const start = rtl ? width - first.right : first.left;
      const end = rtl ? last.left : width - last.right;
      expect(Math.abs(start - pt(marginsMm.start)), `${which}: start ${start}`).toBeLessThan(1);
      expect(Math.abs(end - pt(marginsMm.end)), `${which}: end ${end}`).toBeLessThan(1);
    }
    // The size the part gives its text, not the one of the page Chromium puts it into.
    for (const which of ['Header', 'Footer']) expect(find(`${which}3`).size).toBeCloseTo(9, 1);
    // Each in its own margin of the page, 4 mm from its edge.
    expect(find('Header1').y).toBeGreaterThan(find('Body1').y);
    expect(find('Footer1').y).toBeLessThan(pt(marginsMm.bottom));
  });
}
