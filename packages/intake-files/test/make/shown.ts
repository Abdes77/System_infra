// Workbooks with looks: styles, column widths, merged ranges and a theme, for `readShownSheets`.
import { archive, type Entry, type File, zipped } from './archive.ts';
import { utf8 } from './bytes.ts';
import { type CellXml, parts, row, t, text } from './workbook.ts';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main';

export interface Looks {
  /** Children of each `<font>`; the first is the default. */
  fonts?: string[];
  /** Each `<fill>` content; the first is no fill. */
  fills?: string[];
  /** One `<xf>` each, after the default one: the cells use `s="1"` and on. */
  styles?: { font?: number; fill?: number; format?: number | string }[];
  /** Such as `<indexedColors>`. */
  colors?: string;
}

export interface ShownSheet {
  name: string;
  /** The `<row>` elements. */
  rows: string;
  state?: 'hidden' | 'veryHidden';
  /** The content of `<cols>`. */
  cols?: string;
  /** The attributes of `<sheetFormatPr>`. */
  format?: string;
  /** XML after `<sheetData>`. */
  after?: string;
}

export const solid = (color: string) =>
  `<patternFill patternType="solid"><fgColor ${color}/><bgColor indexed="64"/></patternFill>`;

function stylesXml({ fonts = [], fills = [], styles = [], colors = '' }: Looks): string {
  const codes = styles.map(({ format = 0 }, i) =>
    typeof format === 'number'
      ? { id: format, xml: '' }
      : {
          id: 164 + i,
          xml: `<numFmt numFmtId="${164 + i}" formatCode="${format.replace(/"/g, '&quot;')}"/>`,
        },
  );
  const xfs = styles.map(
    ({ font = 0, fill = 0 }, i) =>
      `<xf numFmtId="${codes[i]?.id}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0"/>`,
  );
  return (
    `<styleSheet xmlns="${MAIN}"><numFmts>${codes.map((c) => c.xml).join('')}</numFmts>` +
    `<fonts>${['<sz val="11"/>', ...fonts].map((f) => `<font>${f}</font>`).join('')}</fonts>` +
    `<fills>${['<patternFill patternType="none"/>', ...fills].map((f) => `<fill>${f}</fill>`).join('')}</fills>` +
    '<cellStyleXfs><xf numFmtId="0"/></cellStyleXfs>' +
    `<cellXfs><xf numFmtId="0" fontId="0" fillId="0" xfId="0"/>${xfs.join('')}</cellXfs>` +
    '<dxfs><dxf><font><sz val="1"/><color rgb="FFFFFFFF"/></font></dxf></dxfs>' +
    `<colors>${colors}</colors></styleSheet>`
  );
}

export const sheetXml = ({ rows, cols, format, after = '' }: ShownSheet): string =>
  `<worksheet xmlns="${MAIN}">${format ? `<sheetFormatPr ${format}/>` : ''}` +
  `${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${rows}</sheetData>${after}</worksheet>`;

/** A theme whose `lt1` is the given colour. */
export const theme = (lt1: string): string =>
  `<a:theme xmlns:a="${DRAWING}"><a:themeElements><a:clrScheme name="x">` +
  '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>' +
  `<a:lt1><a:srgbClr val="${lt1}"/></a:lt1></a:clrScheme></a:themeElements></a:theme>`;

export interface ShownBook extends Looks {
  sheets: ShownSheet[];
  shared?: string[];
  theme?: string;
}

export function shownParts(book: ShownBook): File[] {
  const list = parts({
    sheets: book.sheets.map(({ name, rows, state }) => ({
      name,
      rows,
      ...(state && { state }),
    })),
    ...(book.shared && { shared: book.shared }),
    formats: [],
  });
  const replaced = list.map(([name, content]): File => {
    const n = /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(name)?.[1];
    if (n) return [name, sheetXml(book.sheets[Number(n) - 1] as ShownSheet)];
    return name === 'xl/styles.xml' ? [name, stylesXml(book)] : [name, content];
  });
  return book.theme ? [...replaced, ['xl/theme/theme1.xml', book.theme]] : replaced;
}

export const shownBook = (book: ShownBook): Uint8Array => zipped(shownParts(book));

/** A cell with a style. */
export const styled =
  (value: string, style: number): CellXml =>
  (ref) =>
    `<c r="${ref}" s="${style}" t="inlineStr"><is>${t(value)}</is></c>`;

/** A row of texts. */
export const line = (n: number, ...values: string[]): string => row(n, ...values.map(text));

/** An archive with one part packed already, for a part too large to hold. */
export const withPacked = (book: ShownBook, part: string, entry: Omit<Entry, 'name'>): Uint8Array =>
  archive(
    shownParts(book).map(
      ([name, content]): Entry =>
        name === part ? { name, ...entry } : { name, data: utf8(String(content)), method: 8 },
    ),
  );
