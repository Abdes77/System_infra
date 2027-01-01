// The replay hook `knowledge.ways` (docs/HOWTO.md, "Add a tenant table"; TWS11S09c): a tenant restore
// never confirms again what the tenant withdrew: a public page it declined with what that gave the
// business profile, a website it removed, a picture a person hid or removed. What is in force is read
// before the rows are replaced (`before`), the stricter of it and the snapshot is kept after (`run`).
// Both come from their own file of `@erp/server`, so that the command line does not load the whole
// server. `engine.ts` loads this file, as it does ./knowledge-replay.ts.
import { keepWithdrawnAfterRestore, waysInForce } from '@erp/server/knowledge/public-pages-restore';
import { registerRestoreReplay } from './replay.ts';

registerRestoreReplay({
  name: 'knowledge.ways',
  before: (tx) => waysInForce(tx),
  run: async (tx, ctx, before) => {
    // No person took anything back now: the run's id leads to the entry of the restore.
    const actor = { userId: null, staffId: null, requestId: ctx.runId };
    await keepWithdrawnAfterRestore(tx, before, actor);
  },
});
