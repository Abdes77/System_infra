// `personal.layout.*`: the user's own order of the menu and of the pages, and what they hid there
// (docs/design/part-47.md, section 5; autobuild/SPEC.md Q47.108). A request sends operations, never
// a layout. Each answers the layout of the target that stands now, cut to the app the user has now.
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import {
  personalLayoutSchema,
  personalOpsSchema,
  personalTargetSchema,
} from '../../schemas/personal.ts';

const own = { feature: 'personal.layout', scope: 'tenant', effect: 'change' } as const;
const answer = z.object({ layout: personalLayoutSchema });

export const layout = {
  /**
   * Hides, shows and places entries of the menu or of a page, 1 to 50 operations, all or none. The
   * same request twice gives the same layout. `NOT_FOUND` for a page that is not in the user's app,
   * whether or not there is one. `VALIDATION` on the path `ops`: `unknown_id` (not in the user's
   * app, nor their own), `not_here` (in another container), `must_stay`, `too_large`; on the path
   * `target`: `too_large` (a layout for one more target than a user may have).
   */
  change: procedure(own)
    .input(z.object({ target: personalTargetSchema, ops: personalOpsSchema }))
    .output(answer),
  /**
   * Takes the last change of the target back; once more brings it back. Without a layout there, and
   * for a page that is not in the user's app, the layout is empty and nothing is written.
   */
  undo: procedure(own)
    .input(z.object({ target: personalTargetSchema }))
    .output(answer),
  /**
   * Back to the company's order: of one target, also of a page that left the user's app, or with
   * null of all. The answer is the same whether or not there was something.
   */
  reset: procedure(own)
    .input(z.object({ target: personalTargetSchema.nullable() }))
    .output(answer),
};
