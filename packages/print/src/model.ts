// The document model of docs/design/part-10.md section 4.1: one tree that every print layout
// produces and every writer (HTML, e-mail, spreadsheet) consumes. Types and constants only.
// `print` may import `records` (/expr, /model) and `config`, never `i18n`, so `textDir` repeats
// the rule of `dirOf` in packages/i18n/src/text.ts.

export type Align = 'start' | 'center' | 'end';

export type ImageData = {
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  base64: string;
};

export type SvgNode = {
  tag: 'svg' | 'g' | 'rect' | 'line' | 'polyline' | 'path' | 'circle' | 'text' | 'title';
  attrs: Record<string, string | number>;
  children?: SvgNode[];
  text?: string;
};

/** The six kinds of `PrintNode` (packages/blocks) keep their members; new members are optional. */
export type DocNode =
  | {
      kind: 'text';
      text: string;
      style?: 'title' | 'heading' | 'body' | 'muted' | 'small';
      align?: Align;
      bold?: boolean;
    }
  | { kind: 'field'; label: string; value: string }
  | {
      kind: 'table';
      columns: string[];
      rows: string[][];
      align?: Align[];
      widths?: number[];
      foot?: string[][];
      header?: boolean;
      /** How many first columns name the row (a screen's row headers); paper ignores it. */
      headerColumns?: number;
    }
  | { kind: 'stack'; children: DocNode[] }
  | { kind: 'row'; children: DocNode[]; gapMm?: number }
  | { kind: 'divider' }
  /** One child per column, 2 or 3. */
  | { kind: 'columns'; widths: number[]; children: DocNode[] }
  | {
      kind: 'keyValues';
      rows: { label: string; value: string; strong?: boolean }[];
      align?: Align;
    }
  | {
      kind: 'image';
      data: ImageData | null;
      alt: string;
      widthMm?: number;
      heightMm?: number;
      align?: Align;
    }
  | { kind: 'svg'; node: SvgNode; widthMm: number; heightMm: number; alt: string }
  | { kind: 'spacer'; mm: number }
  | { kind: 'pageBreak' }
  /** `{page}` and `{pages}` in `text` are filled by the renderer. */
  | { kind: 'pageNumber'; text: string };

export type ChartSpec = {
  kind: 'bar' | 'stackedBar' | 'line' | 'pie';
  categories: string[];
  series: { name: string; values: (number | null)[] }[];
  widthPx: number;
  heightPx: number;
  dir: 'ltr' | 'rtl';
  valueLabel: (n: number) => string;
  /** The colours of texts and lines, for a drawing on a page; absent: those of the paper. */
  ink?: { text: string; grid: string; axis: string };
  /**
   * For a drawing on a page, to be read without its colours: a letter per series (per slice of a
   * pie) in the legend and on the drawing where it fits, a dash per line, texts of 13 px, and the
   * legend under a drawing narrower than 480 px. Absent: as on paper.
   */
  marks?: boolean;
};

export type XlsxCell =
  | string
  | number
  | boolean
  | null
  | { date: string }
  | { money: number; currency: string; digits: number };

export type XlsxSheet = {
  name: string;
  columns: { title: string; width?: number }[];
  rows: XlsxCell[][];
};

/** Portrait dimensions of each paper size. */
export const PAPER_SIZES = {
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
  Letter: { widthMm: 215.9, heightMm: 279.4 },
  Legal: { widthMm: 215.9, heightMm: 355.6 },
} as const;

export type PaperSpec = {
  size: keyof typeof PAPER_SIZES;
  orientation: 'portrait' | 'landscape';
  marginsMm: { top: number; end: number; bottom: number; start: number };
};

/** A4 portrait; margins top 20, end 15, bottom 20, start 15 mm. */
export const DEFAULT_PAPER: PaperSpec = {
  size: 'A4',
  orientation: 'portrait',
  marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
};

export type BuiltDocument = {
  html: string;
  headerHtml: string | null;
  footerHtml: string | null;
  /** `widthMm` and `heightMm` are the portrait dimensions; `landscape` says to turn the page. */
  paper: {
    widthMm: number;
    heightMm: number;
    marginsMm: { top: number; end: number; bottom: number; start: number };
    landscape: boolean;
  };
  dir: 'ltr' | 'rtl';
};

const MiB = 1024 * 1024;

export const PRINT_LIMITS = {
  /** Nodes per document. */
  nodes: 20000,
  /** Nesting depth per document. */
  depth: 30,
  /** Bytes of images per document. */
  imageBytes: 10 * MiB,
  /** UTF-8 bytes of all cells of one table node. */
  tableTextBytes: 2 * MiB,
  /** Rows of one table node. */
  tableRows: 1000,
  chartCategories: 50,
  chartSeries: 8,
  xlsxSheets: 20,
  /** Rows of one sheet. */
  xlsxRows: 100000,
  /** Characters of a sheet name. */
  xlsxSheetName: 31,
} as const;

/** Raised when a document, chart or workbook goes over one of the `PRINT_LIMITS`. */
export class PrintLimitError extends Error {
  readonly limit: keyof typeof PRINT_LIMITS;
  readonly actual: number;
  constructor(limit: keyof typeof PRINT_LIMITS, actual: number) {
    super(`print limit "${limit}" is ${PRINT_LIMITS[limit]}; got ${actual}`);
    this.name = 'PrintLimitError';
    this.limit = limit;
    this.actual = actual;
  }
}

const RTL = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'yi', 'dv', 'ckb']);

/** Writing direction of a language tag, as `dirOf` of @erp/i18n; `ar-XB` is rtl. */
export function textDir(lang: string): 'ltr' | 'rtl' {
  const base = lang.toLowerCase().split('-')[0] ?? '';
  return RTL.has(base) ? 'rtl' : 'ltr';
}
