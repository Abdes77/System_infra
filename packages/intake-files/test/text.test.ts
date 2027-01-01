// @vitest-environment node
import iconv from 'iconv-lite';
import { describe, expect, it } from 'vitest';
import { Budget, effectiveLimits } from '../src/limits.ts';
import { decodeText as decodeOn } from '../src/text.ts';
import { cp1252, joined, repeated, utf8, utf8Marked, utf16 } from './make/bytes.ts';

const decodeText = (bytes: Uint8Array) => decodeOn(bytes, new Budget(effectiveLimits()));

const GERMAN = 'Name;Ort\r\nJürgen Müller;Köln\r\nZoë Çelik;Zürich\r\n';
const RUSSIAN = 'Имя;Город\r\nИван Петров;Москва\r\nАнна;Казань\r\n';
const CHINESE = '姓名,城市\r\n王小明,北京\r\n李雷,上海\r\n';
/** More than half of the pairs look like two ASCII letters. */
const HIRAGANA = 'なまえ,めも\r\nさくら,よろしくおねがいします\r\n';
const NUMBERS = `番号\r\n${'一'.repeat(30)}\r\n二\r\n`;
/** Fewer NULs than pairs that look like two ASCII letters, and a few U+4E00 on the other side. */
const ADDRESSES =
  '姓名,地址,备注\r\n王小明,北京市朝阳区建国路八十八号院三号楼,重要客户需要每月联系一次\r\n' +
  '李雷,上海市浦东新区世纪大道一百号环球金融中心,已经付款等待发货通知\r\n';

describe('decodeText', () => {
  it.each([
    ['utf-8', utf8Marked(GERMAN)],
    ['utf-16le', utf16(`\uFEFF${GERMAN}`, 'le')],
    ['utf-16be', utf16(`\uFEFF${GERMAN}`, 'be')],
  ])('believes a byte order mark: %s', (encoding, bytes) => {
    expect(decodeText(bytes)).toEqual({ text: GERMAN, encoding, guessed: false });
  });

  it.each([
    ['utf-8', 'Name,City\r\n', utf8('Name,City\r\n')],
    ['utf-8', GERMAN, utf8(GERMAN)],
    ['utf-16le', GERMAN, utf16(GERMAN, 'le')],
    ['utf-16be', GERMAN, utf16(GERMAN, 'be')],
    // Valid UTF-8 by its bytes, but text has no NUL.
    ['utf-16le', 'Name,City\r\n', utf16('Name,City\r\n', 'le')],
    // Few NULs: only the separators and row ends are ASCII.
    ['utf-16le', RUSSIAN, utf16(RUSSIAN, 'le')],
    ['utf-16be', CHINESE, utf16(CHINESE, 'be')],
    ['utf-16le', ADDRESSES, utf16(ADDRESSES, 'le')],
    ['utf-16be', ADDRESSES, utf16(ADDRESSES, 'be')],
    ['utf-16le', HIRAGANA, utf16(HIRAGANA, 'le')],
    ['utf-16be', HIRAGANA, utf16(HIRAGANA, 'be')],
    // Most NULs are those of U+4E00, on the side of the other byte order.
    ['utf-16le', NUMBERS, utf16(NUMBERS, 'le')],
    ['utf-16be', NUMBERS, utf16(NUMBERS, 'be')],
    ['windows-1252', GERMAN, cp1252(GERMAN)],
    ['windows-1252', 'Name;Price\r\nPen;5 €\r\n', cp1252('Name;Price\r\nPen;5 €\r\n')],
    // Too few characters for `chardet`, which names ASCII and UTF-32.
    ['windows-1252', 'Name\r\nJosé\r\n', cp1252('Name\r\nJosé\r\n')],
    ['windows-1252', 'é', cp1252('é')],
    ['windows-1251', RUSSIAN, iconv.encode(RUSSIAN, 'windows-1251')],
    ['gb18030', CHINESE, iconv.encode(CHINESE, 'gb18030')],
  ])('guesses %s of %j', (encoding, text, bytes) => {
    expect(decodeText(bytes)).toEqual({ text, encoding, guessed: true });
  });

  it('finds the first bytes beyond ASCII behind 10 MB', () => {
    const bytes = joined(repeated('Ada,London\r\n', 850_000), cp1252('Jürgen Müller,Köln\r\n'));
    const decoded = decodeText(bytes);
    expect(decoded?.encoding).toBe('windows-1252');
    expect(decoded?.text.endsWith('Jürgen Müller,Köln\r\n')).toBe(true);
  });

  it('guesses UTF-16 wherever its sample of 65,536 bytes ends', () => {
    const long = ADDRESSES.repeat(500);
    for (const before of ['', '中', '中文', '中文字'])
      for (const end of ['😀', '😀'.repeat(20_000)]) {
        const text = `${before}${long.slice(0, 32_000)}${end}`;
        expect(decodeText(utf16(text, 'le'))).toEqual({
          text,
          encoding: 'utf-16le',
          guessed: true,
        });
      }
  });

  it('reads a UTF-8 file cut off inside a character', () => {
    const cut = utf8(`${GERMAN}Zoë`);
    expect(decodeText(cut.subarray(0, -1))).toMatchObject({
      encoding: 'utf-8',
      text: `${GERMAN}Zo\uFFFD`,
    });
  });

  it.each([
    ['a NUL in text', utf8('Name,City\r\nAda,Lon\0don\r\n')],
    // Hardly a pair of two ASCII letters, but one NUL is no pattern.
    ['a NUL in Cyrillic of single bytes', iconv.encode(`Имя\r\n\0${RUSSIAN}`, 'windows-1251')],
    ['a NUL behind a mark', utf8Marked('a\0b')],
    ['NULs on both sides', Uint8Array.from({ length: 64 }, (_, i) => (i % 4 < 2 ? 0 : 0x41))],
    ['C1 control characters', utf8('\x81\x8d')],
  ])('is null for %s', (_what, bytes) => {
    expect(decodeText(bytes)).toBeNull();
  });
});
