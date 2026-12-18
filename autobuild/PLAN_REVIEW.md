# Plan review of track TVSP2

18 December 2026. Three read-only critics, in parallel, on Opus at high (the completeness critic
would be Fable; Fable is paused by the owner, so it ran on Opus, `autobuild/CHAIN.md`; one line
owed in the trunk's `autobuild/FABLE_OWED.md` at closing): completeness and architecture (15
findings), step design (15), model, effort and cost (12). One round; the findings below were sent
to the planning agent, which applied them and re-validated the plan
(`node autobuild/ab.mjs validate`: valid, 9 steps, 0 errors, 1 warning).

## Applied

- The baseline commit check of the measuring step accepts a commit that descends from the plan
  commit and differs from it only under `autobuild/` (the run's own start commits come between).
- Harness and verify-selftest checks: `timeout_s` 3,600 as in TVSP. These are hang guards on the
  check commands, not owner limits: `verify_timeout_s` stays 1,000, every `pnpm verify` check
  stays 1,000 s, every test keeps its own time limit.
- Decoupled: the harness option `--limit-ms` is a small step of its own (TVSP2S02); the slowest-
  files step and the scheduling step depend on the measurement and the harness, not on the
  repair of the three tests seen failing on GitHub, so one test whose cause cannot be repaired
  does not stop the rest.
- request-path: its cause is in `apps/client/server/index.ts` (the server is imported and built
  before the role check). That one file may change, behaviour-identical, in TVSP2S03; TVSP2S04 is
  the independent review of it by an agent that did not see the work, on Opus at high (owed to
  Fable), with K1 and K2 gates. Moving a case's work into a hook to get under the case limit is
  not a repair (all briefs and review focuses).
- Every step is `skip_verify`; whole verify is gated explicitly, on a clean database, at 1,000 s:
  `tools/verify.mjs --only test` in TVSP2S06, `pnpm verify` in TVSP2S07, the three acceptance runs
  in TVSP2S08.
- Bounds count log files across attempts (a retry deletes the report): TVSP2S06 at most 8 whole
  runs, TVSP2S07 at most 8 runs and 10 files; each run is matched to its log and, in TVSP2S07, to
  the tree it ran on; a run after no change does not count toward the bound except one rerun of a
  failed run.
- Reviewers run only the changed files and the count compare, fix correctness only, change no
  scheduling lever, and clean the database last; the gate runs the long suites.
- The acceptance step runs only what its rows need; a report check matches each KVSP1 row to its
  run log and its verdict to the 850 s target. Its gate adds `frozen:reviewed`,
  `e2e-gate:reviewed` and the vitest-based acceptance suites.
- Guards: package.json scripts other than `test` and `verify` unchanged; the scheduling section
  of `vitest.config.ts` fixed after TVSP2S06; K1/K2 coverage counts never drop; `waitFor`/`poll`
  deadlines counted by `loosening.mjs`; rescue-ready step ids in the checks.
- Test-only steps get `test:legacy` and `test:split`; tests over 3.5 s in the measurement go
  first in the slowest-files batch.
- The documents step adds the `views-resolve` row `tools/checks/report.mjs` asks for, from a run
  of that suite, and the closing instruction for GitHub's verify reading (or "not measured:
  GitHub started no jobs").

## Not applied

- Splitting the scheduling step in two: it is bounded (8 runs) instead, to avoid another long
  gate.

## Validator warning

"The last step should be kind accept": the documents step comes after the acceptance run, as
`autobuild/CHAIN.md` step 3 orders. No separate harden step beyond TVSP2S04: the track changes
test tooling and test files; the one product file is reviewed independently there.

## Rescue

A rescue replan runs on Opus at high (Fable paused).
