# Plan review, track TADN

Three critics (completeness, step design, cost) read the plan on 21 December 2026. One round; the
findings as the track session passed them on, each with what was done.

Standing answers:

- `models` ends at opus, so "the strongest model" in `autobuild/ORCHESTRATOR.md` (attempts 3 and 4, rescue,
  third review) means **opus** here. No step would have run on Fable: the track changes no isolation,
  sign-in, permission or money limit. `autobuild/FABLE_OWED.md` gets no line.
- The one warning of `validate` ("the last step should be kind accept"): the spec puts the documents after the
  acceptance, because they report its readings.
- `main` is merged only after TADNS10. The closing moves only `TADN*` files; the other tracks' reports in
  `autobuild/reports` and `autobuild/reviews` stay where they are.

## Gate and cost

1. Applied: `models` is `["haiku", "sonnet", "opus"]`.
2. Applied: no test shards in TADNS09's gate; the builder's full `pnpm verify` with its proof is the
   acceptance's full run. "Two halves" is gone from TADNS09, TADNS10.
3. Applied: no full verify in TADNS02, TADNS02b and TADNS10; TADNS10 runs `--only check`. It departs from the
   letter of CLAUDE.md ("Run `pnpm verify` before you report a step") for those three steps, as T14U did in
   its test, harden and docs steps. The full run follows in TADNS03 and at closing. The contract
   (section 6) says so to the builders.
4. Applied: contract section 6, "Reviewers".
5. Applied: `tadn-checks.mjs proof <id>` writes `autobuild/reports/<id>.verify.json` (start, counts, hash of the
   package and the five shared files). It refuses a run that failed, is not full, or started before the last
   change of a hashed file. `report` compares the hash with the tree. In the review phase (read from
   `autobuild/state.json`) a changed package passes with `proof <id> --amend`, which runs the package's tests and
   adds the new hash; a changed shared file, or a generated or timed test in TADNS06 to TADNS08, needs the full
   run again. A builder cannot amend. If the reviewer's changes are dropped, the next reviewer amends.
6. Applied: both files are in `protect` of every step (builders), and `files` reports every change under
   `autobuild/` except `reports/TADN*`, `state.json`, `kpi.json` and `failed/` (where `ab.mjs` saves patches). Other
   files the track session edits (`plan.json`, briefs, this file) must be committed before the next step
   is issued; `ab.mjs replan` does that.
7. Applied: contract section 6, last paragraph.
8. Applied: "one unwrapped line"; the text checks stand first in the gate of TADNS09, and `files` and `report` first
   in every gate; the deleted-files check excludes the archive only; no brief moves a report.

## Steps

9. Applied: TADNS04 is joined to TADNS03, no review; TADNS08 reads the three files line by line and reports it.
10. Applied: TADNS02 and TADNS02b; `cases` takes function names; both reviewers calculate by hand first.
11. Applied: review of TADNS01 at high; `tools/checks/pins.mjs` in the brief, the allowed paths, the `package` check
    and the spec. `pins.mjs` is one more shared list than design 13.3 names; without the line `pnpm check`
    refuses the catalog entry. TADB, TADK and TADY need the same for their packages. Repairs of `check.ts`,
    `day.ts` and `number.ts`: table in contract section 4.
12. Applied: the same table; labels `Corrected:` (gated in TADNS02, TADNS02b, TADNS03, TADNS05 to TADNS07) and `Finds:`
    (TADNS07, TADNS08). New cases of TADNS07 go to `test/finds.test.ts`, because `test/cases` stays frozen. What
    remains: a frozen case that contradicts the spec ends in BLOCKED with the right case as text, because
    right code cannot pass it and the finding itself keeps the files frozen; the track session replans.
13. Applied: TADNS08 opus high, review opus medium; its brief names the protected files.
14. Applied: `tadn-checks.mjs rows <function>` prints the rows as object literals.

## Correctness

15. Applied in the spec (Q41.208, with the border row), contract section 2 point 7, both briefs and the reference.
    Checked: 0.010086 against round6(0.7 × 0.014408) = 0.010086, z = −3.808041, tired.
16. Applied. Checked: the library's sum differs from the spec's loop by at most 5e-11 for λ from 0.1 to 10^5.
    `null` means "not checked"; TADNS07 fails below 1,000 of 1,000 compared, 990 for `waste` and `fatigue`.
17. Applied in the spec, TADNS06 and TADNS02b.
18. Applied: both rows, the entry in "Decisions taken by default", the line for TADP in TADNS10. Checked: 1600
    gives 800 and 800, 1599 gives 1200 and 399.
19. Applied: `tests` looks up every case name in both environments; `cases` compares arguments and results and
    counts the refusal paths (a path the contract names twice needs two cases); `round6` runs in TADNS01,
    TADNS08 and TADNS09.
20. Applied: contract section 3.
21. Applied: ten blocks of 1,000 cases, nine digests each; one test per block and run. This also changes the
    golden file's shape in the spec (Q41.210).

Declined: none. Beyond the findings: the spec's step outline and its paragraph on gates were brought in line.

## Trial of the gate script

Run in a scratch copy of the repository with a throw-away package, not in this checkout. All 102 rows
of the spec and one refusal per path (227 cases) pass, also under vitest in both environments (454 tests).
Seen to fail as they should: a changed expected value, a missing or unknown path, a case that is not run, a
missing label, an edit after the verify, an amended proof by a builder, a reviewer's change to a shared file or
to `golden-run.ts`, a change to the spec, the script, a frozen case or another track's report. A reviewer's
small edit passes after `--amend`. The verify runs in that trial were stand-in reports, not real runs.
`docs` was only seen to fail on missing documents.
