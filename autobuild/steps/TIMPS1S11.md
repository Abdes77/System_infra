# TIMPS1S11 · The independent review

> **Needs the packages.** What this step reviews imports `@erp/intake`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

> **You did not see this work.** docs/REQUIREMENTS.md section 12 asks for a review by an agent that did not. If you built or
> reviewed an earlier step of this track, stop with `STATUS: BLOCKED`. The track does not merge without this step.

## Outcome

Someone who knows only the requirements has tried to break the isolation, the rights and the mark of the intake core, every
finding is repaired with a test that fails without the repair, and K1 and K2 are whole.

## Read

- docs/REQUIREMENTS.md section 12; autobuild/SPEC.md whole; autobuild/CORRECTIONS.md
- docs/design/part-40-core.md sections 3, 4.3, 4.4, 4.5, 5.1, 5.2, 5.4 ("One end for every run"), 5.7, 6, 10
- The track's code: `git diff origin/main...HEAD -- packages` without `packages/intake` and `packages/intake-files`. Read the code and form
  your own list **before** you open any report of the build in autobuild/reports/.

## Owns

- Every file this track made or changed outside `packages/intake` and `packages/intake-files`, for repairs and their tests
- `packages/server/test/isolation/intake-cases/`: this step may only **add** cases or make one **stricter**; none is loosened, renamed or taken out,
  and the report lists each change with the reason
- **autobuild/FABLE_OWED.md** (added lines only). This brief is your leave to write that file, against builder rule 11.

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- No case of `packages/server/test/isolation/intake-cases/` is loosened or taken out; adding is welcome.

## Interfaces

**Examine**, each with what you tried and what happened, in the report:

1. All nine tables: protected, keyed by tenant first, their grants; every line of CORRECTIONS.md against the migrations.
2. `ownProject` before anything else in every procedure; no answer, error, count, timing, audit entry or live feed subject that tells a colleague of a project.
3. No job takes a tenant, a person or a right from its payload; a job of A with B's ids; a person who loses a role or leaves between two slices.
4. The file kind: any way to download, attach, preview or list such a file; reading before `clean`; the file exchanged after `complete`
   while its link still lives; the quota.
5. Staging, `cursor`, `progress` and the plan reach no answer but the owner's, and no log, error report or event.
6. The mark: who can write a ledger row; can an ordinary record be made quiet; can an imported one start a run.
7. `settleRun` twice, at once, late, with the log emptied; a link that moves past a person's change; the sweep taking a ledger row too early.
8. `targetsFor`, `checkPlan` and `plan.propose` for a hidden field or type; what reaches the model at each level of `ai.sends`.
9. A restore by every way in; a paused run taken up again; `collect.start` twice at once.
10. The frozen clauses: none changed. No line of `packages/intake*`, `procedures/files.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts` changed.

11. **What earlier reviews did not try.** The reviews of S01, S02, S04, S05, S06a, S09a, S09b, S10a and S10b ran the tests but name no trial of breaking them. Take out, one at a time, and see a test fail each time, then put
    back: the owner condition of `ownProject` and of every query that carries it; the lock of a run; the refusals `run_active` and `version`; the check for `clean`; the file kind's refusal; the mark's check of the
    ledger; `settleRun`'s guards; the sweep's time limits; the stop after a restore. List each trial. A condition nothing holds gets a test.
12. **A type a person may update but not read**: `targetsFor` offers it, and the store answers every such update as not found (S07). Decide what is right by docs/REQUIREMENTS.md, repair it, and give the matrix of part 40 that role.
13. **What a person settled** (S08b, `plan_settled`): can a turn of the model change it, or a colleague see or write it; and `answered` (S10c): does any error of an `intake.*` call still carry a file's name or a cell.

**Time** (25 December 2026): the account is cut off at about 06:30 UTC. Begin no whole `pnpm verify` after 05:15 UTC. If the time does not suffice for it, write everything else first and report `STATUS: BLOCKED` with what is missing, so that another session can go on
from the files. Order of work: the trials on isolation, rights and the mark first, `pnpm kpi:k1` and `kpi:k2` before the whole run.

A finding outside this track's code goes to `For the chain session:`, not into the code.

**autobuild/FABLE_OWED.md**: for each review section 12 would give to Fable, one row at the end of the table:
`| TIMPS1 | TIMPS1S02 | <what Fable was to do>, done on Opus at high | \`git log --oneline --grep '^TIMPS1S02'\`: <hashes> |`.
Rows for S02 (tables), S04 (whose project), S05 (the file kind), S06d (reading and showing staging), S07 (targets), S09a (the
mark), S09b (settling), S10b (restore) and S11 (this review).

**Rule 14.** Name in the report anything the track built that existed already or that a fitting package does.

## Done when

- Every finding is repaired with a test, or explained; `pnpm test packages/server/test/intake packages/server/test/isolation/intake.test.ts` passes
- `node autobuild/steps/timps1-gate.mjs cases 1 3 8 9 10 11 15 16` and `node autobuild/steps/timps1-gate.mjs owed` exit 0
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0
- `git diff --stat origin/main...HEAD -- docs/contracts ':(glob)packages/*/test/contract/**'` prints nothing (`git fetch origin main` first)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `Examined:` (the thirteen points), `Findings:`, `K1:`, `K2:`, `For the chain session:`, `Verdict:` (approve, or what stands in the way) and
  the `Verify:` line. `K1:` gives the seconds of `pnpm kpi:k1` too: it stood at 230.9 s and its suite may take 240 s. Over it: say so under
  `For the chain session:`; the limit is not touched and no case is dropped

## Out of scope

- New features; the other tracks' packages; the documents (S12).

## Note for the reviewer

A review runs the step's own tests and tries to break them: take a condition out, see a test fail, put it back. Follow each new procedure and function to all its callers.
The review report lists what you ran, what you tried and what you only read, also when you change no code.

Read the ten answers, repeat the two you trust least, and check that each repair's test fails without it.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 2,700 to 3,000 s here since the merges of 24 December 2026; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end, with nothing else running beside it.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S11.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S11` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S11` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
