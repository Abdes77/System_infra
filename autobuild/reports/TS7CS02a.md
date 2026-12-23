STATUS: DONE

# TS7CS02a: independent review of the merge of TS6A and TS7A

The merge is sound: tenant isolation, `hosting.enter` and the retries hold. No critical or high finding. Two faults were repaired, each with a test that failed before the repair; five findings stay open (four low, one medium). Everything is in `autobuild/reports/TS7C-merge-1.md`.

## Done when

1. `node autobuild/steps/ts7c-checks.mjs merge TS7C-merge-1`: `ts7c merge: ok, 22 merged files judged, 7 finding(s)`
2. `node autobuild/steps/ts7c-checks.mjs tests <the files of the brief>`: `ts7c tests: ok, 712 test(s) of 52 file(s) passed, none skipped`, on the final code
3. The full `pnpm verify` on the final code, nothing beside it: 1570 test files passed, 26 skipped; 59,881 tests passed, 48 skipped, none failed

Verify: exit 0 in 1494 s

Also run: `ts7c-checks.mjs static`: `ok, typecheck 61 s, lint 10 s, check 98 s`. An earlier full verify, before the second repair, ended with 0 in 1593 s.

## What changed

- `packages/server/src/auth/unavailable.ts` (and a comment in `routes/handoff.ts`): once a one-time secret is spent, a refusal of the tenant's database is a 500, no longer "try again" (M1).
- `packages/db/src/connection-failure.ts`: the mark of a started transaction is kept beside the error, not on it (M2).
- Tests added without a fault behind them: the mark on the second attempt (`packages/db/test/hosting/retry.test.ts`) and after a refetched credential (`packages/db/test/registry/pools.test.ts`); the portal's 503 is the same for a known and an unknown address, after the floor (`packages/server/test/portal/service-unavailable.test.ts`).
- Two lines in `docs/DECISIONS.md`, five in `autobuild/FINDINGS.md`.

Changed frozen files: none.

Reused: `hostingRefusal` of TS6A inside `afterSpent` of TS7A; the test helpers of both tracks. No package was searched for: nothing generic was written.

Deviations:
- M1 is reported as a fault, though the brief says a refusal never is. Here the person has lost their token, so it is answered and reported like every other failure after a spent secret. It is the only such place.
- `packages/db/src/connection-failure.ts` was changed for a low fault that stood in TS7A before the merge, because the coordinator asked for it when small and safe. The callers and the meaning of the mark are unchanged; `tenant-db.ts` was not touched. The brief of TS7CS09a says the mark "stays as it is": its functions do, only where the mark is kept changed.
- `autobuild/FINDINGS.md` got its lines at the coordinator's request.

Skipped: none
