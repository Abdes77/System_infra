// `builder`: the tenant's draft, publishing and rollback (configuration.md §6, §7). Feature
// `builder`, grant `customize`; only such a user is given the draft and its layers (§5.10).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import {
  configLayerSchema,
  draftOpSchema,
  draftViewSchema,
  versionInfoSchema,
} from '../schemas/config.ts';

const customize = { feature: 'builder', scope: 'tenant', grant: 'customize' } as const;

export const builder = {
  /** The draft and the documents of the template layers under it. */
  draftGet: procedure({ ...customize, effect: 'read' }).output(
    z.object({ draft: draftViewSchema, layers: z.array(configLayerSchema) }),
  ),
  draftApply: procedure({ ...customize, effect: 'change' })
    .input(z.object({ expectedRev: z.number().int(), ops: z.array(draftOpSchema) }))
    .output(draftViewSchema),
  draftDiscard: procedure({ ...customize, effect: 'change' })
    .input(z.object({ expectedRev: z.number().int() }))
    .output(draftViewSchema),
  publish: procedure({ ...customize, effect: 'change' })
    .input(
      z.object({
        baseVersion: z.number().int(),
        expectedRev: z.number().int(),
        note: z.string().optional(),
      }),
    )
    .output(versionInfoSchema),
  /** The published versions, newest first. */
  versions: procedure({ ...customize, effect: 'read' }).output(
    z.object({ versions: z.array(versionInfoSchema) }),
  ),
  rollback: procedure({ ...customize, effect: 'change' })
    .input(z.object({ toVersion: z.number().int(), note: z.string().optional() }))
    .output(versionInfoSchema),
};
