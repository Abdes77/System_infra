// Storing tokens the vendor just gave (`refresh.ts`, `callback.ts`): they are nowhere else, and the
// vendor may have ended the old refresh token the moment it answered, so the store is not given up at
// the first failure.
//
// While the workspace moves its database refuses every write (`hostingRefusal`), for longer than anybody
// waits for an answer. Then the store goes on by itself until the move is over (`writePastMove`, TS6DS14a), and the caller is told `busy` meanwhile. The refresh lease
// may run out in that time, with nobody able to renew it, so it no longer decides: the tokens are
// stored while the box still holds the tokens they replace (`replaces` of `storeTokens`). That
// holds against a sign-in, a new client and another refresh that came first. Whoever takes over the
// lease after the move waits longer than the store takes to look again (`keptWritesFirst`), so the dead old
// token is not sent; a connection that was marked because of it all the same is brought back.
//
// A process that ends before the move does loses these tokens (`../../hosting/past-move.ts`). The connection is then marked at its
// next refresh and its administrators are asked to sign in again, as for every dead token.
import type { Actor, TenantDb } from '@erp/db';
import { writePastMove } from '../../hosting/past-move.ts';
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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** An error of `storeTokens` that a second try would only repeat. */
const isFinal = (error: unknown): boolean =>
  error instanceof OAuthLeaseLostError ||
  error instanceof OAuthHostChangedError ||
  error instanceof ConnectionNotFoundError ||
  error instanceof ConnectionInputError ||
  error instanceof SecretsUnavailableError ||
  error instanceof TypeError;

/** Stores the tokens unless the connection has other ones by now, or none. */
async function storeUnlessReplaced(
  db: TenantDb,
  actor: Actor,
  { leaseId: _lease, ...input }: StoreTokensInput,
): Promise<void> {
  try {
    await storeTokens(db, actor, input);
  } catch (error) {
    if (!(error instanceof OAuthLeaseLostError)) throw error;
  }
}

/**
 * `storeTokens`, tried again when the database fails. A try that was committed though its answer got
 * lost gave the lease back, so the next one writes nothing (`OAuthLeaseLostError`). `replaces` are the
 * tokens the box held when the vendor was asked. `later`: the workspace moves, and the new ones are
 * stored when it is over.
 */
export async function storeSurely(
  db: TenantDb,
  actor: Actor,
  input: StoreTokensInput & { replaces: NonNullable<StoreTokensInput['replaces']> },
): Promise<'stored' | 'later'> {
  const { replaces: _replaces, ...now } = input;
  for (const wait of [...STORE_AGAIN_MS, null]) {
    try {
      await storeTokens(db, actor, now);
      return 'stored';
    } catch (error) {
      if (hostingRefusal(error)) {
        writePastMove(db.tenantId, 'the new tokens of a connection', (served) =>
          storeUnlessReplaced(served, actor, input),
        );
        return 'later';
      }
      if (wait === null || isFinal(error)) throw error;
      await sleep(wait);
    }
  }
  return 'stored';
}
