// `config`: the resolved configuration of the signed-in user (configuration.md §5), and
// beside it what the user made of it for themselves (§5.14).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { resolvedConfigSchema } from '../schemas/config.ts';
import { personalSchema } from '../schemas/personal.ts';

export const config = {
  resolved: procedure({ feature: 'core', scope: 'tenant', effect: 'read' }).output(
    z.object({
      version: z.number().int(),
      config: resolvedConfigSchema,
      // Never a part of `config`; absent when there is nothing to say (§5.14).
      personal: personalSchema.optional(),
    }),
  ),
};
