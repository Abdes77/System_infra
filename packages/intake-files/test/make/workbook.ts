// Excel workbooks: the XML parts as text, packed by `zipped`. Only what a case needs is written.
import type { File } from './archive.ts';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

const escaped = (text: string) => text.replace(/[&<>"\n]/g, (c) => `&#${c.codePointAt(0)};`);

/** A cell: its XML once its reference is known; `null` writes nothing. */
export type CellXml = ((ref: string) => string) | null;
/** `s="n"`: the n-th of the book's `formats`, from 1; 0 is General. */
const styled = (style: number) => (style ? ` s="${style}"` : '');

/** The text of a `<t>`, white space kept. */
export const t = (value: string) => `<t xml:space="preserve">${escaped(value)}</t>`;
export const text =
  (value: string): CellXml =>
  (ref) =>
    `<c r="${ref}" t="inlineStr"><is>${t(value)}</is></c>`;
/** The n-th shared text, from 0. */
export const shared =
  (index: number): CellXml =>
  (ref) =>
    `<c r="${ref}" t="s"><v>${index}</v></c>`;
/** A number as it stands in the file. */
export const num =
  (value: number | string, style = 0): CellXml =>
  (ref) =>
    `<c r="${ref}"${styled(style)}><v>${value}</v></c>`;
/** `type`: `b` a boolean, `e` an error, `str` the text of a formula. */
export const typed =
  (type: 'b' | 'e' | 'str', value: string): CellXml =>
  (ref) =>
    `<c r="${ref}" t="${type}"><v>${escaped(value)}</v></c>`;
/** A formula; without `value` the file holds no result. `f` is the whole `<f>` element. */
export const formula =
  (f: string, value?: string, type = '', style = 0): CellXml =>
  (ref) =>
    `<c r="${ref}"${styled(style)}${type && ` t="${type}"`}>${f}${value === undefined ? '' : `<v>${value}</v>`}</c>`;
/** A cell with a style and no value. */
export const blank =
  (style = 1): CellXml =>
  (ref) =>
    `<c r="${ref}"${styled(style)}/>`;

/** `A` for 0, `AA` for 26. */
function letters(index: number): string {
  const last = String.fromCharCode(65 + (index % 26));
  return index < 26 ? last : letters(Math.floor(index / 26) - 1) + last;
}

export const row = (n: number, ...cells: CellXml[]): string =>
  `<row r="${n}">${cells.map((c, i) => c?.(letters(i) + n) ?? '').join('')}</row>`;
/** Rows one below the other, the first in row 1. */
export const rows = (...list: CellXml[][]): string =>
  list.map((cells, i) => row(i + 1, ...cells)).join('');
export const texts = (...values: string[]): CellXml[] => values.map(text);

export const worksheet = (rowsXml: string, after = '', before = ''): string =>
  `${HEAD}${before}<worksheet xmlns="${MAIN}"><sheetData>${rowsXml}</sheetData>${after}</worksheet>`;
export const merged = (...refs: string[]): string =>
  `<mergeCells count="${refs.length}">${refs.map((r) => `<mergeCell ref="${r}"/>`).join('')}</mergeCells>`;

export interface Sheet {
  name: string;
  /** The `<row>` elements. */
  rows: string;
  /** XML after `<sheetData>`, such as `merged(...)`. */
  after?: string;
  state?: 'hidden' | 'veryHidden';
}

export interface Book {
  sheets: Sheet[];
  /** The content of each `<si>`. */
  shared?: string[];
  /** Number formats: a built-in number or a code. */
  formats?: (number | string)[];
  date1904?: boolean;
  /** The parts of the sheets are numbered backwards, so that their file names give no order. */
  backwards?: boolean;
  /** Macros: the main part of an `.xlsm`. */
  macros?: boolean;
}

function styles(formats: (number | string)[]): string {
  const id = (f: number | string, i: number) => (typeof f === 'number' ? f : 164 + i);
  const own = formats.flatMap((f, i) =>
    typeof f === 'number' ? [] : [`<numFmt numFmtId="${id(f, i)}" formatCode="${escaped(f)}"/>`],
  );
  const xf = (n: number, more = '') =>
    `<xf numFmtId="${n}" fontId="0" fillId="0" borderId="0"${more}/>`;
  const applied = ' xfId="0" applyNumberFormat="1"';
  return (
    `${HEAD}<styleSheet xmlns="${MAIN}">` +
    (own.length ? `<numFmts count="${own.length}">${own.join('')}</numFmts>` : '') +
    '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    `<cellStyleXfs count="1">${xf(0)}</cellStyleXfs>` +
    `<cellXfs count="${formats.length + 1}">${xf(0, ' xfId="0"')}${formats.map((f, i) => xf(id(f, i), applied)).join('')}</cellXfs>` +
    '</styleSheet>'
  );
}

/** The parts of a workbook: 4, one for each sheet, and those of shared texts, formats, macros. */
export function parts(book: Book): File[] {
  const { sheets, shared: si, formats, macros } = book;
  const file = (i: number) => `sheet${book.backwards ? sheets.length - i : i + 1}.xml`;
  const extra = [...(si ? ['sharedStrings'] : []), ...(formats ? ['styles'] : [])];
  const main = macros
    ? 'application/vnd.ms-excel.sheet.macroEnabled.main+xml'
    : `${TYPE}.sheet.main+xml`;
  const override = (part: string, type: string) =>
    `<Override PartName="/xl/${part}" ContentType="${type}"/>`;
  const relation = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"/>`;
  const relations = (list: string) =>
    `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${list}</Relationships>`;
  return [
    [
      '[Content_Types].xml',
      `${HEAD}<Types xmlns="${PACKAGE}/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        (macros
          ? '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>'
          : '') +
        override('workbook.xml', main) +
        sheets.map((_, i) => override(`worksheets/${file(i)}`, `${TYPE}.worksheet+xml`)).join('') +
        extra.map((part) => override(`${part}.xml`, `${TYPE}.${part}+xml`)).join('') +
        '</Types>',
    ],
    ['_rels/.rels', relations(relation('rId1', 'officeDocument', 'xl/workbook.xml'))],
    [
      'xl/workbook.xml',
      `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}">` +
        (book.date1904 ? '<workbookPr date1904="1"/>' : '') +
        `<sheets>${sheets
          .map(
            ({ name, state }, i) =>
              `<sheet name="${escaped(name)}" sheetId="${i + 1}"${state ? ` state="${state}"` : ''} r:id="rId${i + 1}"/>`,
          )
          .join('')}</sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      relations(
        sheets
          .map((_, i) => relation(`rId${i + 1}`, 'worksheet', `worksheets/${file(i)}`))
          .join('') +
          extra
            .map((part, i) => relation(`rId${sheets.length + i + 1}`, part, `${part}.xml`))
            .join(''),
      ),
    ],
    ...sheets.map((s, i): File => [`xl/worksheets/${file(i)}`, worksheet(s.rows, s.after)]),
    ...(si
      ? [
          [
            'xl/sharedStrings.xml',
            `${HEAD}<sst xmlns="${MAIN}">${si.map((x) => `<si>${x}</si>`).join('')}</sst>`,
          ] satisfies File,
        ]
      : []),
    ...(formats ? [['xl/styles.xml', styles(formats)] satisfies File] : []),
    ...(macros ? [['xl/vbaProject.bin', 'never read'] satisfies File] : []),
  ];
}

/** The parts with one replaced, or left out when `content` is null. */
export function withPart(list: File[], name: string, content: File[1] | null): File[] {
  if (!list.some(([n]) => n === name)) throw new Error(`no part ${name}`);
  return list.flatMap((file): File[] => {
    if (file[0] !== name) return [file];
    return content === null ? [] : [[name, content]];
  });
}
