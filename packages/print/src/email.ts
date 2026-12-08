// `buildEmail` (design part 10, sections 2.9 and 4.1): a `DocNode` tree becomes the HTML an e-mail
// client reads and a plain-text version of the same tree. Both are pure strings with no address
// of any kind: no link, no stylesheet, no script; an image is a `data:` address under the rule of
// `buildDocument`. The input is untrusted at run time: every member is checked before it is
// used and a member of the wrong type, an unknown kind or a number that is not finite or is
// negative is left out. Members with a fixed set of values are looked up in literal tables and
// only the table's own constant is written. Text reaches the HTML only through `escapeHtml` of
// ./html/escape.ts, and only as element content or a double-quoted attribute value; the style
// attributes are constants and whole numbers. The layout is tables with inline styles (no
// `<style>`, no class); direction is `dir` on `<html>` and on every table, alignment is only
// `text-align: start | center | end`.
import { escapeHtml, withoutForbidden } from './html/escape.ts';
import { type DocNode, PRINT_LIMITS, PrintLimitError, textDir } from './model.ts';

export interface EmailInput {
  body: DocNode;
  lang: string;
  /** A hidden first line that mail clients show beside the subject. */
  preheader?: string;
}

export interface BuiltEmail {
  html: string;
  text: string;
}

const LANG_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** The width of the e-mail in pixels, and the clamps of the numbers that reach a style. */
const WIDTH_PX = 600;
const MAX_SIZE_MM = 1000;
const MAX_GAP_MM = 100;
const MAX_SPACER_MM = 300;
const MAX_WEIGHT = 1000;
const PX_PER_MM = 96 / 25.4;

type Lookup<T> = Readonly<Record<string, T>>;

/** The table's own value for `key`, or undefined; never a value inherited from `Object.prototype`. */
function own<T>(table: Lookup<T>, key: unknown): T | undefined {
  return typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;
}

const FONT = "'Noto Sans', 'Noto Sans Arabic', Arial, sans-serif";
const TEXT_BASE = 'margin: 0 0 8px; line-height: 1.5; white-space: pre-line; word-wrap: break-word';

const ALIGN: Lookup<string> = {
  start: 'text-align: start',
  center: 'text-align: center',
  end: 'text-align: end',
};
const TEXT_STYLES: Lookup<{ tag: 'h1' | 'h2' | 'p'; css: string }> = {
  title: {
    tag: 'h1',
    css: 'margin: 0 0 12px; font-size: 22px; line-height: 1.3; font-weight: 700; color: #111827; white-space: pre-line; word-wrap: break-word',
  },
  heading: {
    tag: 'h2',
    css: 'margin: 12px 0 6px; font-size: 16px; line-height: 1.4; font-weight: 700; color: #111827; white-space: pre-line; word-wrap: break-word',
  },
  body: { tag: 'p', css: `${TEXT_BASE}; font-size: 14px` },
  muted: { tag: 'p', css: `${TEXT_BASE}; font-size: 14px; color: #6b7280` },
  small: { tag: 'p', css: `${TEXT_BASE}; font-size: 12px; color: #4b5563` },
};
const BODY_TEXT = TEXT_STYLES.body as { tag: 'p'; css: string };
const MIME: Lookup<string> = {
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'image/webp': 'image/webp',
  'image/gif': 'image/gif',
};

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

/** The escaped text of a text member: a string, or nothing when the member has another type. */
const htmlText = (value: unknown): string => (typeof value === 'string' ? escapeHtml(value) : '');
/** The text of a text member for the plain-text version, without the characters HTML forbids. */
const plainText = (value: unknown): string =>
  typeof value === 'string' ? withoutForbidden(value) : '';

/** A finite, non-negative number clamped to `max`, or null. */
function size(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.min(value, max);
}

/** Millimetres as a whole number of pixels. */
const px = (mm: number): number => Math.round(mm * PX_PER_MM);

/** A percentage with at most two decimals. */
const percent = (part: number, total: number): string =>
  String(Math.round((part / total) * 10000) / 100);

/** An array whose length is checked against `limit` before it is walked. */
function list(value: unknown, limit: keyof typeof PRINT_LIMITS = 'nodes'): unknown[] {
  if (!Array.isArray(value)) return [];
  if (value.length > PRINT_LIMITS[limit]) throw new PrintLimitError(limit, value.length);
  return value;
}

/** Decoded bytes of a base64 text that already matched `BASE64`. */
function decodedBytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor(((base64.length - padding) * 3) / 4);
}

/** One drawn node: its HTML and its plain text (an empty text draws no block). */
interface Drawn {
  html: string;
  text: string;
}
const NOTHING: Drawn = { html: '', text: '' };

/** Blocks of plain text with a blank line between them. */
const blocks = (parts: string[]): string => parts.filter((p) => p !== '').join('\n\n');

class Writer {
  private nodes = 0;
  private imageBytes = 0;

  constructor(private readonly dir: 'ltr' | 'rtl') {}

  private count(): void {
    this.nodes += 1;
    if (this.nodes > PRINT_LIMITS.nodes) throw new PrintLimitError('nodes', this.nodes);
  }

  /** A layout table: presentation role, the direction, no spacing of its own. */
  private layout(style: string, inner: string): string {
    return `<table role="presentation" dir="${this.dir}" width="100%" cellpadding="0" cellspacing="0" border="0" style="${style}">${inner}</table>`;
  }

  /** A data table: the same without the presentation role, so a reader still sees its rows. */
  private data(style: string, inner: string): string {
    return `<table dir="${this.dir}" width="100%" cellpadding="0" cellspacing="0" border="0" style="${style}">${inner}</table>`;
  }

  /** The whole document around the drawn body: the hidden preheader and the fixed-width card. */
  page(lang: string, preheader: string | null, body: string): string {
    const hidden =
      preheader === null
        ? ''
        : `<div style="display: none; max-height: 0; overflow: hidden; opacity: 0; font-size: 1px; line-height: 1px; color: #f3f4f6">${preheader}</div>`;
    const inner = `<tr><td style="padding: 24px; font-family: ${FONT}; font-size: 14px; line-height: 1.5; color: #111827; text-align: start">${body}</td></tr>`;
    const card = `<table role="presentation" dir="${this.dir}" width="${WIDTH_PX}" cellpadding="0" cellspacing="0" border="0" style="width: ${WIDTH_PX}px; max-width: 100%; margin: 0 auto; background-color: #ffffff">${inner}</table>`;
    const outer = this.layout(
      'width: 100%; background-color: #f3f4f6',
      `<tr><td style="padding: 16px 8px">${card}</td></tr>`,
    );
    return [
      '<!doctype html>',
      `<html lang="${escapeHtml(lang)}" dir="${this.dir}">`,
      '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light"></head>',
      `<body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: ${FONT}">${hidden}${outer}</body>`,
      '</html>',
      '',
    ].join('\n');
  }

  node(value: unknown, depth: number): Drawn {
    if (depth > PRINT_LIMITS.depth) throw new PrintLimitError('depth', depth);
    const n = fields(value);
    if (!n) return NOTHING;
    this.count();
    switch (n.kind) {
      case 'text':
        return this.text(n);
      case 'field':
        return this.field(n);
      case 'table':
        return this.table(n);
      case 'stack':
        return this.stack(n, depth);
      case 'row':
        return this.cells(n, depth, false);
      case 'columns':
        return this.cells(n, depth, true);
      case 'divider':
        return {
          html: '<hr style="border: 0; border-top: 1px solid #d1d5db; margin: 12px 0">',
          text: '---',
        };
      case 'keyValues':
        return this.keyValues(n);
      case 'image':
        return this.image(n);
      case 'svg': {
        const alt = htmlText(n.alt);
        return {
          html: `<div style="margin: 0 0 8px; color: #6b7280; font-style: italic">${alt}</div>`,
          text: plainText(n.alt),
        };
      }
      case 'spacer': {
        const h = size(n.mm, MAX_SPACER_MM);
        return h === null
          ? NOTHING
          : {
              html: `<div style="height: ${px(h)}px; line-height: ${px(h)}px; font-size: 1px">&nbsp;</div>`,
              text: '',
            };
      }
      default:
        // `pageBreak` and `pageNumber` mean nothing in an e-mail; an unknown kind is left out.
        return NOTHING;
    }
  }

  private children(value: unknown, depth: number): Drawn[] {
    return list(value).map((child) => this.node(child, depth + 1));
  }

  private stack(n: Fields, depth: number): Drawn {
    const parts = this.children(n.children, depth);
    return { html: parts.map((p) => p.html).join(''), text: blocks(parts.map((p) => p.text)) };
  }

  private text(n: Fields): Drawn {
    const style = own(TEXT_STYLES, n.style) ?? BODY_TEXT;
    const align = own(ALIGN, n.align) ?? ALIGN.start;
    const bold = n.bold === true ? '; font-weight: 700' : '';
    return {
      html: `<${style.tag} style="${style.css}${bold}; ${align}">${htmlText(n.text)}</${style.tag}>`,
      text: plainText(n.text),
    };
  }

  private field(n: Fields): Drawn {
    const cell = 'padding: 0 0 6px; vertical-align: top; text-align: start; word-wrap: break-word';
    const label = `<td width="35%" style="${cell}; width: 35%; color: #4b5563">${htmlText(n.label)}</td>`;
    const value = `<td style="${cell}; white-space: pre-line">${htmlText(n.value)}</td>`;
    return {
      html: this.layout('width: 100%', `<tr>${label}${value}</tr>`),
      text: `${plainText(n.label)}: ${plainText(n.value)}`,
    };
  }

  private table(n: Fields): Drawn {
    const columns = list(n.columns);
    const rows = list(n.rows, 'tableRows');
    const foot = list(n.foot, 'tableRows');
    if (rows.length + foot.length > PRINT_LIMITS.tableRows) {
      throw new PrintLimitError('tableRows', rows.length + foot.length);
    }
    const bodyRows = rows.filter(Array.isArray);
    const footRows = foot.filter(Array.isArray);
    const encoder = new TextEncoder();
    let bytes = 0;
    const add = (cell: unknown) => {
      if (typeof cell === 'string') bytes += encoder.encode(cell).length;
    };
    for (const c of columns) add(c);
    for (const r of [...bodyRows, ...footRows]) {
      for (const c of list(r)) add(c);
      if (bytes > PRINT_LIMITS.tableTextBytes) break;
    }
    if (bytes > PRINT_LIMITS.tableTextBytes) throw new PrintLimitError('tableTextBytes', bytes);

    const width = Math.max(
      columns.length,
      ...bodyRows.map((r) => r.length),
      ...footRows.map((r) => r.length),
    );
    const aligns = Array.isArray(n.align) ? n.align : [];
    const alignOf = (i: number) => own(ALIGN, aligns[i]) ?? ALIGN.start;
    const cellCss =
      'padding: 6px 8px; vertical-align: top; white-space: pre-line; word-wrap: break-word';
    const textRows: string[] = [];

    let html = this.colgroup(n.widths, width);
    if (n.header !== false && columns.length > 0) {
      html += '<thead><tr>';
      columns.forEach((c, i) => {
        html += `<th scope="col" style="padding: 6px 8px; vertical-align: bottom; font-weight: 700; border-bottom: 2px solid #111827; ${alignOf(i)}">${htmlText(c)}</th>`;
      });
      html += '</tr></thead>';
      textRows.push(columns.map(plainText).join(' | '));
    }
    const line = (cells: unknown[], extra: string) => {
      textRows.push(cells.map(plainText).join(' | '));
      let tr = '<tr>';
      cells.forEach((c, i) => {
        tr += `<td style="${cellCss}; ${extra}; ${alignOf(i)}">${htmlText(c)}</td>`;
      });
      return `${tr}</tr>`;
    };
    html += '<tbody>';
    for (const r of bodyRows) html += line(list(r), 'border-bottom: 1px solid #e5e7eb');
    html += '</tbody>';
    if (footRows.length > 0) {
      html += '<tfoot>';
      for (const r of footRows)
        html += line(list(r), 'font-weight: 700; border-top: 2px solid #111827');
      html += '</tfoot>';
    }
    return {
      html: this.data(
        'width: 100%; border-collapse: collapse; margin: 0 0 12px; font-size: 13px',
        html,
      ),
      text: textRows.join('\n'),
    };
  }

  /** Relative column widths as percentages; an entry that is not a positive finite number is left out. */
  private colgroup(value: unknown, width: number): string {
    if (!Array.isArray(value)) return '';
    const weights = value.slice(0, width).map((w) => {
      const s = size(w, MAX_WEIGHT);
      return s !== null && s > 0 ? s : null;
    });
    const total = weights.reduce<number>((sum, w) => sum + (w ?? 0), 0);
    if (total <= 0) return '';
    const cols = weights.map((w) =>
      w === null ? '<col>' : `<col style="width: ${percent(w, total)}%">`,
    );
    return `<colgroup>${cols.join('')}</colgroup>`;
  }

  /** A `row` (equal cells) or `columns` (cells of relative widths): one table row of cells. */
  private cells(n: Fields, depth: number, weighted: boolean): Drawn {
    const widths = Array.isArray(n.widths) ? n.widths : [];
    const gap = weighted ? null : size(n.gapMm, MAX_GAP_MM);
    const parts = this.children(n.children, depth).map((drawn, i) => ({ drawn, i }));
    const shown = parts.filter((p) => p.drawn.html !== '');
    const weightOf = (i: number): number => {
      const w = weighted ? size(widths[i], MAX_WEIGHT) : null;
      return w !== null && w > 0 ? w : 1;
    };
    const total = shown.reduce((sum, p) => sum + weightOf(p.i), 0);
    const space = gap === null ? 8 : Math.round(px(gap) / 2);
    let html = '';
    for (const { drawn, i } of shown) {
      const w = percent(weightOf(i), total);
      html += `<td width="${w}%" style="width: ${w}%; padding: 0 ${space}px; vertical-align: top; text-align: start">${drawn.html}</td>`;
    }
    return {
      html: html === '' ? '' : this.layout('width: 100%; margin: 0 0 8px', `<tr>${html}</tr>`),
      text: blocks(shown.map((p) => p.drawn.text)),
    };
  }

  private keyValues(n: Fields): Drawn {
    let rows = '';
    const lines: string[] = [];
    for (const raw of list(n.rows, 'tableRows')) {
      const r = fields(raw);
      if (!r) continue;
      const strong = r.strong === true ? '; font-weight: 700; color: #111827' : '';
      rows += `<tr><th scope="row" style="padding: 3px 0; padding-inline-end: 12px; color: #4b5563; font-weight: 400; vertical-align: top; text-align: start${strong}">${htmlText(r.label)}</th><td style="padding: 3px 0; vertical-align: top; text-align: end; white-space: pre-line; word-wrap: break-word${strong}">${htmlText(r.value)}</td></tr>`;
      lines.push(`${plainText(r.label)}: ${plainText(r.value)}`);
    }
    const place = own(KV_PLACE, n.align) ?? KV_PLACE.start;
    return {
      html: `<table dir="${this.dir}" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse; margin: 0 0 12px; font-size: 14px; ${place}"><tbody>${rows}</tbody></table>`,
      text: lines.join('\n'),
    };
  }

  /** The `data:` address of an image, or null when its type or its base64 is not acceptable. */
  private imageSource(value: unknown): string | null {
    const data = fields(value);
    if (!data) return null;
    const mime = own(MIME, data.mime);
    const base64 = data.base64;
    if (!mime || typeof base64 !== 'string' || base64 === '' || !BASE64.test(base64)) return null;
    this.imageBytes += decodedBytes(base64);
    if (this.imageBytes > PRINT_LIMITS.imageBytes) {
      throw new PrintLimitError('imageBytes', this.imageBytes);
    }
    return `data:${mime};base64,${base64}`;
  }

  private image(n: Fields): Drawn {
    const align = own(ALIGN, n.align) ?? ALIGN.start;
    const src = this.imageSource(n.data);
    const text = plainText(n.alt);
    if (src === null) {
      return {
        html: `<div style="margin: 0 0 8px; color: #6b7280; font-style: italic; ${align}">${htmlText(n.alt)}</div>`,
        text,
      };
    }
    const w = size(n.widthMm, MAX_SIZE_MM);
    const h = size(n.heightMm, MAX_SIZE_MM);
    const dims = [
      w === null ? '' : `width: ${Math.min(px(w), WIDTH_PX)}px`,
      h === null ? 'height: auto' : `height: ${px(h)}px`,
    ]
      .filter((s) => s !== '')
      .join('; ');
    return {
      html: `<div style="margin: 0 0 8px; ${align}"><img src="${src}" alt="${htmlText(n.alt)}" style="display: inline-block; border: 0; max-width: 100%; ${dims}"></div>`,
      text,
    };
  }
}

const KV_PLACE: Lookup<string> = {
  start: 'margin-inline: 0 auto',
  center: 'margin-inline: auto',
  end: 'margin-inline: auto 0',
};

/**
 * The e-mail's HTML and plain text. Throws `PrintLimitError` when the tree goes over
 * `PRINT_LIMITS` (`nodes`, `depth`, `imageBytes`, `tableTextBytes`, `tableRows`).
 */
export function buildEmail(input: EmailInput): BuiltEmail {
  const src = fields(input) ?? {};
  const lang = typeof src.lang === 'string' && LANG_TAG.test(src.lang) ? src.lang : 'en';
  const writer = new Writer(textDir(lang));
  const drawn = writer.node(src.body, 1);
  const preheader = typeof src.preheader === 'string' ? escapeHtml(src.preheader) : null;
  const text = drawn.text === '' ? '' : `${drawn.text}\n`;
  return { html: writer.page(lang, preheader, drawn.html), text };
}
