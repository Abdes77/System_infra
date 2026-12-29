No changes needed.

Nothing under `packages/` was changed by this review, so there is no `Verify:` line of its own: the full `pnpm verify` was not run again. The builder's report has exit 0 in 2188 s. Its three static phases were run again here, see below.

## What was run

- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`: passed in two separate runs, 2 of 2 tests, 89 s each. Both printed `TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0`, and `through 409: other_payload=5 in_flight=0`. A copy was hit in both.
- The same test with `keyTaken` taken out of `packages/server/src/share/send.ts`: failed, `twice=0 lost=5`, `other_payload=0`. So it does find the fault it was written for. The file was put back from a copy; `git status` shows no change under `packages/`.
- `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`: 11 files, 289 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No worker process was left running.

## What was read

- **The provider:** a known key with the same payload gets the first id, another payload 409 `invalid_idempotent_request`, a running key 409 `concurrent_idempotent_requests`. A mail counts as taken also when its caller died. The key it stores is the one the log rows are matched by, tenant included.
- **The kills:** SIGKILL reaches the worker itself, and its exit is waited for before the table is read. A lease left by an earlier kill does not make a later one count, which is stricter than the brief.
- **The count:** one function over the provider's mails, the log rows and the recipients. Mails to anybody else are caught by the exact number of messages. The second case shows `twice=1 lost=1`.
- **The lease:** 20 s, equal to `RUN_LIMIT_MS` and above the 10 s expiry, so not below the least the brief sets. It is set in the test only.
- **The worker process:** it sends Resend calls to the test's server and refuses every other host in its own `fetch`; the product got no switch.
- **Scope:** no product code, frozen contract file, migration, dependency or copied file. The one file outside "Owns", `packages/server/test/share/send-support.ts`, got a getter and the report names it.

## Limits, no change made

- `in_flight` was 0 in every run, so this test does not exercise a call that meets a running one. The brief asks only that the number is reported.
- The second test uses what the first one counted, so it cannot be run alone by name.
