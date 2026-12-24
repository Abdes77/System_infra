// `config.resolved`: the configuration as the signed-in member sees it (configuration.md §5),
// and beside it, never in it, the member's own layer (§5.14).
import type { ResolvedConfig } from '@erp/config';
import type { BillingStageName } from '@erp/db';
import { tenantContext } from '../middleware/context.ts';
import { loadPersonal } from '../personal/load.ts';
import { impl } from './base.ts';

/**
 * The display of the read-only stage (docs/design/part-01.md 2.5): create, update and delete
 * access off, every field read-only, every grant off (the builder's `config.*` grants too), so
 * blocks hide their save buttons without knowing about billing. Reading is untouched. Display only: the middleware (`rpc.ts`) refuses
 * the changes. The input is not changed.
 */
export function readOnlyView(config: ResolvedConfig): ResolvedConfig {
  return {
    ...config,
    recordTypes: config.recordTypes.map((type) => ({
      ...type,
      fields: type.fields.map((field) => ({ ...field, readonly: true })),
      access: {
        ...type.access,
        create: { allow: false },
        update: { allow: false },
        delete: { allow: false },
      },
    })),
    grants: Object.fromEntries(Object.keys(config.grants).map((key) => [key, false])) as Record<
      keyof ResolvedConfig['grants'],
      boolean
    >,
  };
}

/** What `config.resolved` sends in `stage`: the read-only view in `restricted`, else as it is. */
export function configForStage(config: ResolvedConfig, stage: BillingStageName): ResolvedConfig {
  return stage === 'restricted' ? readOnlyView(config) : config;
}

export const config = {
  resolved: impl.config.resolved.handler(async ({ context }) => {
    const { config: own, drawn, configVersion, runtime } = tenantContext(context);
    // A preview draws the fields only the draft has too, marked and empty (§8.3).
    const shown = configForStage(drawn ?? own, runtime.billing.stage);
    // It never throws: the app opens without the layer when the layer cannot be read.
    const personal = await loadPersonal(context, shown);
    return { version: configVersion, config: shown, ...(personal && { personal }) };
  }),
};
