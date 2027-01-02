# TWS3, merge 1: independent review of 28f44f0cd7

Our side 79979e3cfc, main 13f5841fd8, base 213ab6694f. One defect found and repaired; the merge itself lost nothing.

## Changed frozen file

- `docs/contracts/tenancy.md`, read whole against main's text and against the code:
  - **Clause 2.5**: `site_consents` and `site_beacons` join the tables the restore functions refuse. True: migration 3818 names exactly these two more, and the tests try to put a row into both. Everything main wrote in the clause (the compared tables, `closed_for = 'deletion'`, `not_closed_for_deletion`) is there unchanged.
  - **Clause 5.1**: the exception `insertBeacon`. True: one statement, locks the visitors for share, at most 500 rows, writes `tenant.site_beacons` alone, no audit row, no event. Main did not change this clause.
  - Against main the file differs in these two clauses and nowhere else.

## Found and repaired

1. **SHOULD. A person who refuses while the company's database is silent got a bare `503` page, not the sentence that the answer could not be saved.** The merge taught both routes the code `NO_ANSWER`, and `docs/DECISIONS.md` says the person then reads that sentence. That held only when the database answered again at once: the page asks the same database who the visitor is, and that second question failed too. The test of the merge raised the code while the database worked, so it could not see this. No answer was lost or misreported: no cookie changed.
   Now the page is made from the cookie of the answer when the database has just failed the request and fails again (`packages/server/src/sites/consent/page.ts`, `routes.ts`). A visitor with no such cookie still gets the plain 503, for nobody can say what holds. The script's answer is unchanged.
   Test: `packages/server/test/sites/consent/routes.test.ts`, "a database that stays silent ..."; without the repair it fails with `expected '503' to contain 'could not be saved'`. One line in `docs/DECISIONS.md`.
2. **The record line of clause 2.5** named a report that does not exist. It names this one now.

## Checked, nothing to change

- **(a) Main.** No product file that only main changed differs from main, except four the migration had to follow (`docs/ARCHITECTURE.md` and three restore tests). In 25 of the 28 files both sides changed that I compared, the change of each side is line for line what it was; the other three are `tenancy.md`, the title in `contract.test.ts` and the counts in `tenant-tables.test.ts`, read by hand. In `register.ts` main's `standInAllowed()` stands. `serve.ts` has main's `cancelledOf` and our `readStaffChoice`. Main changed nothing in the door.
- **(b) Ours.** No product file that only we changed differs from ours, except the two routes with their tests and the purge case. The 3 lines of our `docs/DECISIONS.md` that are gone were main's own, which main itself removed.
- **Run files.** TWS3 exactly ours. Under `autobuild/` the only differences from main are TWS3's files, the top-level plan, its review, state and spec, our row in `FABLE_OWED.md`, and `kpi.json`.
- **(c) Without a conflict.**
  - Inside a change `NO_ANSWER` arises only in a process that calls `setDbLimits` with a time per statement: `apps/site`. In a worker it can come before a change, when the list of databases is not answered; the job then fails with nothing written and is tried again. `tenantsWithRows` names a company whose question fails, whatever the error; `withTries` repeats clashes alone.
  - `PLATFORM_TIMEOUT` reaches `/_s/v` as a 503, the door as `DoorUnavailable`, and `here.ts` as "ask".
  - The script does not send a page view again after a 503, so none is counted twice.
  - `runSchedules` with `among`: main's look at the region comes before the tenants are read, so no company of another region is asked about. `drain.ts` keeps both main's age limit of the last list and our share of the budget.
  - `SAVE_LIMIT`, `STYLE_LIMIT`, `PREVIEW_LIMIT` and `onlyAPerson` are reached by no product code of ours. Main's `gated` is for jobs on wide topics; ours are not.
- **(d) Migration 3818.** Its body is that of 3816, the newest in main, with two names more at `refuse`; every other branch is the same text. The other four tables have no trigger, so the functions open no way round anything there. All local tenant databases that can be asked have the new body. The file was not changed, so nothing has to be done to them.
  **A restore of one company** neither copies nor empties the tables of consent and visits (five `keep`, `site_beacons` `transient`): a visitor who withdrew stays gone, a refusal stays as proof, page views that wait are counted afterwards.
- **(f) Tests.** The purge case asks for more than before (first refused, then closed, then purged). The counts of table kinds add up from both sides: 72, 88 + 5 = 93, 12, 8. Eight log lines instead of six: one code more, with and without script. No assertion was loosened.

## Left as it is

- `GET /_s/c` answers 500, not 503, when the database falls silent inside the read. That is main's rule for every page (`isDbUnavailable` is false once a transaction began).
- A company whose status is `closed` runs neither the fold nor the cleaning, as before this merge: a page view that waited at that moment stays longer than the 25 hours, until the deletion. A company that only cancelled is `shut`, and there both go on.

## What was run

- On the merge as it was: `packages/server/test/sites`, `isolation/sites`, `isolation/tenant-restore`, `packages/db/test/{restore,contract,write-path}`, `tenant-tables`, `site-visits-tables`, `packages/jobs`, `packages/site`, `packages/server/test/{jobs,background}`: 178 files and 5,455 tests passed, 1 file and 3 tests skipped.
- On the final code: `packages/server/test/sites`, `isolation/sites`, `packages/api-contract/test`, `packages/server-admin/test/export-delete`, `packages/db/test/restore`, `site-visits-tables`: 85 files, 1,790 tests passed, none skipped.
- On the final code: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, `frozen ok: 54 frozen files match the manifest and are reviewed`.
- Not run: `pnpm verify` and the browser suites.

## For the chain session

- **A restore of the whole database** to an earlier moment is another thing than that of one company: it brings back visitors who withdrew since, and loses the refusals written since. Their browsers hold the refusal in a cookie and no visitor's cookie, so nothing new is kept of them, but the old visits are there again. `docs/RUNBOOK.md` has such a section for public links and none for this; the documents of this track (S17) should add it.
- TWS8's 3817 changes the same function: whoever comes second starts from the newest body, under a number above 3818.
