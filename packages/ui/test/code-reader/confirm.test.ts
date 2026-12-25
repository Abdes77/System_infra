import { describe, expect, it } from 'vitest';
import { createConfirm } from '../../src/components/code-reader/confirm.ts';
import { SUPPORTED_FORMATS } from '../../src/components/code-reader/index.ts';
import type { CodeFormat, FoundCode } from '../../src/components/code-reader/types.ts';

const code = (text: string, format: CodeFormat = 'code_128'): FoundCode => ({ text, format });
const A = code('SN-1');
const B = code('SN-2');

/** The texts that counted, by frame; each frame is `[time, ...codes]`. */
function run(...frames: [number, ...FoundCode[]][]) {
  const confirm = createConfirm();
  return frames.map(([at, ...codes]) => confirm(codes, at)?.text ?? null);
}

describe('when a code in the frames counts', () => {
  it('a two-dimensional code at once, a one-dimensional one at the second reading', () => {
    const atOnce = SUPPORTED_FORMATS.filter((format) => run([0, code('1', format)])[0] === '1');
    expect(atOnce).toEqual(['qr', 'data_matrix', 'pdf417']);
    for (const format of ['code_128', 'code_39', 'ean_13', 'ean_8'] as const) {
      expect(run([0, code('1', format)], [150, code('1', format)])).toEqual([null, '1']);
    }
  });

  it('two readings with an empty frame between', () => {
    expect(run([0, A], [150], [300, A])).toEqual([null, null, 'SN-1']);
  });

  it('not with another text between, nor in another format', () => {
    expect(run([0, A], [150, B], [300, A])).toEqual([null, null, null]);
    expect(run([0, code('12345670', 'ean_8')], [150, code('12345670', 'code_128')])).toEqual([
      null,
      null,
    ]);
  });

  it('within 1.5 s, not 1.6 s apart', () => {
    expect(run([0, A], [1500, A])).toEqual([null, 'SN-1']);
    expect(run([0, A], [1600, A])).toEqual([null, null]);
    expect(run([0, A], [1600, A], [1750, A])).toEqual([null, null, 'SN-1']);
  });

  it('the first acceptable one of several in a frame', () => {
    const bad = [code('', 'qr'), code('a\0b', 'qr'), code('7'.repeat(2001), 'qr')];
    expect(run([0, ...bad, code('good', 'qr'), code('later', 'qr')])).toEqual(['good']);
    expect(run([0, ...bad])).toEqual([null]);
    // A refused one between two readings is no other text.
    expect(run([0, A], [150, ...bad], [300, A])).toEqual([null, null, 'SN-1']);
  });
});

describe('when a code that stays in view counts again', () => {
  it('once in ten frames, and in as many as there are', () => {
    for (const one of [A, code('1', 'qr')]) {
      const counted = run(
        ...Array.from({ length: 40 }, (_, i) => [i * 150, one] as [number, FoundCode]),
      );
      expect(counted.filter(Boolean)).toHaveLength(1);
    }
  });

  it('after it was not read for 1.5 s', () => {
    const qr = code('1', 'qr');
    expect(run([0, qr], [1400, qr], [2800, qr], [4300, qr])).toEqual(['1', null, null, '1']);
    // A bar code needs its two readings again.
    expect(run([0, A], [150, A], [1700, A], [1850, A])).toEqual([null, 'SN-1', null, 'SN-1']);
  });

  it('after another one counted, not after one wrong reading', () => {
    expect(run([0, A], [150, A], [300, B], [450, B], [600, A], [750, A])).toEqual([
      null,
      'SN-1',
      null,
      'SN-2',
      null,
      'SN-1',
    ]);
    expect(run([0, A], [150, A], [300, B], [450, A], [600, A])).toEqual([
      null,
      'SN-1',
      null,
      null,
      null,
    ]);
  });
});
