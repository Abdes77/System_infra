// `screens`: screens made of blocks for the assistant (`../schemas/screen.ts`). A browser that
// keeps or receives one does not draw it before the server has cut it to what the person may see
// now. Feature `assistant.screens` (off unless granted).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { screenSchema } from '../schemas/screen.ts';

export const screens = {
  /**
   * The screen without what the caller may not see now: a block, a column, a sort key or a filter
   * goes with the field, type or record it names, and `removed` counts what went. `screen` is null
   * when nothing is left. A hidden id and one that never existed are answered the same, and what
   * comes back has new block ids. Only a document that is no screen, or one over `SCREEN_LIMITS`,
   * is refused, with the neutral issues of `screenSchema`. Nothing is stored.
   *
   * The input is no strict object on purpose: the issue of a strict one would send the name of an
   * unknown member back. A member beside `screen` is dropped.
   */
  check: procedure({ feature: 'assistant.screens', scope: 'tenant', effect: 'read' })
    .input(z.object({ screen: screenSchema }))
    .output(z.object({ screen: screenSchema.nullable(), removed: z.number().int().min(0) })),
};
