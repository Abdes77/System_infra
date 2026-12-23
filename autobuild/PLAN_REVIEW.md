# TUI02: review of the plan

Round 1, 23 December 2026: three independent critics (A completeness, B step design, C cost), 43 findings. Each was checked against the code before it was worked in. Step ids are those of the new plan (25 steps). "Refused" always means only the part that is named.

## A. Completeness

- **A1** applied. `expandList` in `packages/permissions/src/vars.ts` lets a list variable stand in `in` only. Corrected in SPEC, TUI02-CONDITION, TUI02S02a and S02b; `hasAny` and `hasAll` are refused cases.
- **A2** applied, by its second way: `ExprEditor` shares only the lines (`ConditionLines`) and keeps its text view and its leaving out. `ConditionChange` gets no partial value, so a role can never read one.
- **A3** applied. New step TUI02S15a joins the three pages to TUI01's shell when main has it, else leaves a failing-on-merge test and the moves written out. `signin.ts` and `audit.ts` are free in it.
- **A4** applied. `ConditionNames` and `idsIn` are written out; the pages read units, people and record labels; no text may hold a UUID.
- **A5** applied. `ne` is not offered with a variable that may be empty; a stored one, or a negated group, shows and says that everybody without a unit is reached.
- **A6** applied. `none` carries the stored rule, `ruleOf` knows what an absent entry means, `export` writes `{ allow: false }` (TUI02S07a, S08a).
- **A7** applied. After a refused page save the hold is set again, after a discard the stored rule is shown; both tested (TUI02S07a).
- **A8** applied. TUI02S08b owns `VersionsSection.tsx` and says the refusals of a rollback in the same sentences.
- **A9** applied. TUI02S08b owns `OpenPageProvider.tsx`: no `printPage` for a type that may not be exported, a toast for a refusal. No markup of detail or calendar changes.
- **A10** applied. `effective.ts` stands on `rolesOf` and `toSchemaView` of `@erp/config` and `effectivePolicy`; at least 36 combinations, computed fields included.
- **A11** applied. "Copy this role's app" says before the copy which key is missing; nothing is stripped.
- **A12** applied. The sentence on preview roles is the one of `preview-tags.test.ts`.
- **A13** applied. `access.explain` marks each action with `condition: 'none' | 'lines' | 'other'`; TUI02S11 tests an empty `or` and `and`.
- **A14** applied, see B9.

## B. Step design

- **B1** applied. The gate of TUI02S18 runs the full `pnpm verify` with 3,600 s of its own; no suite limit changes.
- **B2** applied. The gate of TUI02S18 runs `accept:run --only test:e2e,test:a11y --strict`; `seconds` refuses a reading older than the code or with fewer passed tests than main's plus the added ones.
- **B3** applied. TUI02S16's gate runs the whole `pnpm test:e2e`, TUI02S17's too when code changed.
- **B4** applied. TUI02S16 may repair this track's server files and runs their procedure and isolation tests.
- **B5** applied. TUI02S08a and S08b. Different from the proposal: the Export button went with the refusals (C5 proposes that), because PDF and CSV are one question; S08b follows S08a, since both edit `RolesEditor.tsx`.
- **B6** applied. `report` reads the log of the verify run: exit 0, tests passed, newer than the changed code; a reviewer who changed code proves it again.
- **B7** applied. Section 8 of the design file has a general recipe for a command over ten minutes; TUI02S18 names it.
- **B8** applied. `tui02-checks moved` compares titles and counts assertions and scans with main; the gate of TUI02S01 seeds twice.
- **B9** applied. 44 s for the moved files (182 s before) and 173 s for the new ones, at most 220 s together; `budget` adds up Playwright's JSON report in the gates of TUI02S01, S09 and S16.
- **B10** applied: brief and gate name the same number, in kB over main's reading, and TUI02S08b measures. Refused for TUI02S06, S07a, S07b and S08a: they change only `packages/builder`, a lazy chunk the shell never loads; TUI02S09 measures the sum.
- **B11** applied. The gate takes the pictures itself into `.tmp/gate-pictures`, or into the stored folder in TUI02S16 and S17.
- **B12** applied. No brief expects BLOCKED. Different from the proposal: an engine fault is repaired in TUI02S10 or S17, which own those files for a proven fault, and the review on Fable reads it first; no extra repair step.
- **B13** applied. TUI02S13 and S14 depend on TUI02S04b only.
- **B14** applied. Both files are under Owns of TUI02S05; its gate runs `packages/server/test/billing`.
- **B15** applied. TUI02S09 asserts at most 3 acts; `tools/perf/access-viewers.ts` has an owner, runs in the gate of TUI02S10 and again in S18.

## C. Cost

- **C1** applied. TUI02S17 is built on Opus at high and reviewed on Fable at high over the whole track, with a section "For the reviewer" and the 70 % fallback in `why`.
- **C2** applied through the log (B6). Refused: the proof by `.tmp/verify/vitest.json`, because every `node tools/verify.mjs --only …` empties that folder, and the gate and the builder run three of them.
- **C3** applied, both ways: `kpi` reads the verdict and wants a missed one under `Not met:`, `requirements` wants a file for each requirement, and TUI02S18 has an Opus review.
- **C4** applied. TUI02S02a (Opus, cases and tests) and S02b (Sonnet, functions; the tests are protected).
- **C5** applied. See B5.
- **C6** applied. TUI02S07a and S07b.
- **C7** applied. TUI02S04a and S04b; S06 and S07b depend on S04b.
- **C8** applied. TUI02S12a and S12b.
- **C9** applied. TUI02S10 is reviewed on Opus; S10 and S05 come first in the review of TUI02S17.
- **C10** applied. `fable` is not in `models`; the replan after TUI02S16 adds it (moment and commands in the plan's `notes`), and the gate of TUI02S18 refuses a track in which neither the review nor its line in `autobuild/FABLE_OWED.md` exists. `ab.mjs` allows it: after an `integrate` step passes it answers `milestone_closed` and issues nothing, so no step is in progress.
- **C11** applied. Section 8, "For the reviewer", and one line in every brief.
- **C12** applied. TUI02S19 runs no full verify, nor does its reviewer.
- **C13** applied. Line ranges for the mock-ups, exact diff commands with `--stat` first, the later briefs only in three sections, the named sections of the design file.
- **C14** applied. TUI02S15 has no review of its own, TUI02S16 reads its diff in full; polls of at most 240 s.

## Why each split

- **S02**: writing the cases needs judgment, building against them does not, and whoever builds should not write the proof.
- **S04**: the lookup touches caching and the device copy in two packages; the widgets follow an exemplar.
- **S07**: the loss-free round trip and the hold can give away access; the choices on screen stand on them.
- **S08**: two unrelated results, one inside the builder, one across four packages.
- **S12**: a list page of one app, and an optional way through three packages.

## Warnings of `ab.mjs validate`

- "the last step should be kind accept": kept. `autobuild/CHAIN.md` lets the documents follow the acceptance, because they repeat its readings; TUI02S19 changes no code and its gate protects `apps`, `packages` and `e2e`.
- "milestone M1 has 4 steps but no integrate step": kept. All four stand one after another; three of them build one component, and TUI02S03's gate runs every test of `packages/builder` over it. TUI02S09 integrates M1 and M2 together.
