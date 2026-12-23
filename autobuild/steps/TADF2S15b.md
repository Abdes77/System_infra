# TADF2S15b · [after TADR] Killed processes, 5,000 tenants, start and memory

Brief to be corrected from TADF2S05.

## Outcome

KAD29, KAD30 and KAD31 are measured for Meta: nothing is made twice or lost when processes are killed, the number of tenants our pace carries is known, with and without lead forms, and loading the binding costs next to nothing.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1514 Q41.1515 Q41.1516`; the spec's "Numbers for KAD30"
- `tools/kpi/ads-bindings.mjs` and `tools/kpi/ads-bindings/`

## Owns

- `PT/size.test.ts`, `PT/run/*.ts`, `PT/histories/*.json`
- `P/*.ts` (repairs, named in the report)
- `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- KAD30 is measured twice: forms polled every 5 minutes, and with bells. The gate is the shared one: at least 1,000. Below it the binding asks less (more rows in a page, fewer levels) before this step closes; no pace is raised.
- Below 5,000 tenants the number is said: a line in `docs/RUNBOOK.md` and one in `docs/HUMAN_TODO.md` with the limit to ask Meta for.

## Done when

- `node tools/kpi/ads-bindings.mjs --platform meta --only KAD29 --gate`, `--only KAD30 --gate` and `--only KAD31 --gate` pass
- the requests per account and day, by kind, stand in `docs/KPI_LOG.md` beside the spec's estimate (47 to 79)
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with `size.test.ts`
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S15b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `KAD29:`, `KAD30:`, `KAD31:`, `Repairs:`

## Out of scope

- The row in `capacity/defaults.ts` (S21 writes the measured number).
