// The CSV files. What each one must give is in `test/cases/csv.ts`.
import { cp1252, joined, lines, type Maker, repeated, utf8, utf8Marked, utf16 } from './bytes.ts';

const GERMAN = lines('Name;Ort', 'Jürgen Müller;Köln', 'Zoë Çelik;Zürich');

export const fixed = {
  comma: () => utf8(lines('Name,Email,Code', ' Ada Lovelace ,ada@example.com,007', 'Bob,,1.50')),
  semicolon: () => utf8(lines('Item;Price;Qty', 'Pen;1,50;10', 'Ink;12,00;3', 'Pad;0,99;25')),
  tab: () => utf8(lines('Name\tCity', 'Ada\tLondon, UK', 'Bob\tParis')),
  pipe: () => utf8(lines('Name|City|Note', 'Ada|London|a;b', 'Bob|Paris|c')),
  'sep-line': () => utf8(lines('sep=;', 'A;B,C', '1;2,3', '4;5,6')),
  'one-column': () => utf8('Email\na@example.com\nb@example.com'),
  'windows-1252': () =>
    cp1252(
      lines(
        'Name;Stadt;Betrag',
        'Jürgen Müller;Köln;1.234,50 €',
        'Zoë Çelik;Zürich;“neu”',
        'François Lefèvre;Besançon;für später geändert',
      ),
    ),
  'utf8-mark': () => utf8Marked(GERMAN),
  'utf8-no-mark': () => utf8(GERMAN),
  'utf16le-mark': () => utf16(`\uFEFF${GERMAN}`, 'le'),
  'utf16be-mark': () => utf16(`\uFEFF${GERMAN}`, 'be'),
  'utf16le-no-mark': () => utf16(GERMAN, 'le'),
  'cr-rows': () => utf8('Name,City\rAda,London\rBob,Paris\r'),
  'mixed-rows': () => utf8('Name,City\r\nAda,London\nBob,Paris\rEve,Rome\r\nDan,Oslo'),
  quoted: () =>
    utf8(
      lines(
        '"Name","Note, long"',
        '"Lovelace, Ada","first\r\nsecond"',
        'Bob,"says ""hi"""',
        '"Eve","a\nb\rc"',
        '"""",""',
      ),
    ),
  'empty-rows': () =>
    utf8(
      lines(
        '',
        ',,',
        '"",,""',
        'Name,City,Note',
        '',
        'Ada,London,x',
        ',,',
        ' ,,',
        '"","",',
        'Bob,,',
        '',
      ),
    ),
  'header-clash': () => utf8(lines('a,a,a_2', '1,2,3')),
  'header-clash-more': () => utf8(lines('a,a,a_2,a', '1,2,3,4')),
  'header-empty': () => utf8(lines('Name,,Name,Name, Email ', '1,2,3,4,5')),
  'trailing-headers': () => utf8(lines('Name,City,,', 'Ada,London,,', 'Bob,Paris,,')),
  'trailing-headers-values': () =>
    utf8(lines('Name,City,,', 'Ada,London,vip,', 'Bob,Paris,,', 'Eve,Rome,,')),
  'header-names': () =>
    utf8(lines('__proto__,constructor,toString,hasOwnProperty,constructor', '1,2,3,4,5')),
  'uneven-rows': () => utf8(lines('a,b,c', '1,2,3', '4,5', '6,7,8,9', '10', '11,12,13')),
  'header-only': () => utf8('Name,City\r\n'),
  'no-name': () => utf8(lines('Name,City', 'Ada,London')),
  'name-in-folders': () => utf8(lines('Name,City', 'Ada,London')),
  'long-cells': () => utf8(lines('id,abcdef', '1,12345', '2,123456', '3,abcd😀', '4,abc😀f')),
} satisfies Record<string, Maker>;

/** `text` beside a separator, `count` times: `h1,h2,h3`. */
const numbered = (text: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${text}${i + 1}`).join(',');

export const hostile = {
  'cell-10mb': () =>
    joined(utf8('id,note\r\n1,'), repeated('x', 10_000_000), utf8('\r\n2,short\r\n')),
  formulas: () =>
    utf8(
      lines(
        'Name,Value',
        'sum,=1+1',
        'plus,+1',
        'minus,-1',
        'at,@SUM(A1)',
        'link,"=HYPERLINK(""http://example.com"",""open"")"',
        "=2+2,=cmd|' /C calc'!A0",
      ),
    ),
  'cut-in-quote': () => utf8('Name,Note\r\nAda,first\r\nBob,"cut off, in the\r\nmid'),
  'million-quotes': () => joined(utf8('a,b\r\n1,'), repeated('"', 1_000_000), utf8('\r\n2,x\r\n')),
  'columns-501': () => utf8(lines(numbered('h', 501), numbered('', 501))),
  'row-of-separators': () =>
    joined(utf8(lines('a,b,c', '1,2,3', '4,5,6')), repeated(',', 100_000), utf8('\r\n7,8,9\r\n')),
  // 20 full rows are 10,000 cells; the 5,000 rows of one cell would be 2,500,000 when padded.
  'padding-bomb': () =>
    joined(
      utf8(lines(numbered('h', 500))),
      utf8(lines(numbered('', 500)).repeat(20)),
      repeated('1\r\n', 5_000),
    ),
  'rows-over': () => joined(utf8('a,b\r\n'), repeated('1,2\r\n', 1_001)),
  'no-bytes': () => new Uint8Array(),
  'only-empty-rows': () => utf8(lines(',,', '', '"",,', ',"",')),
} satisfies Record<string, Maker>;
