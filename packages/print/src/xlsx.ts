// `buildXlsx` (design part 10, sections 2.26 and 4.1): a workbook as an `.xlsx` file, written by
// hand over `fflate`. The file is a zip of a few XML parts. A cell is never a formula: strings
// are inline strings (even when they start with `=`, `+`, `-` or `@`), there is no `<f>` element
// and no shared-string table. Every text reaches the XML only through `xmlText`, which drops the
// characters XML 1.0 forbids and escapes the markup characters; no part name, relationship
// target or style index is made from input (they come from the position of a sheet or from a
// table the writer builds itself).
import { strToU8, zipSync } from 'fflate';
import { PRINT_LIMITS, PrintLimitError, type XlsxSheet } from './model.ts';

/** Characters of a text cell (the limit of Excel). */
const MAX_CELL_CHARS = 32767;
/** Columns of a sheet (`A` to `XFD`, the limit of Excel). */
const MAX_COLUMNS = 16384;
const MAX_WIDTH = 255;
const MAX_DIGITS = 6;
/** Distinct money formats a workbook may hold; more fall back to the format without a currency. */
const MAX_MONEY_FORMATS = 200;
/** The first day Excel's date numbers are exact for (1900-03-01 is day 61) and the last it can show. */
const FIRST_SERIAL = 61;
const LAST_SERIAL = 2958465;

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** A character XML 1.0 does not allow: C0 controls but tab, LF and CR; U+FFFE; U+FFFF; lone surrogates. */
function withoutXmlForbidden(text: string): string {
  let out = '';
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    let drop = (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code >= 0xfffe;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        i += 1;
        continue;
      }
      drop = true;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      drop = true;
    }
    if (drop) {
      out += text.slice(from, i);
      from = i + 1;
    }
  }
  return from === 0 ? text : out + text.slice(from);
}

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
  '\t': '&#9;',
  '\n': '&#10;',
  '\r': '&#13;',
};

/** Text for element content or a double-quoted attribute: line ends and tabs survive as references. */
const xmlText = (text: string): string =>
  text.replace(/[&<>"'\t\n\r]/g, (c) => XML_ESCAPES[c] ?? '');

/** A cell text: clean, then cut at the limit of a cell without splitting a surrogate pair. */
function cellText(value: string): string {
  const clean = withoutXmlForbidden(value);
  if (clean.length <= MAX_CELL_CHARS) return clean;
  const high = clean.charCodeAt(MAX_CELL_CHARS - 1);
  return clean.slice(0, high >= 0xd800 && high <= 0xdbff ? MAX_CELL_CHARS - 1 : MAX_CELL_CHARS);
}

const SHEET_NAME_FORBIDDEN = /[[\]:*?/\\]/g;

/** A sheet name: clean, the seven characters replaced, line ends as spaces, cut, no edge apostrophe. */
function cleanSheetName(raw: unknown): string {
  const text = typeof raw === 'string' ? withoutXmlForbidden(raw) : '';
  const named = text.replace(SHEET_NAME_FORBIDDEN, '_').replace(/[\t\n\r]/g, ' ');
  return cutName(named).replace(/^'|'$/g, '_');
}

/** At most `PRINT_LIMITS.xlsxSheetName` characters, never ending in half a surrogate pair. */
function cutName(name: string): string {
  const max = PRINT_LIMITS.xlsxSheetName;
  if (name.length <= max) return name;
  const high = name.charCodeAt(max - 1);
  return name.slice(0, high >= 0xd800 && high <= 0xdbff ? max - 1 : max);
}

/** Names unique without regard to case (as Excel compares them) and within 31 characters. */
function sheetNames(sheets: readonly unknown[]): string[] {
  const used = new Set<string>();
  return sheets.map((sheet, index) => {
    const given = fields(sheet)?.name;
    let name = cleanSheetName(given);
    if (name.trim() === '') name = `Sheet${index + 1}`;
    let candidate = name;
    for (let n = 2; used.has(candidate.toLowerCase()); n += 1) {
      const suffix = ` (${n})`;
      candidate = cutName(name).slice(0, PRINT_LIMITS.xlsxSheetName - suffix.length) + suffix;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Fields)
    : null;
}

/** `A`, `B`, ... `Z`, `AA`, ... for a zero-based column index. */
function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** The cell styles of the workbook: `cellXfs` of styles.xml, and the formats they refer to. */
class Styles {
  static readonly DEFAULT = 0;
  static readonly HEADER = 1;
  static readonly DATE = 2;
  private static readonly FIRST_MONEY = 3;
  private static readonly FIRST_FORMAT_ID = 165;
  /** Key `digits|currency` to the index of its `cellXfs` entry. */
  private readonly money = new Map<string, number>();
  private readonly formats: string[] = [];

  /** The style index of a money cell of `digits` decimals and a currency code ('' for none). */
  moneyStyle(digits: number, currency: string): number {
    let code = currency;
    let key = `${digits}|${code}`;
    let found = this.money.get(key);
    if (found !== undefined) return found;
    if (this.money.size >= MAX_MONEY_FORMATS && code !== '') {
      code = '';
      key = `${digits}|`;
      found = this.money.get(key);
      if (found !== undefined) return found;
    }
    const base = digits === 0 ? '#,##0' : `#,##0.${'0'.repeat(digits)}`;
    this.formats.push(code === '' ? base : `${base} "${code}"`);
    const index = Styles.FIRST_MONEY + this.money.size;
    this.money.set(key, index);
    return index;
  }

  xml(): string {
    const numFmts = [
      '<numFmt numFmtId="164" formatCode="yyyy-mm-dd"/>',
      ...this.formats.map(
        (code, i) =>
          `<numFmt numFmtId="${Styles.FIRST_FORMAT_ID + i}" formatCode="${xmlText(code)}"/>`,
      ),
    ];
    const xfs = [
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
      ...this.formats.map(
        (_, i) =>
          `<xf numFmtId="${Styles.FIRST_FORMAT_ID + i}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
      ),
    ];
    return (
      `${XML_HEAD}<styleSheet xmlns="${NS_MAIN}">` +
      `<numFmts count="${numFmts.length}">${numFmts.join('')}</numFmts>` +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>'
    );
  }
}

/** The serial day number of `YYYY-MM-DD`, or null when it is not a real date Excel can show exactly. */
function dateSerial(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  const serial = Math.round((date.getTime() - Date.UTC(1899, 11, 30)) / 86400000);
  return serial >= FIRST_SERIAL && serial <= LAST_SERIAL ? serial : null;
}

/** The exact decimal of a count of minor units, made from the integer (never by division). */
function minorDecimal(minor: number, digits: number): string {
  const whole = BigInt(Math.round(minor));
  const sign = whole < 0n ? '-' : '';
  const s = (whole < 0n ? -whole : whole).toString().padStart(digits + 1, '0');
  return digits === 0 ? sign + s : `${sign}${s.slice(0, -digits)}.${s.slice(-digits)}`;
}

/** `digits` of a money cell as a whole number from 0 to 6; a value that is no number counts as 2. */
function digitsOf(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return 2;
  return Math.min(MAX_DIGITS, Math.max(0, Math.trunc(value)));
}

const inline = (ref: string, style: number, text: string): string =>
  `<c r="${ref}"${style === 0 ? '' : ` s="${style}"`} t="inlineStr"><is><t xml:space="preserve">${xmlText(cellText(text))}</t></is></c>`;

/** One `<c>` element, or '' for an empty cell. */
function cellXml(cell: unknown, ref: string, styles: Styles): string {
  if (typeof cell === 'string') return inline(ref, Styles.DEFAULT, cell);
  if (typeof cell === 'number')
    return Number.isFinite(cell) ? `<c r="${ref}"><v>${cell}</v></c>` : '';
  if (typeof cell === 'boolean') return `<c r="${ref}" t="b"><v>${cell ? 1 : 0}</v></c>`;
  const o = fields(cell);
  if (!o) return '';
  if (typeof o.date === 'string') {
    const serial = dateSerial(o.date);
    return serial === null
      ? inline(ref, Styles.DEFAULT, o.date)
      : `<c r="${ref}" s="${Styles.DATE}"><v>${serial}</v></c>`;
  }
  if (typeof o.money === 'number' && Number.isFinite(o.money)) {
    const digits = digitsOf(o.digits);
    const currency =
      typeof o.currency === 'string' && /^[A-Z]{3}$/.test(o.currency) ? o.currency : '';
    return `<c r="${ref}" s="${styles.moneyStyle(digits, currency)}"><v>${minorDecimal(o.money, digits)}</v></c>`;
  }
  return '';
}

function sheetXml(sheet: unknown, styles: Styles): string {
  const s = fields(sheet) ?? {};
  const columns = (Array.isArray(s.columns) ? s.columns : []).slice(0, MAX_COLUMNS);
  const rows: unknown[] = Array.isArray(s.rows) ? s.rows : [];

  let cols = '';
  columns.forEach((c, i) => {
    const w = fields(c)?.width;
    if (typeof w === 'number' && Number.isFinite(w) && w > 0) {
      cols += `<col min="${i + 1}" max="${i + 1}" width="${Math.min(w, MAX_WIDTH)}" customWidth="1"/>`;
    }
  });

  let data = '';
  if (columns.length > 0) {
    const cells = columns.map((c, i) => {
      const title = fields(c)?.title;
      return typeof title === 'string' ? inline(`${columnName(i)}1`, Styles.HEADER, title) : '';
    });
    data += `<row r="1">${cells.join('')}</row>`;
  }
  rows.forEach((row, index) => {
    const r = index + 2;
    const cells = Array.isArray(row) ? row.slice(0, MAX_COLUMNS) : [];
    let out = '';
    for (let i = 0; i < cells.length; i += 1)
      out += cellXml(cells[i], `${columnName(i)}${r}`, styles);
    if (out !== '') data += `<row r="${r}">${out}</row>`;
  });

  return (
    `${XML_HEAD}<worksheet xmlns="${NS_MAIN}">` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    (cols === '' ? '' : `<cols>${cols}</cols>`) +
    `<sheetData>${data}</sheetData></worksheet>`
  );
}

/**
 * The workbook as the bytes of an `.xlsx` file. Throws `PrintLimitError` for more than
 * `PRINT_LIMITS.xlsxSheets` sheets or more than `PRINT_LIMITS.xlsxRows` rows in a sheet. An
 * empty list of sheets gives one empty sheet (a workbook needs at least one).
 */
export function buildXlsx(sheets: XlsxSheet[]): Uint8Array {
  const given: unknown[] = Array.isArray(sheets) ? sheets : [];
  if (given.length > PRINT_LIMITS.xlsxSheets) {
    throw new PrintLimitError('xlsxSheets', given.length);
  }
  for (const sheet of given) {
    const rows = fields(sheet)?.rows;
    if (Array.isArray(rows) && rows.length > PRINT_LIMITS.xlsxRows) {
      throw new PrintLimitError('xlsxRows', rows.length);
    }
  }
  const all: unknown[] = given.length === 0 ? [{ name: '', columns: [], rows: [] }] : given;
  const names = sheetNames(all);
  const styles = new Styles();
  const count = all.length;

  const parts: Record<string, string> = {};
  all.forEach((sheet, i) => {
    parts[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(sheet, styles);
  });
  parts['xl/styles.xml'] = styles.xml();
  parts['[Content_Types].xml'] =
    `${XML_HEAD}<Types xmlns="${NS_TYPES}">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    all
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join('') +
    '</Types>';
  parts['_rels/.rels'] =
    `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}">` +
    `<Relationship Id="rId1" Type="${REL_TYPE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  parts['xl/workbook.xml'] =
    `${XML_HEAD}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    '<bookViews><workbookView/></bookViews><sheets>' +
    names
      .map((name, i) => `<sheet name="${xmlText(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join('') +
    '</sheets></workbook>';
  parts['xl/_rels/workbook.xml.rels'] =
    `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}">` +
    all
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="${REL_TYPE}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join('') +
    `<Relationship Id="rId${count + 1}" Type="${REL_TYPE}/styles" Target="styles.xml"/></Relationships>`;

  // A fixed modification time (local fields, so the bytes do not depend on the time zone) makes
  // the same workbook the same file.
  const mtime = new Date(2000, 0, 1, 0, 0, 0);
  const files: Record<string, Uint8Array> = {};
  for (const [name, xml] of Object.entries(parts)) files[name] = strToU8(xml);
  return zipSync(files, { mtime });
}
