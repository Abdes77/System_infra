# TS7CS09a · Review

Two problems found and repaired; five points noted and left.

Verify: exit 0 in 1642 s

## Problems

1. **Medium, repaired: a side that hangs up during the TLS handshake did not lead to a re-read** (`packages/db/src/connection-failure.ts`, `connectionLost`).
   Node then raises `ECONNRESET` without a `syscall` (seen with the installed driver), and the function asked for one. The brief counts `ECONNRESET` before `begin`, and hosted databases use TLS. The local tests connect without it, so none saw this. Such a process would have kept failing until the credential's 5 minutes were over. Only `connectionLost` changed: `isDbUnavailable` and the rule for a single statement are as they were.
   Tests: "a side that hangs up during the TLS handshake: a transaction moves on" (`fenced.slow.test.ts`) and one row in `connection-failure.test.ts`. Line added to `docs/DECISIONS.md`.
2. **Low to medium, repaired: a call could fail although its re-read had found the new credential** (`packages/db/src/registry.ts`, `rereadCredential`).
   A fence can end one connection and refuse another at the same moment. When the refused caller dropped the credential while the other caller's re-read was under way, the result of the re-read was thrown away and the second caller got its first error; for a closed connection that is a 500. Now the URL the re-read found decides while the other lookup is still open, and the call waits for that lookup.
   Test: "a refused caller that drops the credential during the re-read: both reach the new side" (`fenced.slow.test.ts`).

All three new cases fail on the builder's code and pass now.

## The three questions of the brief

- **Can a tenant provoke a refetch, or keep the process asking the registry?** Not by a statement: nothing counts once `begin` succeeded, and a statement's `42501` has severity `ERROR`. While a database is fenced and its credential not yet replaced, each request there reads the registry once (calls at the same moment share it). The brief asks for this ("as `28P01` does today"); only the case "no answer" has the limit of 5 seconds.
- **Can a statement run twice?** No way found. In the source of the driver (4.2.0), `CONNECT_TIMEOUT`, a socket error of `connect`, `57P03` and `CONNECTION_ENDED` reach only a query that was not sent. A single statement whose connection broke is not repeated; a transaction is repeated only before its function ran.
- **Can a pool answer from a replaced side?** After a renewal the old pool leaves the map and is ended, and `hosting.enter` checks the new side. A warm pool whose old side is neither fenced nor gone is used until the credential's 5 minutes are over; keeping that side closed is the fence's work (TS7CS09b).

## Noted, not changed

- **For TS7CS09b:** between the fence and the swap of a credential every request to that database costs one registry read and a second attempt to connect. Keep that time short.
- A hang-up during the TLS handshake with an unchanged credential is still answered 500, not `SERVICE_UNAVAILABLE`: TS7A's classifier asks for a `syscall`, and the brief does not change that. The same holds for `CONNECTION_CLOSED` before `begin`.
- A host name that no longer resolves (`ENOTFOUND`) starts no re-read: it is not in the brief's list. Worth a decision if a host removes the name of a lost database.
- `restore.ts`, `dated-parts.ts` (maintenance) and `isolation-probe.ts` use a pool directly, so on a warm pool they do not move on by themselves, as after `28P01` before this step.
- **For TS7CS14 (documents):** `docs/ARCHITECTURE.md` (near line 795) still names only `28P01` as the reason for a re-read.

## Checked, nothing to change

- The copies of shared errors keep class, `code`, `severity`, `syscall` and the scrubbed text; a mark on one does not reach another.
- An `AggregateError` counts only when every address failed to connect.
- An environment URL is never read again. The deviations in the builder's report are sound; the log line without `reason` after `28P01` is fixed by the protected `pools.test.ts`.
- No existing test was weakened, no stub, no copied file, no secret in a log line. No frozen contract file changed.

## Commands run

- The step's eight test files: `ts7c tests: ok, 115 test(s) of 8 file(s) passed, none skipped`.
- `node autobuild/steps/ts7c-checks.mjs static`: ok.
- One full `pnpm verify` after the last change: 1,574 test files and 59,984 tests passed, 26 files and 48 tests skipped.
