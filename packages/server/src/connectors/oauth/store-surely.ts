// Storing tokens the vendor just gave (`refresh.ts`, `callback.ts`): they are nowhere else, and the
// vendor may have ended the old refresh token the moment it answered, so the store is not given up at
// the first failure.
//
// While the workspace moves its database refuses every write (`hostingRefusal`), for longer than anybody
// waits for an answer. Then the store goes on by itself until the move is over (TS6DS14a), in the
// database that serves the workspace by then, and the caller is told `busy` meanwhile. The refresh lease
// may run out in that time, with nobody able to renew it, so it no longer decides: the tokens are
// stored while the box still holds the refresh token they replace (`replaces` of `storeTokens`). That
// holds against a sign-in, a new client and another refresh that came first, and it brings a connection
// back that a caller, quicker after the move, had marked because of the dead old token.
//
// A process that ends before the move does loses these tokens: a stopping client API waits for them
// a few seconds only (`afterAnswerDone`), a host may freeze it. The connection is then marked at its
// next refresh and its administrators are asked to sign in again, as for every dead token.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { scrubError } from '../../adapters/scrub.ts';
import { keptWork } from '../../auth/after-answer.ts';
import { hostingRefusal } from '../../middleware/hosting.ts';
import { SecretsUnavailableError } from '../secret-box.ts';
import { ConnectionInputError, ConnectionNotFoundError } from '../store.ts';
import {
  OAuthHostChangedError,
  OAuthLeaseLostError,
  type StoreTokensInput,
  storeTokens,
} from './store.ts';

/** The waits before new tokens the database did not take are stored again; within the lease. */
const STORE_AGAIN_MS: readonly number[] = [200, 1_000, 3_000];
/** How long the store goes on while the workspace moves: longer than the window of a move. */
export const STORE_PAST_MOVE_MS = 30 * 60_000;
/** How often it tries: at first often, to be there before a refresh with the old token is. */
const PAST_MOVE_EVERY = { often: 1_000, oftenForMs: 2 * 60_000, rarely: 5_000 } as const;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** An error of `storeTokens` that a second try would only repeat. */
const isFinal = (error: unknown): boolean =>
  error instanceof OAuthLeaseLostError ||
  error instanceof OAuthHostChangedError ||
  error instanceof ConnectionNotFoundError ||
  error instanceof ConnectionInputError ||
  error instanceof SecretsUnavailableError ||
  error instanceof TypeError;

/** Stores the tokens once the workspace is no longer closed for its move; never throws. */
async function storePastMove(
  tenantId: string,
  actor: Actor,
  { leaseId: _lease, ...input }: StoreTokensInput,
): Promise<void> {
  const began = Date.now();
  let last: unknown;
  while (Date.now() - began < STORE_PAST_MOVE_MS) {
    const { often, oftenForMs, rarely } = PAST_MOVE_EVERY;
    await sleep(Date.now() - began < oftenForMs ? often : rarely);
    try {
      // Asked for anew: the move may have ended in another database.
      await storeTokens(getTenantDb(tenantId), actor, input);
      return;
    } catch (error) {
      last = error;
      // The connection has other tokens by now, or none: these are of no use.
      if (error instanceof OAuthLeaseLostError) return;
      if (isFinal(error)) break;
    }
  }
  console.error(`oauth: tokens given while a workspace moved were not stored: ${scrubError(last)}`);
}

/**
 * `storeTokens`, tried again when the database fails. A try that was committed though its answer got
 * lost gave the lease back, so the next one writes nothing (`OAuthLeaseLostError`). `replaces` is the
 * refresh token the box held when the vendor was asked, null for none. `later`: the workspace moves,
 * and the tokens are stored when it is over.
 */
export async function storeSurely(
  db: TenantDb,
  actor: Actor,
  input: StoreTokensInput & { replaces: string | null },
): Promise<'stored' | 'later'> {
  const { replaces: _replaces, ...now } = input;
  for (const wait of [...STORE_AGAIN_MS, null]) {
    try {
      await storeTokens(db, actor, now);
      return 'stored';
    } catch (error) {
      if (hostingRefusal(error)) {
        keptWork(storePastMove(db.tenantId, actor, input));
        return 'later';
      }
      if (wait === null || isFinal(error)) throw error;
      await sleep(wait);
    }
  }
  return 'stored';
}
