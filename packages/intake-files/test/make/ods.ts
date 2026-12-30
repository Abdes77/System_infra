// OpenDocument spreadsheets for `readShownSheets`, written element by element.
import { archive, type Entry, type File, type Packed, zipped } from './archive.ts';
import { utf8 } from './bytes.ts';

export const SPREADSHEET = 'application/vnd.oasis.opendocument.spreadsheet';

/** The prefixes every document of this kind uses, and one of a stranger; a test may replace them. */
const NAMESPACES = Object.entries({
  office: 'office',
  table: 'table',
  text: 'text',
  style: 'style',
  fo: 'xsl-fo-compatible',
  number: 'datastyle',
  draw: 'drawing',
})
  .map(([p, name]) => `xmlns:${p}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
  .concat('xmlns:zz="urn:zz"')
  .join(' ');

export interface OdsBook {
  /** The `<table:table>` elements. */
  body: string;
  /** Automatic styles of `content.xml`. */
  styles?: string;
  /** Common styles of `styles.xml`. */
  common?: string;
  /** The content of the manifest. */
  manifest?: string;
  mimetype?: string;
}

export const contentXml = ({ body, styles = '' }: OdsBook): string =>
  `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NAMESPACES}>` +
  `<office:automatic-styles>${styles}</office:automatic-styles>` +
  `<office:body><office:spreadsheet>${body}</office:spreadsheet></office:body></office:document-content>`;

export function odsParts(book: OdsBook): File[] {
  return [
    ['mimetype', book.mimetype ?? SPREADSHEET],
    ['content.xml', contentXml(book)],
    [
      'styles.xml',
      `<office:document-styles ${NAMESPACES}><office:styles>${book.common ?? ''}</office:styles></office:document-styles>`,
    ],
    ['META-INF/manifest.xml', `<manifest:manifest>${book.manifest ?? ''}</manifest:manifest>`],
  ];
}

export const odsBook = (book: OdsBook): Uint8Array => zipped(odsParts(book));

/** A spreadsheet whose `content.xml` is packed already. */
export const odsPacked = (book: OdsBook, packed: Packed): Uint8Array =>
  archive(
    odsParts(book).map(
      ([name, content]): Entry =>
        name === 'content.xml'
          ? { name, packed }
          : { name, data: utf8(String(content)), method: 8 },
    ),
  );

const attributes = (all: Record<string, string | number>) =>
  Object.entries(all)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join('');

export const table = (name: string, content: string, style?: string): string =>
  `<table:table table:name="${name}"${style ? ` table:style-name="${style}"` : ''}>${content}</table:table>`;

export const row = (cells: string, more: Record<string, string | number> = {}): string =>
  `<table:table-row${attributes(more)}>${cells}</table:table-row>`;

export const column = (more: Record<string, string | number> = {}): string =>
  `<table:table-column${attributes(more)}/>`;

/** A cell of text, its paragraphs as given. */
export const cell = (content: string, more: Record<string, string | number> = {}): string =>
  `<table:table-cell office:value-type="string"${attributes(more)}><text:p>${content}</text:p></table:table-cell>`;

/** A cell of a value that stands in an attribute. */
export const typed = (
  type: string,
  value: Record<string, string | number>,
  shown = '',
  more: Record<string, string | number> = {},
): string =>
  `<table:table-cell office:value-type="${type}"${attributes(value)}${attributes(more)}>` +
  `${shown && `<text:p>${shown}</text:p>`}</table:table-cell>`;

export const texts = (...values: string[]): string => row(values.map((v) => cell(v)).join(''));

export const cellStyle = (
  name: string,
  {
    text = '',
    back = '',
    data = '',
    parent = '',
  }: { text?: string; back?: string; data?: string; parent?: string },
): string =>
  `<style:style style:name="${name}" style:family="table-cell"${parent && ` style:parent-style-name="${parent}"`}${data && ` style:data-style-name="${data}"`}>` +
  `${back && `<style:table-cell-properties fo:background-color="${back}"/>`}` +
  `${text && `<style:text-properties ${text}/>`}</style:style>`;

export const textStyle = (name: string, text: string, family = 'text'): string =>
  `<style:style style:name="${name}" style:family="${family}"><style:text-properties ${text}/></style:style>`;

export const hiding = (
  name: string,
  family: 'table' | 'table-row' | 'table-column',
  properties: string,
): string =>
  `<style:style style:name="${name}" style:family="${family}"><style:${family}-properties ${properties}/></style:style>`;
