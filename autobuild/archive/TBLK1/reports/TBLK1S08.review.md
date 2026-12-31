# Review of TBLK1S08

No changes needed. Nothing was edited in this review; the three edits of the reviewer who was stopped (commit 5dcae2d03d) were judged and are kept.

No frozen file was changed by this step. The track's one changed frozen file, `packages/blocks/test/contract/hooks.test.tsx`, only got new cases (TBLK1S07, with its record line and review).

## The edits of commit 5dcae2d03d: kept, all three

- `tools/checks/blocks-first.mjs`: right. A main that cannot be read may have the file, and the merge gate would then refuse a line with any other track. "Any track" is now offered only where main is known to have no file.
- `tools/checks/test/blocks-first.test.ts`: covers it (origin/main taken away, then put back). 62 passed.
- The line in `docs/DECISIONS.md` says the same as the code.

## The trial, repeated

In a scratch clone, `origin/main` at its first commit, `node tools/checks/blocks-first.mjs` each time; the clone is deleted.

- Without a case: exit 0.
- (a) a new file in `apps/client/src/screens/` and a new `createRoute` in the staff app, no lines: exit 1, one sentence for each with the file, the line, the address and the lines that would pass. The same sentences with `origin/main` taken away.
- `TBLK12` with `added`, and `stays` with a reason: exit 0. `TBLK9` with a raised ceiling: exit 1 for both lines and for the ceiling. That run and my first runs of the two passing cases also named `admin /trials`, because my script had removed its line by mistake; I repeated only the two passing cases.
- (e) a removed screen whose line stays: exit 1, "remove the line".
- My own: `createRoute` under another name, in a file of its own, with its options in a constant: exit 1 for both pages (the address cannot be read, with the form to write).
- My own: `settings.usage.tsx` removed and another coded screen put in its place, ceiling unchanged, `TBLK12` without `added`: exit 1.

## The track's diff, read as one

I read the code of the apps and packages, the generator and its check, and the changes to tests that existed before. Of `blocks-first.mjs` I read the head and the part from the findings to the end, not the reader of TypeScript in between; the new test files and the fixtures I did not read, apart from the "only down" cases.

- Tests: none weakened. The cases of the seven `problemOf` copies have new names; the e-invoice tests are faster and check the same; the T20D case about 20,000 ids stands in a block of its own with the same expectations.
- For people using the app: the page parts were moved with their texts from the same catalog keys. Two small differences in refusals are recorded under TBLK1S03: with several issues the first one that has a text is shown, and a connection code without a text shows the general sentence and no longer a bare key.
- `moduleCall` sends only what the app's own catalogue names. Both catalogues are empty, so it sends nothing today.
- `docs/ARCHITECTURE.md`, the new section: I found nothing that contradicts the code I read.
- Low, left as it is: for an expected screen built under another name the check says "give it the name the screen was built under"; that line is then refused as new, with the TBLK12 way out in the second sentence. TBLK1S02 recorded this.

## Commands run

- `node tools/checks/frozen.mjs --reviewed`: exit 0, 54 files.
- The step's long test command, `VITEST_MAX_WORKERS=4`: 470 files, 10,643 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (318 fixtures of 51 checks).
- `pnpm bundle:report`: exit 0, shell 341.78 kB, limit 350. I did not build main beside it.
- Not run: the full verify. `tblk1.sh verified TBLK1S08` exits 1 now, because no whole run of this code exists here or on GitHub yet; the brief has it follow this review.

## For the chain session: main has moved since the report

The report says main needs no lines, for 44b7b2e62c. The `origin/main` of this checkout is now ac70546eec. Merged into the clone:

- Conflicts only in `docs/DECISIONS.md` and `autobuild/FINDINGS.md`. With this branch's side of both, `blocks-first`, `module-catalogue` and `pnpm typecheck` pass. No other test was run on the merged code.
- No new line and no new ceiling. Seven expected screens stand in main now, so `expected` goes and the reason is corrected: `admin /alerts`, `admin /catalogue`, `admin /upgrades/change-sets`, `admin /upgrades/change-sets/$changeSetId`, `admin /upgrades/waves`, `admin /upgrades/waves/$rolloutId` (TUI19) and `client /chat` (TUI16). The check passes without this, so nothing will remind of it.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/steps/tblk1.sh`
