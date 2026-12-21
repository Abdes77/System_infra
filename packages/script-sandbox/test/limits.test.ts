import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, effectiveLimits, FIXED_LIMITS, LIMIT_CEILINGS } from '../src/index.ts';

describe('limits constants', () => {
  it('match design 2.9', () => {
    expect(DEFAULT_LIMITS).toEqual({ cpuMs: 200, wallMs: 10_000, calls: 50 });
    expect(LIMIT_CEILINGS).toEqual({ cpuMs: 5_000, wallMs: 15_000, calls: 200 });
    expect(FIXED_LIMITS).toEqual({
      memoryMb: 128,
      ioBytes: 1_048_576,
      logLines: 200,
      logLineBytes: 2048,
      logBytes: 16_384,
      sourceBytes: 102_400,
      compiledBytes: 204_800,
    });
  });
  it('are frozen', () => {
    expect(Object.isFrozen(DEFAULT_LIMITS)).toBe(true);
    expect(Object.isFrozen(LIMIT_CEILINGS)).toBe(true);
    expect(Object.isFrozen(FIXED_LIMITS)).toBe(true);
  });
  it('equal the literals of compile.ts, core.mjs and worker.mjs', () => {
    const compile = readFileSync(new URL('../src/compile.ts', import.meta.url), 'utf8');
    const core = readFileSync(
      new URL('../../script-sdk/runtime/core.mjs', import.meta.url),
      'utf8',
    );
    const num = (text: string, name: string): number => {
      const m = new RegExp(`const ${name} = ([0-9_]+);`).exec(text);
      if (!m) throw new Error(`${name} not found`);
      return Number((m[1] ?? '').replaceAll('_', ''));
    };
    expect(num(compile, 'SOURCE_BYTES')).toBe(FIXED_LIMITS.sourceBytes);
    expect(num(compile, 'COMPILED_BYTES')).toBe(FIXED_LIMITS.compiledBytes);
    expect(num(core, 'DEFAULT_CALLS')).toBe(DEFAULT_LIMITS.calls);
    expect(num(core, 'LOG_LINES')).toBe(FIXED_LIMITS.logLines);
    expect(num(core, 'LOG_LINE_BYTES')).toBe(FIXED_LIMITS.logLineBytes);
    expect(num(core, 'LOG_BYTES')).toBe(FIXED_LIMITS.logBytes);
    expect(num(core, 'OUTPUT_BYTES')).toBe(FIXED_LIMITS.ioBytes);
    const worker = readFileSync(
      new URL('../../script-sdk/runtime/worker.mjs', import.meta.url),
      'utf8',
    );
    expect(num(worker, 'WALL_CEILING_MS')).toBe(LIMIT_CEILINGS.wallMs);
  });
});

describe('effectiveLimits', () => {
  it('gives the defaults for {}', () => {
    const out = effectiveLimits({});
    expect(out).toEqual(DEFAULT_LIMITS);
    expect(out).not.toBe(DEFAULT_LIMITS);
  });
  it('uses stored values and clamps to the ceilings', () => {
    expect(effectiveLimits({ cpuMs: 1_000, wallMs: 12_000, calls: 100 })).toEqual({
      cpuMs: 1_000,
      wallMs: 12_000,
      calls: 100,
    });
    expect(effectiveLimits({ cpuMs: 99_999, wallMs: 99_999, calls: 999 })).toEqual(LIMIT_CEILINGS);
    // A whole number beyond the safe-integer range is still a whole number: clamped, not dropped.
    expect(effectiveLimits({ cpuMs: 1e20, wallMs: 2 ** 60, calls: Number.MAX_VALUE })).toEqual(
      LIMIT_CEILINGS,
    );
  });
  it('drops zero, negative, fractions, strings, NaN and Infinity', () => {
    for (const bad of [0, -5, 1.5, '300', Number.NaN, Infinity, null, true]) {
      expect(effectiveLimits({ cpuMs: bad as never, calls: bad as never })).toEqual(DEFAULT_LIMITS);
    }
  });
  it('drops unknown members', () => {
    const out = effectiveLimits({ memoryMb: 999, cpuMs: 300 } as never);
    expect(out).toEqual({ ...DEFAULT_LIMITS, cpuMs: 300 });
    expect(Object.keys(out).sort()).toEqual(['calls', 'cpuMs', 'wallMs']);
  });
});
