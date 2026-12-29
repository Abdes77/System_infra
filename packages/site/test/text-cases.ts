// The characters every string of a document refuses, and some it must keep.
const ch = String.fromCharCode;

export const REFUSED: readonly (readonly [string, string])[] = [
  ...Array.from({ length: 0x20 }, (_, i) => i).filter((i) => ![9, 10, 13].includes(i)),
  ...Array.from({ length: 0x21 }, (_, i) => 0x7f + i),
  ...[0x202a, 0x202b, 0x202c, 0x202d, 0x202e],
  ...[0x2066, 0x2067, 0x2068, 0x2069],
  ...[0xfffe, 0xffff],
  // Halves of a surrogate pair alone.
  ...[0xd800, 0xdbff, 0xdc00, 0xdfff],
].map((c) => [`U+${c.toString(16).toUpperCase().padStart(4, '0')}`, ch(c)] as const);

export const KEPT: readonly (readonly [string, string])[] = [
  ['tab', '\t'],
  ['line feed', '\n'],
  ['carriage return', '\r'],
  ['space', ' '],
  ['tilde, just below U+007F', '~'],
  ['no-break space, just above U+009F', ch(0xa0)],
  ['line separator, just below U+202A', ch(0x2029)],
  ['narrow no-break space, just above U+202E', ch(0x202f)],
  ['U+2065, just below U+2066', ch(0x2065)],
  ['U+206A, just above U+2069', ch(0x206a)],
  ['U+200F, the mark of right to left', ch(0x200f)],
  ['private use, just above the surrogates', ch(0xe000)],
  ['U+D7FF, just below the surrogates', ch(0xd7ff)],
  ['U+FFFD, just below U+FFFE', ch(0xfffd)],
  ['emoji, a surrogate pair', '\u{1f600}'],
  ['last code point of the pairs', '\u{10fffd}'],
  ['Arabic', 'مرحبا'],
];
