# TADCS15 · Isolation and hardening

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: read docs/DECISIONS.md,
  "TADC: names that differ from the spec", first; the merged code wins over this brief. A behaviour that is missing: `STATUS:
  BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1733, Q41.1728. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1733 Q41.1728`

## Outcome

Every procedure, job and platform function of the track has its isolation case, every attack case is run, at least twelve new
attacks were tried, and each defect is mended where it arises.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4` (of `autobuild/steps/TADC-common.md`;
  "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1733, Q41.1728
- all of `packages/server/src/advertising/results/`; `packages/server/src/advertising/jobs.ts`
- `packages/server/test/isolation-jobs/README.md`, `packages/server/test/isolation-inputs/types.ts` and TADI's two files there
- docs/design/part-41.md lines 921 to 956; docs/THREAT_MODEL.md, the sections of advertising

## Owns

- `packages/server/test/isolation-inputs/advertising-tadc.ts`
- `packages/server/test/isolation-jobs/advertising-tadc.ts`
- `packages/server/test/isolation-inputs/platform-api.ts`
- `packages/server/test/advertising/results/attacks-added/*.json`
- `packages/server/test/advertising/results/*.ts`
- `packages/server/src/advertising/results/*.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/permissions/test/matrix/*`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- Isolation: the inputs of every procedure with another tenant's type, role, account, target, result, record id; every job of
  the track with tenant A and an id of B: the scan, the consent job, the send job, the clean job, the daily slice.
- `attacks-added/`: at least 12 cases of your own (group and form as in `attacks/`, `step` = `TADCS15`), written **before** you
  look whether they succeed. Start where two tracks meet: an account that TADM moves; TADI's clean and ours; a tenant restore
  between claim and record; a tenant deleted while a target is made; a tie that names a campaign of another account of the
  tenant; the feature granted twice in a day; a published configuration that changes the lead type; a clock that jumps.
- Read what leaves the process: every log line, event, audit row, alarm and error of a run with a person of known data, searched
  for the data in five spellings and for every hash.
- A defect is mended at its cause, never in the check; the report names each under `Defects:` with file, cause, case. The frozen
  files (attack cases, oracle, `planted.json`) stay as they are.

## Done when

- every attack case is run (`attacks --all`), the moved ones too
- the added cases pass, and each found defect has its case
- K1 and K2 pass with the new inputs
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results packages/server/test/isolation`, `node autobuild/steps/tadc-checks.mjs attacks
  --all`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node autobuild/steps/tadc-checks.mjs attacks TADCS15`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS15`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, `Defects:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1),
  never by you**

## Out of scope

- The measurements (TADCS16a, 16b, 17a).

## Review

By an agent that did not see the work, on Opus at high effort. Take the three most dangerous sentences of the spec (a "no" of
the same person; one place for both results; a row in question) and try to break each in a way no case names. Do not run the
full `pnpm verify` (section 1).
