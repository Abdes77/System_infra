// Sample documents of the HTML builder, shared by its snapshot test, the PDF renderer's browser
// suite (T10PS09) and `tools/print`. Built from the field values of `fields.ts` and the drawings
// of `chartSvg` and `barcodeSvg`. Nothing here is imported from packages/blocks: the MVP detail
// block's print output is copied as a literal.
import { formatValue } from '../../src/format.ts';
import type { BuildInput } from '../../src/html/index.ts';
import type { DocNode, PaperSpec, SvgNode } from '../../src/index.ts';
import { DEFAULT_PAPER } from '../../src/index.ts';
import { barcodeSvg, chartSvg } from '../../src/svg/index.ts';
import { FIELD_FIXTURES } from './fields.ts';

/** A 1 × 1 pixel PNG. */
export const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const A4: PaperSpec = DEFAULT_PAPER;

const TEXTS: Record<string, { empty: string; yes: string; no: string }> = {
  en: { empty: '—', yes: 'Yes', no: 'No' },
  ar: { empty: '—', yes: 'نعم', no: 'لا' },
};

/** Every value of `FIELD_FIXTURES` as a `field` node, formatted for `lang`. */
function fieldNodes(lang: 'en' | 'ar'): DocNode[] {
  const texts = TEXTS[lang] ?? { empty: '—', yes: 'Yes', no: 'No' };
  const opts = {
    lang,
    timeZone: 'UTC',
    ...texts,
    label: (_typeId: string, id: string) => (id === 'rec-known' ? 'Acme Ltd' : undefined),
    person: (id: string) => (id === 'user-1' ? 'Dana Smith' : undefined),
  };
  return FIELD_FIXTURES.flatMap((f) =>
    f.values.map(
      (v, i): DocNode => ({
        kind: 'field',
        label: `${f.key} ${i + 1}`,
        value: formatValue(f.field, v, opts),
      }),
    ),
  );
}

function chart(dir: 'ltr' | 'rtl'): SvgNode {
  return chartSvg({
    kind: 'bar',
    categories: ['Q1', 'Q2', 'Q3', 'Q4'],
    series: [
      { name: 'Sales', values: [120, 180, 90, 210] },
      { name: 'Costs', values: [80, 95, 70, 130] },
    ],
    widthPx: 480,
    heightPx: 240,
    dir,
    valueLabel: (n) => String(n),
  });
}

function barcode(format: 'code128' | 'qr', value: string): SvgNode {
  const node = barcodeSvg({ format, value });
  if (!node) throw new Error(`no ${format} drawing for ${value}`);
  return node;
}

const pageFooter: DocNode = { kind: 'pageNumber', text: 'Page {page} of {pages}' };

/** English: every field type, formatted. */
export const english: BuildInput = {
  body: {
    kind: 'stack',
    children: [{ kind: 'text', text: 'Field values', style: 'title' }, ...fieldNodes('en')],
  },
  paper: A4,
  lang: 'en',
  title: 'Field values',
};

/** Arabic, right to left: every field type, formatted. */
export const arabicFields: BuildInput = {
  body: {
    kind: 'stack',
    children: [{ kind: 'text', text: 'قيم الحقول', style: 'title' }, ...fieldNodes('ar')],
  },
  paper: A4,
  lang: 'ar',
  title: 'قيم الحقول',
};

/** Every node kind at least once. */
export const everyKind: BuildInput = {
  body: {
    kind: 'stack',
    children: [
      { kind: 'text', text: 'Quote Q-1042', style: 'title' },
      { kind: 'text', text: 'Prepared for Acme Ltd', style: 'muted', align: 'end' },
      { kind: 'text', text: 'Terms', style: 'heading' },
      { kind: 'text', text: 'Valid for 30 days.\nPrices without tax.', style: 'body', bold: true },
      { kind: 'text', text: 'Small print', style: 'small', align: 'center' },
      { kind: 'field', label: 'Customer', value: 'Acme Ltd' },
      { kind: 'divider' },
      {
        kind: 'columns',
        widths: [2, 1],
        children: [
          { kind: 'field', label: 'Address', value: 'Main Street 1\n10115 Berlin' },
          {
            kind: 'keyValues',
            rows: [
              { label: 'Date', value: '9 Mar 2030' },
              { label: 'Number', value: 'Q-1042', strong: true },
            ],
            align: 'end',
          },
        ],
      },
      {
        kind: 'row',
        gapMm: 6,
        children: [
          { kind: 'field', label: 'Owner', value: 'Dana Smith' },
          { kind: 'field', label: 'Status', value: 'Open' },
        ],
      },
      {
        kind: 'table',
        columns: ['Item', 'Qty', 'Price'],
        rows: [
          ['Widget', '2', '€10.00'],
          ['Gadget', '1', '€25.50'],
        ],
        align: ['start', 'end', 'end'],
        widths: [3, 1, 1],
        foot: [['Total', '3', '€45.50']],
      },
      { kind: 'spacer', mm: 4 },
      {
        kind: 'image',
        data: { mime: 'image/png', base64: TINY_PNG },
        alt: 'Logo',
        widthMm: 20,
        heightMm: 20,
        align: 'center',
      },
      { kind: 'image', data: null, alt: 'Missing image' },
      { kind: 'svg', node: chart('ltr'), widthMm: 120, heightMm: 60, alt: 'Sales by quarter' },
      { kind: 'svg', node: barcode('code128', 'Q-1042'), widthMm: 40, heightMm: 12, alt: 'Q-1042' },
      {
        kind: 'svg',
        node: barcode('qr', 'https://example.com/q/1042'),
        widthMm: 25,
        heightMm: 25,
        alt: 'QR code',
      },
      { kind: 'pageBreak' },
      { kind: 'pageNumber', text: 'Page {page} of {pages}' },
    ],
  },
  paper: A4,
  lang: 'en',
  title: 'Quote Q-1042',
  accent: '#1D4ED8',
};

/** A table with a foot, without a header row, and totals beside it. */
export const invoiceTable: BuildInput = {
  body: {
    kind: 'stack',
    children: [
      { kind: 'text', text: 'Invoice lines', style: 'heading' },
      {
        kind: 'table',
        columns: ['Description', 'Amount'],
        rows: FIELD_FIXTURES.filter((f) => f.key === 'money').flatMap((f) =>
          f.values.map((v, i) => [
            `Line ${i + 1}`,
            formatValue(f.field, v, {
              lang: 'en',
              timeZone: 'UTC',
              empty: '—',
              yes: 'Yes',
              no: 'No',
            }),
          ]),
        ),
        align: ['start', 'end'],
        foot: [
          ['Subtotal', '€12.34'],
          ['Tax', '€2.34'],
        ],
        header: false,
      },
      {
        kind: 'keyValues',
        rows: [
          { label: 'Net', value: '€12.34' },
          { label: 'Total', value: '€14.68', strong: true },
        ],
        align: 'end',
      },
    ],
  },
  paper: A4,
  lang: 'en',
  title: 'Invoice lines',
};

/** A header and a footer, both with a page number. */
export const headerFooter: BuildInput = {
  header: {
    kind: 'row',
    children: [
      { kind: 'text', text: 'Acme Ltd', bold: true },
      { kind: 'pageNumber', text: '{page} / {pages}' },
    ],
  },
  body: { kind: 'text', text: 'A document with a running header and footer.' },
  footer: {
    kind: 'stack',
    children: [
      { kind: 'divider' },
      { kind: 'image', data: { mime: 'image/png', base64: TINY_PNG }, alt: 'Logo', widthMm: 5 },
      pageFooter,
    ],
  },
  paper: A4,
  lang: 'en',
  title: 'Header and footer',
  accent: '#0F766E',
};

/** Landscape Letter with a chart and a barcode. */
export const landscapeLetter: BuildInput = {
  body: {
    kind: 'stack',
    children: [
      { kind: 'text', text: 'Quarterly report', style: 'title' },
      { kind: 'svg', node: chart('ltr'), widthMm: 200, heightMm: 100, alt: 'Sales by quarter' },
      {
        kind: 'svg',
        node: barcode('qr', 'REPORT-2030-Q1'),
        widthMm: 30,
        heightMm: 30,
        alt: 'Report code',
      },
    ],
  },
  paper: {
    size: 'Letter',
    orientation: 'landscape',
    marginsMm: { top: 12.7, end: 12.7, bottom: 12.7, start: 25.4 },
  },
  lang: 'en-US',
  title: 'Quarterly report',
};

/** A tiny PNG image. */
export const tinyImage: BuildInput = {
  body: {
    kind: 'image',
    data: { mime: 'image/png', base64: TINY_PNG },
    alt: 'A single pixel',
    widthMm: 10,
    heightMm: 10,
  },
  paper: { ...A4, size: 'A5' },
  lang: 'en',
  title: 'Tiny image',
};

/**
 * The MVP `detail` block's print output, copied from the expected value of
 * packages/blocks/test/print/detail.test.ts (the created time as the block prints it).
 */
export const mvpDetail: BuildInput = {
  body: {
    kind: 'stack',
    children: [
      { kind: 'text', text: 'Main', style: 'heading' },
      { kind: 'field', label: 'Title', value: 'Item 3' },
      { kind: 'field', label: 'Quantity', value: '3' },
      { kind: 'field', label: 'Price', value: '€30.00' },
      { kind: 'field', label: 'Status', value: 'Open' },
      { kind: 'field', label: 'Created', value: 'Jan 1, 2030, 12:00 AM' },
    ],
  },
  paper: A4,
  lang: 'en',
  title: 'Item 3',
};

/** Exactly two pages whatever the font: a short section, a page break, a short section. */
export const twoPage: BuildInput = {
  body: {
    kind: 'stack',
    children: [
      { kind: 'text', text: 'First page', style: 'heading' },
      { kind: 'text', text: 'This section fits on the first page.' },
      { kind: 'pageBreak' },
      { kind: 'text', text: 'Second page', style: 'heading' },
      { kind: 'text', text: 'This section fits on the second page.' },
    ],
  },
  paper: A4,
  lang: 'en',
  title: 'Two pages',
};

/** The Arabic line T10PS09 reads back from the PDF. */
export const ARABIC_LINE = 'مرحبا بالعالم';

/** Arabic, right to left, with one known line. */
export const arabic: BuildInput = {
  body: {
    kind: 'stack',
    children: [
      { kind: 'text', text: ARABIC_LINE, style: 'title' },
      { kind: 'svg', node: chart('rtl'), widthMm: 120, heightMm: 60, alt: 'المبيعات' },
    ],
  },
  footer: { kind: 'pageNumber', text: 'صفحة {page} من {pages}' },
  paper: A4,
  lang: 'ar',
  title: ARABIC_LINE,
};

/** Every sample by name. */
export const SAMPLES: Readonly<Record<string, BuildInput>> = {
  english,
  arabicFields,
  everyKind,
  invoiceTable,
  headerFooter,
  landscapeLetter,
  tinyImage,
  mvpDetail,
  twoPage,
  arabic,
};
