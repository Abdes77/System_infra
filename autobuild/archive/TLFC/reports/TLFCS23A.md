STATUS: DONE

Part A: database, packages, contracts, threat model. Part B (import tool, workflow, runbook) has its own report. The full `pnpm verify` did not run here; it runs once after the review.

## Point by point

**"Red" below means:** most tests were written after the code, not before it. To show that each is worth something, the guard was taken out afterwards, the test seen to fail, and the guard put back. That was done for 23 changes, the main guards of each point of code, not for every line: not, for one, for the answer `false` when an undo would give two rows the same id. S11, S12 and the owner's question are text. Logs: `.tmp/tlfc/23a-red.log`, `23a-red-sql.log`.

- **S1, the app: built.** Alert rule `finder_canary_missing` (warning, once an hour, emailed as other warnings) in the fleet tick. The app's own key asks with a list of one name; no bucket: nothing; a refusal, an error or no answer in 5 seconds: the rule throws, so nothing is opened or closed. `packages/server/src/adapters/finder-canary.ts`, `packages/server-admin/src/fleet/finder-canary.ts`. Red: `test/fleet/finder-canary.test.ts`, `alert-rules.test.ts`.
- **S6: built.** `finder_catalogue_put` takes 32 KiB of `countries`, 512 KiB of `measured` (`CATALOGUE_TOO_LARGE`; 16 and 100 times the real release) and 120 releases (`TOO_MANY_CATALOGUES`, new ones only). THREAT_MODEL says what the role can still fill. Red: the three bound cases of `finder-catalogues.test.ts`.
- **S7: built.** `finder_import_grants()` takes all five grants back first. Red: the case "in either order" of `finder-import-role.test.ts`, with each of the five revokes taken out of the migration in turn.
- **S8, procedure: built, the look-up too.** A place id must be a UUID in small letters (`invalid_id`): 18,561,425 ids in 3 of the 16 files of release 2026-12-16.0 all are, and so is every id of the fixtures. With `position` (country, latitude, longitude) the reader opens the square there and the answer says `inUse` true or false; null means that nobody looked or nobody could. The position is not stored, nor in the audit row. Red: `holds-place.test.ts`, `removals.test.ts`.
- **S9: built.** A row by place id or by record alone is completed, in both directions, with its own change and audit row; the undo leaves the row as it was, and the undo of that completes it again. Two rows, or half of it there with another partner: `CONFLICT` `cannot_join`. Red: `finder-removals.test.ts`, `removals.test.ts`.
- **S10: built.** `content` in the list, required by `activate`, compared under the lock (`changed_since`); the change records it and the undo compares both releases. Red: `files.test.ts`, "the release between looking, the check and the lock".
- **S11: written.** tenancy.md 1.10, with what a real session of the role could do on the local databases; a new test in `finder-import-role.test.ts` does it on each of them. New hash and CONTRACT line.
- **S12: written.** A row of its own in THREAT_MODEL. DuckDB in its own process is later work and not built.
- **S8, owner's question: written.** C25 in docs/OPEN_QUESTIONS.md, with the default of the brief.

## Why the import's role cannot make use of a gap (S10)

It can write only the row of a release that is not in use. If it does so after staff looked, `content` is another one: `changed_since`. It cannot write between the comparison and the switch: `put` and `clean` wait for the lock the switch holds, and afterwards hear that the release is in use. It cannot undo a switch. If it cleans the release before this one and has it imported anew, the undo sees another `content`. Files that are replaced without the row do not have the hashes the row names, which is checked before the switch and at each read. What is left: a release that was false from the start and that staff look at and switch on; the counts in the list are the role's word.

## What was run

- `pnpm vitest run packages/db/test`: 3,077 passed, 1 failed, my own new case of S11 (it expected `''` where the helper says `accepted`). Corrected; that folder's `platform` tests then passed whole.
- `packages/server/test`, whole (with `isolation` and `finder`): 8,716 passed, 30 skipped, as they are without keys. `packages/server-admin/test` and `packages/api-contract-admin`, whole: 1,363 passed, 7 skipped.
- After the last change of code: `packages/db/test/platform`, `packages/server/test/finder`, `packages/server-admin/test/{finder,fleet}`: 721 passed.
- The four `finder` files of `packages/db/test/platform` on split databases: 104 passed.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each.

## Deviations

- **Existing expectations that changed.** (1) A removal of which one half is on the list with another partner was `REMOVAL_EXISTS` / `already_removed` and is now `cannot_join`: the other half is not on the list, so the old answer was untrue. (2) Place ids of tests that were not UUIDs are UUIDs now, and the too long one is `invalid_id`. (3) `activate` in the tests gives `content`. (4) The list of alert rules has six.
- `finder_removal_add` answers jsonb instead of nothing, and `finder_removal_take_back` has other arguments. 3902 was changed in place, as the brief says; erp_test and the split databases were dropped and made anew.
- A change of kind `catalogue` without `content` is `not_undoable`. There is none outside test databases.
- docs/research/finder-places.md got a paragraph "Ids", though neither part owns the file: the code refers to it.
- The CONTRACT line names `autobuild/reports/TLFCS23.review.md`, which does not exist yet: `frozen.mjs --reviewed` fails until the review is there.
- Search for existing code (rule 14): none; all of it is specific to the platform.

## Not verified

- **No real bucket.** That S3 lets the app's key list `t/finder-canary` with its present policy is from the policy's text, not tried. The test uses a stand-in client.
- The alert also comes when a bucket is set up and lead finding is not yet: the file is missing then too. It is emailed once.
- The form of ids was not looked at in the other 13 files of the release, nor in other releases. If a later release had another form, `add` would refuse its ids.
- What `PUBLIC` gives was tried on the local PostgreSQL 16, not at the host.
- `inUse: false` is only as good as the position: a place a square away is not found. The contract text says so.
- No browser suite ran, and no screen was built.

## Skipped

No check of the brief. The look at a real bucket is item 39.TLFC-1 of docs/HUMAN_TODO.md.

## Screens owed

- **Putting a release into use.** `finder.catalogue.list` gives each release `content`; `finder.catalogue.activate` needs it: `{ release, content, reason }`. The screen sends the value of the row that was shown. On `changed_since` it loads the list again and lets staff look before they press again.
- **Taking a business out.** `finder.removals.add`: `{ placeId?, source?, recordId?, position?: { country, latitude, longitude }, reason }`, answer `{ id, change, inUse: true | false | null }`. The form asks for the position. Only `true` may be shown as "hidden now"; `false` is "no such place there, check the id", null is "not looked up". New refusals: `placeId` `invalid_id`, `position` `invalid_position`, `CONFLICT` `cannot_join`.
