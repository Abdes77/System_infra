// @vitest-environment node
import iconv from 'iconv-lite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Room, WorkCounter } from '../../../tools/test/work.ts';
import { type ReadLimits, type ReadResult, readSource } from '../src/index.ts';
import { Budget, effectiveLimits } from '../src/limits.ts';
import { type Decoded, decodeText } from '../src/text.ts';
import { describeCases } from './cases/describe.ts';
import { cp1252, joined, lines, repeated, utf8 } from './make/bytes.ts';

describeCases('vcard');

const read = (bytes: Uint8Array, limits: Partial<ReadLimits> = {}) =>
  readSource({ bytes, fileName: 't.vcf', limits });
const card = (...properties: string[]) => lines('BEGIN:VCARD', ...properties, 'END:VCARD');

/** Each card as its cells that are not empty, under the names of their columns. */
function cardsOf(result: ReadResult): Record<string, string>[] {
  if (!result.ok) throw new Error(`${result.code} (${result.detail})`);
  const [table] = result.bundle.tables;
  return (table?.rows ?? []).map((row) =>
    Object.fromEntries(
      (table?.columns ?? []).flatMap((column, i) => (row[i] ? [[column, row[i]]] : [])),
    ),
  );
}
const cardOf = async (...properties: string[]) => cardsOf(await read(utf8(card(...properties))))[0];
const noticesOf = (result: ReadResult) => (result.ok ? result.notices : result.code);

describe('readSource of a vCard', () => {
  it('takes parameters named like members of an object for text', async () => {
    const hostile = [
      'valueOf',
      'value-of',
      'toString',
      'constructor',
      '__proto__',
      'hasOwnProperty',
    ];
    expect(
      await cardOf(
        ...hostile.map((name) => `FN;${name}=x;${name}:A`),
        ...hostile.map((name) => `${name};${name}=x:polluted`),
        'NOTE;CHARSET=constructor:é',
        'TITLE;CHARSET=con.structor:é',
        'UID;CHARSET=__proto__:é',
      ),
    ).toEqual({ full_name: 'A', note: 'é', title: 'é', uid: 'é' });
  });

  it('decodes each property of version 2.1 by its own charset', async () => {
    const file = joined(
      utf8('BEGIN:VCARD\r\nVERSION:2.1\r\nFN;CHARSET=UTF-8:Zoë Ünal\r\n'),
      cp1252(lines('TITLE;CHARSET=ISO-8859-1:Geschäftsführer für Süßwaren')),
      cp1252(lines('NOTE:Straße 1, Köln, Müller und Söhne, für immer')),
      utf8(lines('END:VCARD')),
    );
    const result = await read(file);
    expect(cardsOf(result)).toEqual([
      {
        full_name: 'Zoë Ünal',
        title: 'Geschäftsführer für Süßwaren',
        note: 'Straße 1, Köln, Müller und Söhne, für immer',
      },
    ]);
    expect(noticesOf(result)).toEqual([
      { table: 'cards', code: 'encoding_guessed', detail: 'windows-1252' },
    ]);
  });

  // The bytes are those the codecs of Node and Python give, not of the package the reader uses.
  it.each<[names: string, bytes: string, text: string]>([
    ['UTF-8 utf8 csUTF8', 'c5bbc3b3c582c487', 'Żółć'],
    ['UTF-16LE csUTF16LE UTF-16 csUTF16', '7b01f30042010701', 'Żółć'],
    ['UTF-16BE csUTF16BE', '017b00f301420107', 'Żółć'],
    ['US-ASCII ASCII csASCII ANSI_X3.4-1968 ISO646-US us cp367 IBM367', '416461', 'Ada'],
    [
      'ISO-8859-1 ISO_8859-1:1987 latin1 l1 csISOLatin1 iso-ir-100 cp819 IBM819 cp28591',
      '636166e9',
      'café',
    ],
    ['windows-1252 WIN1252 cp1252', '636166e9209620352080', 'café – 5 €'],
    ['ISO-8859-2 ISO_8859-2:1987 latin2 l2 csISOLatin2 iso-ir-101 cp28592', 'aff3b3e6', 'Żółć'],
    ['ISO-8859-3 latin3 l3 csISOLatin3 iso-ir-109 cp28593', 'a161f56172', 'Ħaġar'],
    [
      'ISO-8859-4 latin4 l4 csISOLatin4 iso-ir-110 cp28594',
      'ab6972747320d3ba6e69f1b9',
      'Ģirts Ķēniņš',
    ],
    ['ISO-8859-5 cyrillic csISOLatinCyrillic iso-ir-144 cp28595', 'bfe0d8d2d5e2', 'Привет'],
    ['ISO-8859-6 arabic csISOLatinArabic iso-ir-127 ECMA-114 ASMO-708 cp28596', 'd3e4c7e5', 'سلام'],
    [
      'ISO-8859-7 greek greek8 csISOLatinGreek iso-ir-126 ECMA-118 ELOT_928 cp28597',
      'c1e8deede1',
      'Αθήνα',
    ],
    [
      'ISO-8859-8 ISO-8859-8-I ISO-8859-8-E hebrew csISOLatinHebrew iso-ir-138 cp28598',
      'f9ece5ed',
      'שלום',
    ],
    ['ISO-8859-9 latin5 l5 csISOLatin5 iso-ir-148 cp28599', 'ddfee769', 'İşçi'],
    ['ISO-8859-10 latin6 l6 csISOLatin6 iso-ir-157 cp28600', 'def372f0757220af', 'Þórður Ŋ'],
    ['ISO-8859-11 cp28601', 'cac7d1cab4d5', 'สวัสดี'],
    ['ISO-8859-13 latin7 l7 iso-ir-179 cp28603', 'c0fe756f6c6173', 'Ąžuolas'],
    ['ISO-8859-14 latin8 l8 iso-ir-199 cp28604', 'd0796e20a8', 'Ŵyn Ẁ'],
    ['ISO-8859-15 Latin-9 l9 iso-ir-203 cp28605', 'bc75767265203520a4', 'Œuvre 5 €'],
    ['ISO-8859-16 latin10 l10 iso-ir-226 cp28606', 'aa7469696efee3', 'Știință'],
    ['windows-1250 win1250 cp1250', 'aff3b3e62096208a', 'Żółć – Š'],
    ['windows-1251 win1251 cp1251', 'cff0e8e2e5f2', 'Привет'],
    ['windows-1253 win1253 cp1253', 'c1e8deede1209620a2', 'Αθήνα – Ά'],
    ['windows-1254 win1254 cp1254', 'ddfee7692080', 'İşçi €'],
    ['windows-1255 win1255 cp1255', 'f9ece5ed20a4', 'שלום ₪'],
    ['windows-1256 win1256 cp1256', 'd3e1c7e32081', 'سلام پ'],
    ['windows-1257 win1257 cp1257', 'c0fe756f6c6173', 'Ąžuolas'],
    ['windows-1258 win1258 cp1258', 'd0f46e6720fe', 'Đông ₫'],
    [
      'Shift_JIS sjis x-sjis csShiftJIS MS_Kanji Windows-31J ms932 cp932 windows-932',
      '8e5293632091be9859',
      '山田 太郎',
    ],
    ['EUC-JP x-euc-jp csEUCPkdFmtJapanese', 'bbb3c5c420c2c0cfba', '山田 太郎'],
    [
      'GB2312 csGB2312 EUC-CN GB_2312-80 iso-ir-58 chinese GBK x-gbk cp936 ms936 windows-936 GB18030',
      'cdf5d0a1c3f7',
      '王小明',
    ],
    ['Big5 csBig5 cn-big5 x-x-big5 Big5-HKSCS cp950 ms950 windows-950', 'a4fda470a9fa', '王小明'],
    [
      'EUC-KR csEUCKR KS_C_5601-1987 KSC_5601 csKSC56011987 iso-ir-149 korean cp949 ms949 windows-949',
      'b1e8c3b6bcf6',
      '김철수',
    ],
    ['KOI8-R csKOI8R', 'f0d2c9d7c5d42c20b3d6', 'Привет, Ёж'],
    ['KOI8-U', 'b7d6c1cb', 'Їжак'],
    ['macintosh mac csMacintosh', '6361668e20d020ae72bf', 'café – Ærø'],
    ['mac-cyrillic', '8ff0e8e2e5f2', 'Привет'],
    ['IBM437 cp437 437 cspc8codepage437', '4d816c6c6572206361668220ab', 'Müller café ½'],
    ['IBM850 cp850 850 cspc850multilingual', '92729b209a62756e67', 'Ærø Übung'],
    ['IBM852 cp852 852 csPCp852', 'bda288862044766ffda06b', 'Żółć Dvořák'],
    ['IBM857 cp857', '989f8769', 'İşçi'],
    ['IBM862 cp862', '998c858d', 'שלום'],
    ['IBM866 cp866 866 csIBM866', '8fe0a8a2a5e2', 'Привет'],
    ['windows-874 TIS-620', 'cac7d1cab4d5', 'สวัสดี'],
    ['hp-roman8 r8', 'db62756e67', 'Übung'],
  ])('reads a property in %s', async (names, bytes, text) => {
    const value = bytes.toUpperCase().replace(/../g, '=$&');
    const list = names.split(' ');
    const cards = list.map((name) =>
      card(`FN;CHARSET="${name}";ENCODING=QUOTED-PRINTABLE:${value}`, `UID:${name}`),
    );
    const result = await read(utf8(cards.join('')));
    expect(cardsOf(result)).toEqual(list.map((uid) => ({ full_name: text, uid })));
    // None of them was guessed.
    expect(noticesOf(result)).toEqual([]);
  });

  it('reads every charset of a byte a character that keeps ASCII, and by every name it has', async () => {
    const ascii = Buffer.from(Array.from({ length: 128 }, (_, i) => i));
    const beyond = Buffer.from(Array.from({ length: 96 }, (_, i) => i + 160));
    // The table of the package, there once it was asked for anything.
    iconv.encodingExists('utf-8');
    const table = iconv.encodings as unknown as Record<string, string | { type?: string }>;
    const isByteWide = (name: string): boolean => {
      const codec = table[name];
      return typeof codec === 'string' ? isByteWide(codec) : codec?.type === '_sbcs';
    };
    const names = Object.keys(table).filter(
      (name) => isByteWide(name) && iconv.decode(ascii, name) === ascii.toString('latin1'),
    );
    expect(names.length).toBeGreaterThan(200);

    const value = beyond.toString('hex').toUpperCase().replace(/../g, '=$&');
    const cards = names.map((name) =>
      card(`FN;CHARSET=${name};ENCODING=QUOTED-PRINTABLE:${value}`, `UID:${name}`),
    );
    const result = await read(utf8(cards.join('')));
    const isAscii = (name: string) => iconv.decode(beyond, name) === '\uFFFD'.repeat(96);
    expect(cardsOf(result)).toEqual(
      names.map((uid) => ({
        full_name: iconv.decode(beyond, isAscii(uid) ? 'windows-1252' : uid),
        uid,
      })),
    );
    expect(noticesOf(result)).toEqual([]);
  });

  // `UTF-7` gave `<é`, which no look at the bytes of the file would have found.
  it.each([
    ...['UTF-7', 'utf7-imap', 'unicode-1-1-utf-7', 'hex', 'base64', 'binary', 'ucs2', 'UTF-32'],
    ...['CESU-8', 'cp864', 'VISCII', 'ISO646-JP', 'ISO-8859-12', 'windows-1259', '_internal', 'zz'],
  ])('takes %s for no charset, and guesses', async (name) => {
    const result = await read(
      utf8(card(`FN;CHARSET=${name};ENCODING=QUOTED-PRINTABLE:+ADw-ab=E9`)),
    );
    expect(cardsOf(result)).toEqual([{ full_name: '+ADw-abé' }]);
    expect(noticesOf(result)).toEqual([
      { table: 'cards', code: 'encoding_guessed', detail: 'windows-1252' },
    ]);
  });

  it('guesses once for quoted-printable without a charset, also a short value', async () => {
    const result = await read(
      utf8(card('FN:A', 'ADR;ENCODING=QUOTED-PRINTABLE:;;Stra=DFe 1;K=F6ln')),
    );
    expect(cardsOf(result)).toEqual([{ full_name: 'A', street: 'Straße 1', city: 'Köln' }]);
    expect(noticesOf(result)).toEqual([
      { table: 'cards', code: 'encoding_guessed', detail: 'windows-1252' },
    ]);
  });

  it('may be as large as maxBytes, also when a value has to be guessed', async () => {
    const bytes = utf8(card('FN;ENCODING=QUOTED-PRINTABLE:Zo=EB'));
    const result = await read(bytes, { maxBytes: bytes.length });
    expect(cardsOf(result)).toEqual([{ full_name: 'Zoë' }]);
  });

  it('reads UTF-8 in quoted-printable without a charset without a notice', async () => {
    const result = await read(utf8(card('FN;ENCODING=QUOTED-PRINTABLE:Zo=C3=AB')));
    expect(cardsOf(result)).toEqual([{ full_name: 'Zoë' }]);
    expect(noticesOf(result)).toEqual([]);
  });

  it('reads a value in base64 and leaves a photo out', async () => {
    expect(
      await cardOf(
        'FN:A',
        'NOTE;ENCODING=BASE64;CHARSET=UTF-8:',
        ' Wm/Dqw==',
        'PHOTO;ENCODING=QUOTED-PRINTABLE:a=',
        'TEL:1',
        'TEL:2',
      ),
    ).toEqual({ full_name: 'A', note: 'Zoë', phone_1: '2' });
  });

  // Old files of Apple write `\:`. A backslash that is written `\\` stays before a colon.
  it.each([
    [String.raw`http\://www.acme.example`, 'http://www.acme.example'],
    [String.raw`a\\:b`, String.raw`a\:b`],
    [String.raw`a\\\:b`, String.raw`a\:b`],
    [String.raw`\\\;\,\n\N\\n`, '\\;,\n\n\\n'],
    [String.raw`\a\"\.\/`, String.raw`\a\"\.\/`],
  ])('reads %s without the backslash of an escape', async (value, text) => {
    expect(await cardOf(`URL:${value}`, `N:${value};${value}`, `TEL:${value}`)).toMatchObject({
      url: text,
      last_name: text,
      first_name: text,
      phone_1: text,
    });
  });

  it('ends the head at the colon outside quotes, or else at the first one', async () => {
    expect(await cardOf('FN:A', 'TEL;LABEL="a:b;c";TYPE=work:1', 'TEL;TYPE="home:2')).toEqual({
      full_name: 'A',
      phone_1: '1',
      phone_1_type: 'work',
      phone_2: '2',
      phone_2_type: 'home',
    });
  });

  it('takes the first value that is not empty', async () => {
    expect(
      await cardOf('FN:', 'FN:A', 'TEL:', 'TEL:1', 'ADR:;;;;;;', 'ADR:;;Main 1', 'NOTE:', 'NOTE:n'),
    ).toEqual({ full_name: 'A', phone_1: '1', street: 'Main 1', note: 'n' });
  });

  it('does not take the card of an agent for one of the book', async () => {
    const result = await read(
      utf8(
        card('FN:Boss', 'AGENT:', 'BEGIN:VCARD', 'FN:Agent', 'TEL:9', 'END:VCARD', 'TEL:1') +
          card('FN:Next', 'AGENT:mailto:a@example.com'),
      ),
    );
    expect(cardsOf(result)).toEqual([{ full_name: 'Boss', phone_1: '1' }, { full_name: 'Next' }]);
    expect(noticesOf(result)).toEqual([]);
  });

  it('loses no later card to an agent without an end', async () => {
    const file = `${lines('BEGIN:VCARD', 'FN:Boss', 'AGENT:', 'BEGIN:VCARD', 'END:VCARD')}${card('FN:A')}`;
    expect(cardsOf(await read(utf8(file)))).toEqual([{ full_name: 'A' }]);
  });

  it('keeps the other cards when one has no end, also behind a soft break', async () => {
    const result = await read(
      utf8(
        `${lines('BEGIN:VCARD', 'FN:Lost')}${card('FN:A', 'NOTE;ENCODING=QUOTED-PRINTABLE:x=')}${card('FN:B')}`,
      ),
    );
    expect(cardsOf(result)).toEqual([{ full_name: 'A', note: 'x' }, { full_name: 'B' }]);
    expect(noticesOf(result)).toEqual([
      { table: 'cards', code: 'ragged_rows', count: 1, detail: 'card without end' },
    ]);
  });

  it('reads the first card behind white space, also on its own line', async () => {
    for (const space of ['  ', '\r\n \t', '\uFEFF\n '])
      expect(cardsOf(await read(utf8(space + card('FN:A') + card('FN:B'))))).toEqual([
        { full_name: 'A' },
        { full_name: 'B' },
      ]);
  });

  it('notices types and escaped values that are cut, and none that just fit', async () => {
    const of = (type: string, note: string) =>
      read(utf8(card('FN:A', `TEL;${type}:1`, `NOTE:${note}`)), { maxCellChars: 4 });
    const cutOff = await of('TYPE=home;TYPE=cell', '\\n\\,\\;\\\\\\n');
    expect(cardsOf(cutOff)).toEqual([
      { full_name: 'A', phone_1: '1', phone_1_type: 'home', note: '\n,;\\' },
    ]);
    expect(noticesOf(cutOff)).toEqual([{ table: 'cards', code: 'cell_cut', count: 2 }]);
    const whole = await of('TYPE=home', '\\n\\,\\;\\\\');
    expect(cardsOf(whole)).toEqual(cardsOf(cutOff));
    expect(noticesOf(whole)).toEqual([]);
  });

  it('reads files joined one onto another, each with its byte order mark', async () => {
    const one = `\uFEFF${card('FN:A')}`;
    expect(cardsOf(await read(utf8(one + one)))).toEqual([{ full_name: 'A' }, { full_name: 'A' }]);
  });

  it('gives no row for a card without a value, and counts it against the rows', async () => {
    const empty = card('VERSION:3.0');
    expect(cardsOf(await read(utf8(empty + card('FN:A'))))).toEqual([{ full_name: 'A' }]);
    expect(cardsOf(await read(utf8(empty)))).toEqual([]);
    expect(await read(utf8(empty.repeat(3)), { maxRows: 2 })).toMatchObject({
      code: 'too_many_rows',
    });
  });

  it('has 23 columns, so a lower limit refuses it', async () => {
    expect(await read(utf8(card('FN:A')), { maxColumns: 22 })).toEqual({
      ok: false,
      code: 'too_many_columns',
      detail: 'maxColumns',
    });
    expect((await read(utf8(card('FN:A')), { maxColumns: 23 })).ok).toBe(true);
  });
});

// How the work of a read grows with its file, counted (`tools/test/work.ts`: the same number on every
// machine, beside every load), not timed.
describe('the work of a read', () => {
  const KINDS = ['code', 'matching', 'builtIn', 'memory'] as const;
  /** Far above any read here: work without end is stopped. */
  const MOST_STEPS = 50_000_000;
  /** Four times the bytes are 4 times the work of a linear reader, and 16 times that of a quadratic one. */
  const MOST_GROWTH = 5;
  type Read = (bytes: Uint8Array, decoded: Decoded) => void;

  const counter = new WorkCounter();
  let counted: Read;
  let same: Read;
  /** What the counted reads answered. */
  let answers: Promise<{ kind: unknown; rows: unknown[] }>[] = [];

  /**
   * The two parts of `readSource` for a vCard, `detect` (which decodes the text too) and `readVcard`,
   * in one go: only a counted read never gives way.
   */
  async function reader(): Promise<Read> {
    vi.resetModules();
    vi.doMock('../src/stretch.ts', () => ({
      Stretch: class {
        endsAt = () => false;
      },
      giveWay: () => {
        throw new Error('a counted read gave way');
      },
    }));
    const { detect } = await import('../src/detect.ts');
    const { Budget, effectiveLimits } = await import('../src/limits.ts');
    const { Notices } = await import('../src/notices.ts');
    const { readVcard } = await import('../src/vcard.ts');
    return (bytes, decoded) => {
      const budget = new Budget(effectiveLimits());
      const found = detect(bytes, 't.vcf', budget);
      const table = readVcard(bytes, decoded, budget, new Notices());
      answers.push(
        Promise.all([found, table]).then(([what, { rows }]) => ({
          kind: typeof what === 'string' ? what : what.kind,
          rows,
        })),
      );
    };
  }
  beforeAll(async () => {
    same = await reader();
    counter.start();
    counted = await reader();
  });
  afterAll(() => {
    counter.stop();
    vi.doUnmock('../src/stretch.ts');
    vi.resetModules();
  });

  async function workOf(bytes: Uint8Array): Promise<Room> {
    answers = [];
    const decoded = decodeText(bytes, new Budget(effectiveLimits()));
    if (!decoded) throw new Error('no text');
    const work = counter.countLarge(
      () => counted(bytes, decoded),
      () => same(bytes, decoded),
      MOST_STEPS,
    );
    // Each ran three times: once for its code, once for its steps, once for its memory.
    expect(answers).toHaveLength(3);
    for (const { kind, rows } of await Promise.all(answers)) {
      expect(kind).toBe('vcard');
      expect(rows).toHaveLength(1);
    }
    return work;
  }
  /** The kinds of work that grow faster than the bytes from `small` to four times as many. */
  async function tooFast(of: (bytes: number) => Uint8Array, small: number) {
    const [one, four] = [await workOf(of(small)), await workOf(of(4 * small))];
    const growths = KINDS.map((kind) => [kind, four[kind] / one[kind]] as const);
    return Object.fromEntries(growths.filter(([, times]) => !(times <= MOST_GROWTH)));
  }

  it.each([
    ['soft breaks of quoted-printable', 'NOTE;ENCODING=QUOTED-PRINTABLE:', 'a=\r\n'],
    ['folds', 'NOTE:x', '\r\n a'],
    ['a long run of spaces before a soft break', 'NOTE;ENCODING=QUOTED-PRINTABLE:', '    '],
    ['folds inside a head that has no colon yet', 'NOTE', '\r\n ;a="'],
  ])('is linear in %s', { timeout: 60_000 }, async (_what, start, piece) => {
    const of = (bytes: number) =>
      joined(
        utf8(`BEGIN:VCARD\r\nFN:A\r\n${start}`),
        repeated(piece, bytes / piece.length),
        utf8('b\r\nEND:VCARD\r\n'),
      );
    expect(await tooFast(of, 1 << 17)).toEqual({});
    // Whole, at a size no count is made of.
    expect((await read(of(4 << 20))).ok).toBe(true);
  });

  it.each([
    ['dashes', (length: number) => `a${'-'.repeat(length)}!`],
    ['letters in both cases', (length: number) => 'aA'.repeat(length)],
    ['nothing, many times', (length: number) => ';'.repeat(2 * length)],
  ])('is linear in a long parameter name of %s', { timeout: 60_000 }, async (_what, nameOf) => {
    const property = (length: number) => `TEL;${nameOf(length)}=1;TYPE=home:2`;
    const of = (length: number) => utf8(card('FN:A', property(length)));
    expect(await tooFast(of, 50_000)).toEqual({});
    expect(await cardOf('FN:A', property(200_000))).toEqual({
      full_name: 'A',
      phone_1: '2',
      phone_1_type: 'home',
    });
  });
});
