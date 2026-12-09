// `config`: the resolved configuration of the signed-in user (configuration.md §5).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { resolvedConfigSchema } from '../schemas/config.ts';

export const config = {
  resolved: procedure({ feature: 'core', scope: 'tenant', effect: 'read' }).output(
    z.object({ version: z.number().int(), config: resolvedConfigSchema }),
  ),
};
