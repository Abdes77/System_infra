# TFX1S02 review

## Problems found

1. **Missing test for a new code path (minor).** The new `pingDb` has its own branch for "the limit
   passed while the ping still waited for its connection" (`lease.cancel()`, and the lease released
   unused if it arrives late). No case covered it. This is the health-check case of a database
   that is slow to accept connections. Added the case "rejects when no connection is ready within
   the limit, and the pool answers the next ping" to `packages/db/test/ping.test.ts`. The relay
   holds the server's answers from the start, so the handshake never completes. The case uses the
   step's existing bounds: `did not answer within 300 ms`, `toBeLessThan(2000)`,
   `toBeLessThan(1000)`. Mutation check: when that branch was replaced by a `throw`, the case
   failed (5003 ms, `Error: mutant`). The source was then restored.

No product code changed.

## What I checked

- **`pingDb` against the installed postgres.js 4.2.0 source:**
  - `reserve()` returns a `Leasing` whose `cancel()` (`pool.withdraw`) returns a Promise.
  - `query.cancel()` settles when the server closes the cancel socket, or after `cancel_timeout`
    (5 s).
  - A hung server is still bounded: `CANCEL_UNANSWERED` destroys the connection, the query
    rejects and the reserved connection is released. Timed-out pings cannot hold the 4-connection
    pool forever.
- **Ordering:**
  - The timer (a macrotask) cannot fire between the lease resolving and `conn`/`query` being set,
    which happens in a microtask.
  - `finally` releases the connection only when the ping did not time out.
  - Every rejection is handled.
- **The reviewer check in the brief:** I put the old `platform-api.ts` back and ran the test
  file. The new case fails with `AssertionError: expected 1 not to be 1`, as the report says.
  I then restored the file from HEAD.
- **The report's statement about `main`:** confirmed. TK4S04 (`73a4e7ec`) changed these files.
- **Tests are honest:**
  - The original three cases and their bounds are unchanged.
  - The relay changes (half-open sockets, counting queries per connection, holding the cancel)
    do what they say.
  - The new case asserts the backend choice and the number of queries.
- **Commands run:**
  - `node autobuild/steps/tfx1-proof.mjs proof ping --load --exclude ping.test.ts -- pnpm test packages/db/test/ping.test.ts`
    printed `ping: 20 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test packages/db/test/ping.test.ts (55 s)`.
    I ran it after adding the case.
  - `owned`, `loosen` and `kept` for TFX1S02 exited 0.
  - `pnpm verify`: `verify: ok`, exit 0.
- **Third-party code:** nothing was copied and no dependency was added. `THIRD_PARTY.md` needs no
  row.
- **Frozen contract files:** none changed.
