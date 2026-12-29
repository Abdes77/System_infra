# TAS5S11m · The register of owner columns knows the shares

## Outcome

`packages/records/test/owner/callers.test.ts` is green again. Main brought this register of every file that names `owner_id`; the merge of b069e2035 put it beside this track's
table `tenant.shared_screens`, whose own column `owner_id` (who shared a screen, of no record) was in neither of its lists. Nothing the test looks for is loosened.

## Read

- `packages/records/test/owner/callers.test.ts` whole: `NAMES_OWNER_ID` with the comment above it, `assignsOwner`, and the two cases "only store/owner.ts assigns owner_id" and "only the files of the list name owner_id"
- the four places in `packages/server/src/share/store.ts` where `owner_id` stands before an equals sign (`git grep -n 'owner_id =' packages/server/src/share/store.ts`)
- `git show 2fed6c3a4191a311ffaed3f8d00565a4fe27da33:packages/records/test/owner/callers.test.ts`: the two entries and the comment as an earlier try wrote them; the gate refused them only because that step protects `packages/records`. When git no longer has the commit, "Interfaces" says all of it

## Owns

- `packages/records/test/owner/callers.test.ts`: the two entries and the comment above the list, nothing else
- `packages/server/src/share/store.ts`: the four comparisons and a comment in the head of the file, nothing else
- one line in `docs/DECISIONS.md`

## Do not change

- Any scan, pattern, assertion, title or other entry of that test file; any other file of `packages/records`; any frozen file; what a statement of `store.ts` means, its parameters or their order.

## Interfaces

- `NAMES_OWNER_ID` gets, each where the order of the list puts it: `'packages/db/migrations/tenant/4640_shared_screens.sql',` and `'packages/server/src/share/store.ts',`. The comment above the list says in one sentence that in these two `owner_id` is a column of `tenant.shared_screens`, who shared a screen, and of no record.
- `assignsOwner` reads `owner_id = $3` as an assignment, a comparison too. That is a safe mistake of a scan and stays. The four comparisons of `store.ts` are turned round instead, the value first, the same rows and the same plan: `$3::uuid = owner_id as mine` in `FIRST`, `$2::uuid = owner_id` in `COUNT_DAY` and in `listShares`, `$3::uuid = owner_id` in `revokeShare`. Where TAS5S11r has turned them already, leave them and say so. A comment of at most three lines in the head of the file says why. The real assignment, the `insert` with the row, has no equals sign and stays.
- Line for `docs/DECISIONS.md`: "`packages/records` is protected in every step of this track, and for `test/owner/callers.test.ts` that was wrong: the merge of main b069e2035 made its register incomplete (this track's migration 4640 and `share/store.ts` name an `owner_id` of their own), so no step could be green without a change to it. The two files are entered, the comparisons in the store put the value first, and no scan or assertion changed; every other step keeps the protection."
- **For the reviewer**: read the diff of the test file line by line. Is each of the two files right in the register, that is, does neither write a record's owner?

## Done when

- `pnpm test packages/records/test/owner` passes; before the change exactly the two cases named above were red (say so in the report, with the names).
- `git diff HEAD -- packages/records` shows one file: two added entries, and beside them only lines of the comment.
- `pnpm test packages/server/test/share` passes with no test changed.
- `pnpm verify` exits 0 (last section).

## Out of scope

- A better scan (`assignsOwner` that knows a comparison): its owner is the records track. Everything of TAS5S11r.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; no screen belongs to this step (`apps` and `e2e` are protected). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- A test of today is changed only where this brief names it, and the report says why; no limit, count or check is loosened. Where a name differs from this brief, the code wins and the report says so.
- **Other tracks' files** are used, never changed: TAS10 (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`), TAS8 and TAS9 (the rest of `packages/server/src/assistant/`).
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`): await it, or write `void` with the reason.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Every line for `docs/DECISIONS.md` this brief gives, and each choice it leaves to you: `- TAS5S11m: ...` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
