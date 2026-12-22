# TADPS14 · [after TADS] Isolation and attack
Mark: after TADS. It needs the whole track on TADS's merged code.

Requirements: Q41.1301, Q41.1304, Q41.1330. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1301 Q41.1304 Q41.1330`

## Outcome

Every procedure, job, table and function of the track has its place in the isolation suites, and an agent that did not build it
has tried to get past the pace, the guard and the tenant's border.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1301, Q41.1304 to Q41.1306, Q41.1329, Q41.1330
- packages/server/test/advertising/policies/cases/attacks.json
- packages/server/src/advertising/policies/, packages/server/src/advertising/pace.ts, the changed places in
  packages/server/src/advertising/{changes,sync,plans}/ (`git log --oneline --grep '^TADPS'`)
- packages/server/test/isolation-inputs/ and isolation-jobs/: the files of TADS; docs/THREAT_MODEL.md, the section of TADS

## Owns

- packages/server/test/isolation-inputs/advertising-tadp.ts; packages/server/test/isolation-jobs/advertising-tadp.ts (made by
  TADPS10b: added to)
- packages/server/test/advertising/policies/attack.test.ts, packages/server/test/advertising/policies/cases/attacks.json (added
  cases only)
- docs/THREAT_MODEL.md: a section of this track
- any file of the track, to mend a defect with a test
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- A gate, a bound or a test, made weaker; a present case.
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- At least ten new attacks beside the list, each tried on the running code: orders of claims, launches and undos; end days;
  reconnected accounts; several plans; two tenants with one external id; a rule set that passes the check and defeats a rule;
  figures of 10^12, of 0, with holes; a job payload with another tenant's id; text in ids and words.
- Q41.1301: a test reads the names of all parameters, columns, procedure inputs and variables of the track and finds none for the
  pace.
- Q41.1330, "no procedure of a tenant page, no block, no bundle and no middleware changes": the gate's `scope` proves it from git;
  name the changed files of the track in the report. No test may read git history.
- The report ends with `Plan changes needed:` for TADPS15 to TADPS16b, or "none": the orchestrator stops here to have the owed
  Fable reviews done.
- A defect is mended at its cause, with the attack as a test; one in TADS's or TADK's own code is a finding in
  `autobuild/FINDINGS.md` and, when money can be lost, `STATUS: BLOCKED`.

## Done when

- `attacks --all` passes: every case is run
- the report lists each new attack with what happened
- `proof K1` and `proof K2` pass
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/attack.test.ts
  packages/server/test/advertising packages/server/test/isolation/jobs.test.ts` passes, and so do `node
  autobuild/steps/tadp-checks.mjs proof K1`, `node autobuild/steps/tadp-checks.mjs proof K2`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --all` exit 0; the report has the lines `Rule 14:`, `Provides:`, `Plan changes needed:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS14` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- The review of the whole (TADPS15).

## Review

By an agent that did not see the work, on Opus at high effort. Write five attacks before you read the report. A reviewer does not
run the full `pnpm verify` (contract section 1).
