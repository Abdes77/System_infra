PASS

# Review of the merge of origin/main f8100f0f8 into claude/final-build-tas5-f

Merge commit 4d90b0972 (parents 2ba4aa489, f8100f0f8; merge base c235e15c7). The code was read first, the merger's report second. Nothing was repaired and no code was changed.

Verify: no code changed since the merge

(The merger's own run was read in its log: exit 0 in 4,727 s, 3,203 test files and 143,329 tests passed, 39 files and 86 tests skipped, none failed. HEAD differs from the merge commit by two reports only.)

## Findings

None that stops the merge into main. No high, no medium.

- **L1, low, not made by this merge, open.** A share of a **closed** account keeps its addresses and note longer than 30 days. `packages/jobs/src/run.ts` (`decide`) runs no tenant job for an account whose status is `closed`, so `screens.share.expire` rests too, although it is `records` and its head calls it the only thing that limits how long addresses are kept. The automatic deletion ends that where it is switched on, but not for an account with a posted invoice: it ends as `posted_documents`, before this merge as well, and the account stands closed until staff delete it by hand. The account is closed for its people in the meantime, and the rows go with it. The same holds for every job that clears personal data on time, so it is for the keeper and no work of this track.
- **Still open from the last review**: TAS5-merge-M1 (a choice option on the card of `screens.share` shows its id, or hides the card). It stands in `autobuild/FINDINGS.md`. This merge does not touch it, and main's `filled` does not mend it.

## The five questions

**1. Lines lost, doubled, changed: none.** Track plus main minus base was counted line by line for all 626 changed files, the 29 changed on both sides among them. No file of either side is missing. Every one of the 29 adds up, but for: the two test titles with the new counts, commas in the three catalogs, an empty line of `DECISIONS.md`, and the reading of `test:a11y` (ours of 26 December, 46 passed; main's of 25 December had 37). The three files of the assistant have both members whole. Two files differ from both sides beyond that: `feature-keys.ts` (+1 line, `assistant.share`) and `signin-callers.test.tsx`.

**2. Nothing is weaker.**

- `signin-callers.test.tsx`: the wait comes before the typing and only while the field is missing; what is asserted is unchanged. Tried by changing `router.tsx` for a moment (put back):

| Chunk of the signup page | Test | Result |
|---|---|---|
| 200 ms late | old | 2 failed (`no #email in:`), 19 passed |
| 200 ms late | new | 21 passed |
| never comes | new | 2 failed (`no #email in: Loading…`), after 3.0 s each |

- `tenant-tables.test.ts`, counted from the merged manifest: 157 tables, 65 `restore`, 74 `keep`, 9 `transient`, 7 `guard`, 2 `counter`. 74 less the two of the change feed and the three of payments is 69, as the test says. Main had 155 (72 `keep`), ours 148 (60 `restore`, 5 `transient`); the sums are right.
- Frozen contracts: 54 files match and are reviewed; none changed on both sides. Of the checks in `tools/checks` main changed one comment, in `pins.mjs`.

**3. What merged cleanly is complete.**

- Feature keys: `assistant.share` stands in both of main's lists (`feature-keys.ts` and `features.ts`), last in both. No text of a key is in the client shell (344.82 kB of 350).
- Tables: both are `keep` in the manifest, and are in `export-columns.ts`, `tenant-rows.ts` and `client-role.extras.json`. Main's new replay hook is for `restore` and `transient` tables that need one; `keep` needs none.
- Jobs: both name `account: 'records'`; main's `accounts.test.ts` now reads the registered jobs and passes. `isQuiet` is for jobs on `record.*`; ours start from a share and from a schedule.
- Assistant: `rules/screens.ts` is byte for byte the track's. `sharedGet` stays `never`, `share` and `sharedRevoke` ask, `sharedList` reads. `lockedThrough` and `screen` stand beside each other. `filled` concerns values of records; the card of a share shows none.
- Settings: main's new entry in the settings registry is the import's. Our page `/settings/shared` is a list and has no value for the registry.
- Notification kinds, share, print, emails, the runtime, middleware and `docs/contracts`: main changed none of them, the merged files are the track's.
- Isolation inputs: the four ids of shares stand beside main's import ids; all 157 tables, 353 procedures and 79 jobs are covered.

**4. The account's deletion still takes the shares.** Main keeps only the tables of the typed registry with `document`, their lines and their stored files. A share is none of these, `RETAINED_ON_DELETION` is still empty, and the audit rows that are kept hold domains and counts, never an address. Tried with a test that was removed again: an account with a posted invoice, a share with an address and a note, an opening, a row of the message log and one of `platform.email_sends` was deleted. The invoice is in the ops store. No row is left, and neither the address, the note nor the share's id is in any kept file. The slow test with a row in every table passes too. A send still under way writes nothing after the account is closed to writes, and it sends only after it has written its claim.

**5. The two removed OPEN lines were rightly removed.** T15Dmerge9-S1 and -S2 are the same findings in main, word for word but for the state: S2 REPAIRED (`periodCard`), S1 "the card REPAIRED, the permit see T15Dcards-S2". The part of S1 that is left stands in its own OPEN line T15Dcards-S2, which is in the merged file. So nothing open was lost; the merger's words "holds them as REPAIRED" are a little short for S1.

## Commands

| Command | Exit | Counts |
|---|---|---|
| `pnpm vitest run` of `packages/server/test/{share,assistant,jobs,notifications,settings-module,shell,export}`, `packages/server/test/intake/mark.test.ts`, `packages/{config,api-contract}`, `packages/server-admin/test/lifecycle`, `packages/records/test/owner`, `packages/db/test/{contract,tenant-tables.test.ts,shared-screens-table.test.ts}`, `apps/client/test/signin-callers.test.tsx` | 0 | 200 files, 6,779 passed |
| `ERP_SLOW_TESTS=1 pnpm vitest run packages/server-admin/test/lifecycle/delete-all.slow.test.ts` | 0 | 1 passed |
| `pnpm vitest run packages/server/test/isolation` | 0 | 84 files, 4,552 passed |
| `pnpm typecheck` / `pnpm lint` / `pnpm check` | 0 / 0 / 0 | 69 jobs, 108 feature keys, 340 rows of the assistant, 54 frozen files |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 frozen files |
| `pnpm bundle:report` | 0 | shell 344.82 kB of 350 |

Not run here: a full `pnpm verify` (no code changed), the browser tests, K2, K4, the other slow tests, `SHARE_KPI=1`.
