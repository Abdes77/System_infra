# TAS10S09b · Acceptance

## Outcome

The readings of this track are taken on the finished code and written down. No code changes here: a fault is reported, not
repaired. This step takes the place of TAS10S09, which stopped at the size of the app's shell; TAS10S09a repaired that. Its
rows in `docs/KPI_LOG.md` and `autobuild/kpi.json` are taken out; its report `autobuild/reports/TAS10S09.md` and its line in
`docs/DECISIONS.md` are still there. Take every reading again on this code and copy none from the old report or from a brief.

## Read

- `autobuild/SPEC.md`: "KPIs of this track"
- the checks of TAS10S09b in `autobuild/plan.json`: `node -e 'for(const c of JSON.parse(require("fs").readFileSync("autobuild/plan.json")).steps.find((s)=>s.id==="TAS10S09b").checks)console.log(c.cmd??c)'`
- `docs/KPI_LOG.md` lines 1 to 8 (the form of a row)
- `autobuild/reports/TAS10S01.md` to `TAS10S08.md` and `TAS10S09a.md` (S02 is `TAS10S02a.md` and `TAS10S02b.md`): only the lines `STATUS`, `Deviations:`, `UI deferred:`, `Rows for TAS8:`, `For the chain session:`, `For the closing merge:`, `Own growth:`; `TAS10S08.review.md`: the line `Verdict:`

## Owns

- `docs/KPI_LOG.md`: two new rows; `docs/DECISIONS.md`: your lines (point 5, and the exception below when it applies); your report

## Do not change

- Everything else. `docs/acceptance/suites.json`, `autobuild/kpi.json` and the rows of K5 and K6 are written by the commands themselves.

## Interfaces

1. Before: `Before (branch start):` with `value` of K5, K6 and K7 from `git show $(git merge-base HEAD origin/main):autobuild/kpi.json`.
2. Run `SCREENS_KPI=1 pnpm test packages/server/test/assistant/screens.test.ts` and copy its two lines `TAS10 KPI ...` into the report and, if `docs/KPI_LOG.md` has no row of this step yet, into two rows with the ids `KTAS10A` (the generated screens) and `KTAS10B` (the two times), step `TAS10S09b`, "target met" or "target missed; why". They are not written to `autobuild/kpi.json`.
3. Run `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate` and `pnpm kpi:k7 --gate`, one at a time, and put their readings beside those of the branch start. K6 is added to the spec's list because it is the one that measures the size of the app's start. Another machine reads other times: compare the shell's size exactly and the times against their targets. Beside the shell's reading stands the line `Own growth:` of TAS10S09a: what this track's own code adds, apart from what the repair saved.
4. Do **not** run `pnpm accept:run`, `pnpm verify`, `pnpm kpi:k1`, `pnpm kpi:k2` or `pnpm test:e2e`: the gate runs each as a check of its own after you, on this code, cheap ones first (up to two hours).
5. In `docs/DECISIONS.md` under `## Final build, track TAS10` the line `- TAS10S09: ...` of the replaced step becomes (no second line beside it; write it when it is not there): `- TAS10S09b: the full `pnpm verify` is a check of its own that must exit 0, and K1 and K2 run as `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`, in place of the suites `verify`, `kpi:k1` and `kpi:k2` of `pnpm accept:run` the spec names: those stop at 1,000 s and 240 s while verify takes 1,000 to 1,600 s on this machine and K1 last took 219 s; no suite limit is raised and no test is left out.`
6. The report also has: `Deploy: nothing` (check: `git diff --stat origin/main...HEAD` shows no migration, no variable in `.env.example` that a hosted app needs, no start-up check; the line `SCREENS_KPI=` of TAS10S04 is read by tests only and changes nothing here); `Deleted files:` with the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild'`, which must be empty; `For the closing merge:` with the `UI deferred` lines for `autobuild/UI_DEFERRED.md`, the row `screens.check` = `read` for `packages/server/src/assistant/rules/screens.ts` when TAS8 is in `main`, the review's verdict, and the files in which a conflict with TAS8 or TAS9 is expected, "keep both sides, keys in the order of `features.ts`": `packages/config/src/features.ts`, `packages/api-contract/src/contract/index.ts`, `packages/api-contract/test/contract.test.ts` (the ordered list and the title), `packages/server/src/procedures/index.ts`, `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`, `packages/server/test/billing-stage/matrix.test.ts` (`reads`), `docs/ARCHITECTURE.md` (section 10 and the new last sections), `docs/HOWTO.md`, `docs/DECISIONS.md`, `apps/client/vite.config.ts` (the group of TAS10S09a).

**The shell is the one exception.** If it is still above the 319.71 kB of the branch start after the repair, write plainly in the
report, under `Missed:`, the reading, the size of the miss in kB and the reason (from TAS10S09a's report), and in
`docs/DECISIONS.md` one more line `- TAS10S09b: ...` that says the same. That alone does not make this step BLOCKED:
`autobuild/CHAIN.md`, step 7, lets a target missed after one repair plan be said plainly. Never call it met. When it is not
above, write `Missed: none`. The limit of `pnpm kpi:k6 --gate` itself (350 kB) is no exception: when it fails, the command exits non-zero.

**Any other reading that misses its target, and any command that exits non-zero, means `STATUS: BLOCKED`** at once, with the command and its last 30 lines: you may repair nothing here, so trying again helps nobody, and BLOCKED goes straight to a decision. The same when a second attempt of this step finds that the gate failed on a suite.

## Done when

- The readings, the two rows (`node tools/checks/kpi-log.mjs KTAS10A` and `KTAS10B` pass) and the lines above are there; every server and background process you started is stopped.

## Out of scope

- Repairs, documents (S10).

## Rules for this step

- **Existing code first** (rules 14 and 15 of `autobuild/RULES.md`). Everything here is specific to this product or small glue, so no package search is needed; reuse the functions named above and never write a second copy of one. Copy nothing from n8n or from the projects `docs/SPEC.md` section 4 names; allowed licences: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. Your report has a line `Rule 14:` (what was looked for and used, or why nothing had to be) and a line `Reuse:` (the existing functions you used).
- **No change of a frozen file** (`packages/*/test/contract/**`, `docs/contracts/**`), no migration, no table, no new dependency. No code may read an environment variable at start-up: nothing here may stop a hosted app from starting.
- **Other tracks run at the same time.** TAS8 owns `packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `packages/server/src/middleware/gate.ts` and `tools/checks/assistant-actions.mjs`; TAS9 owns everything named `assistant-files` or `assistantFiles`, `packages/runtime/src/assistant/files.ts` and the word `export` before `neutral` in `packages/server/src/knowledge/model.ts`. Touch none of them. New files, keys and test names of this track carry the word `screen`.
- Never weaken, skip or loosen a test, a check or a limit. Ids come from `newId()` of `@erp/db/id`. Never write a value, title, caption or filter of a screen into a log or an error text.
- Start PostgreSQL with `pg_ctlcluster 16 main start` before any test.
