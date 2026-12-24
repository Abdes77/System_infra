// vCard 2.1, 3.0 and 4.0 into the table `cards` (TIMPR-DETAILS.md, E1 and E2). No package is used
// for the property lines: the ones tried either read one version only or keep parameters as keys of
// plain objects and take quadratic time on a long name (docs/DECISIONS.md, TIMPRS05).
//
// The file is walked line by line over its bytes, each byte one character, because a property of
// version 2.1 may name a charset of its own. One card is held at a time, and every pass is linear.
import { isUtf8 } from 'node:buffer';
import iconv from 'iconv-lite';
import { cutText, ownText } from './cells.ts';
import { type Budget, ReadStop } from './limits.ts';
import type { Notices } from './notices.ts';
import { Pieces } from './pieces.ts';
import { giveWay, Stretch } from './stretch.ts';
import type { Cell, SourceTable } from './table.ts';
import { type Decoded, decodeText } from './text.ts';

/** The columns of design 14.2, in its order. */
const COLUMNS = [
  'full_name',
  'first_name',
  'last_name',
  'organisation',
  'title',
  'email_1',
  'email_2',
  'email_3',
  'phone_1',
  'phone_2',
  'phone_3',
  'phone_1_type',
  'phone_2_type',
  'phone_3_type',
  'street',
  'city',
  'region',
  'postal_code',
  'country',
  'url',
  'birthday',
  'note',
  'uid',
] as const;
type Column = (typeof COLUMNS)[number];

/** The properties read, and the column of those that are one value. */
const PROPERTIES = new Map<string, Column | null>([
  ['fn', 'full_name'],
  ['title', 'title'],
  ['url', 'url'],
  ['bday', 'birthday'],
  ['note', 'note'],
  ['uid', 'uid'],
  ['n', null],
  ['org', null],
  ['adr', null],
  ['email', null],
  ['tel', null],
  // Its value is empty when the card of version 2.1 it holds follows on the next lines.
  ['agent', null],
]);
/** Words that say how a value is written, whether after `ENCODING=` or alone (2.1). */
const ENCODINGS = new Set(['quoted-printable', 'base64', 'b', '7bit', '8bit']);
const BOUNDARY = /^(begin|end):vcard[ \t]*$/i;
/** The first letters of a boundary; most other lines are told apart by them. */
const BOUNDARY_LETTERS = new Set(['b', 'B', 'e', 'E']);
/** A UTF-8 byte order mark, one character a byte: of a file, or of one joined onto another. */
const MARK = '\u00ef\u00bb\u00bf';
// biome-ignore lint/suspicious/noControlCharactersInRegex: all ASCII, the control characters too.
const BEYOND_ASCII = /[^\x00-\x7f]/;
/** An encoding no property names is guessed from so much of the file. */
const SAMPLE = 65_536;
/** So many parameters of one property are read: a head of 50 MB has 17 million. */
const MOST_PARAMETERS = 100_000;
/** What a charset that is not known is taken as, and ISO-8859-1 too. */
const ANSI = 'windows-1252';

/**
 * The charsets a property may name, each as `iconv-lite` knows it, with the names it has there as
 * `knownCharset` spells them: Unicode, every one of a byte a character that keeps ASCII as it is, such as
 * the code pages of DOS and the Macintosh in old address books, and those of eastern Asia. Of its 418
 * names some are no charset: `UTF-7` and `hex` would hide a text from whoever looks at the bytes of the
 * file before it is read.
 */
const CHARSETS = new Map<string, string>(
  [
    ['utf8', 'utf8 csutf8'],
    ['utf16', 'utf16 csutf16'],
    ['utf16le', 'utf16le csutf16le'],
    ['utf16be', 'utf16be csutf16be'],
    // Read as Windows reads them, which differs in 32 control characters only.
    [ANSI, 'usascii ascii csascii ansix34 ansix341968 ansix341986 iso646us iso646irv isoir6 us'],
    [ANSI, 'ascii8bit cp367 ibm367 1252 windows1252 win1252 cp1252 msansi'],
    [ANSI, 'iso88591 latin1 l1 csisolatin1 isoir100 cp819 ibm819 cp28591 28591'],
    ['iso88592', 'iso88592 latin2 l2 csisolatin2 isoir101 cp28592 28592'],
    ['iso88593', 'iso88593 latin3 l3 csisolatin3 isoir109 cp28593 28593'],
    ['iso88594', 'iso88594 latin4 l4 csisolatin4 isoir110 cp28594 28594'],
    ['iso88595', 'iso88595 cyrillic csisolatincyrillic isoir144 cp28595 28595'],
    ['iso88596', 'iso88596 arabic arabic8 csisolatinarabic isoir127 ecma114 asmo708 cp28596 28596'],
    ['iso88597', 'iso88597 greek greek8 csisolatingreek isoir126 ecma118 elot928 cp28597 28597'],
    ['iso88598', 'iso88598 iso88598i iso88598e hebrew hebrew8 csisolatinhebrew isoir138'],
    ['iso88598', 'cp28598 28598'],
    ['iso88599', 'iso88599 latin5 l5 turkish turkish8 csisolatin5 isoir148 cp28599 28599'],
    ['iso885910', 'iso885910 latin6 l6 csisolatin6 isoir157 cp28600 28600'],
    ['iso885911', 'iso885911 thai thai8 cp28601 28601'],
    // There is no part 12.
    ['iso885913', 'iso885913 latin7 l7 isoir179 cp28603 28603'],
    ['iso885914', 'iso885914 latin8 l8 celtic celtic8 isoceltic isoir199 cp28604 28604'],
    ['iso885915', 'iso885915 latin9 l9 isoir203 cp28605 28605'],
    ['iso885916', 'iso885916 latin10 l10 isoir226 cp28606 28606'],
    ...[874, 1250, 1251, 1253, 1254, 1255, 1256, 1257, 1258].map((n) => [
      `windows${n}`,
      `${n} windows${n} win${n} cp${n}`,
    ]),
    ['windows1250', 'msee'],
    ['windows1251', 'mscyrl'],
    ['windows1253', 'msgreek'],
    ['windows1254', 'msturk'],
    ['windows1255', 'mshebr'],
    ['windows1256', 'msarab'],
    ['windows1257', 'winbaltrim'],
    // Not 864, which has another sign for `%`.
    ...[437, 720, 737, 775, 808, 850, 852, 855, 856, 857, 858, 860, 861, 862, 863, 865, 866, 869]
      .concat(922, 1046, 1124, 1125, 1129, 1133, 1161, 1162, 1163)
      .map((n) => [`cp${n}`, `${n} cp${n} ibm${n} csibm${n}`]),
    ['cp437', 'cspc8codepage437'],
    ['cp775', 'cspc775baltic'],
    ['cp850', 'cspc850multilingual'],
    ['cp852', 'cspcp852'],
    ['cp862', 'cspc862latinhebrew'],
    ['cp869', 'cpgr'],
    ['mik', 'mik'],
    ['koi8r', 'koi8r cskoi8r cp20866 ibm878 20866'],
    ['koi8u', 'koi8u cp21866 ibm1168 21866'],
    ['koi8ru', 'koi8ru'],
    ['koi8t', 'koi8t'],
    ['macintosh', 'macintosh mac csmacintosh'],
    ['macroman', 'macroman 10000'],
    ['macgreek', 'macgreek 10006'],
    ['maccyrillic', 'maccyrillic 10007'],
    ['maccenteuro', 'maccenteuro 10029'],
    ['maciceland', 'maciceland 10079'],
    ['macturkish', 'macturkish 10081'],
    ...['maccroatian', 'macromania', 'macthai', 'macukraine'].map((name) => [name, name]),
    ['tis620', 'tis620 tis6200 tis62025291 tis62025330 isoir166'],
    ['rk1048', 'rk1048 strk10482002'],
    ['hproman8', 'hproman8 cshproman8 roman8 xroman8 r8 ibm1051'],
    ...['armscii8', 'georgianacademy', 'georgianps', 'pt154'].map((name) => [name, name]),
    ['shiftjis', 'shiftjis sjis xsjis csshiftjis mskanji windows31j ms31j ms932 cp932 windows932'],
    ['eucjp', 'eucjp xeucjp cseucpkdfmtjapanese'],
    ['gbk', 'gbk xgbk'],
    ['cp936', 'cp936 ms936 windows936 gb2312 csgb2312 euccn gb231280 gb23121980 csiso58gb231280'],
    ['cp936', 'isoir58 chinese'],
    ['gb18030', 'gb18030'],
    ['big5', 'big5 csbig5 cnbig5 xxbig5 big5hkscs'],
    ['cp950', 'cp950 ms950 windows950'],
    ['euckr', 'euckr cseuckr ksc56011987 ksc56011989 ksc5601 csksc56011987 isoir149 korean'],
    ['euckr', 'cp949 ms949 windows949'],
  ].flatMap(([codec = '', names = '']) => names.split(' ').map((name) => [name, codec] as const)),
);

const SPACE = 0x20;
const TAB = 0x09;
const QUOTE = 0x22;
const SEMICOLON = 0x3b;
const COLON = 0x3a;
const EQUALS = 0x3d;
const BACKSLASH = 0x5c;

/** The parts of `text` between `separator`s that are not inside quotes. */
function* segments(text: string, separator: string): Generator<string> {
  const code = separator.charCodeAt(0);
  let from = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === QUOTE) quoted = !quoted;
    else if (c === code && !quoted) {
      yield text.slice(from, i);
      from = i + 1;
    }
  }
  yield text.slice(from);
}

/**
 * `\n`, `\,`, `\;`, `\\` and the `\:` of old Apple files (`http\://`) in one pass, so that `\\n` is a
 * backslash and an n. Of a value that gives
 * more than `most` characters only so much is read that it still does, and is cut: 25 million
 * escapes in one value took 2.8 GB.
 */
const unescaped = (value: string, most: number): string =>
  value.includes('\\')
    ? value
        // Each character given is at most two that are read.
        .slice(0, 2 * (most + 2))
        .replace(/\\([\\;:,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
    : value;

/** The parts of a structured value, split before they are unescaped. */
function* partsOf(value: string, most: number): Generator<string> {
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c === BACKSLASH) i++;
    else if (c === SEMICOLON) {
      yield unescaped(value.slice(from, i), most);
      from = i + 1;
    }
  }
  yield unescaped(value.slice(from), most);
}

const hexDigit = (c: number): number => {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  const letter = c | 0x20;
  return letter >= 0x61 && letter <= 0x66 ? letter - 0x57 : -1;
};

/** The bytes of quoted-printable text whose soft breaks are gone; a stray `=` stays. */
function unquoted(text: string): Buffer {
  const out = Buffer.allocUnsafe(text.length);
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c === EQUALS) {
      const high = hexDigit(text.charCodeAt(i + 1));
      const low = hexDigit(text.charCodeAt(i + 2));
      if (high >= 0 && low >= 0) {
        c = high * 16 + low;
        i += 2;
      }
    }
    out[n++] = c;
  }
  return out.subarray(0, n);
}

/** The name `iconv-lite` knows a charset by, or `null` for one that is not read. */
function knownCharset(charset: string): string | null {
  if (charset.length > 40) return null;
  // `ISO_8859-1:1987` is a name of ISO-8859-1.
  const plain = charset.toLowerCase().replace(/:\d{4}$|[^0-9a-z]/g, '');
  return CHARSETS.get(plain) ?? null;
}

/** What a property says before its colon. */
interface Head {
  /** Without its group, in lower case. */
  name: string;
  /** In lower case, without `pref`, in file order. */
  types: string[];
  encoding: string;
  charset: string;
}

/** `most`: types are collected until they are longer, joined by `,`; more would be cut anyway. */
function parseHead(head: string, most: number): Head {
  const found: Head = { name: '', types: [], encoding: '', charset: '' };
  let length = 0;
  const addType = (value: string) => {
    const type = value.trim().toLowerCase();
    if (!type || type === 'pref') return;
    if (ENCODINGS.has(type)) found.encoding = type;
    else if (length <= most + 1) {
      found.types.push(type);
      length += type.length + 1;
    }
  };
  const nameOf = (segment: string) =>
    segment
      .slice(segment.lastIndexOf('.') + 1)
      .trim()
      .toLowerCase();
  // Most heads are a name alone, and a file may have millions of them.
  if (!head.includes(';')) {
    found.name = nameOf(head);
    return found;
  }
  let parameters = -1;
  for (const segment of segments(head, ';')) {
    if (parameters < 0) {
      found.name = nameOf(segment);
      parameters = 0;
      continue;
    }
    // `;;` is no parameter.
    if (!segment) continue;
    if (++parameters > MOST_PARAMETERS) break;
    const equals = segment.indexOf('=');
    const key = segment.slice(0, Math.max(equals, 0)).trim().toLowerCase();
    const value = segment.slice(equals + 1).replaceAll('"', '');
    if (equals < 0) addType(value);
    else if (key === 'type') for (const type of segments(value, ',')) addType(type);
    else if (key === 'encoding') found.encoding = value.trim().toLowerCase();
    else if (key === 'charset') found.charset = value.trim();
  }
  return found;
}

/** Where the `=` of a soft line break stands, or -1. */
function softBreakAt(line: string): number {
  let end = line.length;
  while (end > 0 && (line.charCodeAt(end - 1) === SPACE || line.charCodeAt(end - 1) === TAB)) end--;
  return line.charCodeAt(end - 1) === EQUALS ? end - 1 : -1;
}

/**
 * One property, put together from its lines as they come. Its parts are joined once at the end,
 * and the value of a property that is not read, such as a photo, is not kept at all.
 */
class Line {
  head: Head | undefined;
  /** It ended in a soft break of quoted-printable: the next line belongs to it, as it is. */
  soft = false;
  /** Where it begins in the file. */
  readonly at: number;
  readonly #most: number;
  readonly #before = new Pieces();
  readonly #value = new Pieces();
  #quoted = false;

  constructor(at: number, most: number) {
    this.at = at;
    this.#most = most;
  }

  add(piece: string): void {
    let rest = piece;
    if (!this.head) {
      const colon = this.#colonIn(piece);
      if (colon < 0) {
        this.#before.push(piece);
        return;
      }
      this.#before.push(piece.slice(0, colon));
      this.head = parseHead(this.#before.text(), this.#most);
      rest = piece.slice(colon + 1);
    }
    const end = this.head.encoding === 'quoted-printable' ? softBreakAt(rest) : -1;
    this.soft = end >= 0;
    if (PROPERTIES.has(this.head.name)) this.#value.push(this.soft ? rest.slice(0, end) : rest);
  }

  /** The colon that ends the head; one inside quotes, such as in a label, does not. */
  #colonIn(piece: string): number {
    for (let i = 0; i < piece.length; i++) {
      const c = piece.charCodeAt(i);
      if (c === QUOTE) this.#quoted = !this.#quoted;
      else if (c === COLON && !this.#quoted) return i;
    }
    return -1;
  }

  /** The value as its bytes, or `undefined` for a line that is no property. */
  end(): string | undefined {
    if (!this.head) {
      // A quote left open hides the colon; then the first one ends the head.
      const all = this.#before.text();
      const colon = all.indexOf(':');
      if (colon < 0) return undefined;
      this.head = parseHead(all.slice(0, colon), this.#most);
      return all.slice(colon + 1);
    }
    return this.#value.text();
  }
}

/** Turns the bytes of a value into its text. */
class Charsets {
  /** The encoding a value was guessed to have, since no property and no file said it. */
  guessed: string | undefined;
  /** The whole file, one character a byte. */
  readonly view: string;
  readonly #encoding: string;
  readonly #budget: Budget;
  /** The file was UTF-16: its text is Unicode already, whatever a property says. */
  readonly #isUnicode: boolean;

  constructor(bytes: Uint8Array, { text, encoding }: Decoded, budget: Budget) {
    this.#budget = budget;
    this.#isUnicode = encoding.startsWith('utf-16');
    this.#encoding = this.#isUnicode ? 'utf-8' : encoding;
    // Only text of ASCII alone has a character for each byte in UTF-8; it need not be held twice.
    const isAscii = encoding === 'utf-8' && text.length === bytes.length;
    const file = this.#isUnicode
      ? Buffer.from(text, 'utf8')
      : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.view = isAscii ? text : file.toString('latin1');
  }

  decode(raw: string, { encoding, charset }: Head, at: number): string {
    const isQuoted = encoding === 'quoted-printable';
    const isBase64 = encoding === 'base64' || encoding === 'b';
    const isWrapped = isQuoted || isBase64;
    if (!isWrapped && !BEYOND_ASCII.test(raw)) return raw;
    this.#budget.takeDecoded();
    const bytes = isQuoted
      ? unquoted(raw)
      : Buffer.from(raw, isBase64 ? 'base64' : ('latin1' as const));
    const named = charset && (isWrapped || !this.#isUnicode) ? knownCharset(charset) : null;
    if (named) return iconv.decode(bytes, named);
    if ((isWrapped || this.#encoding === 'utf-8') && isUtf8(bytes)) return bytes.toString('utf8');
    if (this.#encoding !== 'utf-8') return iconv.decode(bytes, this.#encoding);
    return iconv.decode(bytes, this.#guess(at));
  }

  /** Once for a file, with what stands around the first such value: a short one alone says little. */
  #guess(at: number): string {
    if (!this.guessed) {
      const around = unquoted(this.view.slice(at, at + SAMPLE));
      const found = decodeText(around, this.#budget, true)?.encoding;
      this.guessed = !found || found.startsWith('utf') ? ANSI : found;
    }
    return this.guessed;
  }
}

/** One card while its properties are read. */
class Card {
  readonly values = new Map<Column, string>();
  emails = 0;
  phones = 0;
  /** Emails and phones beyond the third. */
  dropped = 0;
  hasAddress = false;
  /** Cards of version 2.1 inside this one (`AGENT`), which are not read. */
  nested = 0;
  /** The last property was an empty `AGENT`. */
  awaitsAgent = false;

  /** The first value of a column is kept, and an empty one is none. */
  set(column: Column, value: string): void {
    if (value && !this.values.has(column)) this.values.set(column, value);
  }

  read({ name, types }: Head, raw: string, value: () => string, most: number): void {
    const column = PROPERTIES.get(name);
    if (column === undefined) return;
    if (column) {
      if (this.values.has(column)) return;
      const text = unescaped(value(), most);
      const date = column === 'birthday' ? /^(\d{4})(-?)(\d\d)\2(\d\d)$/.exec(text) : null;
      this.set(column, date ? `${date[1]}-${date[3]}-${date[4]}` : text);
    } else if (name === 'tel') {
      if (this.phones === 3) {
        if (raw) this.dropped++;
        return;
      }
      const text = unescaped(value(), most);
      if (!text) return;
      const n = ++this.phones as 1 | 2 | 3;
      this.set(`phone_${n}`, text);
      this.set(`phone_${n}_type`, types.join(','));
    } else if (name === 'email') {
      if (this.emails === 3) {
        if (raw) this.dropped++;
        return;
      }
      const text = unescaped(value(), most);
      if (!text) return;
      this.set(`email_${++this.emails as 1 | 2 | 3}`, text);
    } else if (name === 'n') {
      if (this.values.has('first_name') || this.values.has('last_name')) return;
      // Destructuring takes as many parts as it names, however many there are.
      const [family = '', given = ''] = partsOf(value(), most);
      this.set('last_name', family);
      this.set('first_name', given);
    } else if (name === 'org') {
      if (this.values.has('organisation')) return;
      let text = '';
      for (const part of partsOf(value(), most)) {
        if (part) text += text ? `, ${part}` : part;
        if (text.length > most) break;
      }
      this.set('organisation', text);
    } else if (name === 'adr') {
      if (this.hasAddress) return;
      const [box, extension, street, city = '', region = '', code = '', country = ''] = partsOf(
        value(),
        most,
      );
      if (![box, extension, street, city, region, code, country].some(Boolean)) return;
      this.hasAddress = true;
      this.set('street', [box, extension, street].filter(Boolean).join(', '));
      this.set('city', city);
      this.set('region', region);
      this.set('postal_code', code);
      this.set('country', country);
    }
  }
}

/** The lines of a text from `start` on and where each begins. */
function* linesOf(text: string, start: number): Generator<[line: string, at: number]> {
  const rowEnd = /\r\n?|\n/g;
  rowEnd.lastIndex = start;
  let at = start;
  for (let found = rowEnd.exec(text); found; found = rowEnd.exec(text)) {
    yield [text.slice(at, found.index), at];
    at = rowEnd.lastIndex;
  }
  if (at < text.length) yield [text.slice(at), at];
}

/**
 * The table of a vCard file, `cards`, or `path` for an entry of a zip. Throws a `ReadStop`: `corrupt` when not one card is whole, or
 * a broken limit, at the card that passes it.
 */
export async function readVcard(
  bytes: Uint8Array,
  decoded: Decoded,
  budget: Budget,
  notices: Notices,
  path?: string,
): Promise<SourceTable> {
  const { maxCellChars } = budget.limits;
  budget.takeTable();
  budget.takeColumns(COLUMNS.length);
  const table: SourceTable = {
    name: path === undefined ? 'cards' : cutText(path, maxCellChars),
    columns: [...COLUMNS],
    rows: [],
  };
  const charsets = new Charsets(bytes, decoded, budget);

  let card: Card | undefined;
  let line: Line | undefined;
  let whole = 0;
  let unended = 0;
  let dropped = 0;
  // The fixed name is no text of the file and is never cut; a path is.
  let cuts = path !== undefined && path.length > maxCellChars ? 1 : 0;

  const readLine = () => {
    const raw = line?.end();
    const head = line?.head;
    if (card && line && head && raw !== undefined) {
      card.awaitsAgent = head.name === 'agent' && !raw.trim();
      const { at } = line;
      if (!card.nested) card.read(head, raw, () => charsets.decode(raw, head, at), maxCellChars);
    }
    line = undefined;
  };

  const finish = (done: Card) => {
    whole++;
    // Counted though it may be empty: each card costs as much to read.
    budget.takeRow();
    budget.takeTextRow();
    const { values } = done;
    const names = [values.get('first_name'), values.get('last_name')];
    done.set('full_name', names.filter(Boolean).join(' '));
    if (!values.size) return;
    budget.takeCells(COLUMNS.length);
    dropped += done.dropped;
    const row = COLUMNS.map((column): Cell => {
      const value = values.get(column);
      if (!value) return null;
      if (value.length > maxCellChars) cuts++;
      // A `maxCellChars` of 0 or 1 may leave nothing of it, or of the card.
      return ownText(cutText(value, maxCellChars)) || null;
    });
    if (row.some(Boolean)) table.rows.push(row);
  };

  // White space may stand before the first card, also on its line (B4).
  const start = Math.max(charsets.view.search(/BEGIN:VCARD/i), 0);
  const stretch = new Stretch();
  for (const [physical, at] of linesOf(charsets.view, start)) {
    if (stretch.endsAt(at)) await giveWay();
    const text = physical.startsWith(MARK) ? physical.slice(MARK.length) : physical;
    budget.takeLine();
    const boundary = BOUNDARY_LETTERS.has(text.charAt(0))
      ? BOUNDARY.exec(text)?.[1]?.toLowerCase()
      : undefined;
    // A boundary ends even a soft break, so that one bad value does not take the next card along.
    if (!boundary && line) {
      const first = text.charCodeAt(0);
      const isFold = first === SPACE || first === TAB;
      if (line.soft || isFold) {
        line.add(line.soft ? text : text.slice(1));
        continue;
      }
    }
    readLine();
    if (boundary === 'begin') {
      // Any other beginning is a new card, so that an agent without an end takes no card along.
      if (card?.awaitsAgent) {
        card.nested++;
        card.awaitsAgent = false;
      } else {
        if (card) unended++;
        card = new Card();
      }
    } else if (boundary === 'end') {
      if (card?.nested) card.nested--;
      else if (card) {
        finish(card);
        card = undefined;
      }
    } else if (card && text) {
      line = new Line(at, maxCellChars);
      line.add(text);
    }
  }
  if (!whole) throw new ReadStop('corrupt');

  const encoding =
    decoded.guessed && decoded.encoding !== 'utf-8' ? decoded.encoding : charsets.guessed;
  if (encoding) notices.add('encoding_guessed', { table, detail: encoding });
  if (cuts) notices.add('cell_cut', { table, count: cuts });
  if (dropped)
    notices.add('ragged_rows', {
      table,
      count: dropped,
      detail: 'email or phone beyond the third',
    });
  if (unended) notices.add('ragged_rows', { table, count: unended, detail: 'card without end' });
  if (card) notices.add('ragged_rows', { table, count: 1, detail: 'last card cut off' });
  return table;
}
