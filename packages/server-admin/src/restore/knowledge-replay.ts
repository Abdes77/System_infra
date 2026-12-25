// The replay hook `knowledge.audience` (docs/HOWTO.md, "Add a tenant table"; TWS5S09): a tenant
// restore never widens who may know a fact, nor what of the facts may go to an AI provider. Before
// the rows are replaced it reads what is in force from the live rows (`readKnowledgeInForce`),
// after that it puts back what came back looser (`keepStricterAfterRestore`; docs/DECISIONS.md
// KR3-11). Both are taken from their own file of `@erp/server`, so that the command line does not
// load the whole server. `engine.ts` loads this file, so every process that can run a swap has the
// hook: the staff worker and `pnpm tenant:restore`.
import { keepStricterAfterRestore, readKnowledgeInForce } from '@erp/server/knowledge/restore';
import { registerRestoreReplay } from './replay.ts';

registerRestoreReplay({
  name: 'knowledge.audience',
  before: (tx) => readKnowledgeInForce(tx),
  run: (tx, _ctx, inForce) => keepStricterAfterRestore(tx, inForce),
});
