// @vitest-environment node
// Names (Q41.910): no emoji, the length as TikTok counts it, and the marker.
import { describe, expect, it } from 'vitest';
import { checkMarked, checkName } from '../src/names.ts';
import { expectRefusal } from './refusal.ts';

const refusedAs = (
  code: 'emoji' | 'too_long' | 'text_not_supported',
  name: unknown,
  max?: number,
) => expectRefusal(() => checkName(name as string, 'name', max), code, 'name');

describe('emoji', () => {
  it.each([
    ['alone', '😀'],
    ['of the basic plane', '⭐'],
    ['shown as text by default', '❤'],
    ['with U+FE0F', '☀️'],
    ['a keycap', '1️⃣'],
    ['a keycap without U+FE0F', '#⃣'],
    ['a flag', '🇸🇪'],
    ['a flag of a region', '🏴󠁧󠁢󠁳󠁣󠁴󠁿'],
    ['one letter of a flag', '🇸'],
    ['joined ones', '👨‍👩‍👧'],
    ['with a colour of skin', '👍🏽'],
    ['a colour of skin alone', '🏽'],
    ['a sign made an emoji by U+FE0F', '©️'],
  ])('is refused: %s', (_what, emoji) => {
    refusedAs('emoji', emoji);
    refusedAs('emoji', `Winter ${emoji} [mk1]`);
  });

  it('is none of the ordinary signs', () => {
    const names = [
      'Sale 24/7 #1 *new* 0123456789',
      'Kite & Co.® – “Spring”™ © 2027, 50 % → €20',
      'Åsa ñandú Žižek Ελλάδα Россия עברית العربية हिन्दी ไทย',
      '冬のセール。서울 特價！',
      'می‌خواهم',
    ];
    for (const name of names) expect(checkName(name, 'name')).toBe(name);
  });
});

describe('the length', () => {
  it.each([
    ['a', 512],
    ['é', 512],
    ['я', 512],
    ['字', 256],
    ['ひ', 256],
    ['カ', 256],
    ['ー', 256],
    ['한', 256],
    ['ㄅ', 256],
    ['。', 256],
    ['㈱', 256],
    ['㍿', 256],
    ['Ａ', 256],
    ['𠮷', 256],
  ])('of "%s" allows %i of them', (char, count) => {
    const name = char.repeat(count);
    expect(checkName(name, 'name')).toBe(name);
    refusedAs('too_long', name + char);
    refusedAs('too_long', `${name}a`);
  });

  it('follows the limit it is given, and counts a mixed name', () => {
    expect(checkName('ab字', 'name', 4)).toBe('ab字');
    refusedAs('too_long', 'ab字', 3);
  });

  it('is asked of a text only', () => {
    for (const name of [undefined, null, 7]) refusedAs('text_not_supported', name);
  });
});

describe('the marker', () => {
  it('stands in the name, which is given back whole', () => {
    expect(checkMarked('Winter [mk1]', 'mk1')).toBe('Winter [mk1]');
  });

  it('is missed when the search could not find it', () => {
    for (const name of [
      'Winter',
      '',
      'Winter [MK1]',
      'Winter [mk]',
      'Winter [mk12]',
      'Winter xmk1',
    ]) {
      expectRefusal(() => checkMarked(name, 'mk1'), 'marker_missing', 'name');
    }
  });

  it('is never empty', () => {
    for (const marker of ['', ' ', undefined as unknown as string]) {
      expectRefusal(() => checkMarked('Winter []', marker), 'marker_missing', 'marker');
    }
  });
});
