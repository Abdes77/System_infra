# TIMPSC: where the track stands (1 January 2027, 02:40 UTC)

Branch `claude/final-build-timpsc-e` (the older `claude/final-build-timpsc` ends at 33e7dad973 and is whole in it). Last code commit: ead4e7362e, the merge of main 07ecfa14fa. Parked by board order 1343; work goes on from 5 January (chains A, C, D) or 7 January, 21:00 UTC (chain E). Build session `session_01LiNex3PPTn2e8ALapL5EPs`, chain session `session_01LiNex3EWvEKm6pVDSwp3dq`.

**Closed:** TIMPSCS01 to TIMPSCS04, 4 of 11. S04: reviewed, whole run exit 0, 173,555 tests in 3,556 s, commit 80d34de0b4, on main 4695771d6c.

**Half built:** nothing. S05 was printed by the script, but no agent was started for it. The run is paused.

## The merge of main 07ecfa14fa

- Conflicts only in lists and records: FINDINGS, DECISIONS, KPI_LOG, `kpi.json` (main's reading kept), `packages/server/test/shell/entries.test.ts`, `tools/e2e/reset.mjs`.
- `List.tsx`, `Options.tsx`, `Runs.tsx` and `refusals.ts` import from `@erp/ui/page-parts` and `@erp/ui/problem`; main removed `parts/{controls,return-focus,problem}.ts`.
- `tools/checks/blocks-first-allow.json` has the line `client /settings/data-imports` (TBLK12, `added` TIMPSC); `ceiling.route` 72 to 73, the exception of part 60. One line serves every step: they share the address. At the next merge of main set the ceiling to the number the check names.
- `entries.test.ts`: `data-imports` was added to main's new rows, five of them outside the conflict.
- Green on it: typecheck, lint, check; 94 test files of the track's ground (4,531 tests: 5 red in `entries.test.ts`, repaired, then that file alone 61 of 61).
- **Due: a whole run on the merged code, and an independent look at the merge** (it was made by the session). Neither has been done. The next whole run covers the first; the review of the next step can take the second: `git show ead4e7362e`.

## Next, in this order

1. `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`. On another branch name: change `branch` in `autobuild/plan.json` first, then `ab.mjs takeover --lean`, own check-in, `watchdog`.
2. A newer main, if there is one, before S05 is started.
3. First load, **nearly used up by main itself**: main 07ecfa14fa alone 348.72 kB of 350 (navigation p95 79 ms; clean checkout, `K6_STEP=TIMPSC-main pnpm kpi:k6 --gate`, exit 0, row in `docs/KPI_LOG.md`), against 340.96 for main 4695771d6c. This branch: 348.9 by `pnpm bundle:report`, 0.18 more, inside the 0.3 allowed. 1.1 kB is left for everybody. `timpsc-gate.mjs chunks page` read the old base until this row stood in the log; run it again first. After a newer main, measure the base again in the same way.
4. One planning agent (Opus, high) for the plan, then an independent Opus review of the changed gate, then `ab.mjs replan`. It changes only `plan.json`, `steps/**`, `SPEC.md`, `PLAN_REVIEW.md` and lines in DECISIONS:
   - **Gates by order 1263** (agreed with the chain session): a step's gate has its own checks, typecheck, lint, check and all tests of the packages it touches and of those that use them; text catalogs and the other shared lists do not count (1214). Proposed whole runs: at S06b for S05, S06a and S06b; at S10 for S07 to S10; at the closing. `timpsc-gate.mjs` changes with it (GROUPS, `refusal`, `owns`, `verify`): S05, S06b and S07 share `refusals.ts`, `steps.ts`, the catalog, the fakes and the pictures. A record stays judged as now: exit 0, whole, the code as it is. Also `_common.md` ("Running things", "Reviews") and the line "own full run" of each brief.
   - **`_common.md`, "Screens":** reuse `parts/{PageFrame,FormDrawer}.tsx` (wrappers), `@erp/ui/page-parts` (`usePhone`, `useReturnFocus`, `SELECT_CLASS`) and `@erp/ui/problem`. A step adds no line to the allow file; the `NOT FROM BLOCKS` lines of the reports stay.
   - **Part 60:** section 11 has no row for TIMPSC; rule R-B holds. No block in main 76bcacd23a covers a screen of S05 to S09 (TBLK2 to TBLK6 and TBLK12 were not in main). Look again when TBLK5 and TBLK6 are: R-B then ends for steps not started. SPEC section 4 still calls TBLK1 "being built"; it is merged.
   - **S06b, "Read":** `controls.ts` and `return-focus.ts` are in `packages/ui/src/components/page-parts/`.
   - **S06b and S07:** a plan made by a known profile leaves tables and columns out on purpose, and `open` names them (`type_unknown`, `column_unmatched`). The words must not say "not understood". The answer does not say which profile made the plan.
   - **S08:** TUI08 is in the tree: `/settings/modules/$module` draws the AI setting of `intake`; the keys of `shell.moduleSettings` are in `en.json` (look at the `intake` keys of `ar-XB.json`). Add only what is missing.
   - **The frame of S04** against TIMPS's contract (`packages/api-contract/src/contract/intake/{preview,load,report}.ts` at f8d3c62224): `report.get` answers any run of the project with the schema of `runs.get`; tables are named by key.
   - **S05 looks at the line of steps, "Go on" and a real run in a browser**: `STEPS` was empty until now, so made-up steps in tests are the only proof. What else S04 leaves for later stands in `autobuild/reports/TIMPSCS04.md` and `TIMPSCS04.review.md`.
   - **A trap:** `ab.mjs replan` refuses while a step is current, and S05 is: the gate of S04 printed it by itself, before the merge (base 80d34de0b4, no agent ever started). Settle that with the chain session before the plan is changed; do not edit `state.json` by hand.
5. `ab.mjs resume`, `next`: S05, the files.

**Waits for others:** S09 and S10 for TIMPS2 in main; the chain session says when.

**For the closing:** the stricter case 6 of `packages/server/test/isolation/intake-cases/suggest.ts` (`autobuild/PLAN_REVIEW.md`, "After the review of TIMPSCS02"), before the last whole run. Two known limits for the pull request: with TIMPC's settling (spec, section 9) and TIMPSC-F1 (`autobuild/FINDINGS.md`).

**No pull request is open for this track.**
