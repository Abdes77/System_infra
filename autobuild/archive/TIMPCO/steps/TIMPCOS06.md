# TIMPCOS06 · Acceptance and documents

## Outcome

The track is shown whole by one full run and its measurements, the documents say what was built, and the report holds
the text of the "ready" message. No product code changes.

## Read

- autobuild/SPEC.md; the reports and reviews TIMPCOS01 to TIMPCOS05
- autobuild/CHAIN_C.md differences 5, 8, 9; autobuild/CHAIN_D.md differences 1 to 6
- packages/records/src/store/owner.ts; docs/contracts/records.md §6.17
- docs/ARCHITECTURE.md section 5 "Write path, audit, outbox" and 6 "Records and expressions"; the last section of
  docs/BUILD_REPORT.md (its form); the last three sections of docs/HOWTO.md (their form)

## Owns

- docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md, docs/DECISIONS.md: added text only
- autobuild/FINDINGS.md: added lines only
- docs/KPI_LOG.md, docs/acceptance/suites.json, autobuild/kpi.json: as the tools write them

## Do not change

- packages, apps, templates, tools, docs/contracts. A defect found here: `STATUS: BLOCKED` with the exact failure.

## Interfaces

**Documents.**
- ARCHITECTURE, in section 6 at its end, a part `### Handing a record to another owner (track TIMPCO)`: `setRecordOwner`
  in `store/owner.ts`, who may call it (made **and** owns it, plus the `update` rule on both rows), why nobody else,
  what it writes (`record.owner`, `record.updated`, history), that it is no member of the store and applies
  `effectivePolicy` and forgets the totals itself, that nothing calls it yet and `callers.test.ts` pins that. Point to
  records.md §6.17; do not copy it.
- HOWTO, a new last section `## Give a record another owner`: when to use it, a short example that typechecks against the
  real signature, the errors, compare the owner first, the caller checks that the new owner is a member, and what a new caller
  needs (a line in the list of `callers.test.ts`, a clause, an independent review).
- BUILD_REPORT, a new last section `## Final build, track TIMPCO`: the steps, the readings, what was not
  verified, the reviews owed to Fable, and that people using the app see no change.
- DECISIONS, in the track's section: `- TIMPCOS06:` naming `difference 5` and `difference 8` of
  `autobuild/CHAIN_C.md` and why the suite `verify` of `accept:run` was replaced by one full run to its end.

**Added on 22 December 2026 (chain session, `autobuild/COORDINATION.md` in force).**
- Every `- TIMPCOS06` line of docs/DECISIONS.md stands at the end of the section `## Final build, track TIMPCO`, which is not the last section
  of the file; no existing line is moved.
- The independent review of this permissions change ran on Opus at high; the owner's rule of 22 December 2026 asks for one on Fable before the
  merge, which the chain session arranges. BUILD_REPORT and the `Ready message:` say that it is owed; the line is in autobuild/FABLE_OWED.md.
- Tests that failed under load in the full verify runs of this track and pass alone (`packages/server/test/isolation/print.test.ts`, the
  `prune-test-tenants` test; the reports TIMPCOS03.md and TIMPCOS05.review.md have the numbers) get a line each in autobuild/FINDINGS.md, in the form of that
  file, unless it has one for the same test already: read what main says about print.test.ts now. A failing full verify is looked into
  and named in the report, never repeated until green without a cause.
- main 7cdb2546 is merged; the text checks of this step compare with that merge.

**Measurements,** one after another, each alone on the machine:
1. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. A new container has a shallow
   clone, in which `frozen --reviewed` cannot find old merges: `git fetch --unshallow origin` first when
   `git rev-parse --is-shallow-repository` says true.
2. `K3_STEP=TIMPCOS06 pnpm kpi:k3 --gate`, in the background with a log file: on a new container it first seeds
   2,000,000 records. "not measured" is no reading.
3. `K6_STEP=TIMPCOS06 pnpm kpi:k6 --gate`.

"Not worse than at the start": the readings at the start are `git show $(git merge-base origin/main HEAD):autobuild/kpi.json`. Both
readings, before and after, stand in the report as `K3:` and `K6:`, with the verdict. They come from another
container, so a difference needs a judgment: the track adds no code that a list, a total or the shell runs. If a reading is
more than a tenth worse, measure once more and give both numbers.

**Report lines,** each at the start of a line: `K1:`, `K2:` (from TIMPCOS05), `Rights:` (number of cases and duration of
`pnpm test packages/records/test/owner`), `K3:`, `K6:`, `Not verified:`,
`Reuse and licences:` (nothing copied, no package added), `Unmerged branches:` (`git fetch origin`, then which branches change
the same files today, and what a merge needs; the clause number is still free), `For the chain session:` (from all reports: among
them what a workflow on `record.updated` does at a hand-over, for TIMPCP), `Deploy: nothing` (no migration, no variable,
no start-up check; check it with `git diff --stat origin/main...HEAD -- packages/db/migrations .env.example`),
`Deleted files: none` (from `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which
must print nothing), and `Ready message:` followed by the text the track session sends: track, "ready",
at most six lines, the `Deploy: nothing` line, the deleted-files reading, and that TIMPCP must settle its case 52 (a workflow on
`updated` without `fields` or `when` would start on a hand-over) before it calls the function. You do not send it.

**Fixed lines.** The gate reads the lines named here. Each starts a line of the report, spelled exactly so, with its
content behind it on that same line (never as a heading with the text below). A list mark, `#` or backticks before it do no harm.

**For the reviewer of this step** (opus at high). Besides the documents you give the last look at the permissions change. Read the line
`Repairs by the reviewer:` of `autobuild/reports/TIMPCOS05.review.md`. If it names a repair, nobody has examined that repair yet: read
`git show $(git log -1 --format=%H --grep='^TIMPCOS05: review')` against design P13 and section 6 and records.md §6.17, and try to break it.
Your report has the line `Repairs of TIMPCOS05.review: none`, `Repairs of TIMPCOS05.review: approved`, or `… rejected` with the reason (the gate
then fails, which is right: you change no code here).

**Running things here.** `pg_ctlcluster 16 main start` first. 4 CPUs: run independent slow commands at the same time in one
call when they share no database and leave CPUs free (typecheck, lint, check), otherwise one after another; nothing runs
beside a KPI or the full verify. Run every check named here, leave none out. Stop every server you start.
Tests beside the three phases:
  `(node tools/verify.mjs --only typecheck && node tools/verify.mjs --only lint && node tools/verify.mjs --only check) > .tmp/lane.log 2>&1 & p=$!; pnpm test <paths>; t=$?; wait $p; l=$?; echo "tests $t lane $l"; [ $t -eq 0 ] && [ $l -eq 0 ]`
**The full verify** takes 17 to 26 minutes and a call waits ten at most: run it once, after the documents are
written, alone, in the background with its output in a log file (`pnpm verify > .tmp/verify-run.log 2>&1; echo "exit $?" >> .tmp/verify-run.log`), and wait for it. Never two at once. After
exit 0, `cp -p .tmp/verify/vitest.json .tmp/timpco-verify-TIMPCOS06.json` and write the line `Verify: exit 0`
(time and counts in the next line). Any failing test is a failure, whatever file it is in. The gate refuses a copy that is missing (a new
container) or older than any file under packages, apps, tools, templates or docs/contracts: run the verify again then. No limit is raised, no test removed or loosened. The
reviewer runs it too, after the last change, and refreshes the copy.

## Done when

- the four documents have their parts, only added lines
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` exits 0
- `pnpm kpi:k3 --gate` and `pnpm kpi:k6 --gate` exit 0, with the readings of before and after in the report
- the report has every line named above, `Deploy: nothing` and `Deleted files: none` among them
- `git diff` of this step touches nothing under packages, apps, templates, tools, docs/contracts
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- one full `pnpm verify` exits 0; the report has `Verify: exit 0` and the copy of its vitest report exists

## Out of scope

- Repairs of code, merging `main`, the archive, sending the message, a pull request: the track session does these.
