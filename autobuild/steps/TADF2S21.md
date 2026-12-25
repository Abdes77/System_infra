# TADF2S21 · [after TADR] Documents, licences, acceptance

Brief to be corrected from TADF2S05a.

## Outcome

The documents say how the binding works, what is unproven and what staff do; every number of the track was measured once more; the whole repository passes; the "ready" message can be written from the report.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1514 Q41.1518 Q41.1557`; the spec's sections "Lines this track adds to lists another track keeps", "Not verified", "Decisions taken by default", "Screens for later" and its last lines ("Deploy")
- `docs/ARCHITECTURE.md` "Wire: Meta (track TADF)" (`grep -n`), `docs/HOWTO.md` "Add a platform binding"; of the reports of S05a to S20 only the labels `Not confirmed:`, `KAD..:`, `For other tracks:`, `Waits for:`

## Owns

- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`, `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md`, `docs/KPI_LOG.md`
- `packages/server/src/advertising/capacity/defaults.ts` (Meta's row), `THIRD_PARTY.md`
- `autobuild/kpi.json`, `autobuild/FABLE_OWED.md`

## Settled

- Lines are added; what other tracks wrote stays. `docs/HUMAN_TODO.md`: TADF2-1 to TADF2-7, in the spec's words, beside TADF2-8 to TADF2-11, which stand there.
- `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` and `docs/BUILD_REPORT.md` say: accounts we pay for show ads in the United States only, why (Meta's location fee, with its page and the day), who lifts it (the chain session, once the table of rates of TADS is in `main`) and in which one place (`MANAGED_PLACES` in TADR's `platforms/managed-places.ts`; Meta only gives `isUsPlace`); that `readSpendByCountry` exists and is not proven against Meta; and what the wire does with an unknown currency; that main texts above 1,024 characters are refused, or the number TADS settled.
- `docs/RUNBOOK.md`: Meta refuses; a new account and Page (our system user's rights, the monthly reset); the limit failed (`cap_failed`, `cap_full`); a legal name is missing; how many tenants the pace carries, with and without bells.
- `docs/THREAT_MODEL.md` has the change of the door too (TADF2S04i): which long number it reads, where alone, and what stays unreadable.
- `docs/BUILD_REPORT.md` gathers the lines `For the screens:` of all reports, for TADU1 and TADU2; no row goes into `autobuild/UI_DEFERRED.md` (builder rule 16).
- `capacity/defaults.ts` gets the number KAD30 measured, never the estimate.
- **The numbers are run once, by the builder**, each command on its own, before the full verify: `node tools/kpi/ads-bindings.mjs --platform meta --only <KPI> --gate` for KAD26 to KAD31 and KAD43, `--plant all --gate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k6 --gate`. Each has its reading in `autobuild/kpi.json` and
  its row with this step's id in `docs/KPI_LOG.md`; the gate compares these (`kpis`) and runs none of them. KAD2 and KAD3 were run in S07 and, after a change of the core, in S20: their rows are named, not repeated.
- **No suite of ours joins the acceptance run**: its core is full for good (board order 764, 25 December 2026; until the owner answers). `tools/accept/suites.json` and `docs/acceptance/suites.json` are not touched, no limit is lowered, no cap raised. KAD26 to KAD31, KAD43 and KAD14 have their own command and reading. The report's line `Not in the acceptance run yet:` and a paragraph in `docs/BUILD_REPORT.md` name each with its command, its reading and its seconds. TADR's own suite, if it has one there, is TADR's.
- K6: not worse than at the start. The report's line `K6:` has the reading and the one on `origin/main` (`git show origin/main:autobuild/kpi.json`).
- **The full `pnpm verify` comes last, by the builder.** The gate reads its record (`fullrun`): `.tmp/tadf2-full-TADF2S21.json`, the copy that the command of `TADF2-common.md`, section 3 makes before anything empties `.tmp/verify`. No `verify.mjs --only` between the run and that copy.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S21.log` and ends `TADF2-EXIT 0`, its record `.tmp/tadf2-full-TADF2S21.json`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S21 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `KPIs:`, `Not in the acceptance run yet:`, `K6:`, `Not confirmed:`, `Waits for:`, `Deploy:` (the spec's line), `Deleted files:`, `For the chain session:` (at most six lines: steps done, blocked, what is not verified, reviews owed on Fable)
- `node autobuild/steps/tadf2-checks.mjs kpis TADF2S21 KAD26 KAD27 KAD28 KAD29 KAD30 KAD31 KAD43 K1 K2 K6` passes; `pnpm test packages/ads-wire-meta` prints both KAD14 lines (31 of 31, 9 of 9); the planted faults are all found
- `pnpm check:licences` passes; every copied file has its row (none is expected)
- each document of Q41.1518 has its section or lines; `git diff` shows no line removed there
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `deleted`, `scope TADF2S21` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0 and `node autobuild/steps/tadf2-checks.mjs fullrun TADF2S21` passes

## Out of scope

- Switching anything on; `opening.meta`; `everPassed`.
