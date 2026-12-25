// Type cases of `askProposal`. `pnpm typecheck` enforces them, as those of
// ../../adapters/tax-provider.type-cases.ts: the functions are exported and never called, and the
// line under `@ts-expect-error` has to stay an error.
import { type AskAnswer, type AskInput, askProposal } from './ask.ts';

/** The route is always said: without one a tenant's question would go out on the default route. */
export function caseWithoutRoute(input: Omit<AskInput, 'route'>): Promise<AskAnswer> {
  // @ts-expect-error `route` is missing
  return askProposal(input);
}

/** The same input with a route is one. */
export function caseWithRoute(input: Omit<AskInput, 'route'>): Promise<AskAnswer> {
  return askProposal({ ...input, route: 'eu' });
}
