VERDICT: may not merge

This is about the commits as they were given: four test cases fail on them. The repair is in the patch that came with this review (tests and one document, no product code). With the patch in, and the runs at the end green, it may merge. No fault that blocks was found in the product code.

Note of the track session: the patch is in, unchanged, with the commit that brought this file (44844e74a2), so the condition is met. In this file only the path of the contract was written out.

Independent review, 1 January 2027, by somebody who did not see the work. Commits read:

- be44fb9b76, the merge of main 954aa3f539 into 3aa6b8b507: only what was joined by hand or by git in the named places.
- 5f3285210e: migration 4503, the job `domain-release`, `SAVE_LIMIT`, tests, documents.
- fe20bb999b, the merge of keeper 59 (29e10ee068): the role check, the job `domain-notes`, migration 6001; and what changed in `role-safety.ts` and `domain-notes.ts` from 87642aa3e9 to 29e10ee068.
- b9ed0d0307: the websites' names in migration 6001 and in `tenancy.md`.

The patch is made for b9ed0d0307.

## Findings, by weight

1. **Blocks; repaired. Three test cases fail with the new limit** (`packages/server/src/sites/store.ts:725`).
   - `packages/server/test/sites/store.test.ts:368`, the new case of the limit: it called `newTenant`, which that file does not have, so the limit had no working proof.
   - `packages/server/test/sites/store.test.ts:825`: saves 41 versions of one website within a minute and is now refused.
   - `packages/server/test/sites/yes.test.ts:473`: saves 31, the same.
   The repair lets the clock of the two older cases go on by a minute; what they check is unchanged. The type check of `packages/server` does not read these test files, so it did not show the missing name.
2. **Blocks; repaired. `packages/server/test/domains/names-noted.test.ts`, the case "reads workspaces in order"**, still expected two names of each workspace (4 in all). With the websites' names there are three (6 in all).
3. **Low; repaired. `docs/RUNBOOK.md`, "A deletion waits for domains"**, did not name the websites' project: neither `HOSTING_SITE_PROJECT_ID` as a reason for waiting, nor where to take a website's name off by hand.
4. **One point went to the sessions.**
5. **Note, no change needed.** The limit counts for one website in one process. With the default of 3 websites, one company can still have 90 documents checked a minute in each process, some 14 seconds of work when all are the largest allowed. Websites and processes multiply it. It is a bound, not a total for the company.
6. **Note.** A local database that already ran the earlier text of migration 6001 (from keeper 59's own branch) will refuse the changed file and has to be made anew. No environment has it.
7. **Note.** In `domain-notes.ts` the time of the call is looked at between pages, not between the names of a page. A database that answers each note slowly can hold a run for up to 50 workspaces' names.

## The questions

**The merge.** Nothing of either side was lost or opened. `auth/instance.ts` keeps the moved `authSecret` and takes main's `seatsInForce`; `tenantLimits` is not used there any more. `cron.ts` runs the check of names once, with the websites' path, and main's new job. The lists of what the client role may do hold both sides. In `server-admin/src/lifecycle` the track adds only its own tables to deletion and export. What main brought that websites have to follow is the wait for names, which the second commit does. The new cookie names do not concern them: the websites' app reads no session cookie and drops `Set-Cookie` from kept pages.

**1. `hostnames_leaving`.** Before and after `create or replace` the same: owner `erp_migrator`, `security definer`, the same `search_path`, one function of that name. Only `erp_client`, the owner and superusers may run it; public, `erp_admin`, `erp_dispatch` and the import role may not. The text differs from 2091 by the five lines of the third table and nothing else. A database with main's migrations that then got 4500 to 4503, and an empty one migrated in one go, end with the same 320 functions, texts and rights. A website's name is answered only for a closed company whose deletion is running in the phase `names`, and only to the region that serves it.

**2. The job.** It removes a row only by company and name together, so another company's row stays in every order tried. The note is written before the hosting is asked, for every name that was connected; if writing it fails, the hosting is not asked. A name that was only asked for gets no note, as for the other kinds. Without the websites' project in production, or with a token, the name and its row stay, the note is there and the deletion goes on waiting; locally the stand-in answers. The free address is never given to the job nor waited for, and its row goes with the company.

**3. The deletion.** In production it cannot finish while a row of an own website name is there; it looks again right before the last step. Outside production it does not wait, by design, and says so in the log. It can wait without end when the hosting never gives a name up or the project is not set: that is meant, and staff are told after 6 hours. A closed company can ask for no new name. An export started meanwhile ends with `deletion_running`. Opening the company again is refused. A restore leaves the rows alone. The hourly check visits active companies only.

**4. Order.** A failed name goes to the back of the line. With three website names that could not be removed, another company's name was taken off in the first run. Of 12 names 10 went in the first run and 2 in the second.

**5. `SAVE_LIMIT`.** Counted by company and website, in lower case, after the website was found in the company's own data. Another company gets "not found", before and after, and takes no place. The contract takes ids in one spelling only. Thirty a minute does not stop a person who saves by hand. The order is right. `saveVersion` is the only caller of the document check on the server.

**6. Documents.** The changed sentences of `docs/contracts/tenancy.md`, the threat model (CF-8 2091) and the architecture say what the code does. The hash of `tenancy.md` is the recorded one.

## The role check, the notes of names and migration 6001

**Can an unsafe role be missed?** No way was found, with or without limits, with more databases than places, with a late list or one that fails. Once a database failed, the check waits for the list and for every look before it tells the error, and it never answers "safe" after a failure. A look that is dropped for its time is not told by name, but the check still refuses, because what began the hurry is an error or an unsafe role. As before, a database that only the registry names and that does not answer is one log line and does not refuse.

**When do the 2 seconds begin?** For each look at the last of three moments: the first failure or unsafe role, the list read or failed, the look's own start. So a look that waited for its place has its full time, and a slow one loses none while the list is awaited. When an unsafe role was seen, the check ends at most 2 seconds and a last half second later and does not wait for the list.

**Can it hang or keep a connection?** No. The list has 10 seconds, a database of the environment 10, one of the registry 3 for its credential and 3 for its role. A place is given on in every case, and the connection is ended when a look ends. With few places the check grows with the number of silent databases, as its comment says. `lookAll` itself has no end of its own if a look had none (known: TWS1-F8).

**`domain-notes`.** A name whose note fails is counted, the others go on, the cursor moves, and the run fails at its end; the next walk tries the name again, an hour or more later. Five pages a run are 250 workspaces a minute.

**Migration 6001.** Executable by `erp_client` alone; the same on an empty database and on one with main's migrations. It answers a company's own website names when they are connected, and neither those only asked for nor the free addresses. The walk notes the right company: the time is taken before the names are read, so a name given to another company after that keeps the new company's note. Tried with a real handover of a website's name through the product's own functions, during the walk and before it.

**The merge fe20bb999b.** The keeper's text is whole; around each look stands only this track's limit. The changed sentence of `tenancy.md` is right and its hash is the recorded one.

## Tried

- Two databases of my own, for the two orders of migration; functions, texts and rights compared.
- `names.test.ts` 14 of 14 as given, 15 of 15 with the new case; `platform-api.test.ts`, `client-functions.test.ts` and `loops.test.ts` all passed.
- `store.test.ts`: 2 cases failed as given; `yes.test.ts`: 1 failed. All pass with the patch.
- Also passed: the websites' tests for outcomes, attacks, previews, holds, names that change hands, shown pictures and the cleaning job; the website procedures; `isolation/sites.test.ts`; the custom domain tests; the billing matrix.
- On b9ed0d0307 with new databases: `db-limits.test.ts`, `regions/role-safety.test.ts` and `packages/db/test/role-safety` passed; `names-noted.test.ts` failed in one case and passes with the patch.
- With the patch on b9ed0d0307: all of `packages/server/test/domains`, `platform-api`, `client-functions`, the client role's list, `loops`, `names`, `store` and `yes`: 1,299 of 1,299.
- The role check's waiting alone, on a shortened clock: 6,000 random cases with made-up databases (safe, unsafe, failing, silent; none, 1, 2 or 3 places; early, late and failing lists). No unsafe role passed, none that answered in time went unnamed, the limit was never passed, and no look was left open.
- Own attempts: every phase, state and region for a website's name; the name given to another company as each of the three kinds while a run was under way; the project not set, with a token; 12 names; the free address beside them; a request and an export during the wait.

## Changed by the patch

`store.test.ts` and `yes.test.ts` (finding 1, and a case that another company finds nothing and takes no place), `names.test.ts` (new case: without the websites' project their names stay, and only theirs), `names-noted.test.ts` (finding 2, and a website's name in the case of the handover), `docs/RUNBOOK.md` (finding 3).

## Not looked at

The rest of main's bundle and of keeper 59 beyond the named places, the browser suites, the real hosting provider, the whole test suite, the two-database setup (`test:split`), and most repository checks: they were started by mistake and stopped in the middle. The wider website tests named above ran on 5f3285210e and were not repeated on b9ed0d0307. Nothing was measured about the 160 ms.
