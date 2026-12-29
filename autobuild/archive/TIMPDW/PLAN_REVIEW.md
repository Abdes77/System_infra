# Plan review of TIMPDW

Three critics (architecture, steps, cost) read the plan on 22 December 2026: 34 findings. Each was checked against the code; the chain session's rulings are named "ruling". `timpdw-checks.mjs` was then tried on a made-up repository outside this one: 50 tries over all repaired paths, 50 answers as wanted. Its `docs`, `report` and `accepted` have still seen no real report.

## Architecture

- A1 MUST, open runs not counted: applied (ruling). `workflow` counts a workflow with a run `running`, `waiting` or `paused` whose stored definition names the connection, once over all sources; cases U-19 to U-21; a default beyond the spec's words, in S03's DECISIONS line and report, checked by `report TIMPDWS03`.
- A2 MUST, data sources not one line: applied (ruling). A small `configUse(kind, names, more?)` that `workflow` is registered through; it hands over the connection's id and key, because T09F's body holds the key. `data_source` is not built; `## Ready` names its line.
- A3 MUST, version against a matched record: applied (ruling). `## Ready` items 2 and 4: our own refusal of `version` with `match_field_id`, a case, and an independent review of the merged writer; checked by `report TIMPDWS05`.
- A4 SHOULD, other holders: applied. `script_versions` in S03's report and in BUILD_REPORT, the limits of the catalog test in HOWTO, U-16 matches `%connection_id`. In the test database this finds the same four tables of schema `tenant` as before.
- A5 SHOULD, U-17 creates a table: applied. An invented list to a pure function, never `create table`; U-16 loops over `tenantDatabases()`.
- A6 SHOULD, no way to restore the registry: applied. `removeConnectionUseForTests`, not exported from `index.ts`; U-14 checks that the first registration stays.
- A7 SHOULD, place of the "without an id" check: applied. Two places, no existing statement moves.

## Steps

- S1 MUST, `.rejects` not seen as an assertion: applied and tried on real vitest output.
- S2 MUST, "ready" sentence once T09F is in `main`: applied. Two fixed sentences.
- S3 MUST, place of the export line: applied. Last line of the file; confirmed with biome, which moves it there.
- S4 MUST, frozen tests open in reviews and S04: applied. `version green` and `uses kept` fail when a line of S01's or S03's last commit is gone; a rewritten import line is allowed.
- S5 SHOULD, empty cases: applied (ruling). At least as many `expect(` in a file as cases, counted per file.
- S6 SHOULD, KPI not measured: applied. The `KLOST:` line, read by `version green`: 500, 0 and 0.
- S7 SHOULD, reviewer's code change without a verify: applied (ruling, with C1). `report` asks for the line in `<step>.review.md` only when the gate judges a review that changed something outside `docs/` and `autobuild/`.
- S8 SHOULD, S01's reviewer: applied.
- S9 SHOULD, start check after T09F merged: applied. It fetches `main` too and says "in main".
- S10 SHOULD, closing list incomplete: applied, and every command is asked for by `report TIMPDWS05`.
- S11 SHOULD, U-17: applied, see A5.
- S12 SHOULD, registry: applied, see A6.
- S13 SHOULD, holes in the cap: applied. `small` fails on any other changed file of `packages/server/src`, and runs in S04 too.
- S14 SHOULD, checks file unprotected: applied. In `protect` of all five steps; `untouched` fails when anything in `autobuild/steps/` differs from HEAD. An agent that changes the script during a review could still blind it; `git diff -- autobuild/steps` by the orchestrator is the only full proof.
- S15 SHOULD, order of report and checks: applied. Draft, `report <step>`, then the last write, so the rule "the report is the last action" holds. An optional `- ` before the fixed lines. The DECISIONS checks moved to S02 and S03.

## Cost

- C1 MUST, reviewers repeat verify and KPIs: applied (ruling). A "Reviewer" section in every brief.
- C2 MUST, two runs into the limit: applied. Rebuild first, one acceptance run, then one full verify to its end.
- C3 MUST, IV-10 slow: applied (ruling). All 500 cases, one import or a few, aim under 20 s, seconds in the report.
- C4 SHOULD, waits without a command: applied for verify, the seed and the acceptance run.
- C5 SHOULD, K3's data set not seeded: applied. Seeded in the background at the start of S04, finished before any test starts.
- C6 SHOULD, "not worse" for K3: applied. At target with a ready index passes; no compare, no repeat.
- C7 SHOULD, checks run twice: applied. Typecheck and lint once early, `check` only through the full verify.
- C8 SHOULD, base of S03's verify: applied. The commit is named, and S03's review line counts when there is one.
- C9 SHOULD, start check in all steps: applied (ruling). S01, S02 and S04; S05 only asks whether T09F is in `main`.
- C10 SHOULD, branch survey without a command: applied. The loop was run: t09f, t02b, t07c and tfx2 show one of the files.
- C11 SHOULD, closing suites twice: applied in part (ruling). The two `--reviewed` checks are added. Running the suites only once is refused: they run now on the newest `main` and again after T09F merged.
- C12 SHOULD, repeated text: applied. "Do not change" points to `protect` and `untouched`, K3 stands only in S04 and S05, the flake note is short. The verify block stays in S02, S03 and S04, because a builder reads only its own brief.
