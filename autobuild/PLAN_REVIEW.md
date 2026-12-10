# Plan review notes, track TK3

- Warning "no step of kind harden": this is a three-step repair track of one KPI; it adds no
  surface, procedure or data access. If TK3S02 reaches tenant isolation, sign-in or permissions,
  its opus-high review is the independent review and K1/K2 run in its gate.
- No step runs on `fable` (owner, 9 December 2026); the spec's outline needs none. Models and
  efforts follow the spec's outline: TK3S01 opus/high, TK3S02 opus/medium, TK3S03 sonnet/medium.
- `autobuild/steps/tk3-check.mjs` holds the track's checks: report-only scope (`owned`), the
  prohibitions of QK3.2 (`guard`: target constants and text, data-set constants, `schemaOf`,
  `k3-run.ts` and `k3-ready.mjs` unchanged since the plan commit, KPI_LOG only appended, no
  "not measured" row), the completeness of TK3S01's table (`bisect`), the five-run series and its
  proof against the tool's own KPI_LOG rows and the K3 code of the tree (`series`, `proof`), one
  more official run in the gate (`confirm`), K4 only when a migration or online step is added
  (`k4-if-migration`), and the BUILD_REPORT edits (`docs`). Smoke-tested on this tree and in a
  scratch worktree (proof and docs pass on matching data and fail on a changed row or line).
- The gate's `confirm` run leaves its own K3 row (tag `<step>-gate`) and reading, as every
  official run does; the TK3S03 proof counts only rows tagged `TK3S03`.
- Migration numbering: part 0's block (`0008` is the lowest number free in both folders); a
  migration needing a later part's table is numbered in that part's block with the reason in
  `docs/DECISIONS.md` (TK3S02 brief), because migrations apply in name order.
