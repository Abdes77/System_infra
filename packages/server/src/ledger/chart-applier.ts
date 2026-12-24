// The applier of a country pack's chart of accounts (docs/design/part-18.md D11, L1, L3): applying a
// pack to a legal entity installs the chart and fills the entity's account roles. `applyPack` holds
// the tenant's entity lock and the entity's row, and its caller was checked for the grant
// `customize`. This file only registers the part; the work is `installChartIn` of `accounts.ts`.
import { definePackApplier } from '../packs/apply.ts';
import { publishedSchemaIn } from '../packs/schema.ts';
import { installChartIn } from './accounts.ts';
import { ledgerTypes } from './context.ts';

definePackApplier({
  part: 'chart',
  areas: ['accounting'],
  apply: async (tx, ctx, entity, pack) => {
    if (!pack.chart) return 'skipped';
    const schema = await publishedSchemaIn(tx);
    // A template without the ledger yet: the entity stays `outdated`, and the next apply installs.
    if (!ledgerTypes(schema)) return 'skipped';
    if (ctx.appliedVersion === pack.version) return;
    return (await installChartIn(tx, { schema, actor: ctx.actor, entity, pack })).events;
  },
});
