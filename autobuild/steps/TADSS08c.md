# TADSS08c · Simulated platform: Meta and its cap

- Mark: needs TADK and TADH. Exactly: as TADSS08a. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
  specs") first; the merged code wins over this brief.
- Requirements: Q41.1190. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1190`

## Outcome

The simulator also behaves like Meta: end days on ad sets, budgets read back rounded, limits of one object, and an account cap that
stops spending, restarts its count and lags.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/test/advertising/sim/ (TADSS08a)
- docs/ARCHITECTURE.md: "Wire: Meta"; packages/ads-wire-meta/src/notes.ts
- `git show origin/claude/specs-bindings:autobuild/specs/TADF2/SPEC.md`: the requirements on the account cap (`grep -n "cap"`)

## Owns

- packages/server/test/advertising/sim/{meta,meta-cap}.ts and their tests; additions to the frame

## Do not change

- The tests of TADSS08a. No file of a real wire is imported.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Meta: end day per ad set; pictures as bytes; budgets read back lower by less than one whole unit; `cap: null` until a cap is set,
  and what was spent told only beside a cap; the errors 613/1487632 and 613/4841018 for one object as class `rate`; 100/1487534 "too
  much data".
- For Part A: at Meta an ad set without an end added by a person, one archived between two runs, a `stop_time` that says something
  else than the ad sets.
- **The account cap** (`meta-cap.ts`), each trait switchable: spending of the whole account stops at the cap, counted at level
  `account`; a cap below what is spent is refused; the count of what was spent restarts, at the first cap, late, or on the 1st of
  the month; for a while after a change a read still answers the old cap; the eleventh change of a day is refused; a prepaid
  account, whose balance ends the spending before the cap.
- The truth (`spent`) is never touched by a restart of the count: a test of the server that trusts the platform's count must fail
  here.

## Done when

- `meta.test.ts`, `meta-cap.test.ts`: one test per trait, on and off
- a cap of 100 with 90 spent and a greedy hour: the truth ends at 100, not above; after a restart of the count it can reach 190, and
  the test says so
- the tests of TADSS08a pass unchanged
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/sim/meta.test.ts
  packages/server/test/advertising/sim/meta-cap.test.ts packages/server/test/advertising/sim/frame.test.ts
  packages/server/test/advertising/sim/google.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS08c` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS08c` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Microsoft, TikTok, LinkedIn (TADSS08b); product code.

## Review

By an agent that did not see the work, on Opus at high effort. Where is the simulator kinder than the notes of Meta say? Make it as
hard. A reviewer does not run the full `pnpm verify` (contract section 1).
