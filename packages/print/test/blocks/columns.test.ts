// `print.columns`: 2 or 3 columns from the slots c1, c2 and c3.
import { describe, expect, it } from 'vitest';
import { printColumns } from '../../src/blocks/columns.ts';
import type { DocNode } from '../../src/model.ts';
import { buildTree } from '../../src/walk.ts';
import { fakeCtx, printWalk, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printColumns.settings.safeParse(s).success;
const t = (text: string): DocNode => ({ kind: 'text', text });

describe('print.columns settings', () => {
  it('accepts 2 or 3 widths of 1 to 10', () => {
    expect(ok({ widths: [1, 1] })).toBe(true);
    expect(ok({ widths: [1, 10, 2.5] })).toBe(true);
    expect(printColumns.slots).toEqual(['c1', 'c2', 'c3']);
  });

  it('refuses 1 or 4 widths and widths outside 1 to 10', () => {
    expect(ok({ widths: [1] })).toBe(false);
    expect(ok({ widths: [1, 1, 1, 1] })).toBe(false);
    expect(ok({ widths: [0.5, 1] })).toBe(false);
    expect(ok({ widths: [1, 11] })).toBe(false);
    expect(ok({})).toBe(false);
  });
});

describe('print.columns print', () => {
  it('prints one stack per width from the slots, needing nothing', () => {
    const s = printColumns.settings.parse({ widths: [2, 1] });
    expect(printColumns.needs).toBeUndefined();
    expect(printColumns.print(s, fakeCtx(), { c1: [t('a'), t('b')], c3: [t('c')] })).toEqual({
      kind: 'columns',
      widths: [2, 1],
      children: [
        { kind: 'stack', children: [t('a'), t('b')] },
        { kind: 'stack', children: [] },
      ],
    });
  });

  it('prints three columns through the walk', () => {
    const root = {
      id: 'c',
      type: 'print.columns',
      v: 1,
      settings: { widths: [1, 2, 1] },
      slots: {
        c1: [{ id: 'a', type: 'print.divider', v: 1, settings: {} }],
        c3: [{ id: 'b', type: 'print.spacer', v: 1, settings: { mm: 4 } }],
      },
    };
    expect(buildTree(root, printWalk(), fakeCtx({ scope: SCOPE })).tree).toEqual({
      kind: 'stack',
      children: [
        {
          kind: 'columns',
          widths: [1, 2, 1],
          children: [
            { kind: 'stack', children: [{ kind: 'divider' }] },
            { kind: 'stack', children: [] },
            { kind: 'stack', children: [{ kind: 'spacer', mm: 4 }] },
          ],
        },
      ],
    });
  });
});
