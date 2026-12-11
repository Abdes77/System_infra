// `print.divider`: no settings, a divider node.
import { describe, expect, it } from 'vitest';
import { printDivider } from '../../src/blocks/divider.ts';
import { fakeCtx } from './fake-ctx.ts';

describe('print.divider', () => {
  it('takes no settings and prints a divider without needs', () => {
    expect(printDivider.settings.safeParse({}).success).toBe(true);
    expect(printDivider.settings.safeParse(null).success).toBe(false);
    expect(printDivider.needs).toBeUndefined();
    expect(printDivider.slots).toBeUndefined();
    expect(printDivider.print({}, fakeCtx(), {})).toEqual({ kind: 'divider' });
  });
});
