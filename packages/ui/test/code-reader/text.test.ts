import { describe, expect, it } from 'vitest';
import { SUPPORTED_FORMATS } from '../../src/components/code-reader/index.ts';
import { acceptCode, shownCode } from '../../src/components/code-reader/text.ts';

const GS = '\u001D';

describe('acceptCode', () => {
  it('counts text.length: 2,000 pass and 2,001 are refused, never cut', () => {
    expect(acceptCode('7'.repeat(2000))).toEqual({ ok: true, text: '7'.repeat(2000) });
    expect(acceptCode('7'.repeat(2001))).toEqual({ ok: false, reason: 'too_long' });
    // A sign outside the basic plane counts as two.
    expect(acceptCode('\u{1F4E6}'.repeat(1000)).ok).toBe(true);
    expect(acceptCode(`${'\u{1F4E6}'.repeat(1000)}7`)).toEqual({ ok: false, reason: 'too_long' });
  });

  it('refuses NUL and a half surrogate, wherever they stand', () => {
    for (const bad of ['\0', 'a\0b', '\uD83D', 'a\uD83Db', '\uDCE6a', 'a\uDCE6\uD83D']) {
      expect(acceptCode(bad), JSON.stringify(bad)).toEqual({ ok: false, reason: 'unusable' });
    }
  });

  it('refuses only the empty text as empty', () => {
    expect(acceptCode('')).toEqual({ ok: false, reason: 'empty' });
  });

  it('gives everything else on unchanged', () => {
    for (const raw of [
      `0109506000134352${GS}10ABC`,
      ' padded \r\n',
      'abc\u202E321',
      '\uFEFFx',
      'e\u0301 is not \u00E9',
      '\u{1F4E6}',
      'https://unit.example.test/a?b=c#d',
    ]) {
      expect(acceptCode(raw)).toEqual({ ok: true, text: raw });
    }
  });
});

describe('shownCode', () => {
  it('makes what is drawn as nothing, or turns the line, a visible sign', () => {
    expect(shownCode(`01${GS}10`)).toBe('01\uFFFD10');
    expect(shownCode('a\u202Eb\u200Bc\u2028d\u2029e\nf\u2066g')).toBe('a�b�c�d�e�f�g');
    expect(shownCode('SN-2026 é \u{1F4E6}')).toBe('SN-2026 é \u{1F4E6}');
  });

  it('shows at most 80 characters and never half a sign', () => {
    expect(shownCode('x'.repeat(80))).toBe('x'.repeat(80));
    expect(shownCode('x'.repeat(81))).toBe(`${'x'.repeat(79)}…`);
    expect(shownCode(`${'x'.repeat(78)}\u{1F4E6}yy`)).toBe(`${'x'.repeat(78)}…`);
  });
});

it('names the seven formats', () => {
  expect(SUPPORTED_FORMATS).toEqual([
    'qr',
    'data_matrix',
    'code_128',
    'code_39',
    'ean_13',
    'ean_8',
    'pdf417',
  ]);
});
