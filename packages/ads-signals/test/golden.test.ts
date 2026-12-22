// The answers of today are those of the golden file, under happy-dom. `golden.node.test.ts` compares
// them in node and in two child processes; `golden-run.ts` says when the file may change.
import { expect, it } from 'vitest';
import { BLOCKS } from './generate.ts';
import golden from './golden.json';
import { digestsOf } from './golden-run.ts';

it.each(Array.from({ length: BLOCKS }, (_, block) => block))(
  'happy-dom: block %i equals the golden file',
  (block) => {
    expect(typeof window).toBe('object');
    expect(digestsOf(block)).toEqual(golden.blocks[block]);
  },
);
