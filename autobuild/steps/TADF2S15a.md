# TADF2S15a · [after TADR] Errors, limits of one object, switching off

Brief to be corrected from TADF2S05.

## Outcome

After every error of Meta's tables the account is in the state the spec names, a limit of one object never holds a pause, and each of the three ways to switch Meta off is proven.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1510 Q41.1517 Q41.1553 Q41.1554`
- `packages/server/test/advertising/platforms/meta/cases/{errors.ts,errors.json}`, `run/*.ts`; `tools/ads/platform-switch.mjs`

## Owns

- `PT/errors-run.test.ts`, `PT/object-rate.test.ts`, `PT/switch-off.test.ts`, `PT/run/*.ts`, `PT/cases-run/*.json`
- `P/*.ts` (repairs, named in the report); `packages/server/src/advertising/core/outcome.ts` (only a missing code of `perObjectRate('meta')`, behind that platform's name)
- `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- Points 1 to 5 of Q41.1553; a second 401; 100/33 (the object is kept, `getAccount` decides about rights); the six countries of Q41.1554, 2.
- Pauses go first, also under a stop and before any reading of figures.

## Done when

- every row of `errors.json` runs once and leaves what its `leaves` says; no text of Meta reaches a tenant, a notification or a log line
- a fifth budget of campaign A in an hour: at once a pause of A, a lower budget of B and the watchdog's pause leave; `cap_again` 5 seconds after `cap` waits 30 seconds and goes on
- `node tools/kpi/ads-bindings.mjs --platform meta --only KAD43 --gate` passes
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the three test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S15a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `KAD43:`, `Repairs:`

## Out of scope

- Kills, the number of tenants, start and memory (S15b).
