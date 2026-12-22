# Plan review, track TADL

Written by the planning agent. `node autobuild/ab.mjs validate`: 17 steps, no errors, no warnings.
Beside the briefs lie `autobuild/steps/TADL-contract.md` (what every step shares) and
`autobuild/steps/tadl-checks.mjs` (the gate's checks, protected in every step).

## Before the critics

- A full `pnpm verify` took 1,525 s on this container (22 December 2026), so the 1,000 s gate cannot run it:
  gates follow `autobuild/CHAIN_C.md` difference 8. TADLS15's gate runs `pnpm accept:run --only
  check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` in place of the spec's `verify,check:selftest`, and asks for the
  builder's full run (as T14U did). No limit is raised, no test removed.
- `maxResults`: `autobuild/CHAIN_E.md` difference 11 wins over the spec's 250. The planner's estimate is 826 bytes for the
  greatest entry, 317 fit, so 300; TADLS12 measures it.
- Q41.1007 calls every id but two "digits"; an image's id is not (LinkedIn's sample `C4E10AQFoyyAjHPMQuQ`).
- Q41.1026 asks for fixtures in a commit of their own. A step is one commit, so TADLS03 and TADLS03b are such commits, and the
  other steps list the SHA-256 of their fixtures in the report before any code.
- The spec puts `41-TADL-2` beside line 41-6; LinkedIn's line is 41-9 today.

## Findings of the three critics (one round)

1. Applied. `models` is haiku, sonnet, opus. This departs from "the four tiers": the retry ladder raises an opus step to
   the next tier at the third attempt, which would start `fable` against "Fable reviews wait for the owner"
   (`autobuild/CHAIN.md`). `max_attempts` stays 4.
2. Applied. The full run is the builder's only, in every brief and in contract section 1; TADLS15's reviewer does not run K6.
3. Applied. The "Review:" line stands in TADLS01, 03, 03b, 05, 07, 07b and 08 to 13; TADLS03 and 03b name their pages.
4. Applied. TADLS01 stays one step: it writes one document whose parts depend on each other, and saving and filtering the pages
   keeps its context small.
5. Applied through 17: `findTargets` and Q41.1014 are in the new TADLS07, not in 05, because they share the table of facets
   with the targeting.
6. Applied. Reviews of TADLS02 and TADLS13 are opus, high.
7. Applied. No later search; TADLS04, 07, 11 and 12 name rows of TADLS01's table. The locale row moved with the locale table to 07.
8. Applied.
9. Applied. `test/operations.ts` is protected too. TADLS03 must therefore build a harness that takes every later case.
10. Applied: table in contract section 3, `test/operations.ts`, `surface.test.ts`, the `notes` and `kad14` checks.
11. Applied (contract section 5, TADLS03, TADLS08).
12. Applied: TADLS01, 04, 07, 07b, 08, 09, 11, 12, 14 and contract sections 2, 4 and 5. The three measurement files are needed:
    `pnpm kpi:k6` writes `autobuild/kpi.json` and `docs/KPI_LOG.md`, `pnpm accept:run` writes `docs/acceptance/suites.json`.
13. Applied. 07 needs 06, 07b needs 03b and 07, 08 needs 07b.
14. Applied, with one difference: `save` runs `pnpm verify` itself instead of being told how it ended, so exit and time are
    measured, not typed. It hashes the code before and after, and refuses when it changed meanwhile. In the review gate only
    (`autobuild/state.json` says so) a changed hash passes when the review report has `Changed after the full run:` and names
    every changed file; the check prints them as not covered. The next step's full run covers them, and TADLS15's at the end.
15. Applied.
16. Applied.
17. Applied: TADLS03b (fixtures of the two creates) and TADLS07b (bids and the two creates). The spec's 15 steps are 17.
18. Applied.
19. Applied. The check `clean` does the grep and the comparison with `origin/main`, and fails when `origin/main` or a common
    commit is missing. The shallow test is the first check of TADLS15.
20. Applied. The three facts stand on lines of their own (`page:`, `read:`, `confirmed:`).

Every command of `tadl-checks.mjs` was run in a throw-away clone with a stand-in package, passing and failing cases, with real
vitest runs; `save` was tried with a stand-in for `pnpm verify` (exit 0, exit 1, a file changed meanwhile), not with a real one.
