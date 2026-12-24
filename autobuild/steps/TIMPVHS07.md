# TIMPVHS07 · Hardening: mutants, more generated settings, repairs

## Outcome

An agent that saw none of the work has put faults into it. Every fault is caught by a test, or gets one; what gave way is repaired.

The isolation reading of the whole is **not** this step: an independent reviewer does it beside you (autobuild/reviews/TIMPVH-fable-brief.md) and writes
`autobuild/reviews/TIMPVH-fable-review.md`. Do not read, wait for or change that file; its findings are S07b.

## Read, in this order

1. autobuild/SPEC.md (Q40.220 to Q40.229 and "Changes to the design"); docs/design/part-40-sources.md section 6
2. the change: `git diff $(git merge-base origin/main HEAD) -- packages`; packages/server/test/connectors/account-cases.ts and the tests of the cases
3. only after the mutants: the reports of S02 to S06

## Owns

- the files S02 to S06 own, for repairs only; the new test files of those steps and `account-cases.ts`, for added cases
- docs/DECISIONS.md: `- TIMPVHS07: ...`; autobuild/reports/TIMPVHS07.md

## Do not change

Every test that is in `main`, the fixtures of S01, contracts, migrations, `packages/egress`, `packages/db`, advertising. A case is never removed or weakened. A
repair that needs one of these is `STATUS: BLOCKED` with the evidence.

## Interfaces

**Mutants.** Put each fault in, run the track's tests, name the test that fails, take it out again; one line `Mutant M<n>:` each. One no test catches gets a test. The
reviewer beside you reads committed code (`git show`), so your faults do not reach it; none is left in the tree at the end.

- M1 a choice looked up with `in`. M2 the check of the resulting host left out, the pattern trusted. M3 `policyFor` with the `oauth` host or a wildcard.
- M4 the finish without the comparison of the sealed hosts. M5 `storeTokens` without the host check. M6 `openTokens` and `prepare` without theirs.
- M7 the OAuth policy read from the filled URL, with a wrong fill. M8 the sealed `connector` not compared.
- M9 `updateConnection` keeps the OAuth row when the client changes. M10 the refresh with the client read before the lease.
- M11 the client secret handed to `build` or the gate. M12 a platform value not cleaned from the answer. M13 `{{secret:` looked for only in top-level texts of the input.
- M14 the platform's client allowed at a typed host. M15 `sources` not checked. M16 the check for the platform's own hosts on `api` only.

**Generated settings.** Run `settingsFrom` with at least 20 other seeds and 5,000 settings each through the checks of H19 and O10 (a loop of your own, not
committed). A seed that finds something becomes a case. Report line `Settings tried:` with the numbers.

**Hardening.** Look for what the cases do not try: two updates at once with a refresh, a start and a move at once, a connection disabled in between, an answer with
the wrong content type at the token address, a redirect of the token address, very long names. Then the lines `Findings:` (weight, place, repair, test), `Known limits:`
and `Open at high: 0`.

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, only if you changed a file under `packages/*/src`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It takes up to 32 minutes; wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS07.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS07.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the track's seven test files: the command in the briefs of S02 to S06, with your files.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- sixteen mutants are in the report, each with the test that catches it
- the generated settings found no host outside the constants, or what they found is repaired
- every finding of high weight is repaired with a test; `Open at high: 0`
- all 67 cases pass, no test skipped, every test of `main` unchanged
- the change holds only files of this track
- a `- TIMPVHS07:` line (what was repaired, or that nothing was)
- the three phases; one full verify if product code changed

## Review

Opus at high, by an agent that did not see the work: it repeats four mutants of its choice and reads each repair.

## Out of scope

The nine questions of the independent review, new members or features, taste, the documents, acceptance readings.
