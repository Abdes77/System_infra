// `print.pageBreak`: no settings, a page break node.
import { describe, expect, it } from 'vitest';
import { printPageBreak } from '../../src/blocks/pageBreak.ts';
import { fakeCtx } from './fake-ctx.ts';

describe('print.pageBreak', () => {
  it('takes no settings and prints a page break without needs', () => {
    expect(printPageBreak.settings.safeParse({}).success).toBe(true);
    expect(printPageBreak.settings.safeParse('x').success).toBe(false);
    expect(printPageBreak.needs).toBeUndefined();
    expect(printPageBreak.print({}, fakeCtx(), {})).toEqual({ kind: 'pageBreak' });
  });
});
