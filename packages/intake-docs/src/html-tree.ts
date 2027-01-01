// The elements of an HTML page as a browser would nest them, also when their ends are missing or
// stand in the wrong place. `htmlparser2` finds the tags; its own nesting is not used, because it
// lets `</div>` in a cell end the table and a `<td>` stand in the hidden `<span>` of the cell
// before. After https://html.spec.whatwg.org/multipage/parsing.html, "The rules for parsing
// tokens in HTML content", without what makes no difference for text.
import { Tokenizer, type TokenizerCallbacks } from 'htmlparser2';
import { lettered } from './html-css.ts';
import { isPaleFormula } from './html-look.ts';
import { type Before, type Moved, nothingBefore, type Place } from './html-select.ts';
import {
  ATTRIBUTES,
  type Attributes,
  isWritten,
  type Look,
  type Stand,
  StyleSheet,
} from './html-style.ts';

const set = (names: string): ReadonlySet<string> => new Set(names.split(' '));

/** Of an element that no tag began. An object with a prototype would have a `constructor`. */
const NO_ATTRIBUTES: Attributes = Object.freeze(Object.create(null));

/** They begin and end a line, unless their style says other. */
const BLOCKS = set(
  'html body address article aside blockquote center dd details dialog dir div dl dt fieldset ' +
    'figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr legend li listing main ' +
    'menu nav ol optgroup option p plaintext pre search section summary ul xmp ' +
    'table caption thead tbody tfoot tr td th br',
);
/** Their beginning ends an open paragraph. */
const ENDS_P = set(
  'address article aside blockquote center details dialog dir div dl dd dt fieldset figcaption ' +
    'figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li listing main menu nav ol p ' +
    'plaintext pre search section summary table ul xmp',
);
const SECTIONS = set('thead tbody tfoot');
/** Above the first text of a page they stand in its head. */
const IN_HEAD = set('style script title template meta link base noscript');
/** What stands in a table outside of its cells. */
const TABLE_PARTS = set('caption colgroup col thead tbody tfoot tr td th');
/** What a cell can stand in. */
const ROWS = set('tr thead tbody tfoot');
const NOTHING: ReadonlySet<string> = new Set();
const isTerm = (name?: string): boolean => name === 'dt' || name === 'dd';
/** Blocks that an end tag of something around them ends too: `</select>` ends its last `<option>`. */
const LOOSE = set('option optgroup legend dialog');
const HEADINGS = set('h1 h2 h3 h4 h5 h6');
/** An end tag inside of one of these ends nothing around it. */
const BOUNDARIES = set('table caption td th object select template');
/** In a formula a browser shows only the first of the elements in them. */
const SHOWS_FIRST = set('semantics maction');
const VOID = set('area base br col embed hr img input link meta param source track wbr');
/** They go on in the next block when a block ended them. */
const FORMATTING = set('a b big code em font i nobr s small strike strong tt u');
/** Not text of the page, so nobody misses it. */
const DROPPED = set('script style title template');
/** Their tag in a drawing ends the drawing. */
const ENDS_SVG = set(
  'b big blockquote br center code dd div dl dt em embed font h1 h2 h3 h4 h5 h6 hr i img li ' +
    'listing menu nobr ol p pre ruby s small span strong strike sub sup table tt u ul var',
);
/** Open formatting elements that are remembered in one cell or outside of all cells. */
const MAX_FORMATTING = 1_000;

/** A formatting element whose end tag did not come yet. */
interface Format {
  name: string;
  attributes: Attributes;
  /** Two with the same key are equal. */
  key: string;
  open: boolean;
}

export interface Element {
  readonly name: string;
  readonly attributes: Attributes;
  readonly look: Look;
  readonly stand: Stand;
  /** Of the elements beside it, when it came; null for one of the head. */
  readonly before: Before | null;
  readonly moved: Moved;
  /** No tag of the page began it. */
  readonly isImplied: boolean;
  readonly isBlock: boolean;
  /** Stands beside its neighbours with a gap, not in a line of text with them. */
  readonly isApart: boolean;
  readonly role: 'text' | 'heading' | 'item';
  /** Its text is dropped without a word; `svg`: it is part of a drawing. */
  readonly text: 'page' | 'dropped' | 'svg';
  /** Places in the stack of what is nearest around it, or itself; -1 for none. */
  readonly boundary: number;
  readonly block: number;
  /** The nearest block that is no `address`, `div` or `p`. */
  readonly wall: number;
  readonly table: number;
  readonly cell: number;
  readonly svg: number;
  readonly format: Format | null;
}

/** What is told of a page, in its order. */
export interface Visitor {
  open(element: Element): void;
  close(element: Element): void;
  text(text: string, element: Element): void;
  /** A tag that stands for nothing but the end of a line. */
  lineEnd(): void;
  /** True when it is time to `rest`. */
  readonly full: boolean;
  rest(): Promise<void>;
}

/** Thrown when a page has more elements than are read. */
class TooLarge extends Error {}

const nothing = () => {};
const SILENT: TokenizerCallbacks = {
  onattribdata: nothing,
  onattribentity: nothing,
  onattribend: nothing,
  onattribname: nothing,
  oncdata: nothing,
  onclosetag: nothing,
  oncomment: nothing,
  ondeclaration: nothing,
  onend: nothing,
  onopentagend: nothing,
  onopentagname: nothing,
  onprocessinginstruction: nothing,
  onselfclosingtag: nothing,
  ontext: nothing,
  ontextentity: nothing,
};

interface Tags {
  open(name: string, attributes: Attributes, closesItself: boolean): void;
  close(name: string): void;
  text(text: string): void;
}

/** Which part of the page the next tag stands in: in a drawing `<title>` and `<style>` are elements
 * like others, and `<title/>` ends itself. Else all that follows would be taken as their text. */
class Drawings {
  /** From the outermost: true for a drawing, false for a piece of page in it. */
  readonly #open: boolean[] = [];

  get inside(): boolean {
    return this.#open.at(-1) === true;
  }

  begin(name: string, closesItself: boolean): void {
    if (this.inside && ENDS_SVG.has(name)) while (this.inside) this.#open.pop();
    if (closesItself) return;
    if (name === 'svg') this.#open.push(true);
    else if (name === 'foreignobject' && this.inside) this.#open.push(false);
  }

  end(name: string): void {
    if (name !== 'svg' && name !== 'foreignobject') return;
    const place = this.#open.lastIndexOf(name === 'svg');
    if (place >= 0) this.#open.length = place;
  }
}

/** The tags of `html` with the attributes that matter. */
function tagsOf(
  html: string,
  to: Tags,
  isKept = (name: string) => ATTRIBUTES.has(name),
): Tokenizer {
  let name = '';
  let attributes: Attributes = Object.create(null);
  let attribute = '';
  let value = '';
  const drawings = new Drawings();
  const end = (slash: boolean) => {
    const given = attributes;
    attributes = Object.create(null);
    const closesItself = slash && (drawings.inside || name === 'svg');
    drawings.begin(name, closesItself);
    to.open(name, given, closesItself);
  };
  return new Tokenizer(
    { decodeEntities: true },
    {
      ...SILENT,
      isInForeignContext: () => drawings.inside,
      onopentagname(start, stop) {
        name = lettered(html.slice(start, stop)).toLowerCase();
        attributes = Object.create(null);
      },
      onattribname(start, stop) {
        attribute = lettered(html.slice(start, stop)).toLowerCase();
        value = '';
      },
      onattribdata(start, stop) {
        value += html.slice(start, stop);
      },
      onattribentity(code) {
        value += String.fromCodePoint(code);
      },
      onattribend() {
        // Of two with the same name the first one counts.
        if (isKept(attribute)) attributes[attribute] ??= value;
      },
      onopentagend: () => end(false),
      onselfclosingtag: () => end(true),
      onclosetag(start, stop) {
        const closed = lettered(html.slice(start, stop)).toLowerCase();
        drawings.end(closed);
        to.close(closed);
      },
      ontext: (start, stop) => to.text(html.slice(start, stop)),
      ontextentity: (code) => to.text(String.fromCodePoint(code)),
    },
  );
}

/** What a page says of itself before its elements are looked at. */
interface Survey {
  sheet: StyleSheet;
  isLoose: boolean;
  /** What the tags of its `<html>` and `<body>`, wherever they stand, say together. */
  html: Attributes;
  body: Attributes;
}

/** Old doctypes, with which browsers write as if there were none
 * (https://html.spec.whatwg.org/multipage/parsing.html#the-initial-insertion-mode): the public name,
 * and those that count only without an address after it. */
const OLD_DOCTYPE = new RegExp(
  '^(?:\\+//silmaril//|-//(?:as|advasoft ltd|ietf|metrius|microsoft|netscape comm\\. corp\\.|' +
    "o'reilly and associates|sq|softquad(?: software)?|spyglass|sun microsystems corp\\.|webtechs|" +
    'w3o)//dtd |-//w3c//dtd (?:html (?:3|experimental|4\\.0 (?:frameset|transitional)//)|w3 html)|' +
    '-/(?:w3c|w3d)/dtd html 4\\.0 transitional|html$)',
);
const OLD_ALONE = /^-\/\/w3c\/\/dtd html 4\.01 (?:frameset|transitional)\/\//;

/** Whether the page has no doctype, or one that counts as none. */
function isLoose(html: string): boolean {
  let at = 0;
  // Comments can stand before it.
  for (let i = 0; i < 100; i++) {
    const [gap = ''] = /^[\s\ufeff]*/.exec(html.slice(at, at + 10_000)) ?? [];
    at += gap.length;
    if (!html.startsWith('<!--', at) && !html.startsWith('<?', at)) break;
    const sign = html.startsWith('<?', at) ? '>' : '-->';
    const end = html.indexOf(sign, at);
    if (end < 0) return true;
    at = end + sign.length;
  }
  const [, name, kind = '', , id = '', rest = ''] =
    /^<!doctype\s*([^\s>]*)\s*(?:(public)\s*(["'])(.*?)\3)?([^>]*)>/is.exec(
      html.slice(at, at + 2_000),
    ) ?? [];
  if (name?.toLowerCase() !== 'html') return true;
  if (kind === '') return /ibm\.com\/data\/dtd\/v11\/ibmxhtml1-transitional/i.test(rest);
  const said = id.toLowerCase();
  return OLD_DOCTYPE.test(said) || (OLD_ALONE.test(said) && !/["']/.test(rest));
}

/** Whether a `<meta>` forbids styles that stand in the page
 * (https://www.w3.org/TR/CSP3/#allow-all-inline): then none of them may hold. */
function refusesStyles(attributes: Attributes): boolean {
  if (attributes['http-equiv']?.trim().toLowerCase() !== 'content-security-policy') return false;
  return (attributes.content ?? '')
    .toLowerCase()
    .split(',')
    .some((policy) => {
      const said = new Map<string, string[]>();
      for (const directive of policy.split(';')) {
        const [name = '', ...sources] = directive.trim().split(/\s+/);
        if (!said.has(name)) said.set(name, sources);
      }
      return ['style-src-elem', 'style-src-attr'].some((name) => {
        const sources = said.get(name) ?? said.get('style-src') ?? said.get('default-src');
        if (!sources) return false;
        return (
          !sources.includes("'unsafe-inline'") ||
          sources.some((one) => /^'(?:nonce|sha\d+)-/.test(one))
        );
      });
    });
}

/** Counts the opening tags of `html`, null when there are more than `max`, and reads the rules of
 * its `<style>` elements, wherever they stand: a rule also holds for what is above it. Those in a
 * `<template>` or `<noscript>` do not hold. */
function surveyOf(html: string, max: number): Survey | null {
  const isOld = isLoose(html);
  const sheet = new StyleSheet(isOld);
  if (/color-scheme[^;"}<>]{0,20}[:=]["\s]*(?:only\s+)?dark/i.test(html)) sheet.hasUnread();
  const page: { html: Attributes; body: Attributes } = {
    html: Object.create(null),
    body: Object.create(null),
  };
  let count = 0;
  let asleep = 0;
  let inNoscript = false;
  let text: string | null = null;
  let given: Attributes = NO_ATTRIBUTES;
  let drawings = 0;
  /** Of styles with a name only those of the first name hold. */
  let title: string | undefined;
  const end = () => {
    if (text === null) return;
    // In a drawing it can stand in a mark of its own.
    const css = drawings > 0 ? text.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '') : text;
    sheet.add(css, given.media);
    text = null;
  };
  const tokens = tagsOf(
    html,
    {
      open(name, attributes, closesItself) {
        count++;
        if (count > max) tokens.pause();
        if (attributes.style) sheet.names(attributes.style, name === 'html');
        if (attributes.autofocus !== undefined) sheet.focuses();
        // What stands beside a tree of its own is shown only where that tree says so.
        if (name === 'template' && attributes.shadowrootmode !== undefined) sheet.open();
        if (name === 'meta' && refusesStyles(attributes)) sheet.open();
        if (closesItself) return;
        if (name === 'template') asleep++;
        if (name === 'noscript') inNoscript = true;
        if (asleep > 0 || inNoscript) return;
        if (name === 'svg') drawings++;
        if (name === 'html' || name === 'body') {
          for (const [key, value] of Object.entries(attributes)) page[name][key] ??= value;
        }
        if (name === 'link' && /\bstylesheet\b/i.test(attributes.rel ?? '')) {
          if (isWritten(attributes.href ?? '')) sheet.open();
          else sheet.hasUnread();
        }
        // With a space more it is no style to a browser.
        if (name !== 'style' || !/^(?:text\/css)?$/i.test(attributes.type ?? '')) return;
        const own = drawings > 0 ? '' : (attributes.title?.trim() ?? '');
        if (own !== '') title ??= own;
        if (own !== '' && own !== title) return;
        given = attributes;
        text = '';
      },
      close(name) {
        if (name === 'template' && asleep > 0) asleep--;
        if (name === 'noscript') inNoscript = false;
        if (name === 'svg' && drawings > 0) drawings--;
        if (name === 'style') end();
      },
      text(more) {
        if (text !== null) text += more;
      },
    },
    () => true,
  );
  tokens.write(html);
  if (count > max) return null;
  tokens.end();
  end();
  if (page.body.link) sheet.linksIn(page.body.link);
  sheet.seal();
  return { sheet, isLoose: isOld, ...page };
}

/** Tells `to` what stands in `html`; false when it has more than `maxElements` opening tags. Then
 * nothing was told, unless only the formatting elements that are opened again were too many. */
export async function visit(html: string, maxElements: number, to: Visitor): Promise<boolean> {
  const survey = surveyOf(html, maxElements);
  if (!survey) return false;
  const tree = new Tree(survey, maxElements, to);
  const asked = survey.sheet.attributes;
  const tokens = tagsOf(
    html,
    {
      open(name, attributes, closesItself) {
        tree.open(name, attributes, closesItself);
        if (to.full) tokens.pause();
      },
      close: (name) => tree.close(name),
      text: (text) => tree.text(text),
    },
    (name) => ATTRIBUTES.has(name) || asked.has(name),
  );
  try {
    tokens.write(html);
    while (!tokens.running) {
      await to.rest();
      tokens.resume();
    }
    tokens.end();
    tree.end();
  } catch (error) {
    if (error instanceof TooLarge) return false;
    throw error;
  }
  return true;
}

class Tree {
  readonly #sheet: StyleSheet;
  /** The page has no doctype: then a table can stand in a paragraph. */
  readonly #isLoose: boolean;
  readonly #to: Visitor;
  readonly #stack: Element[] = [];
  /** Where the open elements of a name stand in the stack. */
  readonly #places = new Map<string, number[]>();
  /** Formatting elements to open again; null begins those of a cell. */
  readonly #formats: (Format | null)[] = [];
  /** How many more may be opened again, or looked at again. */
  #again: number;
  /** Something of the page has begun. */
  #begun = false;
  /** So has its `<body>`. */
  #inBody = false;
  /** Those of `SHOWS_FIRST` in which an element stood. */
  readonly #filled = new WeakSet<Before>();
  /** Tables of which a style folds a column. */
  readonly #folded = new WeakSet<Before>();
  /** Where the table stands that rows without one were given, or -1. */
  #lent = -1;

  constructor({ sheet, isLoose, html, body }: Survey, maxElements: number, to: Visitor) {
    this.#sheet = sheet;
    this.#isLoose = isLoose;
    this.#to = to;
    this.#again = maxElements;
    this.#push('html', html);
    // A browser puts it there when the page has none.
    this.#push('head', NO_ATTRIBUTES);
    this.#pop();
    this.#push('body', body);
  }

  get #top(): Element {
    return this.#stack.at(-1) as Element;
  }

  open(name: string, attributes: Attributes, closesItself: boolean): void {
    // What they say was read before (`surveyOf`).
    if (name === 'body') this.#inBody = true;
    if (name === 'html' || name === 'body') return;
    if (name === 'head' || name === 'frameset' || name === 'frame') return;
    if (this.#top.text === 'dropped') {
      this.#push(name, attributes);
      if (VOID.has(name)) this.#pop();
      return;
    }
    if (this.#top.text === 'svg') {
      if (!ENDS_SVG.has(name)) {
        this.#push(name, attributes);
        if (closesItself) this.#pop();
        return;
      }
      // One drawing can stand in another.
      while (this.#top.text === 'svg') this.#popTo(this.#top.svg - 1);
    }
    if (this.#inNoscript) {
      if (name === 'noscript') return;
      this.#push(name, attributes);
      if (VOID.has(name)) this.#pop();
      return;
    }
    if (TABLE_PARTS.has(name)) {
      // The rows of a table copied without the table.
      if (this.#top.table < 0 && !this.#begun) {
        this.#lent = this.#stack.length;
        this.#push('table', NO_ATTRIBUTES);
      }
      if (this.#top.table < 0) this.#to.lineEnd();
      else this.#tablePart(name, attributes);
      return;
    }
    if (!DROPPED.has(name) && name !== 'meta' && name !== 'link' && name !== 'base') {
      this.#begun = true;
    }
    this.#endLent();
    this.#endBefore(name);
    if (!BLOCKS.has(name) && !DROPPED.has(name)) this.#openAgain();
    this.#push(name, attributes);
    if (VOID.has(name) || (name === 'svg' && closesItself)) this.#pop();
  }

  close(name: string): void {
    if (name === 'html' || name === 'body' || name === 'head') return;
    const { table, boundary, block, svg } = this.#top;
    let place = this.#place(name);
    if (this.#top.text === 'dropped') {
      if (place >= Math.max(0, this.#place('template'))) this.#popTo(place - 1);
      return;
    }
    // An end tag of something around a drawing ends the drawing too.
    if (this.#top.text === 'svg' && place >= svg) {
      this.#popTo(place - 1);
      return;
    }
    if (this.#inNoscript) {
      if (place >= this.#place('noscript')) this.#popTo(place - 1);
      return;
    }
    if (name === 'br') {
      this.open(name, NO_ATTRIBUTES, false);
      return;
    }
    if (name === 'table' || TABLE_PARTS.has(name)) {
      if (table >= 0 && place >= table) this.#popTo(place - 1);
      return;
    }
    if (HEADINGS.has(name)) for (const one of HEADINGS) place = Math.max(place, this.#place(one));
    if (FORMATTING.has(name)) {
      this.#endFormatting(name);
      return;
    }
    if (name === 'li' && Math.max(this.#place('ul'), this.#place('ol')) > place) return;
    // A tag that is no block does not end the blocks in it.
    const least = BLOCKS.has(name) || BOUNDARIES.has(name) || name === 'button';
    if (
      place > (least ? boundary : block) ||
      (place === boundary && (name === 'object' || name === 'select'))
    ) {
      this.#popTo(place - 1);
    } else if (name === 'p') {
      // It ends one that a browser begins for it.
      this.#push('p', NO_ATTRIBUTES, null, true);
      this.#pop();
    }
  }

  text(text: string): void {
    if (this.#top.text === 'page' && !this.#inNoscript && /\S/.test(text)) {
      this.#begun = true;
      this.#endLent();
      this.#openAgain();
    }
    const around = this.#around as Element;
    // Of a list to choose from only the choices are shown.
    const isStray = this.#place('select') > Math.max(this.#place('option'), this.#place('button'));
    this.#to.text(text, isStray ? { ...around, look: { ...around.look, unsure: true } } : around);
  }

  end(): void {
    this.#popTo(-1);
  }

  /** The element a text or an element that comes now stands in. What stands in a table outside of
   * its cells is shown above the table. */
  get #around(): Element | undefined {
    const top = this.#stack.at(-1);
    const isBetween =
      top && (top.name === 'table' || top.name === 'tr' || SECTIONS.has(top.name)) && top.table > 0;
    return isBetween ? this.#stack[top.table - 1] : top;
  }

  /** To a browser that runs scripts a `<noscript>` is one text up to its end tag: no tag in it
   * begins or ends anything around it. */
  get #inNoscript(): boolean {
    return this.#place('noscript') >= 0;
  }

  /** Rows without a table end where something else begins. */
  #endLent(): void {
    const { table, cell } = this.#top;
    if (table >= 0 && table === this.#lent && cell < table) this.#popTo(table - 1);
  }

  /** The place of the innermost open element of a name, or -1. */
  #place(name: string): number {
    return this.#places.get(name)?.at(-1) ?? -1;
  }

  /** Ends what cannot go on when `name` begins. */
  #endBefore(name: string): void {
    const { boundary, table, cell, wall } = this.#top;
    const end = (other: string) => {
      if (this.#place(other) > boundary) this.#popTo(this.#place(other) - 1);
    };
    // Between the cells of a table another one does not stand in it.
    if (name === 'table' && table > cell) this.#popTo(table - 1);
    const item = this.#stack[wall]?.name;
    if (name === 'li' ? item === 'li' : isTerm(name) && isTerm(item)) this.#popTo(wall - 1);
    if (name === 'table' ? !this.#isLoose : ENDS_P.has(name)) end('p');
    if (HEADINGS.has(name) && HEADINGS.has(this.#top.name)) this.#pop();
    if (name === 'button') end('button');
    if (name === 'option' || name === 'optgroup') end('option');
    if (name === 'optgroup') end('optgroup');
    if (name === 'a') this.#endFormatting('a');
  }

  #tablePart(name: string, attributes: Attributes): void {
    const { table } = this.#top;
    if (name === 'col' || name === 'colgroup') {
      const { look, stand } = this.#top;
      const own = this.#lookOf(name, attributes, this.#top, stand.within, null).look;
      const isFolded = own.worlds.some(({ invisible }) => invisible);
      const within = this.#stack[table]?.stand.within;
      if (within && isFolded && !look.worlds.every(({ invisible }) => invisible)) {
        this.#folded.add(within);
      }
    }
    if (name === 'col') return;
    const isIn = (parts: ReadonlySet<string>) =>
      this.#stack.length - 1 === table || parts.has(this.#top.name);
    const wanted = name === 'td' || name === 'th' ? ROWS : name === 'tr' ? SECTIONS : NOTHING;
    while (!isIn(wanted)) this.#pop();
    const isCell = name === 'td' || name === 'th';
    if ((isCell || name === 'tr') && this.#stack.length - 1 === table)
      this.#push('tbody', NO_ATTRIBUTES, null, true);
    if (isCell && this.#top.name !== 'tr') this.#push('tr', NO_ATTRIBUTES, null, true);
    this.#push(name, attributes);
  }

  /** How the element that comes at `place` of the stack looks there. */
  #lookOf(
    name: string,
    attributes: Attributes,
    around: Element | undefined,
    before: Before,
    moved: Moved,
    home = around,
  ): { look: Look; stand: Stand } {
    // What a drawing makes of the page in it, nobody looks at here.
    const isDrawn = name === 'foreignobject' && around?.text === 'svg';
    let isDoubted = name === 'mphantom' || isDrawn || isPaleFormula(attributes);
    if (name === 'td' || name === 'th') {
      const table = this.#stack[this.#top.table];
      isDoubted ||= table !== undefined && this.#folded.has(table.stand.within);
    }
    if (around && SHOWS_FIRST.has(around.name)) {
      isDoubted ||= this.#filled.has(around.stand.within);
      this.#filled.add(around.stand.within);
    }
    const place: Place = { parent: home?.stand.steps ?? null, before, moved, isDoubted };
    const { page } = this.#sheet;
    return this.#sheet.lookOf(around?.look ?? page, name, attributes, BLOCKS.has(name), place);
  }

  #push(
    name: string,
    attributes: Attributes,
    format: Format | null = null,
    isImplied = false,
  ): void {
    const top = this.#stack.at(-1);
    const around = TABLE_PARTS.has(name) ? top : this.#around;
    const place = this.#stack.length;
    const isTag = BLOCKS.has(name);
    const isWall = (isTag && !LOOSE.has(name)) || BOUNDARIES.has(name) || name === 'button';
    // A browser passes over the tags of rows without a table: what stands in them stands around them.
    const isLent = this.#lent >= 0 && (top?.table === this.#lent || place === this.#lent);
    const isPart = name === 'table' || TABLE_PARTS.has(name);
    const isOut = around !== top || (isLent && !isPart);
    const moved: Moved = isLent && isPart ? 'lent' : isOut ? 'out' : null;
    const home = isLent && !isPart ? this.#stack[this.#lent - 1] : around;
    const before = home?.stand.within ?? nothingBefore();
    const { look, stand } = this.#lookOf(name, attributes, around, before, moved, home);
    const { display } = look;
    const isOfHead = !this.#begun && !this.#inBody && IN_HEAD.has(name);
    const isCell = name === 'td' || name === 'th' || name === 'caption';
    let own = format;
    // One in a template, a drawing or a `<noscript>` does not go on after it.
    if (!own && FORMATTING.has(name) && top?.text === 'page' && !this.#inNoscript) {
      own = this.#remember(name, attributes);
    }
    const element: Element = {
      name,
      attributes,
      ...{ look, stand, moved, isImplied },
      before: isOfHead ? null : { ...before },
      isBlock:
        TABLE_PARTS.has(name) ||
        (isTag
          ? display !== 'inline' && display !== 'contents'
          : /^(?:block|flow|flex|grid|table|list-item|-webkit-box|-webkit-flex)/.test(display)),
      isApart: /flex|grid|box/.test(top?.look.display ?? ''),
      role: isCell
        ? 'text'
        : HEADINGS.has(name)
          ? 'heading'
          : name === 'li'
            ? 'item'
            : (around?.role ?? 'text'),
      text: DROPPED.has(name)
        ? 'dropped'
        : name === 'foreignobject' && top?.text === 'svg'
          ? 'page'
          : name === 'svg' && top?.text === 'page'
            ? 'svg'
            : (top?.text ?? 'page'),
      boundary: BOUNDARIES.has(name) ? place : (top?.boundary ?? 1),
      block: isWall ? place : (top?.block ?? 1),
      wall:
        isWall && !(name === 'address' || name === 'div' || name === 'p')
          ? place
          : (top?.wall ?? 1),
      table:
        name === 'table'
          ? place
          : name === 'template' || name === 'noscript'
            ? -1
            : (top?.table ?? -1),
      cell: isCell ? place : (top?.cell ?? -1),
      svg: name === 'svg' ? place : (top?.svg ?? -1),
      format: own,
    };
    if (isCell) this.#formats.push(null);
    this.#stack.push(element);
    const places = this.#places.get(name);
    if (places) places.push(place);
    else this.#places.set(name, [place]);
    this.#sheet.enter(stand.steps);
    this.#to.open(element);
  }

  #pop(): void {
    const element = this.#stack.pop() as Element;
    this.#places.get(element.name)?.pop();
    if (element.name !== '') {
      this.#sheet.enter(element.stand.steps, -1);
      this.#sheet.forget(element.stand.within);
    }
    if (element.before && element.name !== '')
      this.#sheet.after(this.#homeOf(element), element.stand.steps);
    if (this.#stack.length === this.#lent) this.#lent = -1;
    if (element.format) element.format.open = false;
    if (element.name === 'td' || element.name === 'th' || element.name === 'caption') {
      while (this.#formats.length > 0 && this.#formats.pop() !== null);
    }
    this.#to.close(element);
  }

  /** Of the elements that stand in the same one as `element`, which was taken from the stack. */
  #homeOf(element: Element): Before {
    const table = this.#stack.at(-1)?.table ?? -1;
    const at = element.moved === 'out' && table >= 0 ? table - 1 : this.#stack.length - 1;
    return this.#stack[at]?.stand.within ?? nothingBefore();
  }

  /** Ends all elements after the one at `place`. */
  #popTo(place: number): void {
    while (this.#stack.length - 1 > place) this.#pop();
  }

  /** A formatting element, so that it is opened again. */
  #remember(name: string, attributes: Attributes): Format {
    const format = { name, attributes, key: JSON.stringify([name, attributes]), open: true };
    const first = this.#formats.lastIndexOf(null) + 1;
    if (this.#formats.length - first >= MAX_FORMATTING) throw new TooLarge();
    // Of equal ones at most three are kept, so that a page that never ends its fonts stays small.
    let equal = 0;
    for (let i = this.#formats.length - 1; i >= first; i--) {
      if (this.#formats[i]?.key !== format.key) continue;
      equal++;
      if (equal === 3) this.#formats.splice(i, 1);
    }
    this.#formats.push(format);
    return format;
  }

  /** The end tag of a formatting element, which may be one that a block has ended already. */
  #endFormatting(name: string): void {
    const place = this.#place(name);
    const { boundary, block } = this.#top;
    const open = place > boundary ? this.#stack[place] : undefined;
    let isKnown = false;
    for (let i = this.#formats.length - 1; i >= 0; i--) {
      const format = this.#formats[i];
      if (!format) break;
      if (open ? format !== open.format : format.name !== name) continue;
      this.#formats.splice(i, 1);
      isKnown = true;
      break;
    }
    if (open && block < place) this.#popTo(place - 1);
    // One of more than three equal ones is forgotten, and stays as it is around its blocks.
    else if (open && isKnown) this.#takeOut(place);
  }

  /** Takes a formatting element away from around the blocks in it, which go on: what comes in
   * `<i><div hidden></i>` is hidden. */
  #takeOut(place: number): void {
    const open = this.#stack[place] as Element;
    // A thousand of them around a hundred thousand blocks would be looked at for seconds.
    this.#again -= this.#stack.length - place;
    if (this.#again < 0) throw new TooLarge();
    this.#places.get(open.name)?.pop();
    let around = this.#stack[place - 1] as Element;
    for (let i = place; i < this.#stack.length; i++) {
      const { name, stand } = this.#stack[i] as Element;
      if (name !== '') this.#sheet.enter(stand.steps, -1);
    }
    // In its place stands nothing that a selector could mean.
    const { look, stand } = around;
    const attributes = NO_ATTRIBUTES;
    this.#stack[place] = {
      ...open,
      ...{ name: '', attributes, look, stand, isBlock: false, format: null },
    };
    for (let i = place + 1; i < this.#stack.length; i++) {
      const element = this.#stack[i] as Element;
      if (element.name === '') {
        around = { ...element, look: around.look, stand: around.stand };
      } else {
        const { name, attributes, before } = element;
        const { within } = element.stand;
        const moved = element.moved ?? 'beside';
        const now = this.#lookOf(name, attributes, around, before ?? nothingBefore(), moved);
        around = { ...element, look: now.look, stand: { steps: now.stand.steps, within }, moved };
        this.#sheet.enter(around.stand.steps);
      }
      this.#stack[i] = around;
    }
  }

  /** Opens the formatting elements that a block has ended before their end tag. */
  #openAgain(): void {
    let first = this.#formats.length;
    while (first > 0 && this.#formats[first - 1]?.open === false) first--;
    if (first === this.#formats.length) return;
    for (const format of this.#formats.slice(first)) {
      if (--this.#again < 0) throw new TooLarge();
      if (!format) continue;
      format.open = true;
      this.#push(format.name, format.attributes, format);
    }
  }
}
