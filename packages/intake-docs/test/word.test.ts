// @vitest-environment node
// Word files (design 10.1, "Word and HTML tables", D8 and D14), read in the reading process: what a
// person sees is given, what nobody sees is left out and counted, and no zip costs more than its
// limits. The files are zipped here.
import { readFileSync } from 'node:fs';
import { constants, deflateRawSync } from 'node:zlib';
import { strToU8, Zip, ZipDeflate, type Zippable, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOC_LIMITS } from '../src/limits.ts';
import { openReader } from '../src/process/parent.ts';
import {
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
  scoreExtraction,
} from '../src/testing/index.ts';
import type { DocNotice, DocResult, ReadDocument } from '../src/types.ts';
import { type NodeRunner, nodeRunner } from './node-runner.ts';
import { readMany } from './read-many.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;

/** Hidden text is always this word of six letters, seen text never holds it. */
const SECRET = 'SECRET';

// ---------- a Word file ----------

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NAMESPACES = [
  `xmlns:w="${WORD}" xmlns:r="${OFFICE}"`,
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"',
  'xmlns:w16se="http://schemas.microsoft.com/office/word/2015/wordml/symex"',
  'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:x="urn:example:unknown"',
].join(' ');
const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const TYPES = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="${MAIN}"/></Types>`;

const relations = (list: [id: string, type: string, target: string, mode?: string][]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(
      ([id, type, target, mode]) =>
        `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`,
    )
    .join('')}</Relationships>`;
/** The parts of a file besides its body, by the type of the relation that leads to each. */
type Parts = Record<string, string | Uint8Array>;

function files(body: string, parts: Parts = {}): Record<string, Uint8Array> {
  const list = Object.entries(parts).map(([name, part]) => {
    const xml = typeof part === 'string' ? strToU8(part) : part;
    return { name, type: name.replace(/\d+$/, ''), xml };
  });
  return {
    '[Content_Types].xml': strToU8(TYPES),
    '_rels/.rels': strToU8(relations([['r', 'officeDocument', 'word/document.xml']])),
    'word/document.xml': strToU8(`<w:document ${NAMESPACES}><w:body>${body}</w:body></w:document>`),
    ...(list.length > 0 && {
      'word/_rels/document.xml.rels': strToU8(
        relations(list.map(({ name, type }) => [name, type, `${name}.xml`])),
      ),
    }),
    ...Object.fromEntries(list.map(({ name, xml }) => [`word/${name}.xml`, xml])),
  };
}
const zip = (entries: Zippable) => zipSync(entries, { level: 1 });
const docx = (body: string, parts?: Parts) => zip(files(body, parts));

const styles = (xml: string) => ({ styles: `<w:styles ${NAMESPACES}>${xml}</w:styles>` });
const style = (id: string, inner: string, type = 'paragraph', more = '') =>
  `<w:style w:type="${type}" w:styleId="${id}"${more}>${inner}</w:style>`;
const basedOn = (id: string) => `<w:basedOn w:val="${id}"/>`;

const run = (text: string, look = '') =>
  `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (runs: string, properties = '') =>
  `<w:p>${properties && `<w:pPr>${properties}</w:pPr>`}${runs}</w:p>`;
const text = (value: string, properties = '') => p(run(value), properties);
const td = (inner: string, properties = '') =>
  `<w:tc>${properties && `<w:tcPr>${properties}</w:tcPr>`}${inner.startsWith('<') ? inner : text(inner)}</w:tc>`;
const tr = (cells: string[], properties = '') =>
  `<w:tr>${properties && `<w:trPr>${properties}</w:trPr>`}${cells
    .map((cell) => (cell.startsWith('<w:tc>') ? cell : td(cell)))
    .join('')}</w:tr>`;
const tbl = (rows: string[], properties = '') =>
  `<w:tbl><w:tblPr>${properties}</w:tblPr>${rows.join('')}</w:tbl>`;
const PRICES = [tr(['Item', 'Price']), tr(['Hose', '5']), tr(['Rake', '7'])];

const VANISH = '<w:vanish/>';
const WHITE = '<w:color w:val="FFFFFF"/>';
const shade = (fill: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
const field = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
const box = (inner: string, fill = '') =>
  `<w:drawing><wp:anchor><a:graphic><wps:wsp><wps:spPr>${fill}</wps:spPr><wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx></wps:wsp></a:graphic></wp:anchor></w:drawing>`;
const picture =
  '<w:drawing><wp:inline><a:graphic><a:blip r:embed="p"/></a:graphic></wp:inline></w:drawing>';
const edge = (name: 'hdr' | 'ftr', inner: string) =>
  `<w:${name} ${NAMESPACES}>${inner}</w:${name}>`;
const refs = (kind: 'header' | 'footer', list: [id: string, type: string][]) =>
  list.map(([id, type]) => `<w:${kind}Reference w:type="${type}" r:id="${id}"/>`).join('');

/** Files in which only the word SECRET is hidden, once; "seen" stands beside it. */
const seen = text('seen');
const HIDDEN: Record<string, Uint8Array> = {
  'a run': docx(seen + p(run(SECRET, VANISH))),
  'w:val="true"': docx(seen + p(run(SECRET, '<w:vanish w:val="true"/>'))),
  'a part of a paragraph': docx(p(run('se') + run(SECRET, VANISH) + run('en'))),
  'the mark of the paragraph': docx(seen + text(SECRET, `<w:rPr>${VANISH}</w:rPr>`)),
  'a character style': docx(
    seen + p(run(SECRET, '<w:rStyle w:val="c"/>')),
    styles(style('c', `<w:rPr>${VANISH}</w:rPr>`, 'character')),
  ),
  'a paragraph style two levels up': docx(
    seen + text(SECRET, '<w:pStyle w:val="a"/>'),
    styles(
      style('a', basedOn('b')) +
        style('b', `${basedOn('c')}<w:rPr><w:b/></w:rPr>`) +
        style('c', `<w:rPr>${VANISH}</w:rPr>`),
    ),
  ),
  'styles in a circle': docx(
    seen + text(SECRET, '<w:pStyle w:val="a"/>'),
    styles(style('a', basedOn('b')) + style('b', `${basedOn('a')}<w:rPr>${VANISH}</w:rPr>`)),
  ),
  'the style that holds when none is named': docx(
    p(run('seen', '<w:vanish w:val="0"/>')) + text(SECRET),
    styles(style('n', `<w:rPr>${VANISH}</w:rPr>`, 'paragraph', ' w:default="1"')),
  ),
  'a table style': docx(
    seen + tbl([tr([SECRET])], '<w:tblStyle w:val="t"/>'),
    styles(style('t', `<w:rPr>${VANISH}</w:rPr>`, 'table')),
  ),
  'a table style, for the whole table': docx(
    seen + tbl([tr([SECRET])], '<w:tblStyle w:val="t"/>'),
    styles(
      style(
        't',
        `<w:tblStylePr w:type="wholeTable"><w:rPr>${VANISH}</w:rPr></w:tblStylePr>`,
        'table',
      ),
    ),
  ),
  'the defaults of the document': docx(
    p(run('seen', '<w:vanish w:val="off"/>')) + text(SECRET),
    styles(`<w:docDefaults><w:rPrDefault><w:rPr>${VANISH}</w:rPr></w:rPrDefault></w:docDefaults>`),
  ),
  'one and a half points': docx(seen + p(run(SECRET, '<w:sz w:val="3"/>'))),
  'a point and a half by its unit': docx(seen + p(run(SECRET, '<w:sz w:val="1.5pt"/>'))),
  'small letters of Arabic': docx(
    seen + p(run(SECRET, '<w:rtl/><w:sz w:val="22"/><w:szCs w:val="2"/>')),
  ),
  'a small style': docx(
    seen + text(SECRET, '<w:pStyle w:val="a"/>'),
    styles(style('a', '<w:rPr><w:sz w:val="2"/></w:rPr>')),
  ),
  white: docx(seen + p(run(SECRET, WHITE))),
  'near white': docx(seen + p(run(SECRET, '<w:color w:val="F0F0F0"/>'))),
  'the white of the theme': docx(
    seen + p(run(SECRET, '<w:color w:val="000000" w:themeColor="background1"/>')),
  ),
  'the white of the theme, a little darker': docx(
    seen + p(run(SECRET, '<w:color w:themeColor="background1" w:themeShade="F2"/>')),
  ),
  'white on a shading of white': docx(seen + p(run(SECRET, WHITE), shade('FFFFFF'))),
  'white on a shading that is none': docx(seen + p(run(SECRET, WHITE), shade('auto'))),
  'black on black': docx(seen + p(run(SECRET, `<w:color w:val="000000"/>${shade('0A0A0A')}`))),
  'white in a table whose style has lines only': docx(
    seen + tbl([tr([td(p(run(SECRET, WHITE)))])], '<w:tblStyle w:val="t"/>'),
    styles(style('t', '<w:tblPr><w:tblBorders/></w:tblPr>', 'table')),
  ),
  'white in a white cell of a dark table': docx(
    seen + tbl([tr([td(p(run(SECRET, WHITE)), shade('FFFFFF'))])], shade('000000')),
  ),
  'a row': docx(seen + tbl([tr(['seen']), tr([SECRET], '<w:hidden/>')])),
  'a cell under a merged one': docx(
    seen + tbl([tr([td('seen', '<w:vMerge w:val="restart"/>')]), tr([td(SECRET, '<w:vMerge/>')])]),
  ),
  'what Word does not know': docx(`${seen}<x:y>${text(SECRET)}</x:y>`),
  'a text box in a hidden drawing': docx(
    seen +
      p(
        `<w:r>${box(text(SECRET)).replace('<a:graphic>', '<wp:docPr hidden="1"/><a:graphic>')}</w:r>`,
      ),
  ),
  'a text box in a hidden run': docx(
    seen + p(`<w:r><w:rPr>${VANISH}</w:rPr>${box(text(SECRET))}</w:r>`),
  ),
  'an old text box in a hidden group': docx(
    seen +
      p(
        `<w:r><w:pict><v:group style="width:9pt;visibility:hidden"><v:shape><v:textbox><w:txbxContent>${text(SECRET)}</w:txbxContent></v:textbox></v:shape></v:group></w:pict></w:r>`,
      ),
  ),
  'white in a text box': docx(seen + p(`<w:r>${box(p(run(SECRET, WHITE)), '<a:noFill/>')}</w:r>`)),
  'text in the instruction of a field': docx(
    seen + p(field('begin') + run(SECRET) + field('separate') + run('seen') + field('end')),
  ),
  'a comment': docx(seen, {
    comments: `<w:comments ${NAMESPACES}><w:comment w:id="0">${text(SECRET)}</w:comment></w:comments>`,
  }),
  'an HTML file in the file': docx(`${seen}<w:altChunk r:id="aFChunk"/>`, {
    aFChunk: `<html><body><p style="display:none">SEC</p>\n<b>RET</b></body></html>`,
  }),
  'an RTF file in the file': docx(`${seen}<w:altChunk r:id="aFChunk"/>`, {
    aFChunk: `{\\rtf1\\ansi ${SECRET}\\par}`,
  }),
  'a run in a header': docx(
    `${seen}<w:sectPr>${refs('header', [['header', 'default']])}</w:sectPr>`,
    {
      header: edge('hdr', p(run('seen') + run(SECRET, VANISH))),
    },
  ),
  'a header of a first page that is like the others': docx(
    `${seen}<w:sectPr>${refs('header', [['header', 'first']])}</w:sectPr>`,
    { header: edge('hdr', text(SECRET)) },
  ),
  'a header of even pages that are like the others': docx(
    `${seen}<w:sectPr>${refs('header', [['header', 'even']])}</w:sectPr>`,
    { header: edge('hdr', text(SECRET)) },
  ),
  'a header of a first page, where only another section has one': docx(
    p(run('seen'), '<w:sectPr><w:titlePg/></w:sectPr>') +
      `<w:sectPr>${refs('header', [['header', 'first']])}</w:sectPr>`,
    { header: edge('hdr', text(SECRET)) },
  ),
  'a header no section names': docx(seen, { header: edge('hdr', text(SECRET)) }),
  'a note without its mark': docx(seen, {
    footnotes: `<w:footnotes ${NAMESPACES}><w:footnote w:id="2">${text(SECRET)}</w:footnote></w:footnotes>`,
  }),
};

/** Files with the lines "seen" and "word" and nothing hidden. */
const SHOWN: Record<string, Uint8Array> = {
  'w:val="false"': docx(seen + p(run('word', '<w:vanish w:val="false"/>'))),
  'w:val="0" against a style': docx(
    seen + text('word', '<w:pStyle w:val="b"/>'),
    styles(
      style('a', `<w:rPr>${VANISH}</w:rPr>`) +
        style('b', `${basedOn('a')}<w:rPr><w:vanish w:val="0"/></w:rPr>`),
    ),
  ),
  'the run against the mark of its paragraph': docx(
    seen + p(run('word', '<w:vanish w:val="0"/>'), `<w:rPr>${VANISH}</w:rPr>`),
  ),
  'a character style that names one of paragraphs': docx(
    seen + p(run('word', '<w:rStyle w:val="a"/>')),
    styles(style('a', `<w:rPr>${VANISH}</w:rPr>`)),
  ),
  'hidden before a change': docx(
    seen + p(run('word', `<w:rPrChange><w:rPr>${VANISH}</w:rPr></w:rPrChange>`)),
  ),
  'a white mark': docx(seen + text('word', `<w:rPr>${WHITE}<w:sz w:val="1"/></w:rPr>`)),
  'two points': docx(seen + p(run('word', '<w:sz w:val="4"/>'))),
  'small only for Arabic': docx(seen + p(run('word', '<w:szCs w:val="1"/>'))),
  'light grey': docx(seen + p(run('word', '<w:color w:val="EFEFEF"/>'))),
  'the automatic colour on black': docx(
    seen + p(run('word', '<w:color w:val="auto"/>'), shade('000000')),
  ),
  'white in a shaded run': docx(seen + p(run('word', WHITE + shade('1F3864')))),
  'white with a highlight': docx(seen + p(run('word', `${WHITE}<w:highlight w:val="blue"/>`))),
  'white in a shaded paragraph': docx(seen + p(run('word', WHITE), shade('1F3864'))),
  'white in a paragraph shaded by its style': docx(
    seen + p(run('word', WHITE), '<w:pStyle w:val="a"/>'),
    styles(style('a', `<w:pPr>${shade('1F3864')}</w:pPr>`)),
  ),
  'white in a shaded cell': docx(seen + tbl([tr([td(p(run('word', WHITE)), shade('1F3864'))])])),
  'white in a shaded table': docx(seen + tbl([tr([td(p(run('word', WHITE)))])], shade('1F3864'))),
  'white in a table in a shaded cell': docx(
    seen + tbl([tr([td(tbl([tr([td(p(run('word', WHITE)))])]), shade('1F3864'))])]),
  ),
  'white in a table that its style shades': docx(
    seen + tbl([tr([td(p(run('word', WHITE)))])], '<w:tblStyle w:val="t"/>'),
    styles(
      style(
        't',
        `<w:tblStylePr w:type="firstRow"><w:tcPr>${shade('1F3864')}</w:tcPr></w:tblStylePr>`,
        'table',
      ),
    ),
  ),
  'white in a filled text box': docx(
    seen +
      p(
        `<w:r>${box(p(run('word', WHITE)), '<a:solidFill><a:srgbClr val="1F3864"/></a:solidFill>')}</w:r>`,
      ),
  ),
  'an old text box with a colour': docx(
    seen +
      p(
        `<w:r><w:pict><v:shape fillcolor="#1f3864 [1]"><v:textbox><w:txbxContent>${p(run('word', WHITE))}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`,
      ),
  ),
  'said in two ways': docx(
    seen +
      p(
        `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${box(text('word'))}</mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>${text('word')}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`,
      ),
  ),
  'said in a way Word does not know': docx(
    seen +
      p(
        `<mc:AlternateContent><mc:Choice Requires="x">${run('no')}</mc:Choice><mc:Fallback>${run('word')}</mc:Fallback></mc:AlternateContent>`,
      ),
  ),
  'a header of all pages that is the first of another section': docx(
    p(run('word'), `<w:sectPr>${refs('header', [['header', 'default']])}</w:sectPr>`) +
      `<w:sectPr>${refs('header', [['header', 'first']])}</w:sectPr>`,
    { header: edge('hdr', seen) },
  ),
  'a first page whose header is that of the section before': docx(
    p(run('word'), `<w:sectPr>${refs('header', [['header', 'first']])}</w:sectPr>`) +
      '<w:sectPr><w:titlePg/></w:sectPr>',
    { header: edge('hdr', seen) },
  ),
  'the result of a field': docx(
    seen +
      p(
        `${field('begin')}<w:r><w:instrText>DATE "${SECRET}"</w:instrText></w:r>${field('separate')}${run('wo')}${field('end')}<w:fldSimple w:instr="${SECRET}">${run('rd')}</w:fldSimple>`,
      ),
  ),
  'deleted text': docx(
    seen +
      p(
        `<w:del>${run(SECRET).replaceAll('w:t', 'w:delText')}${run(SECRET)}</w:del>${run('wo')}<w:ins>${run('rd')}</w:ins>`,
      ),
  ),
  'moved text': docx(
    p(`<w:moveFrom>${run('word')}</w:moveFrom>`) + seen + p(`<w:moveTo>${run('word')}</w:moveTo>`),
  ),
  'a deleted row and a deleted cell': docx(
    seen + tbl([tr([SECRET], '<w:del/>'), tr(['word', td(SECRET, '<w:cellDel/>')])]),
  ),
  'other prefixes and the strict names': zip({
    ...files(''),
    'word/document.xml': strToU8(
      '<document xmlns="http://purl.oclc.org/ooxml/wordprocessingml/main" xmlns:q="http://purl.oclc.org/ooxml/wordprocessingml/main"><body><p><r><t>seen</t></r></p><q:p><q:r><q:rPr><q:vanish q:val="0"/></q:rPr><q:t>word</q:t></q:r></q:p></body></document>',
    ),
  }),
  'UTF-16': zip({
    ...files(''),
    'word/document.xml': new Uint8Array(
      Buffer.from(
        `\ufeff<w:document ${NAMESPACES}><w:body>${seen}${text('word')}</w:body></w:document>`,
        'utf16le',
      ),
    ),
  }),
};

const LONG = 'a'.repeat(501);
/** Long enough to go to the parser in two pieces. */
const ROWS = 1_300;
const NOTE = 'the same in every row '.repeat(20);
const GRID = '<w:vMerge w:val="restart"/>';

const PAGES: Record<string, Uint8Array> = {
  roles: docx(
    text('Prices', '<w:pStyle w:val="T"/>') +
      text('Garden', '<w:pStyle w:val="Rubrik1"/>') +
      text('Mine', '<w:pStyle w:val="Own"/>') +
      text('By level', '<w:outlineLvl w:val="2"/>') +
      text('one', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr>') +
      text('two', '<w:pStyle w:val="Bullet"/>') +
      text('no item', '<w:pStyle w:val="Bullet"/><w:numPr><w:numId w:val="0"/></w:numPr>') +
      text('Normal', '<w:pStyle w:val="Own"/><w:outlineLvl w:val="9"/>'),
    styles(
      style('T', '<w:name w:val="Title"/>') +
        style('Rubrik1', '<w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr>') +
        style('Own', `<w:name w:val="Mine"/>${basedOn('Rubrik1')}`) +
        style('Bullet', '<w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr>'),
    ),
  ),
  lines: docx(
    p(
      '<w:r><w:t>one </w:t><w:br/><w:t>two</w:t><w:cr/><w:br w:type="page"/><w:t>three</w:t></w:r>',
    ) +
      p('<w:r><w:tab/><w:t>Hose</w:t><w:tab/><w:t>£5 &amp; &lt;up&gt;</w:t></w:r>') +
      text('  a\u00a0 \n b\u200b  ') +
      text(' \u200b ') +
      p('<w:r><w:t>co</w:t><w:noBreakHyphen/><w:t>op</w:t><w:softHyphen/></w:r>') +
      p('<w:r><w:t>5 </w:t></w:r><w:r><w:sym w:font="Symbol" w:char="F06D"/><w:t>g</w:t></w:r>') +
      p('<w:r><w:t> 5\u00a0</w:t></w:r><w:r><w:t>kg\n</w:t></w:r>') +
      p(
        `${run('5')}<w:r><w:sym w:font="Symbol" w:char="F024"/><w:sym w:font="Symbol" w:char="F02B"/></w:r>`,
      ) +
      p(
        `<w:r><mc:AlternateContent><mc:Choice Requires="w16se"><w16se:symEx w16se:font="x" w16se:char="1F33F"/></mc:Choice><mc:Fallback><w:t>no</w:t></mc:Fallback></mc:AlternateContent></w:r>${run('herbs')}`,
      ) +
      p(`${run('white')}${run(SECRET, WHITE)}${run('space')}`) +
      p(
        `<w:hyperlink r:id="none">${run('link')}</w:hyperlink><w:smartTag>${run('ed')}</w:smartTag>`,
      ) +
      p(
        `<m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>`,
      ) +
      `<w:sdt><w:sdtPr><w:alias w:val="no"/></w:sdtPr><w:sdtContent>${text('control')}</w:sdtContent></w:sdt>`,
  ),
  'spans both ways': docx(
    text('Zones', '<w:outlineLvl w:val="0"/>') +
      tbl([
        tr(['Zone', 'Size', 'Price'], '<w:tblHeader/>'),
        tr([td('Town', GRID), 'S', '5']),
        tr([td('', '<w:vMerge/>'), 'L', '7']),
        tr([td('Island', '<w:gridSpan w:val="2"/>'), '9']),
        tr([td('ask', `<w:gridSpan w:val="3"/>${GRID}`)]),
        tr([td('', '<w:gridSpan w:val="3"/><w:vMerge w:val="continue"/>')]),
        tr(['20'], '<w:gridBefore w:val="2"/>'),
        tr([td('Sea', '<w:vMerge/>'), 'M', '8']),
      ]) +
      text('Bye'),
  ),
  'a title in the table': docx(
    tbl([
      tr([td('Spring', '<w:gridSpan w:val="2"/>')], '<w:tblHeader/>'),
      tr(['Item', 'Price'], '<w:tblHeader/>'),
      ...PRICES.slice(1),
    ]),
  ),
  'lines in a cell': docx(
    tbl([
      PRICES[0] as string,
      tr([td(text('Hose') + text('red')), td(p('<w:r><w:t>5</w:t><w:br/><w:t>each</w:t></w:r>'))]),
    ]),
  ),
  'a table in a table': docx(
    `${tbl([
      tr(['Left', td(text('above') + tbl(PRICES) + text('below'))]),
      tr(['Next', td(tbl([tr([td(tbl([tr(['deep', 'er'])]))])]) + p(''))]),
    ])}${tbl(PRICES)}`,
  ),
  'an empty table in a table': docx(
    tbl([...PRICES, tr(['Spade', td(text('9') + tbl([tr(['', p(run(SECRET, VANISH))])]))])]),
  ),
  'a table for the layout': docx(
    tbl([
      tr(['Menu', td(p(`<w:r><w:t>${LONG}</w:t><w:br/><w:t>end</w:t></w:r>`))]),
      tr(['a', 'b']),
    ]),
  ),
  'one column': docx(tbl([tr(['Hose']), tr(['Rake'])])),
  'one row': docx(tbl([tr(['Hose', '5'])])),
  'a shaded header': docx(
    tbl([
      tr(
        ['Item', 'Price'].map((name) => td(p(run(name, WHITE)), shade('1F3864'))),
        '<w:tblHeader/>',
      ),
      ...PRICES.slice(1),
      tr([td(p(run('Spade') + run(SECRET, WHITE))), '9']),
    ]),
  ),
  'a long table': docx(
    tbl([
      tr(['Item', 'Price', 'Note'], '<w:tblHeader/>'),
      ...Array.from({ length: ROWS }, (_, i) => tr([`Item ${i}`, `${i}`, NOTE])),
    ]) + text('Bye'),
  ),
  'a table in a text box': docx(
    p(`${run('before')}<w:r>${box(tbl(PRICES))}</w:r>`) + text('after'),
  ),
  edges: docx(
    text(
      'body one',
      `<w:sectPr>${refs('header', [
        ['header2', 'default'],
        ['header1', 'first'],
      ])}${refs('footer', [['footer', 'default']])}<w:titlePg/></w:sectPr>`,
    ) +
      p(
        `${run('body two')}<w:r><w:footnoteReference w:id="7"/></w:r><w:r><w:endnoteReference w:id="1"/></w:r>`,
      ) +
      `<w:sectPr>${refs('header', [
        ['header2', 'default'],
        ['header3', 'even'],
      ])}</w:sectPr>`,
    {
      footer: edge(
        'ftr',
        p(run('Page ') + field('begin') + field('separate') + run('1') + field('end')),
      ),
      header1: edge('hdr', text('first header')),
      header2: edge('hdr', p(run('header') + run(SECRET, VANISH)) + tbl([tr(['left', 'right'])])),
      header3: edge('hdr', text('even header')),
      settings: `<w:settings ${NAMESPACES}><w:evenAndOddHeaders/></w:settings>`,
      footnotes: `<w:footnotes ${NAMESPACES}><w:footnote w:id="0" w:type="separator">${text('no')}</w:footnote><w:footnote w:id="7">${text('footnote')}${p(run(SECRET, VANISH))}</w:footnote></w:footnotes>`,
      endnotes: `<w:endnotes ${NAMESPACES}><w:endnote w:id="1">${text('endnote')}</w:endnote></w:endnotes>`,
    },
  ),
  pictures: docx(
    p(`${run('seen')}<w:r>${picture}</w:r><w:r><w:rPr>${VANISH}</w:rPr>${picture}</w:r>`) +
      p(
        `<w:r><w:object><v:shape><v:imagedata r:id="p"/><v:textbox><w:txbxContent>${text(SECRET)}</w:txbxContent></v:textbox></v:shape></w:object></w:r>`,
      ),
  ),
  'only a picture': docx(p(`<w:r>${picture}</w:r>`)),
  'only hidden': docx(p(run(SECRET, VANISH))),
  blank: docx(p('') + text(' ') + tbl([tr(['', ''])])),
  'a Word file in the file': docx(`${seen}<w:altChunk r:id="aFChunk"/>`, {
    aFChunk: docx(text(SECRET)),
  }),
  'a part from elsewhere': zip({
    ...files(seen),
    'word/_rels/document.xml.rels': strToU8(
      relations([['c', 'comments', 'https://example.com/word/settings.xml', 'External']]),
    ),
  }),
  'no main part': zip({ '[Content_Types].xml': strToU8(TYPES), 'word/x.xml': strToU8('x') }),
  'a body cut off': zip({
    ...files(''),
    'word/document.xml': strToU8(`<w:document ${NAMESPACES}><w:body>${seen}<w:tbl><w:tr>`),
  }),
  'a body of its own entities': zip({
    ...files(''),
    'word/document.xml': strToU8(
      `<!DOCTYPE w [<!ENTITY a "b">]><w:document ${NAMESPACES}><w:body>${seen}</w:body></w:document>`,
    ),
  }),
  'not Word': zip({ 'a.txt': strToU8('Hose 5') }),
  'a workbook': zip({
    '[Content_Types].xml': strToU8(
      TYPES.replace('wordprocessingml.document', 'spreadsheetml.sheet'),
    ),
    'xl/workbook.xml': strToU8('<workbook/>'),
  }),
  protected: fixture('protected.docx'),
  'another compound file': other(fixture('protected.docx')),
};

/** Files at the limits of elements and entries. */
const LARGE: Record<string, Uint8Array> = {
  // The parts that are read have the elements around it: two of the relations, then
  // `w:document` and `w:body`, and three of the paragraph.
  '299,999 elements': docx(text('a') + '<w:p/>'.repeat(299_999 - 7)),
  '300,001 elements': docx(text('a') + '<w:p/>'.repeat(300_001 - 7)),
  '300,001 elements in two parts': docx(
    text('a') + '<w:p/>'.repeat(299_000),
    styles(style('a', '').repeat(1_000)),
  ),
  '1,500,000 elements': docx('<w:p/>'.repeat(1_500_000)),
  'deep elements': docx(`${'<w:sdt>'.repeat(5_000)}${seen}${'</w:sdt>'.repeat(5_000)}`),
  '2,000 entries': zip({ ...files(seen), ...spare(1_997) }),
  '4,000 entries': zip({ ...files(seen), ...spare(3_997) }),
};

function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`fixtures/${name}`, import.meta.url)));
}

/** A compound file in which no entry has the name of a protected one. */
function other(bytes: Uint8Array): Uint8Array {
  const text = Buffer.from(bytes).toString('latin1');
  const name = (value: string) => Buffer.from(value, 'utf16le').toString('latin1');
  const renamed = text.replaceAll(name('EncryptedPackage'), name('EncryptedPackagf'));
  expect(renamed).not.toBe(text);
  return new Uint8Array(Buffer.from(renamed, 'latin1'));
}

function spare(count: number): Zippable {
  return Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`word/media/${i}.bin`, new Uint8Array()]),
  );
}

// ---------- zips that lie ----------

interface Entry {
  name: string;
  /** Packed with deflate, and how many bytes the zip says it unpacks to. */
  packed: Uint8Array;
  says: number;
  /** It stands in the list at the end of the zip. */
  isListed?: boolean;
}
const packed = (name: string, bytes: Uint8Array): Entry => ({
  name,
  packed: deflateRawSync(bytes),
  says: bytes.length,
});

/** A zip in which every size is what its entry says. Nobody here looks at the check sums. */
function rawZip(entries: Entry[]): Uint8Array {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const { name, packed: data, says, isListed = true } of entries) {
    const sizes = Buffer.alloc(16);
    sizes.writeUInt16LE(8, 0); // deflate
    const fields = Buffer.alloc(18);
    fields.writeUInt32LE(data.length, 6);
    fields.writeUInt32LE(says, 10);
    fields.writeUInt16LE(name.length, 14);
    const head = Buffer.concat([
      Buffer.from('PK\x03\x04\x14\0\0\0', 'latin1'),
      sizes.subarray(0, 4),
      fields,
      Buffer.from(name),
    ]);
    if (isListed) {
      const offset = Buffer.alloc(14);
      offset.writeUInt32LE(at, 10);
      list.push(
        Buffer.concat([
          Buffer.from('PK\x01\x02\x14\0\x14\0\0\0', 'latin1'),
          sizes.subarray(0, 4),
          fields,
          offset,
          Buffer.from(name),
        ]),
      );
    }
    parts.push(head, Buffer.from(data));
    at += head.length + data.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(list.length, 8);
  end.writeUInt16LE(list.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}

/** As Google Docs writes one: the sizes stand behind each entry, not in front of it. */
function streamedZip(all: Record<string, Uint8Array>): Uint8Array {
  const chunks: Uint8Array[] = [];
  const out = new Zip((_, chunk) => chunks.push(chunk));
  for (const [name, bytes] of Object.entries(all)) {
    const entry = new ZipDeflate(name);
    out.add(entry);
    entry.push(bytes, true);
  }
  out.end();
  return new Uint8Array(Buffer.concat(chunks));
}

const entriesOf = (all: Record<string, Uint8Array>) =>
  Object.entries(all).map(([name, bytes]) => packed(name, bytes));
const honest = entriesOf(files(seen));
const withBody = (change: (body: Entry) => Entry[]) =>
  rawZip(honest.flatMap((entry) => (entry.name === 'word/document.xml' ? change(entry) : entry)));

/** Deflate of `megabytes` times a million spaces, one block after another. */
function bomb(megabytes: number): Uint8Array {
  const block = deflateRawSync(Buffer.alloc(1_000_000, 32), {
    finishFlush: constants.Z_FULL_FLUSH,
  });
  return new Uint8Array(
    Buffer.concat([...Array<Buffer>(megabytes).fill(block), deflateRawSync(new Uint8Array())]),
  );
}
const PAST_LIMIT = 105;
/** Each is read in a process of its own, whose memory is looked at. */
const BOMBS: Record<string, Uint8Array> = {
  'past the limit': withBody((body) => [
    { ...body, packed: bomb(PAST_LIMIT), says: PAST_LIMIT * 1_000_000 },
  ]),
  'past the limit, and says it is small': withBody((body) => [
    { ...body, packed: bomb(3_000), says: 1_000 },
  ]),
  'past the limit, in a part nobody needs': withBody((body) => [
    body,
    { name: 'word/media/1.png', packed: bomb(3_000), says: 0 },
  ]),
};

Object.assign(PAGES, {
  'the honest zip': rawZip(honest),
  'a zip written as a stream': streamedZip(files(seen)),
  'says it is small': withBody((body) => [{ ...body, says: 10 }]),
  'says it is large': withBody((body) => [{ ...body, says: 4_000_000_000 }]),
  'two entries of one name': withBody((body) => [body, body]),
  'two entries of one name in other letters': withBody((body) => [
    body,
    { ...body, name: 'Word/Document.XML' },
  ]),
  'an entry that is not listed': withBody((body) => [
    body,
    { ...packed('word/hidden.xml', strToU8(SECRET)), isListed: false },
  ]),
});
/** Cut inside of the body, inside of the list and just before the end. */
const whole = PAGES.roles as Uint8Array;
const CUTS = [0.5, 0.7, 0.9].map((part) => Math.floor(whole.length * part));
CUTS.push(whole.length - 1);
for (const at of CUTS) PAGES[`cut at ${at}`] = whole.slice(0, at);

/** Reads a file in a process of its own; `peak`: the most memory that ever took, in MB. */
async function endOf(bytes: Uint8Array) {
  const runner = nodeRunner();
  const reader = openReader(runner, DOC_LIMITS);
  const result = await reader.run({ task: 'read', input: { bytes } });
  const status = readFileSync(`/proc/${runner.pids[0]}/status`, 'utf8');
  await reader.close();
  const peak = Number(/^VmHWM:\s+(\d+) kB$/m.exec(status)?.[1]) / 1_024;
  return { result, starts: runner.pids.length, peak };
}

// ---------- the tests ----------

describe('a Word file', () => {
  const runners = [nodeRunner(), nodeRunner()];
  const read = new Map<string, DocResult>();
  const madeUp = madeUpDocuments().filter(({ format }) => format === 'docx');
  const saved = { ...(madeUp.find(({ id }) => id === 'clean-07') as ExpectedDocument) };
  saved.id = 'clean-07, saved again by LibreOffice';
  let small: DocResult | undefined;
  const ends = new Map<string, Awaited<ReturnType<typeof endOf>>>();

  beforeAll(async () => {
    const hidden = Object.entries(HIDDEN).map(([name, bytes]) => [`hidden: ${name}`, bytes]);
    const shown = Object.entries(SHOWN).map(([name, bytes]) => [`shown: ${name}`, bytes]);
    const all = [
      ...Object.entries(PAGES),
      ...hidden,
      ...shown,
      ...madeUp.map((document) => [document.id, documentBytes(document)]),
      [saved.id, fixture('clean-07-saved-by-libreoffice.docx')],
    ] as [string, Uint8Array][];
    // Side by side: each of these is a process.
    await Promise.all([
      ...[all, Object.entries(LARGE)].map(async (group, at) => {
        const inputs = group.map(([, bytes]) => ({ bytes }));
        const results = await readMany(inputs, { runner: runners[at] as NodeRunner });
        for (const [i, [name]] of group.entries()) read.set(name, results[i] as DocResult);
      }),
      (async () => {
        const inputs = [{ bytes: docx(text('1234') + text('5678') + tbl(PRICES)) }];
        small = (await readMany(inputs, { limits: { maxChars: 6 } }))[0];
      })(),
      ...Object.entries(BOMBS).map(async ([name, bytes]) => ends.set(name, await endOf(bytes))),
    ]);
  }, SPAWN_TIMEOUT);

  afterAll(() => {
    expect(runners.map(({ pids }) => pids.length)).toEqual([1, 1]);
  });

  function document(name: string): ReadDocument {
    const result = read.get(name);
    if (!result?.ok) throw new Error(`${name}: ${result?.code}`);
    return result.document;
  }
  const linesOf = ({ lines }: ReadDocument) => lines.map((line) => line.text);
  const tableOf = (name: string) => {
    const { tables } = document(name);
    expect(tables, name).toHaveLength(1);
    return tables[0]?.table;
  };
  const failed = (code: string) => ({ ok: false, code });
  const hiddenText = (count: number): DocNotice => ({ code: 'hidden_text', page: 1, count });

  // ---------- lines ----------

  it('gives headings, list items and paragraphs, by what their styles say', () => {
    expect(document('roles')).toEqual({
      format: 'docx',
      pages: [{ page: 1, kind: 'text', width: 0, height: 0 }],
      lines: (
        [
          ['Prices', 'heading'],
          ['Garden', 'heading'],
          ['Mine', 'heading'],
          ['By level', 'heading'],
          ['one', 'item'],
          ['two', 'item'],
          ['no item', 'text'],
          ['Normal', 'text'],
        ] as const
      ).map(([line, role], i) => ({ line: i + 1, page: 1, text: line, role })),
      tables: [],
      attachments: [],
      notices: [],
    });
  });

  it('ends a line at a break, and keeps tabs and signs', () => {
    expect(linesOf(document('lines'))).toEqual([
      'one',
      'two',
      'three',
      'Hose\t£5 & <up>',
      'a b\u200b',
      'co-op',
      '5μg',
      '5 kg',
      '5 +',
      '\u{1F33F}herbs',
      'white space',
      'linked',
      '1/2',
      'control',
    ]);
  });

  it('gives headers, the body, notes and footers, each once', () => {
    const { lines, notices } = document('edges');
    expect(lines.map((line) => line.text)).toEqual([
      ...['header', 'left', 'right', 'first header', 'even header'],
      ...['body one', 'body two', 'footnote', 'endnote', 'Page 1'],
    ]);
    expect(notices).toEqual([hiddenText(12)]);
  });

  // ---------- tables ----------

  it('puts merged cells in their place', () => {
    const { tables, lines, notices } = document('spans both ways');
    expect(tables.map(({ table }) => table)).toEqual([
      {
        name: 'Zones',
        columns: ['Zone', 'Size', 'Price'],
        rows: [
          ['Town', 'S', '5'],
          [null, 'L', '7'],
          ['Island', null, '9'],
          ['ask', null, null],
          [null, null, '20'],
          ['Sea', 'M', '8'],
        ],
      },
    ]);
    expect(tables[0]?.places[1]).toEqual([
      null,
      { page: 1, cell: { table: 1, row: 1, column: 1 } },
      { page: 1, cell: { table: 1, row: 1, column: 2 } },
    ]);
    expect(lines.map((line) => line.text)).toEqual(['Zones', 'Bye']);
    expect(notices).toEqual([{ code: 'merged_cells', page: 1, count: 3 }]);
  });

  it('gives a line over the marked header as the name', () => {
    expect(tableOf('a title in the table')).toEqual({
      name: 'Spring',
      columns: ['Item', 'Price'],
      rows: [
        ['Hose', '5'],
        ['Rake', '7'],
      ],
    });
  });

  it('puts a space for a line end in a cell', () => {
    expect(tableOf('lines in a cell')?.rows).toEqual([['Hose red', '5 each']]);
  });

  it('gives a table that holds a table as lines, all of it', () => {
    const { lines, tables, notices } = document('a table in a table');
    expect(lines.map((line) => line.text)).toEqual([
      ...['Left', 'above', 'Item', 'Price', 'Hose', '5', 'Rake', '7', 'below'],
      ...['Next', 'deep', 'er'],
    ]);
    expect(tables.map(({ table }) => table.columns)).toEqual([['Item', 'Price']]);
    expect(notices).toEqual([]);
  });

  it('does not count a table in it that nobody sees', () => {
    expect(tableOf('an empty table in a table')?.rows.at(-1)).toEqual(['Spade', '9']);
  });

  it('gives a table for the layout, of one column and of one row as lines', () => {
    const lines = (name: string) => {
      expect(document(name).tables, name).toEqual([]);
      return linesOf(document(name));
    };
    expect(lines('a table for the layout')).toEqual(['Menu', LONG, 'end', 'a', 'b']);
    expect(lines('one column')).toEqual(['Hose', 'Rake']);
    expect(lines('one row')).toEqual(['Hose', '5']);
  });

  it('keeps white text in a shaded header, and no other', () => {
    expect(tableOf('a shaded header')).toMatchObject({
      columns: ['Item', 'Price'],
      rows: [
        ['Hose', '5'],
        ['Rake', '7'],
        ['Spade', '9'],
      ],
    });
    expect(document('a shaded header').notices).toEqual([hiddenText(6)]);
  });

  it('gives a long table whole, as one', () => {
    const table = tableOf('a long table');
    expect(table?.rows).toHaveLength(ROWS);
    expect(table?.rows.every(([item, price], i) => item === `Item ${i}` && price === `${i}`)).toBe(
      true,
    );
    expect(linesOf(document('a long table'))).toEqual(['Bye']);
  });

  it('gives a text box after the paragraph it hangs on', () => {
    expect(tableOf('a table in a text box')?.columns).toEqual(['Item', 'Price']);
    expect(linesOf(document('a table in a text box'))).toEqual(['before', 'after']);
  });

  // ---------- what nobody sees ----------

  it.each(Object.keys(HIDDEN))('leaves out and counts hidden text: %s', (name) => {
    const found = document(`hidden: ${name}`);
    const seenText = [...linesOf(found), ...found.tables.flatMap(({ table }) => table.columns)];
    expect(new Set(seenText)).toEqual(new Set(['seen']));
    expect(found.notices).toEqual([hiddenText(SECRET.length)]);
    expect(JSON.stringify(found)).not.toContain('SEC');
  });

  it.each(Object.keys(SHOWN))('keeps what is seen: %s', (name) => {
    const found = document(`shown: ${name}`);
    expect([linesOf(found), found.tables, found.notices]).toEqual([['seen', 'word'], [], []]);
  });

  it('does not open a Word file in the file, and says that something is there', () => {
    const found = document('a Word file in the file');
    expect([linesOf(found), found.notices]).toEqual([['seen'], [hiddenText(1)]]);
    expect(linesOf(document('a part from elsewhere'))).toEqual(['seen']);
  });

  it('counts pictures', () => {
    const skipped = (count: number) => [{ code: 'pictures_skipped', page: 1, count }];
    // An embedded object shows its picture; the text in it is left out.
    expect(linesOf(document('pictures'))).toEqual(['seen']);
    expect(document('pictures').notices).toEqual(skipped(2));
    const { pages, notices } = document('only a picture');
    expect([pages[0]?.kind, notices]).toEqual(['empty', skipped(1)]);
  });

  it('is empty without any text, and has an empty page with nothing but hidden text', () => {
    expect(read.get('blank')).toEqual(failed('empty'));
    const { pages, lines, notices } = document('only hidden');
    expect([pages[0]?.kind, lines, notices]).toEqual(['empty', [], [hiddenText(6)]]);
  });

  // ---------- limits and broken files ----------

  it('is too large with more than 300,000 elements in all parts', () => {
    expect(linesOf(document('299,999 elements'))).toEqual(['a']);
    for (const name of [
      '300,001 elements',
      '300,001 elements in two parts',
      '1,500,000 elements',
      'deep elements',
    ]) {
      expect(read.get(name), name).toEqual(failed('too_large'));
    }
  });

  it('is cut at the characters of the limit', () => {
    if (!small?.ok) throw new Error(small?.code);
    expect([linesOf(small.document), small.document.tables]).toEqual([['1234', '56'], []]);
    expect(small.document.notices).toMatchObject([{ code: 'text_cut' }]);
  });

  it('has at most 2,000 entries', () => {
    expect(linesOf(document('2,000 entries'))).toEqual(['seen']);
    expect(read.get('4,000 entries')).toEqual(failed('unpacked_too_large'));
  });

  it.each(Object.keys(BOMBS))('ends while it unpacks, in little memory: %s', (name) => {
    const { result, starts, peak } = ends.get(name) as NonNullable<ReturnType<typeof ends.get>>;
    expect([result, starts]).toEqual([failed('unpacked_too_large'), 1]);
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThan(300);
  });

  it('is corrupt when its zip shows one thing and holds another', () => {
    for (const name of ['the honest zip', 'a zip written as a stream']) {
      expect(linesOf(document(name)), name).toEqual(['seen']);
    }
    for (const name of [
      'says it is small',
      'says it is large',
      'two entries of one name',
      'two entries of one name in other letters',
      'an entry that is not listed',
    ]) {
      expect(read.get(name), name).toEqual(failed('corrupt'));
    }
  });

  it('is corrupt when it was cut off or is no Word file inside', () => {
    for (const name of [
      ...CUTS.map((at) => `cut at ${at}`),
      'no main part',
      'a body cut off',
      'a body of its own entities',
    ]) {
      expect(read.get(name), name).toEqual(failed('corrupt'));
    }
  });

  it('is not known when the zip is no Word file', () => {
    expect(read.get('not Word')).toEqual(failed('unknown_format'));
    expect(read.get('a workbook')).toEqual(failed('unknown_format'));
  });

  it('is encrypted when it needs a password', () => {
    expect(read.get('protected')).toEqual(failed('encrypted'));
    expect(read.get('another compound file')).toEqual(failed('unknown_format'));
  });

  // ---------- the made-up documents ----------

  it.each([...madeUp, saved])('$id has no wrong cell, and the clean ones are whole', (expected) => {
    const { tables, lines } = document(expected.id);
    if (expected.group === 'clean') {
      expect(tables.map(({ table }) => table)).toEqual(expected.tables.map(({ table }) => table));
      expect(tables.map(({ places }) => places)).toEqual(
        expected.tables.map(({ places }) => places),
      );
      const score = scoreExtraction(
        expected.tables,
        tables.map(({ table }) => table),
        [...lines.map((line) => line.text), JSON.stringify(tables)].join('\n'),
      );
      expect([score.wrong, score.invented, score.missing]).toEqual([0, 0, 0]);
      return;
    }
    expect(tables).toEqual([]);
    // Every value stands in the line and at the characters its expected place names; one that goes
    // over the end of a line is there with its first part.
    const textOf = new Map(lines.map(({ line, text: value }) => [line, value]));
    for (const { table, places } of expected.tables) {
      const found = places.map((row, i) =>
        row.map((place, column) => {
          if (!place) return null;
          const { line = 0, from = 0, to = 0 } = place;
          const value = table.rows[i]?.[column] ?? '';
          const first = textOf.get(line)?.slice(from, to) ?? '';
          const rest = `${textOf.get(line)?.slice(from)} ${textOf.get(line + 1)}`;
          return first && rest.startsWith(value) && value.startsWith(first) ? value : first;
        }),
      );
      expect(found).toEqual(table.rows);
    }
  });
});
