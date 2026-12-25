# Plan review of track T14F

Round 1 (22 December 2026): three read-only critics on Opus at `high` (completeness and architecture, step design, model and cost).
Each finding was checked against the code. 35 findings: 33 applied, 2 applied in part with the reason (A5, B5). `node autobuild/ab.mjs validate`: valid,
0 errors, 1 warning (the last step is `docs`, as in T14S). `S01` to `S07` are the briefs `autobuild/steps/T14FS01.md` to `T14FS07.md`;
"script" is `autobuild/steps/t14f-checks.mjs`.

## A. Completeness and architecture

- A1 (MUST) a `defaultValue` formula lets the caller choose the company of a locked field: applied. `applyDefaults` does evaluate a locked field's formula on the
  sent values. S02 exempts only `legalEntity`, required, locked, without a `defaultValue`; §6.8 says so; tests in `save.test.ts` and K2 case 4 (S05).
- A2 the refusal moves to a later stage: applied. `authorize` receives the transaction and reads the default entity there; none is the `ForbiddenError`; the
  row is passed to the fill; §6.8 names permissions.md §4.2; the reviewer of S02 reads both clauses together. No design clause forces a wider exemption.
- A3 (MUST) report group keys print "Unknown company": applied. S03 collects ids from `key` and `key2`, tests a grouped report with and without a list, and server reports left "Out of scope".
- A4 the browser loader reads `rows` only: applied. S03 reads `lists` too, with a test.
- A5 (MUST) workflow texts and emails lose the value: applied in S03 (`render.ts`, test file `render-entity.test.ts`), and the same fallback for formula values in
  `load.ts`. Rejected part: the id as last resort in `render.ts`. A person and a company share the formula type, so a removed member would start to
  print an id in emails that show nothing today; the empty text stays when the id is neither.
- A6 defaults that can never be saved, a hidden field named: applied by the second option. S02 drops such a default on a locked field (no issue), keeps the issue on an
  unlocked one, says so in §6.8 and tests both. Refusing `defaultValue` in the schema was not taken: a default that copies another company field is a valid use.
- A7 the Deviations line on §2.4 and §6.9 missing from the change list: applied (S01 "Frozen changes" 1; the table in `autobuild/SPEC.md`).
- A8 = B8 dry run and real run disagree: applied. S04 names blank, absent and locked, each with and without a default entity, and tests all.
- A9 the form refuses what the store fills: applied. `Component.tsx` returns before `createRecord`, so it does block the save. S03 exempts the type in
  `missingRequired` on create only, with a test; existing UI tests stay. The spec's paragraph "What changes for people" is rewritten.
- A10 role rules by company are not served by the index: applied (S06 "For the chain session", S07 ARCHITECTURE text).

## B. Step design

- B1 = C1 (MUST) `pnpm test:contract` without a path is the whole suite: applied. `tools/contract-pending.json` is `[]`, so it equals `pnpm test`. Plan and S02 name all seven contract folders.
- B2 (MUST) unknown company for group keys and list rows: applied with A3 and A4.
- B3 (MUST) `verified` can pass on code the verify never saw: applied. The script's new `verify <step>` runs `pnpm verify` and ends the log with a hash of the source tree (tracked and
  untracked, without `autobuild/`, docs/KPI_LOG.md, docs/DECISIONS.md, docs/acceptance); `verified` recomputes it. Tested in a scratch repository: passes after a clean run, after the
  commit, after a review or KPI command that changed no source, and after an undone edit; fails after an edit, a new file, a deleted file, a red run, and a tree changed during the run;
  passes again after the reviewer's own run. The `Verify:` line may stand in the step's report or its review report.
- B4 (MUST) readings dropped outside `accept:run`: applied. K1, K2, K5, K6 and K7 run through `accept:run --strict`; `acceptance` asks a fresh pass of each. Only `verify` and K3 stay
  outside, with the reason in S06. No cap is raised.
- B5 the known red test: the cause and the rule are corrected in every gate note (snapshots read without `order by`; recorded, run again, never closed over a failing test). Rejected part: merging
  `claude/chain-c-test-repairs-3` before `init`. The chain session's decision: it arrives with `main` at closing.
- B6 no command checks "not worse": applied. The script's `compare <step> K3|K6` reads the start rows from the commit that added this plan (found by command) and today's row; room from the
  spread in docs/KPI_LOG.md: list p95 20 ms, grouped total 100 ms, navigation 40 ms, shell 1.0 kB. Over it, the report must explain on a fixed line. Used in S02 (K3) and S06 (K3, K6). Tested in the scratch repository.
- B7 "legacy and split" does not match the exemplar: applied. S01 and S02 say storage `json` and `table`; the old layout is C5.
- B8 dry run of locked fields: applied with A8.
- B9 the name rule is private: applied. S03 owns a new `money/entity-names.ts`, moves the rule there, reads the file, and takes the workspace name from `email_tenant_info`.
- B10 = C6 the order in S02 contradicts itself: applied. K3 is the gate's alone; the full verify is last.
- B11 report labels at the start of a line: applied in every gate note, S07, and the script's message.
- B12 `docs` demands a literal `Deploy: nothing`: applied. It requires the line of the T14FS06 report.
- B13 K1 cases in the shared world: applied. Cases 10 and 11 share one new describe with its own `createWorld(app)`, each independent; one world instead of two because K1 is near its cap.
- B14 = C4 (rule 11) the FABLE_OWED row: applied. Each brief names it as the one exception and why.

## C. Model, effort and cost

- C1 (MUST) see B1: applied.
- C2 (MUST) what the reviewer runs: applied. A "Reviewer" paragraph in the gate notes of S01 to S05; a source change forces a new full verify, none means no repeat.
- C3 (MUST) the review of S03 is too weak: applied. Opus at `high`, by an agent that did not see the work, with a section on isolation and hidden fields.
- C4 (MUST) FABLE_OWED rows for S03 and S04: applied (row text, "Owns", check `owed`).
- C5 (MUST) `pnpm test:legacy` never runs: applied in S02 and S05 (`timeout_s` 900; last run 149 s), alone on the test database.
- C6 K3 repeats in S02: applied. The builder does not run it; the gate check `compare` reads its row.
- C7 the wrong start readings: applied. The chain session takes K3 (`manual`) and K6 (`T14F-start`) on the unchanged code in this container; S02, S06, S07 and the plan refer to those rows.
- C8 cheap checks after expensive ones: applied in every step.
- C9 e2e and a11y share a check: applied, two checks (2,700 s and 900 s around the suites' unchanged caps).
- C10 a retry of S06 repeats the verify: applied, more strictly than proposed. The tree hash decides, for every step.
- C11 reading lists without a place: applied (line ranges, `awk` and `grep` commands, `>>` for appends).

Changed besides the briefs: T14FS03 depends on T14FS02 too (the form and the store's fill), and the plan has K5 and K7 as measures.
