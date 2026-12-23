// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type ReadLimits, type ReadResult, readSource } from '../src/index.ts';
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

/** The quicker of two reads, in milliseconds. */
async function quickest(bytes: Uint8Array): Promise<number> {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 2; i++) {
    const start = performance.now();
    expect((await read(bytes)).ok).toBe(true);
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

describe('readSource of a vCard', () => {
  // Four times the bytes: a linear reader takes about 4 times as long, a quadratic one 16 times.
  it.each([
    ['soft breaks of quoted-printable', 'NOTE;ENCODING=QUOTED-PRINTABLE:', 'a=\r\n'],
    ['folds', 'NOTE:x', '\r\n a'],
    ['a long run of spaces before a soft break', 'NOTE;ENCODING=QUOTED-PRINTABLE:', '    '],
    ['folds inside a head that has no colon yet', 'NOTE', '\r\n ;a="'],
  ])('takes time linear in %s', async (_what, start, piece) => {
    const of = (bytes: number) =>
      joined(
        utf8(`BEGIN:VCARD\r\nFN:A\r\n${start}`),
        repeated(piece, bytes / piece.length),
        utf8('b\r\nEND:VCARD\r\n'),
      );
    const one = await quickest(of(1 << 20));
    const four = await quickest(of(4 << 20));
    expect(four).toBeLessThan(Math.max(one, 50) * 10);
  });

  it('takes no time over a long parameter name', async () => {
    const start = performance.now();
    for (const name of [`a${'-'.repeat(200_000)}!`, 'aA'.repeat(200_000), ';'.repeat(400_000)])
      expect(await cardOf('FN:A', `TEL;${name}=1;TYPE=home:2`)).toEqual({
        full_name: 'A',
        phone_1: '2',
        phone_1_type: 'home',
      });
    expect(performance.now() - start).toBeLessThan(3_000);
  });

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

  it('guesses once for quoted-printable without a charset, also a short value', async () => {
    const result = await read(
      utf8(card('FN:A', 'ADR;ENCODING=QUOTED-PRINTABLE:;;Stra=DFe 1;K=F6ln')),
    );
    expect(cardsOf(result)).toEqual([{ full_name: 'A', street: 'Straße 1', city: 'Köln' }]);
    expect(noticesOf(result)).toEqual([
      { table: 'cards', code: 'encoding_guessed', detail: 'windows-1252' },
    ]);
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
