// `buildDocument` (design part 10, sections 2.9, 2.11, 2.18 and 4.1): a `DocNode` tree becomes
// one self-contained HTML document for the renderer and the screen preview, and the header and
// footer become two small documents of their own. The input is untrusted at run time: every
// member is checked before it is used; a member of the wrong type, an unknown kind or a number
// that is not finite or is negative is left out. Members with a fixed set of values are looked
// up in literal tables and only the table's own constant is written. Text reaches the output
// only through `escapeHtml`, and only as element content or a double-quoted attribute value.
import {
  type BuiltDocument,
  DEFAULT_PAPER,
  type DocNode,
  PAPER_SIZES,
  type PaperSpec,
  PRINT_LIMITS,
  PrintLimitError,
  type SvgNode,
  textDir,
} from '../model.ts';
import { svgToString } from '../svg/serialize.ts';
import {
  className,
  documentCss,
  inlineDeclarations,
  marginStyle,
  num,
  type PageGeometry,
  type StyleName,
} from './css.ts';
import { escapeHtml } from './escape.ts';

export interface BuildInput {
  body: DocNode;
  header?: DocNode;
  footer?: DocNode;
  paper: PaperSpec;
  lang: string;
  title: string;
  /** `#rrggbb`; any other value is dropped. */
  accent?: string;
}

/** The document forbids itself everything but inline styles and `data:` images and fonts. */
export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";
const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">`;

const LANG_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
const ACCENT = /^#[0-9a-fA-F]{6}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Clamps of the numbers that reach the CSS, in millimetres. */
const MAX_MARGIN_MM = 100;
const MAX_SIZE_MM = 1000;
const MAX_GAP_MM = 100;
const MAX_SPACER_MM = 300;
const MAX_WEIGHT = 1000;

type Lookup<T> = Readonly<Record<string, T>>;

/** The table's own value for `key`, or undefined; never a value inherited from `Object.prototype`. */
function own<T>(table: Lookup<T>, key: unknown): T | undefined {
  return typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;
}

const ALIGN: Lookup<StyleName> = {
  start: 'align-start',
  center: 'align-center',
  end: 'align-end',
};
const KV_ALIGN: Lookup<StyleName> = { start: 'kv-start', center: 'kv-center', end: 'kv-end' };
const TEXT_STYLES: Lookup<{ tag: 'h1' | 'h2' | 'p'; style: StyleName }> = {
  title: { tag: 'h1', style: 'text-title' },
  heading: { tag: 'h2', style: 'text-heading' },
  body: { tag: 'p', style: 'text-body' },
  muted: { tag: 'p', style: 'text-muted' },
  small: { tag: 'p', style: 'text-small' },
};
const BODY_TEXT = { tag: 'p', style: 'text-body' } as const;
const MIME: Lookup<string> = {
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'image/webp': 'image/webp',
  'image/gif': 'image/gif',
};
const LANDSCAPE: Lookup<boolean> = { portrait: false, landscape: true };
const SIZES: Lookup<{ widthMm: number; heightMm: number }> = PAPER_SIZES;
const SVG_TAGS: Lookup<true> = {
  svg: true,
  g: true,
  rect: true,
  line: true,
  polyline: true,
  path: true,
  circle: true,
  text: true,
  title: true,
};
const PAGE_TOKENS: Lookup<string> = {
  '{page}': '<span class="pageNumber"></span>',
  '{pages}': '<span class="totalPages"></span>',
};

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

/** The text of a text member: a string, or nothing when the member has another type. */
const textOf = (value: unknown): string => (typeof value === 'string' ? escapeHtml(value) : '');

/** A finite, non-negative number clamped to `max`, or null. */
function size(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.min(value, max);
}

/** An array whose length is checked against `limit` before it is walked. */
function list(value: unknown, limit: keyof typeof PRINT_LIMITS = 'nodes'): unknown[] {
  if (!Array.isArray(value)) return [];
  if (value.length > PRINT_LIMITS[limit]) throw new PrintLimitError(limit, value.length);
  return value;
}

/** UTF-8 length of a string (a lone surrogate counts as the three bytes of U+FFFD). */
function utf8Bytes(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/** Decoded bytes of a base64 text that already matched `BASE64`. */
function decodedBytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor(((base64.length - padding) * 3) / 4);
}

/** Counts shared by the body, header and footer of one document. */
interface Budget {
  nodes: number;
  imageBytes: number;
}

/**
 * Draws `DocNode` trees. In `class` mode (the document) parts carry the classes of the one
 * `<style>`; in `inline` mode (header and footer) the same declarations are written as inline
 * `style` attributes, and the only classes are `pageNumber` and `totalPages`.
 */
class Writer {
  constructor(
    private readonly mode: 'class' | 'inline',
    private readonly budget: Budget,
  ) {}

  private count(): void {
    this.budget.nodes += 1;
    if (this.budget.nodes > PRINT_LIMITS.nodes) {
      throw new PrintLimitError('nodes', this.budget.nodes);
    }
  }

  /** The `class` or `style` attribute of a part; `extra` holds constants and checked numbers only. */
  private attr(names: readonly (StyleName | undefined)[], extra = ''): string {
    const kept = names.filter((n): n is StyleName => n !== undefined);
    if (this.mode === 'inline') {
      const style = [inlineDeclarations(kept), extra].filter((s) => s !== '').join('; ');
      return style === '' ? '' : ` style="${style}"`;
    }
    const cls = kept.length > 0 ? ` class="${kept.map(className).join(' ')}"` : '';
    return extra === '' ? cls : `${cls} style="${extra}"`;
  }

  node(value: unknown, depth: number): string {
    if (depth > PRINT_LIMITS.depth) throw new PrintLimitError('depth', depth);
    const n = fields(value);
    if (!n) return '';
    this.count();
    switch (n.kind) {
      case 'text':
        return this.text(n);
      case 'field':
        return `<div${this.attr(['field'])}><div${this.attr(['field-label'])}>${textOf(n.label)}</div><div${this.attr(['field-value'])}>${textOf(n.value)}</div></div>`;
      case 'table':
        return this.table(n);
      case 'stack':
        return `<div${this.attr(['stack'])}>${this.children(n.children, depth)}</div>`;
      case 'row':
        return this.row(n, depth);
      case 'divider':
        return `<hr${this.attr(['divider'])}>`;
      case 'columns':
        return this.columns(n, depth);
      case 'keyValues':
        return this.keyValues(n);
      case 'image':
        return this.image(n);
      case 'svg':
        return this.svg(n);
      case 'spacer': {
        const mm = size(n.mm, MAX_SPACER_MM);
        return mm === null ? '' : `<div${this.attr(['spacer'], `block-size: ${num(mm)}mm`)}></div>`;
      }
      case 'pageBreak':
        return `<div${this.attr(['page-break'])}></div>`;
      case 'pageNumber':
        return this.pageNumber(n);
      default:
        return '';
    }
  }

  private children(value: unknown, depth: number): string {
    let out = '';
    for (const child of list(value)) out += this.node(child, depth + 1);
    return out;
  }

  private text(n: Fields): string {
    const style = own(TEXT_STYLES, n.style) ?? BODY_TEXT;
    const names = ['text', style.style, own(ALIGN, n.align), n.bold === true ? 'bold' : undefined];
    return `<${style.tag}${this.attr(names as (StyleName | undefined)[])}>${textOf(n.text)}</${style.tag}>`;
  }

  private table(n: Fields): string {
    const columns = list(n.columns);
    const rows = list(n.rows, 'tableRows');
    const foot = list(n.foot, 'tableRows');
    if (rows.length + foot.length > PRINT_LIMITS.tableRows) {
      throw new PrintLimitError('tableRows', rows.length + foot.length);
    }
    const bodyRows = rows.filter(Array.isArray);
    const footRows = foot.filter(Array.isArray);
    let bytes = 0;
    const add = (cell: unknown) => {
      if (typeof cell === 'string') bytes += utf8Bytes(cell);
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
    const alignOf = (i: number) => own(ALIGN, aligns[i]);
    let out = `<table${this.attr(['table'])}>`;
    out += this.colgroup(n.widths, width);
    if (n.header !== false && columns.length > 0) {
      out += `<thead><tr${this.attr(['table-row'])}>`;
      columns.forEach((c, i) => {
        out += `<th${this.attr(['table-head', alignOf(i)])}>${textOf(c)}</th>`;
      });
      out += '</tr></thead>';
    }
    const line = (cells: unknown[], part: 'table-cell' | 'table-foot') => {
      let tr = `<tr${this.attr(['table-row'])}>`;
      cells.forEach((c, i) => {
        tr += `<td${this.attr([part, alignOf(i)])}>${textOf(c)}</td>`;
      });
      return `${tr}</tr>`;
    };
    out += '<tbody>';
    for (const r of bodyRows) out += line(r, 'table-cell');
    out += '</tbody>';
    if (footRows.length > 0) {
      out += '<tfoot>';
      for (const r of footRows) out += line(r, 'table-foot');
      out += '</tfoot>';
    }
    return `${out}</table>`;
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
      w === null ? '<col>' : `<col${this.attr([], `inline-size: ${num((w / total) * 100)}%`)}>`,
    );
    return `<colgroup>${cols.join('')}</colgroup>`;
  }

  private row(n: Fields, depth: number): string {
    const gap = size(n.gapMm, MAX_GAP_MM);
    let inner = '';
    for (const child of list(n.children)) {
      const drawn = this.node(child, depth + 1);
      if (drawn !== '') inner += `<div${this.attr(['row-item'])}>${drawn}</div>`;
    }
    return `<div${this.attr(['row'], gap === null ? '' : `column-gap: ${num(gap)}mm`)}>${inner}</div>`;
  }

  private columns(n: Fields, depth: number): string {
    const widths = Array.isArray(n.widths) ? n.widths : [];
    let inner = '';
    list(n.children).forEach((child, i) => {
      const w = size(widths[i], MAX_WEIGHT);
      const flex = w !== null && w > 0 ? `flex: ${num(w)} 1 0%` : '';
      inner += `<div${this.attr(['column'], flex)}>${this.node(child, depth + 1)}</div>`;
    });
    return `<div${this.attr(['columns'])}>${inner}</div>`;
  }

  private keyValues(n: Fields): string {
    let rows = '';
    for (const raw of list(n.rows, 'tableRows')) {
      const r = fields(raw);
      if (!r) continue;
      const strong = r.strong === true ? 'kv-strong' : undefined;
      rows += `<tr${this.attr(['table-row'])}><th${this.attr(['kv-label', strong])} scope="row">${textOf(r.label)}</th><td${this.attr(['kv-value', strong])}>${textOf(r.value)}</td></tr>`;
    }
    const align = own(KV_ALIGN, n.align) ?? 'kv-start';
    return `<table${this.attr(['kv-table', align])}><tbody>${rows}</tbody></table>`;
  }

  /** The `data:` address of an image, or null when its type or its base64 is not acceptable. */
  private imageSource(value: unknown): string | null {
    const data = fields(value);
    if (!data) return null;
    const mime = own(MIME, data.mime);
    const base64 = data.base64;
    if (!mime || typeof base64 !== 'string' || base64 === '' || !BASE64.test(base64)) return null;
    this.budget.imageBytes += decodedBytes(base64);
    if (this.budget.imageBytes > PRINT_LIMITS.imageBytes) {
      throw new PrintLimitError('imageBytes', this.budget.imageBytes);
    }
    return `data:${mime};base64,${base64}`;
  }

  private image(n: Fields): string {
    const align = own(ALIGN, n.align);
    const src = this.imageSource(n.data);
    if (src === null) {
      return `<div${this.attr(['image', 'image-alt', align])}>${textOf(n.alt)}</div>`;
    }
    const w = size(n.widthMm, MAX_SIZE_MM);
    const h = size(n.heightMm, MAX_SIZE_MM);
    const dims = [
      w === null ? '' : `inline-size: ${num(w)}mm`,
      h === null ? '' : `block-size: ${num(h)}mm`,
    ]
      .filter((s) => s !== '')
      .join('; ');
    return `<div${this.attr(['image', align])}><img${this.attr(['img'], dims)} src="${src}" alt="${textOf(n.alt)}"></div>`;
  }

  /** Counts the svg nodes `svgToString` would write against the document's node limit. */
  private countSvg(value: unknown, depth: number): void {
    const n = fields(value);
    if (!n || own(SVG_TAGS, n.tag) === undefined || depth > PRINT_LIMITS.depth) return;
    this.count();
    for (const child of list(n.children)) this.countSvg(child, depth + 1);
  }

  private svg(n: Fields): string {
    const root = fields(n.node);
    if (root?.tag !== 'svg') return '';
    this.countSvg(root, 1);
    const attrs: Record<string, string | number> = {};
    const given = fields(root.attrs) ?? {};
    for (const [name, value] of Object.entries(given)) {
      if (name === 'role' || name === 'aria-label') continue;
      if (typeof value === 'string' || typeof value === 'number') attrs[name] = value;
    }
    const w = size(n.widthMm, MAX_SIZE_MM);
    const h = size(n.heightMm, MAX_SIZE_MM);
    if (w !== null) attrs.width = `${num(w)}mm`;
    if (h !== null) attrs.height = `${num(h)}mm`;
    const drawn = svgToString({ ...(root as unknown as SvgNode), attrs });
    if (!drawn.startsWith('<svg')) return '';
    const label = `<svg role="img" aria-label="${textOf(n.alt)}"${this.attr(['svg-drawing'])}`;
    return `<div${this.attr(['svg'])}>${label}${drawn.slice('<svg'.length)}</div>`;
  }

  /** `{page}` and `{pages}` become the spans the renderer fills; the rest is escaped text. */
  private pageNumber(n: Fields): string {
    const text = typeof n.text === 'string' ? n.text : '';
    const inner = text
      .split(/(\{pages\}|\{page\})/)
      .map((part) => own(PAGE_TOKENS, part) ?? escapeHtml(part))
      .join('');
    return `<div${this.attr(['page-number'])}>${inner}</div>`;
  }
}

function paperOf(value: unknown): BuiltDocument['paper'] {
  const p = fields(value) ?? {};
  const dims = own(SIZES, p.size) ?? PAPER_SIZES[DEFAULT_PAPER.size];
  const m = fields(p.marginsMm) ?? {};
  const d = DEFAULT_PAPER.marginsMm;
  const margin = (v: unknown, fallback: number) => size(v, MAX_MARGIN_MM) ?? fallback;
  return {
    widthMm: dims.widthMm,
    heightMm: dims.heightMm,
    marginsMm: {
      top: margin(m.top, d.top),
      end: margin(m.end, d.end),
      bottom: margin(m.bottom, d.bottom),
      start: margin(m.start, d.start),
    },
    landscape: own(LANDSCAPE, p.orientation) ?? false,
  };
}

/**
 * A header or footer. Chromium puts it into a page of its own and drops its `<html>` and `<body>`
 * tags there, with every attribute on them: so the margins, the font, the colours, the language and
 * the direction stand on the one `<div>` inside, which stays.
 */
function marginDocument(
  drawn: string,
  lang: string,
  dir: 'ltr' | 'rtl',
  geometry: PageGeometry,
): string | null {
  if (drawn === '') return null;
  return [
    '<!doctype html>',
    `<html lang="${escapeHtml(lang)}" dir="${dir}">`,
    `<head><meta charset="utf-8">${CSP_META}</head>`,
    '<body style="margin: 0">',
    `<div lang="${escapeHtml(lang)}" dir="${dir}" style="${marginStyle(geometry)}">${drawn}</div>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/**
 * The document, its header and footer documents (or null), the paper and the direction.
 * Throws `PrintLimitError` when the trees go over `PRINT_LIMITS` (`nodes`, `depth`,
 * `imageBytes`, `tableTextBytes`, `tableRows`).
 */
export function buildDocument(input: BuildInput): BuiltDocument {
  const src = fields(input) ?? {};
  const lang = typeof src.lang === 'string' && LANG_TAG.test(src.lang) ? src.lang : 'en';
  const dir = textDir(lang);
  const accent =
    typeof src.accent === 'string' && ACCENT.test(src.accent) ? src.accent.toLowerCase() : null;
  const paper = paperOf(src.paper);
  const geometry: PageGeometry = {
    pageWidthMm: paper.landscape ? paper.heightMm : paper.widthMm,
    pageHeightMm: paper.landscape ? paper.widthMm : paper.heightMm,
    margins: paper.marginsMm,
    dir,
    accent,
  };
  const budget: Budget = { nodes: 0, imageBytes: 0 };
  const body = new Writer('class', budget).node(src.body, 1);
  const margin = new Writer('inline', budget);
  const header = src.header === undefined ? '' : margin.node(src.header, 1);
  const footer = src.footer === undefined ? '' : margin.node(src.footer, 1);

  const html = [
    '<!doctype html>',
    `<html lang="${escapeHtml(lang)}" dir="${dir}">`,
    '<head>',
    '<meta charset="utf-8">',
    CSP_META,
    `<title>${textOf(src.title)}</title>`,
    `<style>\n${documentCss(geometry)}\n</style>`,
    '</head>',
    `<body>${body}</body>`,
    '</html>',
    '',
  ].join('\n');

  return {
    html,
    headerHtml: marginDocument(header, lang, dir, geometry),
    footerHtml: marginDocument(footer, lang, dir, geometry),
    paper,
    dir,
  };
}
