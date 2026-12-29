STATUS: DONE

# TIMPCOS02: attack cases and role table first

Files: `packages/records/test/owner/set-owner.ts`, `packages/records/test/owner/rights.test.ts` (103 tests), `packages/permissions/test/matrix/part-40-settings-oracle.ts`, `packages/permissions/test/matrix/part-40-settings.test.ts` (1,297 tests: 648 cases per storage setting and one on the counts), `packages/server/test/isolation/record-owner.test.ts` (15 tests). `docs/DECISIONS.md` has five `- TIMPCOS02:` lines at its end.

## Fixed lines

Green on the throw-away function: Test Files 3 passed (3), Tests 1415 passed (1415), Duration 31.15s
Green on the throw-away function, legacy: Test Files 3 passed (3), Tests 1415 passed (1415), Duration 23.99s (`RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run <the three files>`)
Slowest case: 1180 ms case 74: after the hand-over the lists, files and comments of a record follow the new owner at once
Under load: under-load: packages/server/test/isolation/record-owner.test.ts "case 74: after the hand-over the lists, files and comments of a record follow the new owner at once": 5/5 passed, max 2400 ms, median 2120 ms

Wide form W1: fails refuses when only the creator is wrong: an own record somebody else made (from case 1); also case 71 and 96 cases of the matrix (115 tests in all)
Wide form W2: fails refuses when only the owner is wrong: a record the actor made and no longer owns (from case 1); also cases 71 and 72 and 32 cases of the matrix (52 in all)
Wide form W3: fails refuses a system and a staff actor on a record nobody made and nobody owns: no user is not a user; also cases 71, 72 and 73, all five actor tests and 192 cases of the matrix (248 in all)
Wide form W4: fails case 71: a person who may change every record neither takes a colleague's nor hands on one that is not theirs in both ways; also case 72, the "only the creator" and "only the owner" tests and 128 cases of the matrix (164 in all)
Wide form W5: fails a system actor is refused, on a record nobody made and nobody owns too; also the staff actor, the workflow run as a role, and the system and staff test of `rights.test.ts` (5 in all)
Wide form W6: fails refuses when only the row with the new owner fails the update rule (from case 1); also case 41, the support session and 16 cases of the matrix (30 in all)
Wide form W7: fails refuses when only the stored row fails the update rule (from case 1); also "refuses a colleague's record before it looks at the owner id and the version sent" (12 in all, all in `rights.test.ts`)
Wide form W8: fails case 73: with every field read-only or hidden the answer is that of update, and nothing about a hidden field shows (the only one)
Wide form W9: fails refuses a colleague's record before it looks at the owner id and the version sent (2, one per storage setting)

One more wrong form, not asked for: a function that does not forget the kept totals fails "case 74: after the hand-over the totals follow the new owner, within 60 seconds from any process".

## Done when

- "the three test files are collected and hold no `skip`, `only`, `todo`": `pnpm test:collect <the three files>` exit 0, 1,415 tests collected; `grep -nE "\.(skip|only|todo|fails|skipIf|runIf)\b"` over the five files finds nothing.
- "run now, each file has failures, and every one is 'setRecordOwner is not exported'": `pnpm test <the three files>` with a JSON report, after the throw-away function was taken out. The message of every failure is `Error: setRecordOwner is not exported by @erp/records yet`:
  - `rights.test.ts`: 102 of 103 fail
  - `part-40-settings.test.ts`: 1,296 of 1,297 fail
  - `record-owner.test.ts`: 14 of 15 fail
  - The three that pass do not call the function: the two tests of the counts, and case 43.
- "cases 40 to 43 and 71 to 74 exist": all in `record-owner.test.ts`, each title starting `case <n>:`.
- "the report has the green, slowest and under-load lines" and "the nine lines": above.
- "`packages/*/src` is unchanged": `git status --short -- packages/*/src` prints nothing.
- "typecheck, lint and check exit 0": `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, each exit 0, run after the throw-away function was taken out.

The generated cases: 1,200 different ones on each storage setting: 250 successes, 200 only the creator wrong, 200 only the owner wrong, 125 only the stored row, 125 only the new row, 175 several reasons, 125 unreadable. The test on the counts also asserts that at least 100 answers hang on a link rule.

`pnpm verify` was not run, as the brief says.

Deviations:

- Case 74 is three tests, all titled `case 74:` (lists, files and comments; totals; linked records of third persons). As one test it took 1,780 ms, too near the limit of 2 s.
- `under-load.mjs` got the test's title, not the full name with its describe names. With the full name vitest matched no test and the tool counted 0/5 ("the test is skipped"); the title is unique in the file.
- The throw-away function stood at the end of `store/write.ts` with one export line in `index.ts`, not in a file of its own. The permission system had refused a command that wrote a helper script with a delete in it, so nothing had to be deleted this way; both files were put back from copies of the originals.
- The package tsconfigs include `src` only, so `--only typecheck` does not read test files. The five files were also checked with `tsc` on a temporary config: no error in them (the ten it gave are in existing test helpers such as `world.ts`).

Existing code used (rule 14): nothing was searched for, the step is tests of platform code. Reused: `packages/records/test/via/support.ts`, `packages/permissions/test/contract/support.ts`, `insertRawRecord`, the isolation world, `principalOf`.

Skipped: none.

For TIMPCOS03: the tests expect the audit detail `{ typeId, version, changes, owner }` with action `record.owner`, exactly one history row, audit row and event per hand-over, the issue `{ path: 'ownerId', code: 'invalid_id' }`, and that `deps.totals` is forgotten after the write.
