# TS7BS15: review

Three problems found and fixed, all in tests. No fault found in the stack, the options or the shared process code.

## Found and changed

1. **Medium: the new slow test fails beside the other slow test of the same databases.** tools/db/test/regions-target.slow.test.ts drops `erp_reg_*`; run together, the signup test ended with `database "erp_reg_platform" does not exist` (reproduced). Both files now take a lock first (new: tools/db/test/regions-lock.ts, an advisory lock in the database `postgres`). Together they now pass: 7 tests, 21.8 s. The lock also keeps two runs of the signup test from changing each other's cron counts. The edit in regions-target.slow.test.ts (a file of TS7BS10) only takes and gives back the lock; no assertion changed. One line in docs/DECISIONS.md. It does not cover a `pnpm dev:stack --regions` started by hand; the header of regions-target.slow.test.ts says that the two must not run together.
2. **Low: the cron counts proved little.** With one workspace in each region both counts were 1, so a process that walked the wrong region gave the same count (the builder's report says so). The test now adds a second North American signup when the counts are equal, and asserts that they differ.
3. **Low: the check for secrets in the output missed two cases.** It did not look for the key of the sealed credentials (`DATABASE_SECRET_KEYS`), and looked for `TENANT_SECRETS_KEYS` only with its id in front. It now looks for both keys alone.

Also: the clean-up of the signup test closes its connections and gives the lock back when an earlier part of it fails.

## Checked

- `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts`: twice in a row before the changes and twice in a row after them, then once on newly made databases; `KRG3` printed each time, last `{"signupMs":659,"provisionMs":185,"database":"na1"}`, about 15 s.
- The placement trigger, which the builder had not tried: with `tenants_place` disabled the test fails (404 for `me/get`). Enabled again, and the three databases were made anew afterwards. The builder's trials with the guard and the router were not repeated; the assertions were read.
- `pnpm test tools/dev/test/region-router.test.ts tools/dev/test/regions-stack.test.ts`: 51 passed.
- `node tools/dev/stack.mjs --regions`: health 200 on 3200; a second start names the four ports and exits 1 while the first goes on; SIGTERM ends it with exit 0 and no listener left.
- `node tools/dev/stack.mjs --no-seed` (the normal stack, on the moved process code): ready, 200 on 3000, exit 0 on SIGTERM, no listener left.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. The typecheck does not cover tools/**/test, so the changed test files were linted and run, not type-checked. The full `pnpm verify` was not run, as the brief says.
- Read: the environment of each process (no tenant database URL for `na`, no secret for the router or the Stripe stand-in, nothing else of the shell), start, stop and failure paths, port check, DECISIONS lines. No second implementation, no copied file (`THIRD_PARTY.md` needs no row), no product code, no screen.

Frozen contract files changed: none.
