// The reader of Word files (docs/design/part-40-documents.md 10.1, "Word and HTML tables", D3, D8
// and D14). The file is unpacked under count, its text that a person sees is written again as a
// small file of this package's own (word-story.ts), and `officeparser` reads that one.
import { strToU8, zipSync } from 'fflate';
import type { CellMetadata, OfficeContentNode } from 'officeparser';
import { Collector } from './collect.ts';
import { Giver, page, UNSEEN } from './give.ts';
import { Grid, type Line } from './html-table.ts';
import { decodeText } from './kind.ts';
import type { DocLimits } from './limits.ts';
import type { Outcome } from './process/entry.ts';
import type { ReadContext } from './reader.ts';
import { WordFile } from './word-file.ts';
import { isOn, Styles, Theme } from './word-look.ts';
import { DOUBT, type Found, type Notes, PIECE, type Piece, Story } from './word-story.ts';
import { type Budget, Stop, walk } from './word-xml.ts';

export async function readWord({ bytes, limits, resume, emit }: ReadContext): Promise<Outcome> {
  const collect = new Collector({ emit, limits, resume });
  const give = new Giver(collect);
  try {
    let table: Table | null = null;
    for (const { xml, goesOn } of seenIn(bytes, limits, give.given)) {
      const nodes = await parse(xml, limits);
      for (const [i, node] of nodes.entries()) {
        if (node.type === 'table') {
          table ??= new Table();
          table.add(node);
          if (goesOn && i === nodes.length - 1) continue;
          table.give(give);
          table = null;
        } else for (const line of linesOf([node])) give.line(line);
        if (collect.full) await collect.send();
      }
    }
  } catch (error) {
    if (error instanceof Stop) return { code: error.code };
    throw error;
  }
  const { lines, tables, hidden, pictures } = give.finish();
  const isEmpty = lines + tables === 0;
  if (isEmpty && hidden + pictures === 0) return { code: 'empty' };
  await collect.send();
  await emit.page({ page, kind: isEmpty ? 'empty' : 'text', width: 0, height: 0 }, null);
}

// ---------- the parts of the file ----------

/** The XML of all that is seen: the headers, the body, the notes, then the footers, each once.
 * What is not is counted in `found`. */
function seenIn(bytes: Uint8Array, limits: DocLimits, found: Found): Piece[] {
  const budget: Budget = { elements: limits.maxElements };
  const file = new WordFile(bytes, limits, budget);
  const main = keyOfType(file.relations(''), 'officeDocument');
  const body = main === undefined ? null : file.part(main);
  if (main === undefined || !body) throw new Stop('corrupt');
  const relations = file.relations(main);
  const partOf = (type: string) => file.part(keyOfType(relations, type) ?? '');

  const theme = new Theme();
  const themePart = partOf('theme');
  if (themePart) walk(themePart, budget, theme);
  let hasEvenPages = false;
  const settings = partOf('settings');
  if (settings) {
    walk(settings, budget, {
      open: (element) => {
        if (element.name === 'w:evenAndOddHeaders') hasEvenPages = isOn(element);
        else if (element.name === 'w:clrSchemeMapping') theme.map(element);
      },
    });
  }
  const styles = new Styles(theme);
  const stylesPart = partOf('styles');
  if (stylesPart) walk(stylesPart, budget, styles);

  const read = (part: Uint8Array, options: { isHidden?: boolean; notes?: Notes } = {}) => {
    const story = new Story({ styles, found, maxChars: limits.maxChars, ...options });
    walk(part, budget, story);
    return story;
  };
  const story = read(body);
  const notesOf = (type: string, notes: Notes) => {
    const part = partOf(type);
    return part ? read(part, { notes }).finish() : [];
  };
  const edges = { header: [] as Piece[], footer: [] as Piece[] };
  const done = new Set<string>();
  const chunks = new Set(keysOfType(relations, 'aFChunk'));
  for (const kind of ['header', 'footer'] as const) {
    // One that no page shows is hidden text.
    const named = kind === 'header' ? story.headers : story.footers;
    const isShown = (id: string) =>
      [...(named.get(id) ?? [])].some((pages) => pages !== 'even' || hasEvenPages);
    const parts = [...relations].filter(([, { type }]) => type === kind);
    const order = new Map([...named.keys()].map((id, i) => [id, i]));
    const placeOf = (id: string) => order.get(id) ?? order.size;
    parts.sort(([a], [b]) => placeOf(a) - placeOf(b));
    for (const isHidden of [false, true]) {
      const targets = new Set<string>();
      for (const [id, { target }] of parts) {
        if (!done.has(target) && isShown(id) !== isHidden) targets.add(target);
      }
      for (const [target, part] of file.parts([...targets])) {
        done.add(target);
        edges[kind].push(...read(part, { isHidden }).finish());
        for (const chunk of keysOfType(file.relations(target), 'aFChunk')) chunks.add(chunk);
      }
    }
  }
  const footnotes = notesOf('footnotes', story.footnotes);
  const endnotes = notesOf('endnotes', story.endnotes);
  const comments = partOf('comments');
  if (comments) read(comments, { isHidden: true });
  for (const type of ['footnotes', 'endnotes']) {
    const key = keyOfType(relations, type);
    if (key === undefined) continue;
    for (const chunk of keysOfType(file.relations(key), 'aFChunk')) chunks.add(chunk);
  }
  for (const chunk of chunks) found.hidden += lettersIn(file.part(chunk));

  return bundle([...edges.header, ...story.finish(), ...footnotes, ...endnotes, ...edges.footer]);
}

const keysOfType = (relations: ReturnType<WordFile['relations']>, wanted: string): string[] =>
  [...relations.values()].filter(({ type }) => type === wanted).map(({ target }) => target);
const keyOfType = (relations: ReturnType<WordFile['relations']>, wanted: string) =>
  keysOfType(relations, wanted)[0];

/** About how many letters another file inside of this one holds, at least one. A Word file in it
 * is not opened. */
function lettersIn(part: Uint8Array | null): number {
  if (!part) return 0;
  if (part[0] === 0x50 && part[1] === 0x4b) return 1;
  // Without the tags of HTML and the words of RTF.
  const text = decodeText(part).text.replace(/<[^<>]*>|\\[a-z]+-?\d* ?|[{}]/gi, '');
  return Math.max(1, text.replace(UNSEEN, '').length);
}

/** Joins what is small, so that a file of many headers is not many files for the parser. */
function bundle(pieces: Piece[]): Piece[] {
  const bundles: Piece[] = [];
  let open = '';
  for (const { xml, goesOn } of pieces) {
    open += xml;
    if (open.length < PIECE && !goesOn) continue;
    bundles.push({ xml: open, goesOn });
    open = '';
  }
  if (open !== '') bundles.push({ xml: open, goesOn: false });
  return bundles;
}

// ---------- the parser ----------

const DOCUMENT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const TYPES =
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  `<Override PartName="/word/document.xml" ContentType="${DOCUMENT}"/></Types>`;
const RELATIONS =
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/**
 * The parser puts simple stand-ins for these into the process. pdf.js would take them for the ones
 * of a browser, and a PDF read by the same process afterwards would lose text that is seen.
 */
const STAND_INS = ['DOMMatrix', 'ImageData'];

/** What the parser finds in a body: paragraphs, headings, list items and tables. */
async function parse(body: string, limits: DocLimits): Promise<OfficeContentNode[]> {
  const { OfficeParser } = await import('officeparser');
  const file = zipSync(
    {
      '[Content_Types].xml': strToU8(TYPES),
      '_rels/.rels': strToU8(RELATIONS),
      'word/document.xml': strToU8(
        `<w:document xmlns:w="${WORD}"><w:body>${body}</w:body></w:document>`,
      ),
    },
    { level: 0 },
  );
  const added = STAND_INS.filter((name) => !(name in globalThis));
  const { content } = await OfficeParser.parseOffice(Buffer.from(file.buffer), {
    fileType: 'docx',
    ocr: false,
    extractAttachments: false,
    allowRemoteAssets: false,
    decompressionLimits: {
      maxUncompressedBytes: limits.maxUnpackedBytes,
      maxZipEntries: limits.maxEntries,
      // The file's own were counted. A list item in a cell is four of them and can be six here.
      maxXmlElements: limits.maxElements * 2,
      maxTableCells: limits.maxElements,
    },
  }).finally(() => {
    for (const name of added) Reflect.deleteProperty(globalThis, name);
  });
  return content;
}

/** The lines of paragraphs, and of tables with all that is in them. */
function* linesOf(nodes: readonly OfficeContentNode[]): Generator<Line> {
  for (const { type, text = '', children = [] } of nodes) {
    if (type === 'table' || type === 'row' || type === 'cell') {
      yield* linesOf(children);
      continue;
    }
    const role = type === 'heading' ? 'heading' : type === 'list' ? 'item' : 'text';
    for (const line of text.split('\n')) {
      if (line.startsWith(DOUBT)) yield { role, text: line.slice(1), maybeHidden: true };
      else if (line !== '') yield { role, text: line };
    }
  }
}

class Table {
  readonly #grid = new Grid();
  #isLayout = false;

  /** Its rows, or some of them. */
  add(table: OfficeContentNode): void {
    const grid = this.#grid;
    for (const row of table.children ?? []) {
      grid.beginRow();
      for (const { metadata, children = [] } of row.children ?? []) {
        const { col, colSpan, style } = metadata as CellMetadata;
        if (children.length === 0) {
          grid.reachOn(col);
          continue;
        }
        grid.beginCell(style === 'header', colSpan, 1, col);
        for (const line of linesOf(children)) this.#isLayout = !grid.line(line) || this.#isLayout;
        this.#isLayout ||= children.some(
          (inner) => inner.type === 'table' && !linesOf([inner]).next().done,
        );
      }
    }
  }

  /** With a table in it that has text, or a cell too long for a table, it is there for the layout:
   * then all its text is lines. */
  give(give: Giver): void {
    if (this.#isLayout) give.grid(this.#grid);
    else give.table(this.#grid, ' ');
  }
}
