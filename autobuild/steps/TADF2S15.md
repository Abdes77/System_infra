# TADF2S15 · [after TADR] Errors, limits of one object, switching off, kills and size

Brief to be corrected from TADF2S05a.

## Outcome

After every error of Meta's tables the account is in the state the spec names, a limit of one object never holds a pause, each of the three ways to switch Meta off is proven, nothing is made twice or lost when processes are killed, and the number of tenants our pace carries is known.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1510 Q41.1514 Q41.1515 Q41.1516 Q41.1517 Q41.1553`; the spec's "Numbers for KAD30"
- `packages/server/test/advertising/platforms/meta/cases/{errors.ts,errors.json}`, `run/*.ts`; `tools/ads/platform-switch.mjs`, `tools/kpi/ads-bindings.mjs`

## Owns

- `PT/errors-run.test.ts`, `PT/object-rate.test.ts`, `PT/switch-off.test.ts`, `PT/size.test.ts`, `PT/run/*.ts`, `PT/cases-run/*.json`, `PT/histories/*.json`
- `P/*.ts` (repairs only); `packages/server/src/advertising/core/outcome.ts` (only a missing code of `perObjectRate('meta')`, behind that platform's name)
- `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- Points 1 to 5 of Q41.1553; a second 401; 100/33 (the object is kept, `getAccount` decides about rights); the six countries of Q41.1554, 2.
- Pauses go first, also under a stop and before any reading of figures.
- KAD30 is measured twice: forms polled every 5 minutes, and with bells. The gate is the shared one, at least 1,000; below it the binding asks less (more rows in a page, fewer levels) before this step closes; no pace is raised. Below 5,000 the number is said: a line in `docs/RUNBOOK.md` and one in `docs/HUMAN_TODO.md` with the limit to ask Meta for.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S15.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S15 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `KAD29:`, `KAD30:`, `KAD31:`, `KAD43:`, `Repairs:`
- every row of `errors.json` runs once and leaves what its `leaves` says; no text of Meta reaches a tenant, a notification or a log line
- a fifth budget of campaign A in an hour: at once a pause of A, a lower budget of B and the watchdog's pause leave; `cap_again` 5 seconds after `cap` waits 30 seconds and goes on
- `node tools/kpi/ads-bindings.mjs --platform meta` with `--only KAD43 --gate`, `--only KAD29 --gate`, `--only KAD30 --gate`, `--only KAD31 --gate` passes; the requests per account and day, by kind, stand in `docs/KPI_LOG.md` beside the spec's estimate (47 to 79)
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the four test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S15` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- The row in `capacity/defaults.ts` (S21 writes the measured number).
