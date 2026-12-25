import { describe, expect, it } from 'vitest';
import { ABSENT_FRAMES, createConfirm } from '../../src/components/code-reader/confirm.ts';
import { SUPPORTED_FORMATS } from '../../src/components/code-reader/index.ts';
import { MISSES } from '../../src/components/code-reader/package/turns.ts';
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

  it('not because another one counted, nor after one wrong reading', () => {
    expect(run([0, A], [150, A], [300, B], [450, B], [600, A], [750, A])).toEqual([
      null,
      'SN-1',
      null,
      'SN-2',
      null,
      null,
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

describe('several codes in view', () => {
  const [P, Q] = [code('P', 'qr'), code('Q', 'qr')];

  it.each<[string, FoundCode[][], (string | null)[]]>([
    ['A · B · A', [[A], [B], [A]], [null, null, null]],
    ['A · B · A · A', [[A], [B], [A], [A]], [null, null, null, 'SN-1']],
    [
      'A · A · B · B · A · A',
      [[A], [A], [B], [B], [A], [A]],
      [null, 'SN-1', null, 'SN-2', null, null],
    ],
    [
      'A · B · A · B · A · B',
      [[A], [B], [A], [B], [A], [B]],
      [null, null, null, null, 'SN-1', 'SN-2'],
    ],
    [
      'A B · B A · A B',
      [
        [A, B],
        [B, A],
        [A, B],
      ],
      [null, 'SN-2', 'SN-1'],
    ],
  ])('%s', (_name, frames, counts) => {
    expect(run(...frames.map((codes, i) => [i * 150, ...codes] as [number, FoundCode]))).toEqual(
      counts,
    );
  });

  it('Q · P · Q · P: each once in 400 frames', () => {
    const frames = Array.from({ length: 400 }, (_, i) => [i * 150, i % 2 ? P : Q] as const);
    expect(run(...frames.map(([at, one]) => [at, one] as [number, FoundCode]))).toEqual([
      'Q',
      'P',
      ...new Array(398).fill(null),
    ]);
  });

  it('two bar codes in changing order: each once in 400 frames', () => {
    const counts = run(
      ...Array.from(
        { length: 400 },
        (_, i) => [i * 150, ...(i % 2 ? [A, B] : [B, A])] as [number, FoundCode, FoundCode],
      ),
    );
    expect(counts.filter(Boolean).sort()).toEqual(['SN-1', 'SN-2']);
  });

  it('a code that is in one frame twice was read once', () => {
    expect(run([0, A, A, A], [2000, A, A], [2150, A])).toEqual([null, null, 'SN-1']);
    expect(run([0, A, A], [150, B], [300, A])).toEqual([null, null, null]);
  });

  it('one that was ready while another counted does so at its next reading', () => {
    expect(run([0, A, B], [150, A, B], [300, code('C')], [1600, B])).toEqual([
      null,
      'SN-1',
      null,
      'SN-2',
    ]);
    expect(run([0, P, Q], [150, P, Q], [300, P, Q])).toEqual(['P', 'Q', null]);
  });

  it('two single readings with another between, or more than 1.5 s apart, are nothing', () => {
    const wrong = code('00216098', 'ean_8');
    expect(run([0, wrong], [150, A], [300, wrong])).toEqual([null, null, null]);
    expect(run([0, wrong], [1501, wrong])).toEqual([null, null]);
    // Three, but the first one is too long ago.
    expect(run([0, wrong], [700, A], [800, wrong], [1400, B], [1501, wrong])).toEqual(
      new Array(5).fill(null),
    );
  });

  it('with a slow reader a code is gone only when enough frames were without it', () => {
    // Half a second a frame: `gap` frames without the code pass 1.5 s from the third on.
    const again = (gap: number, beat = 500) => {
      const confirm = createConfirm(ABSENT_FRAMES);
      const texts = [confirm([P], 0)?.text];
      for (let i = 1; i <= gap; i += 1) confirm(i % 2 ? [] : [Q], i * beat);
      texts.push(confirm([P], (gap + 1) * beat)?.text);
      return texts;
    };
    expect(again(0, 2000)).toEqual(['P', undefined]);
    expect(again(ABSENT_FRAMES - 1)).toEqual(['P', undefined]);
    expect(again(ABSENT_FRAMES)).toEqual(['P', 'P']);
    // Frames enough, but not 1.5 s: it is still the same one.
    expect(again(ABSENT_FRAMES, 150)).toEqual(['P', undefined]);
    expect(again(ABSENT_FRAMES + 1, 150)).toEqual(['P', 'P']);
    // As often as the package gives a kept attempt that reads nothing.
    expect(ABSENT_FRAMES).toBe(2 * MISSES);
    // The 1.5 s of confirming are the same.
    const confirm = createConfirm(ABSENT_FRAMES);
    expect([confirm([A], 0), confirm([], 800), confirm([A], 1600)]).toEqual([null, null, null]);
  });

  it('forgets what confirms nothing any more, but not what has counted', () => {
    const confirm = createConfirm();
    expect([confirm([A], 0), confirm([A], 150)]).toEqual([null, A]);
    expect(confirm([B], 300)).toBeNull();
    confirm.forget();
    expect(confirm([B], 450)).toBeNull();
    expect(confirm([A], 600)).toBeNull();
    expect(confirm([A], 750)).toBeNull();
  });
});

/** The rule of TIP10S02, for one code alone in view: two readings within 1.5 s. */
function ruleOfS02() {
  let last: number | null = null;
  let counted: number | null = null;
  return (at: number) => {
    const again = last !== null && at - last <= 1500;
    last = at;
    if (counted !== null && at - counted < 1500) {
      counted = at;
      return false;
    }
    if (!again) return false;
    counted = at;
    return true;
  };
}

/** Numbers from 0 to 1, the same for the same seed (mulberry32). */
function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

describe('a wrong bar code among right ones', () => {
  it('never counts sooner for what else is in view, in 2,000 scenes', () => {
    const F = code('00216098', 'ean_8');
    const others = [A, B, code('Q', 'qr')];
    const random = randomFrom(20261225);
    let counted = 0;
    for (let scene = 0; scene < 2000; scene += 1) {
      const confirm = createConfirm();
      const alone = ruleOfS02();
      let [at, before, here, there] = [0, Number.NEGATIVE_INFINITY, 0, 0];
      for (let frame = 0; frame < 12; frame += 1) {
        at += 50 + Math.floor(random() * 701);
        const codes = [F, ...others]
          .filter(() => random() < 0.4)
          .map((one) => ({ one, place: random() }))
          .sort((a, b) => a.place - b.place)
          .map(({ one }) => one);
        const holds = codes.includes(F);
        if (holds && alone(at)) there += 1;
        if (confirm(codes, at) === F) {
          here += 1;
          expect(holds).toBe(true);
          expect(at - before).toBeLessThanOrEqual(1500);
          // Its first, second ... time comes no sooner than with all others taken away.
          expect(here).toBeLessThanOrEqual(there);
        }
        if (holds) before = at;
      }
      counted += here;
    }
    // It does count now and then, or nothing was tried here.
    expect(counted).toBeGreaterThan(100);
  });
});
