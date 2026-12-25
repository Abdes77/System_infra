// Reads the body, a header, a footer or the notes of a Word file and writes the same text again as
// a small Word body of its own: only paragraphs and tables, only what a person sees, only
// names this package chose. The parser gets that and never the file's own XML
// (docs/design/part-40-documents.md D3, D8).
import { SEEN, UNSEEN } from './give.ts';
import { seenSigns } from './signs.ts';
import {
  addToParagraph,
  addToRun,
  hasEdge,
  isBlank,
  isLow,
  isOn,
  isTiny,
  nearest,
  type ParagraphLook,
  type RunLook,
  type Shade,
  type Style,
  type Styles,
  shadeOf,
} from './word-look.ts';
import type { Visitor, XmlElement } from './word-xml.ts';

/** Whole paragraphs and tables, about `PIECE` characters of XML. `goesOn`: its last table does, with
 * the first one of the next piece. */
export interface Piece {
  xml: string;
  goesOn: boolean;
}
/** What the parts of a file gave together. */
export interface Found {
  /** Characters nobody sees, without white space. */
  hidden: number;
  /** Of which it cannot be told. */
  unsure: number;
  pictures: number;
}
/** Stands before a line of which a part is perhaps hidden: the parser knows no other place for it.
 * It is no character, and none that a file holds comes through. */
export const DOUBT = '\ufdd0';

/** What stands behind a text, from the inside to the outside. */
interface Ground {
  shade?: Shade | undefined;
  /** Of a table: its style, which can shade some of its cells. */
  style?: Style;
  outer: Ground | null;
}
interface Paragraph {
  style: Style;
  look: ParagraphLook;
  /** What is said of the mark at its end. */
  mark: RunLook;
  /** Behind the whole of it. */
  ground: Ground | null;
  text: string;
  /** The text boxes that hang on it. */
  after: string;
}
interface Run {
  own: RunLook;
  seen?: Visibility;
}
/** `gone` takes no room on the page, `blank` does; `unsure` is one of them or seen. */
type Visibility = 'seen' | 'gone' | 'blank' | 'unsure';
interface Table {
  ground: Required<Ground>;
  /** It stands in a table that stands in a table: its text is all that counts. */
  isDeep: boolean;
  /** So far each row was marked as a header. */
  isHeader: boolean;
  /** Its first rows are in a piece of their own. */
  isCut: boolean;
  /** Where the next cell stands, and the columns in which a merged cell reaches down. */
  column: number;
  readonly merged: Set<number>;
  row: Row | null;
}
interface Row {
  ground: Ground;
  isHeader: boolean;
  isGone: boolean;
  /** Columns it leaves free. */
  before: number;
  after: number;
  cell: Cell | null;
}
interface Cell {
  ground: Ground;
  span: number;
  /** A merged cell begins here or goes on from above. */
  merge: 'start' | 'on' | null;
  /** It lies under the cell above. */
  isCovered: boolean;
}

type Open = (() => void) | false | undefined;

/** Text that was deleted, how things looked before a change, and what is no text at all. */
const LEFT_OUT = new Set([
  ...['w:del', 'w:moveFrom', 'w:rPrChange', 'w:pPrChange', 'w:sectPrChange', 'w:tblPrChange'],
  ...['w:tblPrExChange', 'w:trPrChange', 'w:tcPrChange', 'w:tblGridChange', 'w:numberingChange'],
  ...['w:sdtPr', 'w:sdtEndPr', 'w:control', 'm:rPr', 'm:ctrlPr'],
]);
const PICTURES = new Set(['a:blip', 'v:imagedata', 'c:chart', 'other:chart', 'dgm:relIds']);
/** Signs that Word keeps as elements of their own. */
const SIGNS: ReadonlyMap<string, string> = new Map([
  ['w:tab', '\t'],
  ['w:ptab', '\t'],
  ['w:br', '\n'],
  ['w:cr', '\n'],
  ['w:noBreakHyphen', '-'],
]);
/** Letters of the font Symbol, whose characters have no other name in the file. */
const SYMBOLS: ReadonlyMap<string, string> = new Map(
  ['A Α', 'B Β', 'G Γ', 'D Δ', 'Q Θ', 'L Λ', 'P Π', 'S Σ', 'F Φ', 'Y Ψ', 'W Ω', 'a α', 'b β']
    .concat(['g γ', 'd δ', 'e ε', 'q θ', 'l λ', 'm μ', 'p π', 'r ρ', 's σ', 't τ', 'f φ', 'w ω'])
    .concat(['\xa3 ≤', '\xb0 °', '\xb1 ±', '\xb3 ≥', '\xb4 ×', '\xb8 ÷', '\xb9 ≠', '\xbb ≈'])
    .map((pair) => [pair.slice(0, 1), pair.slice(2)]),
);
/** The widest table Word knows has 63 columns. */
const MAX_SPAN = 63;
/** Characters of XML that go to the parser at once. */
export const PIECE = 500_000;

const spanOf = (element: XmlElement): number =>
  Math.min(MAX_SPAN, Math.max(0, Number.parseInt(element.get('w:val') ?? '', 10) || 0));

const escapeXml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Without the white space of XML at its ends. A hard space there is text of the file. */
function trimXml(text: string): string {
  const isSpace = (at: number) => /[\t\n\r ]/.test(text.charAt(at));
  let [from, to] = [0, text.length];
  while (from < to && isSpace(from)) from++;
  while (to > from && isSpace(to - 1)) to--;
  return text.slice(from, to);
}

/** The notes that are seen, by their ids; false for one of which it cannot be told. */
export type Notes = Map<string, boolean>;

export class Story implements Visitor {
  readonly #pieces: Piece[] = [];
  /** The parts that sections name, by the ids of their relations, in their order, each with the
   * pages it stands on: `first` only when a section with another first page has it. */
  readonly headers = new Map<string, Set<string>>();
  readonly footers = new Map<string, Set<string>>();
  /** The notes that a person finds a mark of. */
  readonly footnotes: Notes = new Map();
  readonly endnotes: Notes = new Map();

  readonly #styles: Styles;
  readonly #found: Found;
  readonly #maxChars: number;
  readonly #notes: Readonly<Notes> | null;

  /** What was written since the last piece, or since the open row, cell or text box began. */
  #out = '';
  #level = 0;
  /** Lines of one role that were not written yet. */
  #lines: string[] = [];
  #role = '';
  #chars = 0;
  /** Characters seen so far. */
  #seen = 0;
  /** The header and the footer of a first page; a section that names none has those before it. */
  readonly #first = new Map<string, Set<string>>();
  /** The open section has another first page. */
  #hasFirstPage = false;
  /** In the body, or in a note that is read. */
  #isOpen = false;
  /** In how many things nobody sees, and in how many that are not there any more. */
  #hiding = 0;
  #gone = 0;
  /** In how many of which it cannot be told. */
  #doubts = 0;
  /** Whether an element says of those in it, not known to Word, that their contents stay. */
  readonly #keeps = new WeakMap<XmlElement, boolean>();
  /** The open fields: true from where the result begins, which is what a person sees of one. */
  #fields: boolean[] = [];
  /** How many of them did not come to it. */
  #instructions = 0;
  /** The open choices between ways to say one thing: true when one was taken. */
  readonly #choices: boolean[] = [];

  #paragraph: Paragraph | null = null;
  #run: Run | null = null;
  #table: Table | null = null;
  /** How many tables are open, those around a text box too. */
  #tables = 0;
  /** The run properties that are open. */
  #look: RunLook | null = null;
  /** The text that is open: null when it is not seen. */
  #text: { value: string; isKept: boolean; isUnsure: boolean } | null = null;
  #isText = false;
  /** What fills the open shape. */
  #fill: Shade | undefined;
  /** What is behind the open text box. */
  #ground: Ground | null = null;

  /** `isHidden`: all of it is only counted. `notes`: the ids of the notes that are seen. */
  constructor(options: {
    styles: Styles;
    found: Found;
    maxChars: number;
    isHidden?: boolean;
    notes?: Readonly<Notes>;
  }) {
    this.#styles = options.styles;
    this.#found = options.found;
    this.#maxChars = options.maxChars;
    this.#notes = options.notes ?? null;
    if (options.isHidden) this.#hiding = 1;
  }

  finish(): Piece[] {
    this.#add('');
    this.#cut(this.#out, false);
    return this.#pieces;
  }

  open(element: XmlElement): Open {
    const { name } = element;
    // Word leaves out what it does not know, with the text in it, or without when the file says so.
    if (name.startsWith('strange:')) return this.#keepsText(element) ? this.#doubt() : this.#hide();
    if (name.startsWith('mc:')) return this.#openChoice(element);
    if (element.parent?.name === 'w:trPr') return this.#openOfRow(element);
    if (LEFT_OUT.has(name)) return false;
    switch (name) {
      case 'w:body':
      case 'w:hdr':
      case 'w:ftr':
      case 'w:comment':
        return this.#begin();
      case 'w:footnote':
      case 'w:endnote':
        return this.#openNote(element);
      case 'w:sectPr':
      case 'w:titlePg':
      case 'w:headerReference':
      case 'w:footerReference':
        return this.#openSection(element);
      case 'w:p':
        return this.#isOpen && !this.#paragraph && this.#openParagraph();
      case 'w:tbl':
        return this.#isOpen && !this.#paragraph && this.#openTable();
      case 'w:tr':
        return this.#openRow();
      case 'w:tc':
        return this.#openCell();
      case 'w:tcPr':
        return () => this.#cover();
      case 'w:r':
      case 'm:r': {
        const outer = this.#run;
        this.#run = { own: {} };
        return () => {
          this.#run = outer;
        };
      }
      case 'w:rPr':
        return this.#openLook(element);
      case 'w:t':
      case 'm:t':
        return this.#openText(element);
      case 'w:object':
        if (this.#isSeen()) this.#found.pictures++;
        return false;
      case 'w:txbxContent':
        return this.#openTextBox();
      case 'w:drawing':
      case 'w:pict':
      case 'wps:wsp':
      case 'v:group':
      case 'v:shape':
      case 'v:rect':
      case 'v:roundrect':
      case 'v:oval':
        return this.#openShape(element);
      // A part of a formula that only takes its room.
      case 'm:phant': {
        const hiding = this.#hiding;
        return () => {
          this.#hiding = hiding;
        };
      }
      case 'm:show':
        if (/^(?:0|false|off)$/.test(element.get('m:val') ?? '')) this.#hiding++;
        return undefined;
      // The parts of a fraction and of a power stand in a line here.
      case 'm:den':
        this.#addSign('/');
        return undefined;
      case 'm:sup':
        this.#addSign('^');
        return undefined;
    }
    if (PICTURES.has(name)) {
      if (this.#isSeen()) this.#found.pictures++;
      return undefined;
    }
    return this.#openRest(element);
  }

  /** What stands in properties, in a run and in a drawing. */
  #openRest(element: XmlElement): Open {
    const { name, parent } = element;
    if (this.#look) {
      addToRun(this.#look, element, this.#styles.theme);
      return undefined;
    }
    if (name === 'wp:docPr' || name.endsWith(':cNvPr')) {
      // Until the end of the drawing.
      if (/^(?:1|true)$/.test(element.attributes.hidden ?? '')) this.#hiding++;
      return undefined;
    }
    switch (parent?.name) {
      case 'w:r':
        this.#openOfRun(element);
        return name === 'w:fldChar' ? false : undefined;
      case 'w:pPr':
      case 'w:numPr':
        if (name === 'w:pStyle' && this.#paragraph) {
          this.#paragraph.style = this.#styles.find('paragraph', element.get('w:val'));
        } else if (this.#paragraph)
          addToParagraph(this.#paragraph.look, element, this.#styles.theme);
        break;
      case 'w:tblPr':
        if (name === 'w:tblStyle' && this.#table) {
          this.#table.ground.style = this.#styles.find('table', element.get('w:val'));
        } else if (name === 'w:shd' && this.#table)
          this.#table.ground.shade = shadeOf(element, this.#styles.theme);
        break;
      case 'w:tblPrEx':
        if (name === 'w:shd' && this.#table?.row)
          this.#table.row.ground.shade = shadeOf(element, this.#styles.theme);
        break;
      case 'w:tcPr':
        this.#openOfCell(element);
        break;
      case 'wps:spPr':
        if (name === 'a:noFill') this.#fill = null;
        else if (/^a:(?:solid|grad|patt|blip|grp)Fill$/.test(name)) this.#fill = 'pattern';
        break;
      case 'a:solidFill': {
        if (parent.parent?.name !== 'wps:spPr') break;
        const { val = '' } = element.attributes;
        if (name === 'a:srgbClr' && /^[0-9a-f]{6}$/i.test(val)) this.#fill = val;
        else if (name === 'a:schemeClr' && /^(?:bg|lt)1$/.test(val)) this.#fill = 'FFFFFF';
        break;
      }
      case 'wps:style':
        if (name === 'a:fillRef' && Number(element.attributes.idx) > 0) this.#fill ??= 'pattern';
        break;
    }
    return undefined;
  }

  // ---------- the parts of a file ----------

  #begin(): Open {
    this.#isOpen = true;
    return () => {
      this.#isOpen = false;
      this.#fields = [];
      this.#instructions = 0;
    };
  }

  #openNote(element: XmlElement): Open {
    // The lines Word draws above the notes are notes too.
    if (/^(?:separator|continuation)/.test(element.get('w:type') ?? '')) return false;
    const end = this.#begin() as () => void;
    const isSeen = this.#notes?.get(element.get('w:id') ?? '');
    if (isSeen) return end;
    const show = isSeen === false ? this.#doubt() : this.#hide();
    return () => {
      show();
      end();
    };
  }

  #openSection(element: XmlElement): Open {
    const { name } = element;
    if (name === 'w:sectPr') {
      this.#hasFirstPage = false;
      return () => {
        if (this.#hasFirstPage) for (const pages of this.#first.values()) pages.add('first');
      };
    }
    if (name === 'w:titlePg') {
      this.#hasFirstPage = isOn(element);
      return undefined;
    }
    const id = element.get('r:id');
    if (id === undefined) return undefined;
    const parts = name === 'w:headerReference' ? this.headers : this.footers;
    const pages = parts.get(id) ?? new Set();
    parts.set(id, pages);
    const type = element.get('w:type') ?? 'default';
    // One part can stand on the first page of one section and on all pages of another.
    if (type === 'first') this.#first.set(name, pages);
    else pages.add(type);
    return undefined;
  }

  // ---------- what is not seen ----------

  #hide(): () => void {
    this.#hiding++;
    return () => {
      this.#hiding--;
    };
  }

  #doubt(): () => void {
    this.#doubts++;
    return () => {
      this.#doubts--;
    };
  }

  #keepsText(element: XmlElement): boolean {
    let keeps = this.#keeps.get(element);
    if (keeps === undefined) {
      keeps =
        element.get('mc:ProcessContent') !== undefined ||
        (element.outer !== null && this.#keepsText(element.outer));
      this.#keeps.set(element, keeps);
    }
    return keeps;
  }

  #openChoice(element: XmlElement): Open {
    const last = this.#choices.length - 1;
    switch (element.name) {
      case 'mc:AlternateContent':
        this.#choices.push(false);
        return () => {
          this.#choices.pop();
        };
      case 'mc:Choice': {
        const needs = (element.attributes.Requires ?? '').trim().split(/\s+/);
        const isKnown = needs.every((prefix) => element.meaning(prefix) !== 'strange');
        if (this.#choices[last] || !isKnown) return false;
        this.#choices[last] = true;
        return undefined;
      }
      case 'mc:Fallback':
        return this.#choices[last] ? false : undefined;
    }
    return undefined;
  }

  /** Whether the open run is seen. */
  #visibility(): Visibility {
    const run = this.#run;
    if (!run || this.#gone + this.#hiding + this.#instructions > 0) return 'gone';
    run.seen ??= this.#judge(run.own);
    return run.seen === 'seen' && this.#doubts > 0 ? 'unsure' : run.seen;
  }

  /** What is said of a run, from the nearest to the farthest. */
  #looks(own: RunLook): RunLook[] {
    const named = this.#styles.find('character', own.style).run;
    const paragraph = this.#paragraph?.style.run ?? {};
    const table = this.#table?.ground.style.run ?? {};
    return [own, named, paragraph, table, this.#styles.defaults];
  }

  #isVanished(own: RunLook): boolean {
    const [, named, ...others] = this.#looks(own) as [RunLook, RunLook, ...RunLook[]];
    return nearest([own, named, this.#paragraph?.mark ?? {}, ...others], 'hidden') === true;
  }

  #judge(own: RunLook): Visibility {
    const looks = this.#looks(own);
    if (this.#isVanished(own) || isTiny(looks) || this.#isFlat()) return 'gone';
    const behind = nearest(looks, 'shade') ?? this.#behind();
    if (!isBlank(looks, behind)) return 'seen';
    return hasEdge(looks) ? 'unsure' : 'blank';
  }

  #isFlat(): boolean {
    const { look, style } = this.#paragraph ?? {};
    return (look?.isFlat ?? style?.paragraph.isFlat ?? this.#styles.paragraph.isFlat) === true;
  }

  /** The nearest shading around the runs of the open paragraph. */
  #behind(): Shade {
    const { look, style, ground = null } = this.#paragraph ?? {};
    let shade = (look?.shade === undefined ? style?.paragraph.shade : look.shade) ?? null;
    for (let at = ground; shade === null && at; at = at.outer) {
      shade = at.style?.shades ? 'pattern' : (at.shade ?? null);
    }
    return shade;
  }

  /** A picture that stands here is seen. */
  #isSeen(): boolean {
    if (!this.#isOpen || this.#gone + this.#hiding + this.#instructions > 0) return false;
    return !this.#run || !this.#isVanished(this.#run.own);
  }

  // ---------- runs ----------

  #openLook({ parent }: XmlElement): Open {
    if (parent?.name === 'w:pPr') this.#look = this.#paragraph?.mark ?? null;
    else this.#look = this.#run && /^[wm]:r$/.test(parent?.name ?? '') ? this.#run.own : null;
    if (!this.#look) return false;
    return () => {
      this.#look = null;
    };
  }

  #openText(element: XmlElement): Open {
    if (!this.#run || !this.#paragraph) return false;
    this.#isText = true;
    const seen = this.#visibility();
    if (seen === 'blank') this.#paragraph.text += ' ';
    if (seen === 'seen' || seen === 'unsure') {
      const isKept = element.attributes['xml:space'] === 'preserve';
      this.#text = { value: '', isKept, isUnsure: seen === 'unsure' };
    }
    return () => {
      const { value = '', isKept, isUnsure = false } = this.#text ?? {};
      const text = (isKept ? value : trimXml(value)).replace(/[^\S\t]+/g, ' ');
      this.#write(text, isUnsure);
      this.#isText = false;
      this.#text = null;
    };
  }

  text(text: string): void {
    if (!this.#isText) return;
    if (this.#text) this.#text.value += this.#clean(text);
    else if (this.#gone === 0) this.#found.hidden += text.replace(UNSEEN, '').length;
  }

  /** Spaces and line ends become one space, and what XML cannot hold goes. */
  #clean(text: string): string {
    // The collector has cut the document before this: that something is here is all it counts.
    if (this.#seen > this.#maxChars) return SEEN.test(text) ? 'x' : '';
    this.#seen += text.replace(UNSEEN, '').length;
    return text.replace(/[\n\r ]+/g, ' ').replace(/[^\P{Cc}\s]|[\p{Cs}\uFDD0\uFFFE\uFFFF]/gu, '');
  }

  #write(text: string, isUnsure: boolean): void {
    if (!this.#paragraph) return;
    const count = isUnsure ? text.replace(UNSEEN, '').length : 0;
    this.#found.unsure += count;
    this.#paragraph.text += (count > 0 ? DOUBT : '') + text;
  }

  #addSign(sign: string): void {
    const seen = this.#run ? this.#visibility() : this.#isSeen() ? 'seen' : 'gone';
    if (seen !== 'gone') this.#write(sign, seen === 'unsure');
  }

  #openOfRun(element: XmlElement): void {
    const sign = SIGNS.get(element.name);
    if (sign) this.#addSign(sign);
    else if (element.name === 'w:sym' || element.name === 'other:symEx') {
      this.#addSign(symbolOf(element));
    } else if (element.name === 'w:fldChar') {
      const type = element.get('w:fldCharType');
      if (type === 'begin') {
        this.#fields.push(false);
        this.#instructions++;
      } else {
        const last = this.#fields.length - 1;
        if (this.#fields[last] === false) this.#instructions--;
        if (type === 'end') this.#fields.pop();
        else if (last >= 0) this.#fields[last] = true;
      }
    } else if (/^w:(?:foot|end)noteReference$/.test(element.name)) {
      const notes = element.name === 'w:footnoteReference' ? this.footnotes : this.endnotes;
      const id = element.get('w:id') ?? '';
      // Under a mark that is blank or tiny the note itself can be seen all the same.
      const isSeen = this.#visibility() === 'seen';
      if (isSeen || this.#isSeen()) notes.set(id, isSeen || notes.get(id) === true);
    }
  }

  // ---------- paragraphs, and text boxes in them ----------

  #groundHere(): Ground | null {
    const { row, ground = this.#ground } = this.#table ?? {};
    return row?.cell?.ground ?? row?.ground ?? ground;
  }

  #openParagraph(): Open {
    const paragraph: Paragraph = {
      style: this.#styles.find('paragraph'),
      look: {},
      mark: {},
      ground: this.#groundHere(),
      text: '',
      after: '',
    };
    this.#paragraph = paragraph;
    return () => {
      this.#paragraph = null;
      const role = roleOf(paragraph);
      const { text, hidden } = seenSigns(paragraph.text);
      this.#found.hidden += hidden;
      for (const marked of text.split('\n')) {
        const line = marked.replaceAll(DOUBT, '');
        if (SEEN.test(line)) this.#line(role, (line === marked ? '' : DOUBT) + line.trim());
      }
      if (paragraph.after !== '') this.#add(paragraph.after);
    };
  }

  // ---------- what is written ----------

  /** Lines of one role become one paragraph: a file of a hundred thousand lines is no work for the
   * parser then. A line end in a text stays one there. */
  #line(role: string, line: string): void {
    if (role !== this.#role || this.#chars > PIECE) this.#add('');
    this.#role = role;
    this.#lines.push(line);
    this.#chars += line.length;
  }

  /** Writes the lines that wait, then `xml`. */
  #add(xml: string): void {
    if (this.#lines.length > 0) {
      const text = `<w:t xml:space="preserve">${escapeXml(this.#lines.join('\n'))}</w:t>`;
      this.#out += `<w:p>${this.#role}<w:r>${text}</w:r></w:p>`;
      this.#lines = [];
      this.#chars = 0;
    }
    this.#out += xml;
    if (this.#level === 0 && this.#out.length >= PIECE) this.#cut(this.#out, false);
  }

  #cut(xml: string, goesOn: boolean): void {
    if (xml !== '') this.#pieces.push({ xml, goesOn });
    this.#out = '';
  }

  /** What is written until the end goes to `end` and not to the text around. */
  #aside(end: (inner: string) => void): () => void {
    this.#add('');
    const outer = this.#out;
    this.#out = '';
    this.#level++;
    return () => {
      this.#add('');
      const inner = this.#out;
      this.#out = outer;
      this.#level--;
      end(inner);
    };
  }

  /** Its paragraphs and tables stand behind the paragraph it hangs on. */
  #openTextBox(): Open {
    const [paragraph, run, table, ground] = [this.#paragraph, this.#run, this.#table, this.#ground];
    if (!paragraph) return false;
    const show = run && this.#isVanished(run.own) ? this.#hide() : null;
    this.#ground = { shade: this.#fill, outer: { shade: this.#behind(), outer: null } };
    this.#paragraph = null;
    this.#run = null;
    this.#table = null;
    return this.#aside((inner) => {
      show?.();
      this.#ground = ground;
      this.#table = table;
      this.#run = run;
      this.#paragraph = paragraph;
      paragraph.after += inner;
    });
  }

  #openShape({ name, attributes }: XmlElement): Open {
    const [hiding, fill] = [this.#hiding, this.#fill];
    if (name === 'wps:wsp') this.#fill = undefined;
    else if (name.startsWith('v:')) {
      const { fillcolor = 'white', filled = 't', style = '' } = attributes;
      const digits = /^#([0-9a-f]{6})\b/i.exec(fillcolor)?.[1];
      const isWhite = /^(?:white|#fff)\b/i.test(fillcolor);
      this.#fill = /^f/i.test(filled) ? null : isWhite ? 'FFFFFF' : (digits ?? 'pattern');
      if (/visibility\s*:\s*hidden|mso-hide\s*:\s*all/i.test(style)) this.#hiding++;
    }
    return () => {
      this.#hiding = hiding;
      this.#fill = fill;
    };
  }

  // ---------- tables ----------

  #openTable(): Open {
    const outer = this.#table;
    const table: Table = {
      ground: { shade: null, style: this.#styles.find('table'), outer: this.#groundHere() },
      isDeep: this.#tables > 1,
      isHeader: true,
      isCut: false,
      column: 0,
      merged: new Set(),
      row: null,
    };
    this.#table = table;
    this.#tables++;
    if (this.#level === 0) {
      // So that its rows can go ahead of its end.
      this.#add('');
      this.#cut(this.#out, false);
    }
    return this.#aside((inner) => {
      this.#table = outer;
      this.#tables--;
      if (inner !== '' || table.isCut) this.#add(table.isDeep ? inner : `<w:tbl>${inner}</w:tbl>`);
    });
  }

  #openRow(): Open {
    const table = this.#table;
    if (!table || table.row) return undefined;
    const row: Row = {
      ground: { outer: table.ground },
      isHeader: false,
      isGone: false,
      before: 0,
      after: 0,
      cell: null,
    };
    table.row = row;
    table.column = 0;
    const [hiding, gone] = [this.#hiding, this.#gone];
    return this.#aside((inner) => {
      table.row = null;
      this.#hiding = hiding;
      this.#gone = gone;
      if (row.isGone) return;
      // A cell that goes on from above does so in every row, or it has ended.
      for (const at of table.merged) {
        if (at < row.before || at >= table.column) table.merged.delete(at);
      }
      table.isHeader &&= row.isHeader;
      const header = table.isHeader ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
      const cells = free(row.before) + inner + free(row.after);
      this.#add(table.isDeep ? inner : `<w:tr>${header}${cells}</w:tr>`);
      // Only rows of the body of the file.
      if (this.#level > 1 || this.#out.length < PIECE) return;
      this.#cut(`<w:tbl>${this.#out}</w:tbl>`, true);
      table.isCut = true;
    });
  }

  #openOfRow(element: XmlElement): Open {
    const { name } = element;
    const table = this.#table;
    const row = table?.row;
    if (!row || LEFT_OUT.has(name)) {
      // The row was deleted; its text says so itself only in some files.
      if (row && name === 'w:del') {
        row.isGone = true;
        this.#gone++;
      }
      return false;
    }
    if (name === 'w:hidden' && isOn(element)) this.#hiding++;
    else if (name === 'w:trHeight') {
      if (element.get('w:hRule') === 'exact' && isLow(element.get('w:val'))) this.#hiding++;
    } else if (name === 'w:tblHeader') row.isHeader = isOn(element);
    else if (name === 'w:gridAfter') row.after = spanOf(element);
    else if (name === 'w:gridBefore') {
      row.before = spanOf(element);
      table.column = row.before;
    }
    return undefined;
  }

  #openCell(): Open {
    const table = this.#table;
    const row = table?.row;
    if (!row || row.cell) return undefined;
    const cell: Cell = { ground: { outer: row.ground }, span: 1, merge: null, isCovered: false };
    row.cell = cell;
    const [hiding, gone] = [this.#hiding, this.#gone];
    return this.#aside((inner) => {
      row.cell = null;
      this.#hiding = hiding;
      this.#gone = gone;
      const from = table.column;
      if (!row.isGone) {
        table.column += cell.span;
        for (let at = from; at < table.column; at++) table.merged.delete(at);
        if (cell.merge) table.merged.add(from);
      }
      this.#add(table.isDeep ? inner : cellXml(cell, inner));
    });
  }

  #openOfCell(element: XmlElement): void {
    const cell = this.#table?.row?.cell;
    if (!cell) return;
    const val = element.get('w:val');
    if (element.name === 'w:gridSpan') cell.span = Math.max(1, spanOf(element));
    else if (element.name === 'w:shd') cell.ground.shade = shadeOf(element, this.#styles.theme);
    else if (element.name === 'w:vMerge') cell.merge = val === 'restart' ? 'start' : 'on';
    // An old way to merge: this one lies under the cell beside it.
    else if (element.name === 'w:hMerge' && val !== 'restart') this.#hiding++;
    else if (element.name === 'w:cellDel') this.#gone++;
  }

  /** All is known of the open cell but its text. Word shows no text of a cell under another. */
  #cover(): void {
    const table = this.#table;
    const cell = table?.row?.cell;
    if (cell?.merge !== 'on' || !table?.merged.has(table.column)) return;
    cell.isCovered = true;
    this.#hiding++;
  }
}

/** Only a cell that lies under the one above has nothing in it, not even an empty paragraph: so the
 * reader knows it. The marks of a merged cell would be twice the work for the parser, and so is an
 * end tag. */
function cellXml({ span, isCovered }: Pick<Cell, 'span' | 'isCovered'>, inner: string): string {
  const properties = span > 1 ? `<w:tcPr><w:gridSpan w:val="${span}"/></w:tcPr>` : '';
  if (isCovered && properties === '') return '<w:tc/>';
  return `<w:tc>${properties}${isCovered ? '' : inner || '<w:p/>'}</w:tc>`;
}

/** Columns in which a row has no cell. */
const free = (span: number): string => (span === 0 ? '' : cellXml({ span, isCovered: false }, ''));

/** What the parser knows a heading and a list item by. */
function roleOf({ look, style }: Paragraph): string {
  const outline = look.outline ?? style.paragraph.outline;
  if (outline === undefined ? style.isHeading : outline < 9) {
    return '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>';
  }
  const list = look.list ?? style.paragraph.list ?? '0';
  return list === '0' ? '' : '<w:pPr><w:numPr/></w:pPr>';
}

/** The character of a `w:sym`. One of a font of pictures leaves its room only. */
function symbolOf(element: XmlElement): string {
  const code = Number.parseInt(element.get('w:char') ?? element.get('other:char') ?? '', 16);
  if (!(code >= 32 && code <= 0x10ffff)) return ' ';
  // The characters of such fonts begin at F000.
  const isOwn = code >= 0xf000 && code <= 0xf0ff;
  if (/^symbol$/i.test(element.get('w:font') ?? '') && (isOwn || code < 256)) {
    const letter = String.fromCharCode(code & 255);
    return SYMBOLS.get(letter) ?? (/[ !#%&(-?]/.test(letter) ? letter : ' ');
  }
  return isOwn || code === 0xfdd0 ? ' ' : String.fromCodePoint(code);
}
