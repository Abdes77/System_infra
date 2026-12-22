// The Word writer of the made-up documents: a zip of a few XML parts, as packages/print/src/xlsx.ts
// writes a workbook. The time in the zip is fixed, so the same data gives the same bytes.
import { strToU8, zipSync } from 'fflate';
import { cellOf, columnsOf } from './data.mjs';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
/** Local time, as a zip holds it: the same bytes in every time zone. */
const ZIP_TIME = new Date(2026, 0, 1);

const LANGUAGES = { en: 'en-GB', sv: 'sv-SE', de: 'de-DE' };
/** Lengths in twentieths of a point. */
const PAGE = { width: 11906, height: 16838, margin: 850 };

const escapeXml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function paragraph(text, { style = '', align = '', bold = false } = {}) {
  const props =
    (style ? `<w:pStyle w:val="${style}"/>` : '') + (align ? `<w:jc w:val="${align}"/>` : '');
  const run = `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${text === '' ? '' : run}</w:p>`;
}

const line = (side, size) =>
  `<w:${side} w:val="single" w:sz="${size}" w:space="0" w:color="808080"/>`;
const LOOKS = {
  grid: ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => line(s, 4)).join(''),
  ruled: ['bottom', 'insideH'].map((s) => line(s, 4)).join(''),
  plain: '',
};

function tableXml(table, style) {
  const columns = columnsOf(table);
  const usable = PAGE.width - 2 * PAGE.margin;
  const widths = columns.map((c) => Math.round((usable * Number.parseFloat(c.width)) / 100));
  const cell = (c, { cols = 1, merge = '', shade = false }, content) => {
    const width = widths.slice(c, c + cols).reduce((a, b) => a + b, 0);
    const props =
      `<w:tcW w:w="${width}" w:type="dxa"/>` +
      (cols > 1 ? `<w:gridSpan w:val="${cols}"/>` : '') +
      merge +
      (shade ? '<w:shd w:val="clear" w:color="auto" w:fill="E7E9EC"/>' : '');
    return `<w:tc><w:tcPr>${props}</w:tcPr>${content}</w:tc>`;
  };
  const alignOf = (column) => ({ end: 'right', center: 'center' })[column.align] ?? '';
  const header = columns.map((column, c) =>
    cell(c, { shade: true }, paragraph(column.name, { align: alignOf(column), bold: true })),
  );
  const rows = table.rows.map((_, r) => {
    const cells = [];
    for (let c = 0; c < columns.length; c += 1) {
      const { text, rows: down, cols, covered, by } = cellOf(table, r, c);
      if (covered) {
        // Below a merged cell stands one that goes on, as wide as the first; beside it none.
        if (by.row < r && by.column === c) {
          const above = cellOf(table, by.row, by.column);
          cells.push(cell(c, { cols: above.cols, merge: '<w:vMerge/>' }, paragraph('')));
        }
        continue;
      }
      const merge = down > 1 ? '<w:vMerge w:val="restart"/>' : '';
      cells.push(cell(c, { cols, merge }, paragraph(text ?? '', { align: alignOf(columns[c]) })));
    }
    return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells.join('')}</w:tr>`;
  });
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/>` +
    `<w:tblBorders>${LOOKS[style.look]}</w:tblBorders><w:tblLayout w:type="fixed"/>` +
    '<w:tblCellMar><w:top w:w="50" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="50" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>` +
    `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${header.join('')}</w:tr>${rows.join('')}</w:tbl>` +
    paragraph('')
  );
}

/** The writer of each kind of block, as in html.mjs. */
const BLOCKS = {
  title: (b) => paragraph(b.title, { style: 'Title' }),
  heading: (b) => paragraph(b.heading, { style: 'Heading1' }),
  text: (b) => paragraph(b.text, { style: 'BodyText' }),
  table: (b, data) => tableXml(b.table, data.style),
};

function stylesXml(data) {
  const half = Math.round(Number.parseFloat(data.style.size) * 2);
  const font = escapeXml(data.style.font);
  const named = (id, name, paragraphProps, runProps = '') =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr>${paragraphProps}</w:pPr><w:rPr>${runProps}</w:rPr></w:style>`;
  const heading = (id, name, size) =>
    named(
      id,
      name,
      '<w:keepNext/><w:spacing w:before="200" w:after="100"/>',
      `<w:b/><w:sz w:val="${size}"/>`,
    );
  return (
    `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>` +
    `<w:sz w:val="${half}"/><w:lang w:val="${LANGUAGES[data.language]}"/></w:rPr></w:rPrDefault></w:docDefaults>` +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
    `${heading('Title', 'Title', 36)}${heading('Heading1', 'heading 1', 28)}` +
    `${named('BodyText', 'Body Text', '<w:spacing w:after="140"/>')}</w:styles>`
  );
}

/** The bytes of the Word file. */
export function toWord(data) {
  if (!LANGUAGES[data.language] || !data.style.font || !(data.style.look in LOOKS)) {
    throw new Error(`${data.id}: the Word writer knows no such language, font or look`);
  }
  const body = data.content.map((block) => {
    const kind = Object.keys(BLOCKS).find((name) => name in block);
    if (!kind) throw new Error(`${data.id}: the Word writer has no block "${Object.keys(block)}"`);
    return BLOCKS[kind](block, data);
  });
  const section = `<w:sectPr><w:pgSz w:w="${PAGE.width}" w:h="${PAGE.height}"/><w:pgMar w:top="1000" w:right="${PAGE.margin}" w:bottom="1000" w:left="${PAGE.margin}" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>`;
  const parts = {
    '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${TYPE}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${TYPE}.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    'word/document.xml': `<w:document ${W}><w:body>${body.join('')}${section}</w:body></w:document>`,
  };
  const files = Object.fromEntries(
    Object.entries(parts).map(([name, xml]) => [name, strToU8(XML + xml)]),
  );
  files['word/styles.xml'] = strToU8(stylesXml(data));
  return zipSync(files, { level: 9, mtime: ZIP_TIME });
}
