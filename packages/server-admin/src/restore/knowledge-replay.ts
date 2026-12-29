// The replay hook `knowledge.audience` (docs/HOWTO.md, "Add a tenant table"; TWS5S09): a tenant
// restore never widens who may know a fact, nor what of the facts may go to an AI provider. The
// repair is `keepStricterAfterRestore` of `@erp/server`, taken from its own file so that the
// command line does not load the whole server. `engine.ts` loads this file, so every process that
// can run a swap has the hook: the staff worker and `pnpm tenant:restore`.
import { keepStricterAfterRestore, knowledgeInForce } from '@erp/server/knowledge/restore';
import { registerRestoreReplay } from './replay.ts';

registerRestoreReplay({
  name: 'knowledge.audience',
  before: (tx) => knowledgeInForce(tx),
  run: (tx, _ctx, before) => keepStricterAfterRestore(tx, before),
});
