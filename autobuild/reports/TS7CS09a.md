STATUS: DONE

# TS7CS09a · A registry pool finds the new side when the old one refuses or is gone

`node autobuild/steps/ts7c-checks.mjs ready early` printed `ts7c ready: ok, tracks TS6A, TS7A are in this branch`. Attempt 2: every result below is from the final code.

## Done when

- The step's test command (`ts7c-checks.mjs tests` with the eight files of the brief) printed `ts7c tests: ok, 112 test(s) of 8 file(s) passed, none skipped`; 19 of them are in `fenced.slow.test.ts` (at least 9 asked).
- Full `pnpm verify`: `Test Files 1574 passed | 26 skipped (1600)`, `Tests 59983 passed | 48 skipped (60031)`, `verify: ok in 1728.6 s`.

Verify: exit 0 in 1729 s

  This was the second full run on the final code. The first was red (1,645 s): `packages/server/test/isolation/changes.test.ts` (lock timeout in `feed.expire()`, the same as TS7A-F1) and the `beforeAll` of `tools/kpi/test/kpi.test.ts` (10 s hook limit). Neither uses a sealed pool; each passed alone twice; recorded as TS7C-09a-1 and TS7C-09a-2 in `autobuild/FINDINGS.md`. Between the runs the local database `erp_test` was compacted (`vacuumdb --full`, 1,105 MB to 124 MB, the cure of TS7A-F4). No code or test changed between them.
- `docs/DECISIONS.md` ends with six `- TS7CS09a: ...` lines: the refetch after a fence, the refetch after no answer with its limit of 5 seconds (both say that they depart from design 2.14 and its 60 seconds), `57P01` before `begin`, a pool already ended, two more unreachable codes, and the log line without `reason`.
- `node autobuild/steps/ts7c-checks.mjs static`: `ok, typecheck 1 s, lint 6 s, check 88 s`. All paths under `protect` are as in HEAD (`git diff --quiet HEAD -- <paths>`).

## What changed

- `packages/db/src/tenant-db.ts`: `renewedCredential` decides for a new pool (`sealedPool`) and a warm one (`poolAfterFailure`, before `poolAfterAuthFailure`) whether the credential is read again and the call repeated.
- `packages/db/src/registry.ts`: `rereadCredential` (at most one read per 5 seconds, database and role, by the registry's clock); `forgetCredential` drops only the credential that was refused; waiters of one read each get their own error (TS7C-F2).
- `packages/db/src/connection-failure.ts`: the codes exported as `failedToConnect`, `connectionLost`, `refusedConnect`, `poolEnded`; `ownError`; an `AggregateError` is judged by its `errors` (TS7C-F7).
- Tests: `fenced.slow.test.ts` (new), cases added to `connection-failure.test.ts`. TS7C-F2 and TS7C-F7 are marked repaired in `autobuild/FINDINGS.md`.

## For the reviewer

- A tenant's own statement cannot start a refetch: its `42501` has severity `ERROR`, and nothing counts once `begin` succeeded.
- While a database refuses `CONNECT` or the password and its credential is unchanged, each call reads the registry once (calls at the same moment share it), as after `28P01` before this step. Only the "no answer" case has the 5-second limit.

Reused: the pools, the credential cache and the registry clock of TS6A, the classifier and the transaction mark of TS7A, `createScratch` of the registry tests.

Deviations:
- The brief lists the `reason` `auth` for the log line `db.credential_refetch`. The protected test `packages/db/test/registry/pools.test.ts` fixes the line after `28P01` as `{databaseId, role}`, and the test wins: that line has no `reason`; only the new cases write one (`fenced`, `unreachable`). In `docs/DECISIONS.md`.
- `57P01` before `begin` succeeded counts as a closed connection: it is what a fence does to a warm pool.
- A call that finds its sealed pool already ended by another call (`CONNECTION_ENDED`) goes to the pool of the present credential without a read; the driver never sent it.
- `EHOSTUNREACH` and `ENETUNREACH` of a `connect` now also answer `SERVICE_UNAVAILABLE`; the brief names only the first, for the re-read.
- `autobuild/FINDINGS.md` was edited because the brief and `TS7C-common.md` ask for it.

Rule 14: no search (the brief says so).

Skipped: none.
