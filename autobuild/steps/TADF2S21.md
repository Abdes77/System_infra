# TADF2S21 · [after TADR] Documents, licences, acceptance

Brief to be corrected from TADF2S05.

## Outcome

The documents say how the binding works, what is unproven and what staff do; every number of the track was measured once more; the whole repository passes; the "ready" message can be written from the report.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1514 Q41.1518 Q41.1557`; the spec's sections "Lines this track adds to lists another track keeps", "Not verified", "Decisions taken by default", "Screens for later" and its last lines ("Deploy")
- `docs/ARCHITECTURE.md` "Wire: Meta (track TADF)" (`grep -n`), `docs/HOWTO.md` "Add a platform binding"; the reports of S05 to S20: the labels `Not confirmed:`, `KAD..:`, `For other tracks:`, `Waits for:`

## Owns

- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`, `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`
- `packages/server/src/advertising/capacity/defaults.ts` (Meta's row), `THIRD_PARTY.md`
- `autobuild/kpi.json`, `autobuild/UI_DEFERRED.md`, `autobuild/FABLE_OWED.md`

## Settled

- Lines are added; what other tracks wrote stays. `docs/HUMAN_TODO.md`: TADF2-1 to TADF2-7 beside TADF2-8, in the spec's words.
- `docs/RUNBOOK.md`: Meta refuses; a new account and Page (our system user's rights, the monthly reset); the limit failed (`cap_failed`); a legal name is missing; how many tenants the pace carries, with and without bells.
- `capacity/defaults.ts` gets the number KAD30 measured, never the estimate.
- The full `pnpm verify` is this step's own check: the gate runs it. The builder runs it too, last.

## Done when

- every KPI of A3 and B4 is measured once more and stands in `autobuild/kpi.json` and `docs/KPI_LOG.md` with its seed: KAD14, KAD26 to KAD31, KAD43, the planted faults; KAD2 and KAD3 in full; `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k6 --gate`
- `pnpm check:licences` passes; every copied file has its row (none is expected)
- each document of Q41.1518 has its section or lines; `git diff` shows no line removed there
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `deleted`, `scope TADF2S21` pass
- `pnpm verify` exits 0
- the report has `Verify: exit 0`, `KPIs:`, `Not confirmed:`, `Waits for:`, `Deploy:` (the spec's line), `Deleted files:`, `For the chain session:` (at most six lines: steps done, blocked, what is not verified, reviews owed on Fable)

## Out of scope

- Switching anything on; `opening.meta`; `everPassed`.
