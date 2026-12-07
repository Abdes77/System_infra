// `config.resolved`: the configuration as the signed-in member sees it (configuration.md §5).
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

export const config = {
  resolved: impl.config.resolved.handler(({ context }) => {
    const { config: resolved, configVersion } = tenantContext(context);
    return { version: configVersion, config: resolved };
  }),
};
