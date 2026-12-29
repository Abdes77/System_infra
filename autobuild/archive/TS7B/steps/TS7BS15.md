# TS7BS15 · `pnpm dev:stack --regions`, and a signup in North America from start to record

**Needs tracks TS6A and TS7A, both merged into this branch** (97c0c027 and 3e2d258f), and TS7BS13 done; nothing of TS6B. First run
`ls tools/dev/region-router.mjs tools/db/regions-target.mjs packages/db/src/region-scope.ts packages/db/test/regions/two-regions.ts`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were compared with the merged code on 23 December 2026 (autobuild/reports/TS7B-name-check.md); where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

One command runs the EU and the North American API processes behind the router, and one test proves the whole track on real processes: a signup in North America ends in a workspace served by the North American process, whose first record is in the North American database, while the EU process answers 404 for that address (Q31.48, KPI KRG3; design 4.4).
**No Playwright project.** autobuild/CHAIN.md lets new tracks add no browser tests, `pnpm test:e2e` takes about 2,120 of its 2,400 s, the radio group that would need a browser is deferred, and a second stack inside that suite would not fit. The same flow runs over HTTP in a slow test and in the acceptance suite `regions-signup`; docs/DECISIONS.md says so.

## Read

- tools/dev/stack.mjs, tools/dev/lib.mjs, tools/dev/region-router.mjs, tools/db/regions-target.mjs; tools/seed/platform.mjs, tools/seed/templates.mjs (the CRM template and the plan a signup needs)
- tools/stripe-mock/server.mjs (header) and packages/server/test/signup/support.ts (`payCheckout`); e2e/signup.spec.ts, its first test (the steps of the flow); how a test reads a sign-in code (`readFakeInboxSince` in packages/server/src/adapters/email.ts)
- packages/api-contract/src/contract/signup.ts; packages/server/src/routes/handoff.ts (header comment)

## Owns

- tools/dev/regions-stack.mjs, tools/dev/test/regions-signup.slow.test.ts, tools/dev/test/regions-stack.test.ts (new); tools/dev/stack.mjs (the option hands over to it; every other option as today); docs/DECISIONS.md

## Do not change

- playwright.config.ts, e2e/**, tools/e2e/**, product code (a fault you find there: repair it only in a file of TS7BS01 to TS7BS13, with a test, and name it in the report)

## Interfaces

- `node tools/dev/stack.mjs --regions [--no-seed]`: `ensureRegionsTarget()`, then the platform data, the plan and the CRM template into that platform database, then the Stripe stand-in, the EU client API (`APP_REGION` empty, port `clientApi`), the North American one (`APP_REGION=na`, port `clientApiNa`, `regionsTargetEnv('na')`: no `TENANT_DATABASE_URL`) and the router (`regionRouter`).
  One `AUTH_SECRET`, one `TENANT_SECRETS_KEYS`, one `CRON_SECRET` for both; `APP_DOMAIN=localhost:3200`, `TENANT_DOMAIN=ws.localhost:3200`, `APP_ENV=development`, a fake inbox and egress folder of its own, no email, Stripe or AI key. No web app, admin API, worker or portal. It prints `dev:stack ready (regions): …` and stops every process on SIGINT, SIGTERM, SIGHUP or when one of them ends, as the normal stack does.
- `regions-stack.mjs` exports `startRegionsStack({ ports?, log? }): Promise<{ urls, stop() }>`, so the test starts it on free ports; the command uses the fixed ones.

## The slow test (one flow, one stack; no `Host` trick inside the APIs: every request goes to the router with the address in `Host`, except where a process is asked directly)

1. On `app.localhost`: sign in by code; `signup.regions` names `eu` (default) and `na`; `signup.start` with `region: 'na'`; pay at the stand-in; `signup.status` until `provisioned`.
2. Follow the hand-off on the workspace's address: the router sends it to the North American process; `me.get` answers.
3. Create a company there; it is in `erp_reg_na` and nowhere in `erp_reg_eu`; the tenant row has region `na` and database `na1`.
4. The same address asked directly at the EU process: 404 for `/api/rpc/*` and the hand-off route. An EU signup in the same run lands in `erp_reg_eu`, and the North American process answers 404 for it.
5. `/api/internal/cron` of each process once: 200, no failures, each visits its own tenants only (the counts say so).
6. Print one line `KRG3 {"signupMs":…,"provisionMs":…,"database":"na1"}`.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS15: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Ports in use make the command stop with their numbers; it never kills a process it did not start. At the end none of your processes runs (`lsof -iTCP -sTCP:LISTEN`).

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` passes twice in a row and prints `KRG3`; the wall time is in the report
- `pnpm test tools/dev/test/region-router.test.ts` passes on the merged code
- `pnpm test tools/dev/test/regions-stack.test.ts`: the parsing of the options, the environment of each process (no `TENANT_DATABASE_URL` for `na`, one `AUTH_SECRET`), without starting one
- `node tools/dev/stack.mjs --regions` starts, answers `http://127.0.0.1:3200/api/health` and stops on SIGTERM with nothing left; the normal `pnpm dev:stack` command line still parses as before
- docs/DECISIONS.md: no Playwright project and why

## Out of scope

The web client in two regions, a browser test, hosted runs. Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Does the test prove which process and which database, or does it only assume it? Would it fail if the guard, the trigger or the router were wrong?
