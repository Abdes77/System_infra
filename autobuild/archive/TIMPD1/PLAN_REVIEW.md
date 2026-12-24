# Plan review, track TIMPD1

Two reviews of the plan of 22 December 2026: step design (with cost), and completeness and architecture. The second would have run on
fable and ran on opus (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"; line in `autobuild/FABLE_OWED.md`). "Contract" is
`autobuild/steps/TIMPD1-CONTRACT.md`.

## Round 1, step design

- S1 (must). `pnpm accept:run --only verify` dies at its 1,000 s cap on this container. **Done**: TIMPD1S06 runs `--only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`,
  the three phases and one full `pnpm verify` to its end; a `- TIMPD1S06: verify in the acceptance step:` line in DECISIONS is a gate check (T14US08 did the same).
- S2 (must). TIMPD1S06 lacked the check of the verify report. **Done**, with all eight test files.
- S3 (must). `protect` is off in review phases. **Done**: TIMPD1S01b compares TIMPD1S01's files, and TIMPD1S02 to S04 types.ts, fixtures, cases, suites, fixtures.test.ts and
  pure.test.ts, with the newest commit whose subject starts with the step's id and a colon (`<id>: <title>` after the build, `<id>: review` after the review; so it holds with and without one). Added files count too.
- S4 (must). TIMPD1S05 could remove lines from tests unseen. **Done**: every file of the test folder that lost a line since TIMPD1S04's closing commit must be named in a `- TIMPD1S05:` line.
- S5. A stale or red report could pass. **Done**: the exit code is saved beside the copy and must be 0; no file of the track may be newer than the start of vitest in that run (in TIMPD1S04 also `vitest.config.ts`).
- S6. Reviewers would repeat the full verify. **Done** (contract C1).
- S7. "Long tool timeout" said nothing usable. **Done**: the exact start and wait commands are in contract C1, tried here with a stand-in command.
- S8. One foreign flaky test would end a step. **Done**: up to three full runs, each red test listed; `Verify: exit 0` only for a run that exited 0.
- S9. Speed test beside the whole suite. **Done, on a condition**: the comment of `ALONE_FILES` admits only files measured to miss their target under load, and `docs/HOWTO.md` wants a recorded reason. So
  TIMPD1S04 adds the entry only when the full verify reads above 1,000 ms or red. `autobuild/CHAIN_D.md` difference 2 allows one line in a shared list; the gate refuses any other change of that file.
- S10. TIMPD1S01 was too large. **Done**: TIMPD1S01 (opus, high) and TIMPD1S01b (sonnet, high; review opus, high). All types stay in TIMPD1S01, the one file S02 to S04 share.
- S13. Three phases one after another. **Done**: one check runs `ensure`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side, prints and fails if any fails. These are the commands
  `tools/verify.mjs --only` runs after the same `ensure`; it differs only in emptying `.tmp/verify`. Tried: 115 s without turbo's cache, 84 s with it, all exit 0; a planted error in one file fails typecheck and lint.
- S14. "12 broken places" was a claim. **Done**: `autobuild/reports/TIMPD1S05.trials.json`, written by the script from vitest's output; the gate wants 12 different changes over the five files, each with a failing test that exists.
- S06's review goes to sonnet, medium. **Done**.

Not taken: TIMPD1S02 on a cheaper model (the spec, and there two people could become one); dropping TIMPD1S04's review (the spec).

## Round 1, completeness and architecture

- A1 (must). Two rows could still give one person's record away. **Done**: `one` becomes `several_rows` when the record is a free holder of any key of any other row; the case with r, p and s is in TIMPD1S01.
- A2 (must). "Certain" and "wrong" were loose. **Done**. One thing follows and is said in contract C7.5: one row and one record that share an `info@` address look like one person to any rule, so the fixtures
  put a shared address on at least two rows or two records.
- A3 (must). A web address with a query joined two profiles. **Done**: no key (contract C7.12), a case and near pairs. These near pairs have no key on both sides, a second exception to A13.
- A4 to A7. The model of KIMP51. **Done** in contract C6; the planner's throw-away trial was run again: 0 losses, 0 unexplained in 10,000 histories, also on first matches alone (720 refilled fields, the one
  exemption). Six wrong rules in place of four, all caught in the trial.
- A8. **Done**: `plan_changed` and `needs_new` left `judgeRun`; `quota_exceeded` was never in it. `many_questions` stays, because it is a count (D13 on this branch; the reviewed design does not list it).
- A9, A10, A11. **Done** (contract C7.5, C3 and C4; TIMPD1S06 passes on C7 points 3 to 8 and 12).
- A12. **Done**: `sameValue` comes from `@erp/settings-registry` (allowed for `packages/server`). `hashValue` is named and not used: not bound to project and field, and 3.6 s for a million hashes here against a target of 2 s for everything.
- A13. **Done**: `+44 7700 900` numbers are refused by `normalizePhoneKey` (checked); the other three ranges are accepted.
- A14. **Done**, with a planted text for each source.

## Checks of the plan

`node autobuild/ab.mjs validate`: no errors, no warnings. Every check parses. The new checks were tried in a throw-away clone or with dummy files in the tree (removed): each passes on right input and fails on wrong. Not run from this plan: the own-test
commands and `pnpm accept:run`.

Found while checking S1: `frozen:reviewed` fails in this container now, only because its clone is shallow ("no merge commit holds …"; T21A and T10DS06 met the same). In a throw-away clone with the full history it
passes. So TIMPD1S06's brief and gate run `git fetch -q --unshallow origin` first when the clone is shallow.
