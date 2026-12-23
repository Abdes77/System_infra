# TIMPFBS06: Cuts

## Outcome
A process stopped between any two steps of these functions leaves nothing that `dropKept` cannot remove,
and no file with bytes but without a row, proved for every point.

## Read
- `autobuild/SPEC.md` (Q40.556); `packages/server/src/kept-files/keep.ts` and `attach.ts`; their tests;
  `packages/server/test/isolation/faults.ts` (how a test puts a fault into a module from outside);
  `packages/server/test/files/support.ts`; `autobuild/reports/TIMPFBS01.md`.

## Owns
- `packages/server/test/kept-files/cuts.test.ts`; repairs in `packages/server/src/kept-files/` with their test.

## Do not change
The isolation test and the K1 inputs. No test seam in `src` (the check `egress-only` and rule 4).

## How
- Faults come from the test: a wrapper around the object store (`vi.mock` of `adapters/object-store.ts`) and around
  `commitChange` that throws just before or just after the n-th call. "After" means the write happened and its answer
  was lost.
- Find the points by running each function once with counting wrappers, then cut at every counted one, so a
  step added later is cut too. The test asserts the counts it found are not zero and prints the list.
- Titles start with `cut keepBytes:`, `cut scanKept:`, `cut dropKept:`, `cut releaseForAttach:` and `cut takeBack:` (KTIMPFB2 reads them).
- Functions: `keepBytes` (new, and repeated), `scanKept` (clean, infected, differing, given up), `dropKept` (several files),
  `releaseForAttach` in a change that then fails, a save that fails after the release, `takeBack`. Also a second `keepBytes`
  held between its steps 3 and 4 while the file is scanned, released and claimed by the real functions: `ok`, the record's bytes there.
- After each cut: (a) every object in the store has a row; (b) no file is `clean` whose bytes were not scanned
  or differ from its hash; (c) the same call repeated ends as an uncut one would, or with a refusal the design names; (d) from
  the cut state, `takeBack` where it was released, then `dropKept`, leaves no bytes, `deleted_at` set and no
  `uploading` row; (e) `dropKept` again changes nothing.
- A cut that breaks one of these is a fault in `keep.ts` or `attach.ts`: repair the order there within design 4.2, never the
  expectation.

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
  .tmp/verify-TIMPFBS06.log 2>&1`. Wait for it in turns; run no other vitest and change no file meanwhile. Report
  `Verify: exit 0 in <seconds> s` only when the log ends in `exit 0`. The gate reads that line and the
  log, and refuses a log older than a changed file under `packages/`.
- A test that fails: caused by this track, repair it. Otherwise run its file alone, then the whole verify
  again, at most twice; still failing: `STATUS: BLOCKED` with the logs. Nothing is excused, skipped or loosened.
- **Reviewer:** if you change anything under `packages/`, run the full verify again into the same log and bring
  the line up to date. If not, do not run it.

## Done when
- `cuts.test.ts` cuts every counted point of every function above and proves (a) to (e) for each.
- Swapping steps 1 and 3 of `keepBytes` for a moment makes it fail (tried, put back, said in the report).
- `node autobuild/steps/timpfb-checks.mjs tests packages/server/test/kept-files/cuts.test.ts packages/server/test/kept-files/keep.test.ts packages/server/test/kept-files/attach.test.ts` exits 0.
- `node autobuild/steps/timpfb-checks.mjs cases green all` and `… frozen` exit 0.
- typecheck, lint, check (`node tools/verify.mjs --only …`) and `node autobuild/steps/timpfb-checks.mjs scope` exit 0.
- The report has the lines `Cuts:` (function, number of points), `Rule 14:` and `Verify: exit 0`.

## Out of scope
Cleaning up by a schedule: `files.sweep` does not look at this kind, the import's own job calls `dropKept` (TIMPF).
