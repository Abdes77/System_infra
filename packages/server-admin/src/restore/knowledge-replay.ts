// The replay hook `knowledge.audience` (docs/HOWTO.md, "Add a tenant table"; TWS5S09): a tenant
// restore never widens who may know a fact, nor what of the facts may go to an AI provider. What is
// in force is read before the rows are replaced (`before`), the stricter of it and the snapshot is
// kept after (`run`). Both come from their own file of `@erp/server`, so that the command line does
// not load the whole server. `engine.ts` loads this file, so every process that
// can run a swap has the hook: the staff worker and `pnpm tenant:restore`.
import { keepStricterAfterRestore, readKnowledgeInForce } from '@erp/server/knowledge/restore';
import { registerRestoreReplay } from './replay.ts';

registerRestoreReplay({
  name: 'knowledge.audience',
  before: (tx) => readKnowledgeInForce(tx),
  run: (tx, _ctx, inForce) => keepStricterAfterRestore(tx, inForce),
});
