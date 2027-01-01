// The sizes command of the bands of `intake.extract` (TIMPU3S05B): the choice of the size from given
// figures and the refusal of a live run without a key. The stand-in run itself is the command's.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { LIMITS } from '../../src/intake/documents/types.ts';
import {
  BAND_SIZES,
  type BandFigures,
  bandLines,
  chooseBandRows,
  main,
} from './intake-extract-picture-sizes.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const [large, small] = BAND_SIZES;
const figures = (bandRows: number, share: number | null, effort = 'high'): BandFigures => ({
  bandRows,
  effort,
  turns: 40,
  tokens: 1000,
  medianSeconds: share === null ? null : 3,
  p95Seconds: share === null ? null : 11,
  share,
  rowsRight: 9,
  rows: 10,
  error: 0.1,
});

const captured = () => {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    print: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) },
  };
};

describe('the sizes of the bands', () => {
  it('sizes: compares the band of the design with one of half its rows', () => {
    expect(BAND_SIZES).toEqual([LIMITS.bandRows, LIMITS.bandRows / 2]);
  });

  it('sizes: takes the largest band with at least 95 % of turns within 12 s, per effort', () => {
    const given = [
      figures(large, 0.94),
      figures(small, 0.95),
      figures(large, 0.99, 'medium'),
      figures(small, 1, 'medium'),
    ];
    expect(chooseBandRows(given)).toEqual({ high: small, medium: large });
    const lines = bandLines(given, true);
    expect(lines).toContain('effort high: the largest good size is bands of 448 rows');
    expect(lines[0]).toBe(
      'bands of 896 rows, effort high: 40 turns, 1000 tokens, median 3.00 s, p95 11.00 s, 94.0 % of turns within 12 s, rows right 9 of 10, error 0.100',
    );
  });

  it('sizes: says so when no band is good enough', () => {
    const given = [figures(large, 0.9), figures(small, null)];
    expect(chooseBandRows(given)).toEqual({ high: null });
    expect(bandLines(given, true)).toContain('effort high: no size has 95 % of turns within 12 s');
  });

  it('sizes: chooses nothing from the stand-in and says the seconds mean nothing', () => {
    const lines = bandLines([figures(large, 1, '-')], false);
    expect(lines.at(-1)).toContain('the seconds mean nothing');
    expect(lines.join('\n')).not.toContain('largest good size');
  });

  it('sizes: --live without a key ends with 2 and one line, nothing run', async () => {
    const key = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const { out, err, print } = captured();
    try {
      const code = await main(['--live'], print, () => {
        throw new Error('nothing may run');
      });
      expect(code).toBe(2);
      expect(err).toEqual([
        'intake-extract-picture-sizes: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run',
      ]);
      expect(out).toEqual([]);
    } finally {
      if (key !== undefined) process.env.ANTHROPIC_API_KEY = key;
    }
  });

  it('sizes: a bad argument ends with 2; the efforts given are those measured', async () => {
    const { err, print } = captured();
    const nothing = async () => [];
    expect(await main(['--efforts', 'huge'], print, nothing)).toBe(2);
    expect(await main(['--nonsense'], print, nothing)).toBe(2);
    expect(err).toHaveLength(2);
    const asked: unknown[] = [];
    await main(['--efforts', 'low,high'], print, async (live, efforts) => {
      asked.push([live, efforts]);
      return [];
    });
    expect(asked).toEqual([[false, ['low', 'high']]]);
  });
});
