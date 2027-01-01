// The handlers of the client API for code that the procedures themselves import: `runAction` and the
// cards of the assistant (`../assistant/run.ts`) call a procedure as a request does. An import of
// `./index.ts` from there would be a circle, and whichever file of it is loaded first would find a part
// of the router missing. So `./index.ts` hands the finished router over when it has loaded.
import type { procedures } from './index.ts';

type ClientRouter = typeof procedures;

let served: ClientRouter | undefined;

/** Called once, by `./index.ts`. */
export function serveProcedures(router: ClientRouter): void {
  served = router;
}

/** The handlers of the client API. A process that never loaded `./index.ts` has none: an error. */
export function servedProcedures(): ClientRouter {
  if (!served) throw new Error('procedures/index.ts was not loaded in this process');
  return served;
}
