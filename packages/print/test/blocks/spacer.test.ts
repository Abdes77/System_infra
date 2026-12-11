// `print.spacer`: 1 to 100 mm of empty space.
import { describe, expect, it } from 'vitest';
import { printSpacer } from '../../src/blocks/spacer.ts';
import { fakeCtx } from './fake-ctx.ts';

const ok = (s: unknown) => printSpacer.settings.safeParse(s).success;

describe('print.spacer', () => {
  it('accepts 1 to 100 mm', () => {
    expect(ok({ mm: 1 })).toBe(true);
    expect(ok({ mm: 100 })).toBe(true);
    expect(ok({ mm: 12.5 })).toBe(true);
  });

  it('refuses less than 1, more than 100 and no height', () => {
    expect(ok({ mm: 0.9 })).toBe(false);
    expect(ok({ mm: 101 })).toBe(false);
    expect(ok({ mm: '5' })).toBe(false);
    expect(ok({})).toBe(false);
  });

  it('prints a spacer node without needs', () => {
    expect(printSpacer.needs).toBeUndefined();
    expect(printSpacer.print({ mm: 8 }, fakeCtx(), {})).toEqual({ kind: 'spacer', mm: 8 });
  });
});
