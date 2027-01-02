# TWS3S21 · The origins measured and attacked, and the end (waits for TADI)

**Follow-up track TWS3B** (`SPEC.md` beside this brief), after TWS3S20. The brief as TWS3 planned it, corrected to the code TWS3 built: `tools/kpi/sites/kws11.mjs` knows the part `consent` alone and refuses `--part origins` (to be added, with `parts`, the reading and the target).

## Outcome

KWS11 also proves that no origin says more than the person did; the way from a visit to a person's origin was attacked by somebody who did not build it; the documents say that it is there, and the track is ready to close.

## Read

- the spec of track TWS3 as built (`autobuild/archive/TWS3/SPEC.md`, as in TWS3S20): KWS11 part `origins`, Q45.308, Q45.309, "Independent review", "Closing without TADI"; the diff of S20
- tools/kpi/sites/kws11.mjs and its files; packages/server/src/sites/consent/origin.ts; packages/server/src/origins/ record.ts, read.ts
- docs/ARCHITECTURE.md, "Consent and visits (track TWS3)"; docs/BUILD_REPORT.md

## Owns

- tools/kpi/sites/kws11*.ts, kws11.mjs (the part `origins`), tools/kpi/test/sites-consent.test.ts (its small run); packages/server/test/sites/consent/attack.test.ts (cases of the origins); repairs in files of this track, each with a case
- docs/ARCHITECTURE.md ("Consent and visits (track TWS3)", its last part), HOWTO.md, BUILD_REPORT.md ("What waits for TADI"), THREAT_MODEL.md ("Consent and visits on websites"), docs/HUMAN_TODO.md (12.TWS3-1: what now reaches advertising), docs/DECISIONS.md (end), docs/acceptance, docs/KPI_LOG.md, autobuild/kpi.json (commands)

## Interfaces

1. **The part `origins`**: the histories of S15 with the job of the origin run, killed and doubled among them, with the withdrawal at each of its statements, the retry off. Counted from the table of the origins and the audit log: 0 `granted` without a yes to advertising that still stands, 0 `granted` for the basis `not_asked`, 0 click ids, landings or referrers beside `denied`, 0 deadlocks. Four planted faults, each found. Without `--part` both parts run.
2. **The questions**, each with a case or a proof: can an origin say `granted` for somebody who refused, was not asked, or is gone? Can it land on another person's record, another company's, or a record the job may not know? What does a withdrawal leave in the origins, their events and the job's payloads? Does a restore, an erasure or a deleted record bring back or leave behind something of the visit? What does the origin tell a member who may not see the lead?
3. The documents change only where TADI's arrival made a sentence untrue.

## Done when

- `pnpm test tools/kpi/test/sites-consent.test.ts packages/server/test/sites packages/server/test/origins packages/server/test/isolation` passes; `KWS_STEP=TWS3S21 node tools/kpi/sites.mjs --only KWS11 --gate` exits 0 with both parts named in the reading.
- `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/owner-docs.mjs`, `node tools/checks/report.mjs --extras` exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the report has `Deploy:`, `Deleted files:` and `For the chain session:` at the start of lines.

## For the reviewer

You are the second, small independent review on Fable: the origins only, the questions of item 2 (whose record, whose company, whose consent). You saw none of the work. Ask them anew from the code; repair with a case. Then read the few changed lines of the documents against the code. The measurement was tried by its planted faults: plant one of your own and leave it at that. Above 70 % of the week's Fable usage the orchestrator has this done on Opus and writes the line into autobuild/FABLE_OWED.md.

## Out of scope

What S17 has reviewed and nobody has changed since; what a platform is told (TADC); new features.

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. Other tracks are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of the report TWS3S01.md of track TWS3 names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S21: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/archive/TWS3/handoff/after-review.sh TWS3S21`. **Neither builder nor reviewer runs these or writes their line `Verify: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm verify`
  - `KWS_STEP=TWS3S21 node tools/kpi/sites.mjs --only KWS11 --gate`
  - `pnpm kpi:k1 --gate`
  - `pnpm kpi:k2 --gate`

Besides, the browser suite: GitHub's three browser jobs on this very code, or `pnpm test:e2e` alone on the machine; its line `Browser suite: …, code <hash>` is written by the orchestrator.
