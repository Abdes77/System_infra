STATUS: DONE

# TS7BS15: `pnpm dev:stack --regions`, and a signup in North America from start to record

Built: tools/dev/regions-stack.mjs (the stack and `startRegionsStack`), tools/dev/processes.mjs (start, wait for and stop a group of processes; moved out of stack.mjs, both stacks use it), `parseStackArgs` in tools/dev/lib.mjs, the option in tools/dev/stack.mjs, two test files, five DECISIONS lines. No product code was changed.

## Done when

1. `pnpm verify` exits 0, one full run, nothing beside it, output in `.tmp/ts7b-verify.log`: 1629 files passed, 26 skipped; 66461 tests passed, 48 skipped.
Verify: exit 0 in 1399 s
2. `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts`, twice in a row (wall time of the whole command, vitest's set-up included), then once more after the verify:
   - `KRG3 {"signupMs":628,"provisionMs":164,"database":"na1"}`, 1 passed, 15.3 s
   - `KRG3 {"signupMs":577,"provisionMs":164,"database":"na1"}`, 1 passed, 15.7 s
   - `KRG3 {"signupMs":584,"provisionMs":160,"database":"na1"}`, 1 passed, 18 s
3. `pnpm test tools/dev/test/region-router.test.ts tools/dev/test/regions-stack.test.ts`: 2 files, 51 tests passed. They cover the options, the environment of each process, a port in use, and the process group.
4. `node tools/dev/stack.mjs --regions`, by hand:
   - `http://127.0.0.1:3200/api/health` answered 200; SIGTERM ended it with exit 0 and no listener left.
   - A second start beside it: `dev:stack: port 3200, 12111, 3100, 3110 is in use`, exit 1, and the first one went on.
   - The North American API killed with SIGKILL: `dev:stack: client API na stopped (SIGKILL)`, the others stopped, exit 1.
   - `--regions --target e2e`: the usage line, exit 1.
   - The normal stack (`node tools/dev/stack.mjs`, target dev) started in full, answered 200 on port 3000 and ended with exit 0 on SIGTERM. Its command lines parse as before (regions-stack.test.ts).
5. docs/DECISIONS.md: the first `- TS7BS15: ` line, no Playwright project and why.

At the end `lsof -iTCP -sTCP:LISTEN` shows none of my processes (PostgreSQL and two processes of the build machine only).

Flaky: none

## For the reviewer

- Which process: every new address is first asked directly at the other region's process with an unspent hand-off (404), then the same token goes through the router (302). The other process must also have logged `region.misrouted` with that tenant's id. An EU signup proves the same the other way round.
- Which database: the tenant row, the company row read from `erp_reg_na` or `erp_reg_eu`, and a scan of every tenant table of the other database for the tenant id (none).
- Tried, then restored: with the region guard switched off the test fails (302 instead of 404); with a router that sends North American addresses to the EU it fails (404 instead of 302). I did not try it with the placement trigger broken; the checks of the tenant row and of both databases are what covers that.
- The cron counts are compared with the active tenants of each region in the platform database. A run with one tenant in each region has equal counts, so there the count excludes visiting both regions, and `failures: 0` is what speaks against visiting the wrong one.
- The test runs on the shared local target `regions`. It closes and purges its workspaces afterwards; its users and signups stay. A `dev:stack --regions` in which someone signs up at the same moment could change the cron counts.

Deviations:
- New file tools/dev/processes.mjs and a function in tools/dev/lib.mjs, not under "Owns": a second copy of the start and stop code would have been the alternative. Side effects on the normal stack: a child that was killed by a signal no longer makes it wait up to 30 seconds, and a program that cannot start stops the stack instead of crashing it.
- `--no-seed` with `--regions` also leaves out `ensureRegionsTarget()`, as the normal stack leaves out its migration.
- The processes get no variables of the shell but PATH, HOME, TMPDIR and LANG, so "no email, Stripe or AI key" holds because the names are absent, not empty.
- The router gets the plain `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL`: with only the `CLIENT_` names `commandEnv` (packages/db/src/env.ts) silently takes `erp_dev`, and the router then sent every address to the EU. Not changed there (not a file of TS7BS01 to TS7BS13 with a fault of this track); a test covers the stack.
- Stripe webhooks go through the router, not straight to the EU process.
- `KRG3` is written with `process.stdout.write`: `pnpm test` here does not show what a passing test logs with `console.log`.
- `pnpm typecheck` does not cover tools/dev/test (true for region-router.test.ts too).

Skipped: none

Reuse (rule 14): no search, as the brief says. Reused: `ensureRegionsTarget`, `regionsTargetEnv`, `localUrl`, the seed commands, `tools/stripe-mock`, the region router, `readFakeInboxSince`, `pollUntil`, `tablesNaming`.

UI deferred: none

For docs: HOWTO and ARCHITECTURE, command tables: `pnpm dev:stack --regions [--no-seed]`: the router on 3200, the EU client API on 3100, the North American one on 3110 and the Stripe stand-in on 12111, over the local target `regions`; platform `http://app.localhost:3200`, workspaces `http://<name>.ws.localhost:3200`, API only; sign-in codes in `.tmp/inbox-regions`, connector calls in `.tmp/egress-regions`; it cannot run beside the normal stack (3100 and 12111 are shared) and stops with the numbers of ports in use. ARCHITECTURE, files: tools/dev/regions-stack.mjs, tools/dev/processes.mjs. HOWTO, slow tests: `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` (KRG3, about 16 s). HOWTO or RUNBOOK: a process of the EU given only `CLIENT_PLATFORM_DATABASE_URL` falls back to `erp_dev`; set the plain names or the migrator's or dispatcher's too.
For HUMAN_TODO: none
For THREAT_MODEL: none
