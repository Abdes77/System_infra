// The sizes command of `intake.extract` (TIMPU2S06B): the choice of the size from given figures
// and the refusal of a live run without a key. The stand-in run itself is the command's.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  chooseSizes,
  main,
  SIZES,
  type SizeFigures,
  shareWithin,
  sizeLines,
} from './intake-extract-sizes.ts';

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

const [small, middle, large] = SIZES;
const figures = (
  size: SizeFigures['size'],
  share: number | null,
  effort = 'high',
): SizeFigures => ({
  size,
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

describe('the sizes of the pieces', () => {
  it('sizes: takes the largest size with at least 95 % of turns within 12 s, per effort', () => {
    const given = [
      figures(large, 0.94),
      figures(small, 1),
      figures(middle, 0.95),
      figures(large, 0.99, 'medium'),
      figures(small, 0.5, 'medium'),
    ];
    expect(chooseSizes(given)).toEqual({ high: middle, medium: large });
    const lines = sizeLines(given, true);
    expect(lines).toContain('effort high: the largest good size is 1500 characters or 20 lines');
    expect(lines[0]).toBe(
      '3000 characters or 40 lines, effort high: 40 turns, 1000 tokens, median 3.00 s, p95 11.00 s, 94.0 % of turns within 12 s, rows right 9 of 10, error 0.100',
    );
  });

  it('sizes: says so when no size is good enough', () => {
    const given = [figures(small, 0.9), figures(middle, null), figures(large, 0)];
    expect(chooseSizes(given)).toEqual({ high: null });
    expect(sizeLines(given, true)).toContain('effort high: no size has 95 % of turns within 12 s');
  });

  it('sizes: chooses nothing from the stand-in and says the seconds mean nothing', () => {
    const lines = sizeLines([figures(small, 1, '-')], false);
    expect(lines.at(-1)).toContain('the seconds mean nothing');
    expect(lines.join('\n')).not.toContain('largest good size');
  });

  it('sizes: counts a turn without an answer as too slow', () => {
    expect(shareWithin([1, 12, 12.1], 3)).toBeCloseTo(2 / 3);
    expect(shareWithin([1], 2)).toBe(0.5);
    expect(shareWithin([], 0)).toBeNull();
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
        'intake-extract-sizes: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run',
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
