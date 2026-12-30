# TIMPSCS10 · Acceptance

> **The session merges `main` into the branch and makes the clone whole (`git fetch --unshallow origin`) before this step.** A missing merge or a shallow clone is `STATUS: BLOCKED`, not yours to repair.

## Outcome

The page from the start of an import to its plan, and undo, are proved on the merged tree, documented, and handed over with a message the chain session can act on.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md sections 3, 5 to 9; every report and review of the track (`For S10:`, `Owed:`); autobuild/CHAIN.md "A track is finished when"; autobuild/CHAIN_C.md differences 8 and 9; autobuild/CHAIN_D.md "Differences"
- docs/ARCHITECTURE.md section 10 and its part on the import, docs/HOWTO.md, docs/HUMAN_TODO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md (the section of this track)

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/HUMAN_TODO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md, docs/KPI_LOG.md, docs/acceptance/suites.json and autobuild/kpi.json (the last three by the tools)
- **To repair only**: files of S09 (`Owns` of its brief), when the full run is red because of them; each named under `Outside Owns:` with its cause
- tools/test/count-baseline.json, by its command, only if `count.mjs --compare` asks for it

## Do not change

- Other code, tests, checks, limits; no assertion of S09's tests goes. A fault elsewhere goes back as `STATUS: BLOCKED` with its cause and the exact change. No line of another track leaves a document. `intake.core` stays off.

## Interfaces

- **Documents**: ARCHITECTURE (the row of `intake.plan.suggest`; the page, its steps as a list, the two shared keys, the lists of codes); HOWTO ("Add a step to the import page", "Add a code the import may answer", "Take files on a screen": `FileDrop` and `loadFileSending`); HUMAN_TODO (switch `intake.core` on for tenant number one, bring in a real file); DECISIONS (what differs from the spec, with reasons; the full run shared by S09 and S10, order 159; the defaults and the known limits of SPEC section 9).
- **KPIs**: KIMP60 and KIMP62 (S02's figures, run again here; say under `Not verified:` that nobody runs the time of KIMP62 after this track), KIMP61, K1, K2, K6. If main was merged after S08's reading: first the row of that main (`_common.md`). K6: 150 ms and the first load are judged, the difference in time is said.
- **One** full `pnpm verify`, then the whole browser suite, then K6, through the gate, on the final tree. The suite runs to its end; its seconds are said as they are. Over 2,400 s: the line `E2E over its limit: <s> s`, "not within the limit here", never "met"; the limit stays.
- `Requirements:` Q40.720 to Q40.742, one line each: where it is proved, or what is owed (Q40.733's second test without TUI08).
- `Ready:` for the chain session: branch and head, steps, KPIs, `Deploy: nothing`, `Deleted files:` (none), what changes in TIMPSB's briefs (SPEC section 3), the **known limits** of SPEC section 9 in its own words (the list of what the AI may be asked is emptied by the save that answers the last open question, as S02's `List kept:` says; and when TIMPC's settling turns a new type into a real one, every column of that table is stamped anew with it (`withType`); the page then no longer shows "you chose this" for that table's columns, nor asks before changing them), the owed reviews of `autobuild/FABLE_OWED.md`, `Not verified:`. If main moves afterwards, CHAIN_C difference 9 says what runs.

## Done when

- `pnpm test packages/server/test/intake/suggest.test.ts apps/client/test/data-imports-words.test.ts`, `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/suggest.slow.test.ts`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` pass; so does the gate's `cases`: after the merge of main all seven attack cases still run and are green
- typecheck, lint, check, and `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` pass in a full checkout
- `pnpm bundle:report`, then the gate's `chunks page files match read`, `untouched`, `deleted`, `owed` pass
- The report has `Requirements:`, `KPIs:`, `Ready:`, `Deploy:`, `Deleted files:`, `Owed:`, `Not verified:`
- Report first, then `node autobuild/steps/timpsc-gate.mjs run TIMPSCS10 verify E2E K6 --detach`, and end. The gate then asks `verify TIMPSCS10 --final`, `ran TIMPSCS10 E2E`, `ran TIMPSCS10 K6`, `load TIMPSCS10`: the code must be exactly what ran
- After a repair the runs begin anew by the same command; then the report has `K6 again:` with the reason
- The reviewer checks each claim against the code and changes no code: a fault is a MUST and the step goes back. It never runs the full verify

## Out of scope

- The archive step of the track and the pull request (the session, by CHAIN.md). TIMPSB, TIMPC's screen, documents and platforms.
