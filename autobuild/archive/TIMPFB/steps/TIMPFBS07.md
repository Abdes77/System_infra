# TIMPFBS07: Harden, an independent security review with repairs

## Outcome
Somebody who did not see the work has examined the track as an attacker would, and every fault found is
repaired with a test that failed before. The track does not merge without this step.

You have not seen the work. Judge from the spec, the design and the code; read the builders' and
reviewers' reports (`autobuild/reports/TIMPFBS0*`, the one of TIMPFBS01 too) only after you have written down your own findings.

## Read
- `autobuild/SPEC.md`; `docs/design/part-40-settings.md` section 4.2 and cases 59 to 63 and 75 to 80 of section 6;
  `docs/REQUIREMENTS.md` section 12; the table "Form -> exact result" in `autobuild/steps/TIMPFBS02.md`.
- The track's work: `git diff "$(git merge-base origin/main HEAD)" -- packages`.
- What it leans on: `packages/server/src/procedures/files.ts`, `jobs/file-jobs.ts`, `print/outputs.ts`,
  `packages/records/src/store/attachments.ts`, `packages/egress/src/{check,request}.ts`.

## Owns
- `packages/server/src/kept-files/`, `packages/server/test/kept-files/`, and added tests in
  `packages/server/test/isolation/kept-files.test.ts` (labels as they are).

## Do not change
Any other source file. A fault that can only be repaired there is `STATUS: BLOCKED` with the proof. An existing
test may be made stricter, never looser.

## Examine at least
1. Can bytes that were not scanned stand under a `clean` file: two `keepBytes` at once, with the same and with other bytes, one against
   `scanKept`, `dropKept` or `takeBack`, a delayed write after an infected verdict, a store that gives no hash, a repeated job? The claim
   to break: only a call whose hash is the row's ever writes. And the opposite: can a late call remove the bytes of a file that was
   scanned clean, released and claimed meanwhile?
2. Is every query bound to workspace, person and kind, in the update itself and not only in a read before it?
3. `takeBack`'s sign `created_at > scanned_at`: is there a file it takes wrongly, or one it misses, also with overlapping transactions?
4. Can a kept file be reached by hand anywhere: `files.*`, record values, CSV and staff export, print, portal, knowledge?
5. `fetchLink`: is the form compared the form called; host forms (case, trailing dot, punycode, IPv6, numbers), encodings,
   prefix edges, an empty host list; the policy holds one host; every refusal has a test that counts requests.
6. Is the address in any error, cause, log line, trace, audit entry or event, also when something other than the gate throws?
7. Does any gate code reach the wrong `LinkRefusal`? Does a compressed or oversized body stay under `maxBytes`?
8. `storageLeft`: the sum against a parallel upload; another workspace's context.
9. Do the tests prove what their titles say? Undo at least three guards one at a time (person, hash, host) and see a
   test fail; put each back.
10. Do cases 60, 75, 77a and 77b use a real file of workspace B (`keptFileId` of the world), and does the control show that the same call succeeds in B?

## Rules of this step
- No migration, feature key, screen, browser test or frozen clause. Do not edit `files.*`
  (`procedures/files.ts`), anything in `packages/server/src/files`, `files.sweep`, the record store
  or the gate; neither create nor import `packages/intake*`, `packages/server/src/intake` or set-up
  code of part 40. No second store, scanner or fetcher. If one of these seems needed: `STATUS:
  BLOCKED` with the reason.
- No test reaches a real host. Shared documents: added lines only.
- First `pg_ctlcluster 16 main start`. One command may wait about ten minutes at most. Stop only
  processes you started.
- **Full verify.** Run last, in the background, when nothing under `packages/` changes any more (it takes 1,150
  to 1,370 s here), exactly so: `mkdir -p .tmp && { echo "start $(date +%s)"; pnpm verify; echo "exit $?"; } >
  .tmp/verify-TIMPFBS07.log 2>&1`. Wait for it in turns; run no other vitest and change no file meanwhile. Report
  `Verify: exit 0 in <seconds> s` only when the log ends in `exit 0`. The gate reads that line and the
  log, and refuses a log older than a changed file under `packages/`.
- A test that fails: caused by this track, repair it. Otherwise run its file alone, then the whole verify
  again, at most twice; still failing: `STATUS: BLOCKED` with the logs. Nothing is excused, skipped or loosened.
- **Reviewer:** if you change anything under `packages/`, run the full verify again into the same log and bring
  the line up to date. If not, do not run it.
- You may not write `autobuild/FABLE_OWED.md`. The report says it is owed; the orchestrator writes the line.

## Done when
- The report has `Reviewed:` (the ten points, each with what was tried and `path:line`), `Findings:` (severity, repair, test; or
  "none") and `Verdict:` (approve or not).
- Every finding of medium severity or more is repaired and has a test that fails without the repair.
- The report has the line `FABLE_OWED: | TIMPFB | TIMPFBS07 | independent review (section 12) done on Opus at high; Fable second look owed | <where> |`.
- `node autobuild/steps/timpfb-checks.mjs cases green all` and `… tests` on the five files of `packages/server/test/kept-files` exit 0.
- `pnpm kpi:k1 --gate` exits 0.
- typecheck, lint, check (`node tools/verify.mjs --only …`) and `node autobuild/steps/timpfb-checks.mjs scope` exit 0.
- The report has the lines `Rule 14:` and `Verify: exit 0`.

## Out of scope
The import's jobs and procedures (TIMPF), the list of hosts (TIMPFV), new behaviour, matters of taste.
