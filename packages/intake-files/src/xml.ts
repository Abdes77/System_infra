/// <reference path="./saxen.d.ts" />
// The XML parts of a workbook, read in pieces: no part is held whole, and nothing in it is expanded
// or fetched. What a part can cost besides its bytes is bounded here: nesting, and tags so long
// that their attributes would fill the memory.
import { Parser } from 'saxen';
import { EntryFault } from './archive.ts';
import { ownText } from './cells.ts';
import type { Budget } from './limits.ts';
import { giveWay } from './stretch.ts';

/** Judges names by their name space and not by the prefix a file gives it. */
export interface Namespaces {
  /** The prefix the events get for each name space; a name of any other keeps one of its own. */
  prefixes: Readonly<Record<string, string>>;
  /** Other name spaces a program may take for one of those: a part that declares one is refused. */
  alike: RegExp;
}

/** Names come without their prefix (`x:row` is `row`); `parent` is empty for the root. */
export interface XmlEvents {
  /** With them names come with their prefix, and `attribute` takes whole names only. */
  readonly namespaces?: Namespaces;
  /** `attribute` gives the decoded value of one of the tag; `:id` is an `id` of any prefix. */
  open?(name: string, parent: string, attribute: (name: string) => string | undefined): void;
  /** The decoded text of an element, in as many pieces as comments and CDATA cut it into. */
  text?(text: string, name: string, parent: string): void;
  close?(name: string, parent: string): void;
  /** Leaves out of a piece of XML, which is cut between two tags, what no event needs. */
  thin?(xml: string): string;
  /**
   * Whether the part is read on after this error, as text: `behind` then gets the piece in which it
   * was thrown and all that follows, and the error is thrown at the end of the part.
   */
  isReadOn?(error: unknown): boolean;
  behind?(text: string): void;
}

/** The parser gets at least so many characters at a time. */
const PIECE = 65_536;
/** Far longer than any tag of a workbook, and than any text: Excel allows 32,767 in a cell. */
const LONGEST_TAG = 1_048_576;
const LONGEST_TOKEN = 16_777_216;
const DEEPEST = 1_000;
/** The characters the names of the open elements may keep in memory: a few of the longest tokens. */
const MOST_KEPT = 8 * LONGEST_TOKEN;
/**
 * A text is not joined further from here on: a comment after each character would make each cost 32
 * bytes. An escaped character takes 7 of them, so it is still longer than any `maxCellChars`.
 */
const LONG_TEXT = 1_048_576;
const DOCTYPE = '<!DOCTYPE';
/** So many outer levels are always looked at for name spaces, which are declared there. */
const DECLARING = 3;
/** What takes longer than an element, in steps of the budget. */
const STEPS = {
  /** A comment, a processing instruction or a CDATA section, with the text it cuts off. */
  piece: 2,
  /** An attribute of a tag of which one is asked for; twice as much beyond the usual number. */
  attribute: 3,
  /** A character that is written as `&lt;` or `_x003C_`. */
  escape: 4,
};
/**
 * So many characters of a token that comes in several pieces are a step, each time they are read: the
 * parser begins it again with each piece, and 360 MB of `<` in attributes took 6.7 s.
 */
const READ_AGAIN = 4;
const USUAL_ATTRIBUTES = 20;

const corrupt = () => new EntryFault('corrupt');

const ENTITIES = new Map(Object.entries({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }));

/** `saxen` and `read-excel-file` cannot decode a character beyond U+FFFF (`&#128512;`). */
export function decoded(text: string, take: (steps: number) => void): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, decimal, hex, name) => {
    take(STEPS.escape);
    if (name) return ENTITIES.get(name) ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
  });
}

/**
 * A parser of XML gives every line end as `\n`; one written as `&#13;` stays. Each `\r` is a step. Not
 * with a regular expression, which takes 100 ns for each: 440 kB of file with 450 million took 35 s.
 */
function withLineEnds(text: string, take: (steps: number) => void): string {
  if (!text.includes('\r')) return text;
  const pairs = text.split('\r\n');
  const singles = pairs.join('\n').split('\r');
  take(pairs.length + singles.length - 2);
  return singles.join('\n');
}

/** `_x000D_` is how a workbook writes a character XML cannot hold. */
export const unescaped = (text: string, budget: Budget): string =>
  text.includes('_x')
    ? text.replace(/_x([0-9A-F]{4})_/gi, (_, hex) => {
        budget.takeSteps(STEPS.escape);
        return String.fromCharCode(Number.parseInt(hex, 16));
      })
    : text;

/**
 * A text that comes in pieces, with the next one; no cell gives out more than what is kept. It is a
 * copy, since what the events give is a slice of the piece of XML around it.
 */
export const joinedText = (text: string, next: string): string =>
  text.length < LONG_TEXT ? text + ownText(next) : text;

/** A workbook's parts are UTF-8 or UTF-16 by its standard, whatever the declaration says. */
function encodingOf(first: Uint8Array): string {
  const [a, b] = first;
  if ((a === 0xff && b === 0xfe) || (a === 0x3c && b === 0)) return 'utf-16le';
  if ((a === 0xfe && b === 0xff) || (a === 0 && b === 0x3c)) return 'utf-16be';
  return 'utf-8';
}

export async function* textOf(pieces: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  let decoder: TextDecoder | undefined;
  for await (const piece of pieces) {
    decoder ??= new TextDecoder(encodingOf(piece));
    // A stored part comes as one piece, and nothing is waited for: a workbook of such parts would be read
    // in one stretch.
    for (let at = 0; at < piece.length; at += PIECE) {
      await giveWay();
      yield decoder.decode(piece.subarray(at, at + PIECE), { stream: true });
    }
  }
  if (decoder) yield decoder.decode();
}

/** Finds `<!DOCTYPE` in a text that comes in pieces, also across two of them. */
function doctypeFinder(): (piece: string) => boolean {
  let end = '';
  return (piece) => {
    const text = end + piece;
    end = text.slice(1 - DOCTYPE.length);
    // Looked for from the `!` on, which is rare: a `<` at every tag made it take ten times as long.
    for (let at = text.indexOf('!DOCTYPE'); at >= 0; at = text.indexOf('!DOCTYPE', at + 1))
      if (text.charAt(at - 1) === DOCTYPE.charAt(0)) return true;
    return false;
  };
}

/** Whether a part that is not read declares a document type. */
export async function hasDoctype(pieces: AsyncIterable<Uint8Array>): Promise<boolean> {
  const found = doctypeFinder();
  for await (const text of textOf(pieces)) if (found(text)) return true;
  return false;
}

/** Whether `text`, from a `<` on, is a tag that does not end in it. */
const isOpenTag = (text: string): boolean =>
  !/^<[!?]/.test(text) && !text.replace(/"[^"]*(?:"|$)|'[^']*(?:'|$)/g, '').includes('>');

/** A parser that gives `on` the events, and is told how far it has come. */
function parserOf(
  on: XmlEvents,
  budget: Budget,
): { write(xml: string): void; end(): void; pending(): number } {
  const parser = new Parser();
  const longestToken = Math.min(LONGEST_TOKEN, budget.longestToken);
  /** The names of the open elements. */
  const path: string[] = [];
  /**
   * For each of them the length of the XML it was read from, which its name keeps in memory, and the
   * sum. A text many of them share counts for each: a workbook nests a few levels only.
   */
  const lengths: number[] = [];
  let kept = 0;
  let length = 0;
  /** The characters written since the parser last gave anything: it holds a token that long. */
  let pending = 0;
  let isHeard = false;
  const hear = () => {
    isHeard = true;
    pending = 0;
  };
  /** Counted here and taken after each piece: 40 million times by itself would cost 1 s. */
  let elements = 0;
  let steps = 0;
  const addSteps = (n: number) => {
    steps += n;
  };
  const take = () => {
    budget.takeElements(elements);
    budget.takeSteps(steps);
    elements = 0;
    steps = 0;
  };
  const localName = (name: string) => name.slice(name.indexOf(':') + 1);
  const { namespaces } = on;
  if (namespaces) parser.ns(namespaces.prefixes);
  /** Refuses a tag that declares a name space which only looks like a known one. */
  const checkDeclared = (keys: string[], all: Record<string, string>, known: Namespaces) => {
    for (const key of keys) {
      if (!key.startsWith('xmlns')) continue;
      const uri = decoded(all[key] ?? '', addSteps);
      if (!Object.hasOwn(known.prefixes, uri) && known.alike.test(uri)) throw corrupt();
    }
  };

  parser.on('openTag', (tag, getAttributes) => {
    if (pending > LONGEST_TAG || path.length >= DEEPEST) throw corrupt();
    kept += length;
    if (kept > MOST_KEPT) throw corrupt();
    lengths.push(length);
    hear();
    elements++;
    const name = namespaces ? tag : localName(tag);
    let all: Record<string, string> | undefined;
    /** Listed once: a tag may be asked for a dozen names. */
    let keys: string[] = [];
    let hasBare = false;
    const list = (): Record<string, string> => {
      const listed = getAttributes();
      keys = Object.keys(listed);
      const count = keys.length;
      steps += STEPS.attribute * (count + Math.max(count - USUAL_ATTRIBUTES, 0));
      if (namespaces && count) {
        checkDeclared(keys, listed, namespaces);
        hasBare = keys.some((key) => !key.includes(':'));
      }
      return listed;
    };
    if (namespaces && path.length < DECLARING) all = list();
    on.open?.(name, path.at(-1) ?? '', (wanted) => {
      all ??= list();
      const key = wanted.startsWith(':') ? keys.find((k) => k.endsWith(wanted)) : wanted;
      const value = key === undefined ? undefined : all[key];
      // Of the default name space, or of none: the parser does not tell which.
      if (hasBare && namespaces && value === undefined && all[localName(wanted)] !== undefined)
        throw corrupt();
      return value === undefined ? undefined : decoded(value, addSteps);
    });
    path.push(name);
  });
  parser.on('closeTag', () => {
    hear();
    kept -= lengths.pop() ?? 0;
    const name = path.pop() ?? '';
    on.close?.(name, path.at(-1) ?? '');
  });
  const text = (value: string) => {
    hear();
    on.text?.(value, path.at(-1) ?? '', path.at(-2) ?? '');
  };
  parser.on('text', (raw) => text(decoded(withLineEnds(raw, addSteps), addSteps)));
  const hearPiece = () => {
    hear();
    steps += STEPS.piece;
  };
  parser.on('cdata', (value) => {
    steps += STEPS.piece;
    text(value);
  });
  parser.on('comment', hearPiece);
  parser.on('question', hearPiece);
  parser.on('attention', () => {
    throw corrupt();
  });
  // It would go on without an attribute it cannot read, such as the number of a row.
  parser.on('warn', () => {
    throw corrupt();
  });

  return {
    write: (xml) => {
      isHeard = false;
      length = pending + xml.length;
      if (pending) steps += Math.ceil(length / READ_AGAIN);
      parser.write(xml);
      take();
      pending = isHeard ? 0 : pending + xml.length;
      if (pending > longestToken) throw corrupt();
    },
    end: () => void parser.end(),
    pending: () => pending,
  };
}

/**
 * Reads one part. `rest` is awaited after each piece, so that what the events left can be used up
 * before more comes. Throws an `EntryFault` for a part that is no XML, holds `<!DOCTYPE` (looked for
 * before the parser sees the piece), or has a tag, text or comment longer than any workbook has, and a
 * `ReadStop` for more of them than the budget allows.
 */
export async function readXml(
  pieces: AsyncIterable<Uint8Array>,
  on: XmlEvents,
  budget: Budget,
  rest?: () => Promise<void>,
): Promise<void> {
  const parser = parserOf(on, budget);
  const isDoctype = doctypeFinder();
  /**
   * What is not yet given to the parser. It gets text up to a `<` only: it misreads a tag cut inside
   * an attribute. A token it cannot end is read again with the next piece, so those grow with it.
   */
  let held: string[] = [];
  let length = 0;
  /** The part of `held` from its last `<` on. */
  let token = 0;
  let isChecked = false;
  let stop: { error: unknown } | undefined;
  const write = async () => {
    const xml = held.join('');
    held = [];
    length = 0;
    try {
      parser.write(on.thin?.(xml) ?? xml);
    } catch (error) {
      if (!on.isReadOn?.(error)) throw error;
      stop = { error };
      on.behind?.(xml);
      return;
    }
    await rest?.();
  };
  for await (const text of textOf(pieces)) {
    if (stop) {
      on.behind?.(held.join('') + text);
      held = [];
      continue;
    }
    if (isDoctype(text)) throw corrupt();
    const tag = text.lastIndexOf('<');
    if (tag >= 0) {
      held.push(text.slice(0, tag));
      length += tag;
      token = 0;
      isChecked = false;
      if (length >= Math.max(parser.pending(), PIECE)) await write();
    }
    held.push(tag > 0 ? text.slice(tag) : text);
    length += text.length - Math.max(tag, 0);
    token += text.length - Math.max(tag, 0);
    if (token > Math.min(LONGEST_TOKEN, budget.longestToken)) throw corrupt();
    if (token > LONGEST_TAG && !isChecked) {
      isChecked = true;
      held = [held.join('')];
      if (isOpenTag(held[0]?.slice(-token) ?? '')) throw corrupt();
    }
  }
  if (stop) on.behind?.(held.join(''));
  else await write();
  if (stop) throw stop.error;
  parser.end();
}
