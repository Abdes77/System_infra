STATUS: DONE

The code and the tests had been written ahead and never run. This step read them against the brief, corrected them and ran them. All figures below are of the final code unless a line says otherwise.

Changed frozen files, by full path: `docs/contracts/permissions.md` (6.1, 6.2), `packages/permissions/test/contract/system-importers.allow.json`, `packages/permissions/test/contract/system-importers.test.ts`, and their hashes in `tools/contract-frozen.json`. One path is new: `packages/server/src/sites/entries/records.ts`. The `- CONTRACT` lines in docs/DECISIONS.md name `autobuild/reports/TWS8S03.review.md` as the review; that review is still to come.

## Done when

1. **Through the queue's own runner** (`lead.test.ts`, `mail.test.ts`). `pnpm vitest run packages/server/test/sites/entries packages/server/test/isolation/jobs.test.ts packages/permissions/test/contract packages/server/test/assistant`: `Test Files 49 passed (49)`, `Tests 2554 passed (2554)`. E-mail before phone, letter case, two leads with one address, the ways of writing a number by sender and by staff, a number without its country twice, an address that is part of another, a field renamed, removed and of another type, bound later, a further required field, a booking and an order with their outcome, a suspect form left alone. The key of a published field cannot be changed, so "renamed" is its name. Nothing calls the handler of `sites.entry`; two cases call a function directly, `resumeEntries` with a time limit of 0 and `findLeads` with a clock that has run out.
2. **A lead made a moment ago**: `lead.test.ts`, "takes a lead that another connection made right before it looked".
3. **Two entries of one person at the same moment** (`race.test.ts`, 5 cases): the second is seen in `pg_locks` waiting for the lock of the person, for one e-mail, one number in two ways, and both; e-mails and numbers crossed over four processes, 6 rounds of 12 entries, no deadlock; 50 entries of one new person in four processes, one lead. The lock taken out once: `Tests 5 failed (5)`; put back.
4. **Killed at every seam** (`kill.test.ts`): SIGKILL in a child process after a, b, c and at the end of d before the commit, then the runner again: one lead, one outcome, `done`. Killed right after `no_binding` was written: tried again. With `ctx.commit` in part b instead of `commitChange`: 3 red; put back.
5. **Taken away while it is being made** (`taken.test.ts`, `kill.test.ts`): ended, deleted and begun anew, between b and c and while the store waits for the entry's lock: no lead. The maker `done` before the other gets to c: both `done`, one lead. Without the check in `beforeWrite`: 8 red; put back. A lead deleted after a, b and c; a consent taken back after a, b and c; both at the same time as d, 200 rounds, begun before and after d has its locks: no deadlock, no outcome with a gone record, nothing `granted`.
6. **Existing leads unchanged**: values, `version` and audit rows compared before and after, `lead.test.ts`.
7. **The binding changed between b and c**, with and without a record: one lead. **1,000 waiting entries, the first 300 refused for good** (`resume.test.ts`): pages 200, 200, 200, 200, 200, 700 leads, the walk ends; the next walk has 200 and 100.
8. **Measured as `erp_client` after `analyze`** (`ERP_SLOW_TESTS=1 pnpm vitest run --silent=false packages/server/test/sites/entries/look.slow.test.ts`, alone, `Tests 3 passed (3)`): 100,000 leads and 20,000 entries, beside a second tenant with as many; part b as a whole, 20 runs each:

   | Case | median | p95 |
   | --- | --- | --- |
   | the oldest, by e-mail | 29 ms | 36 ms |
   | the newest, by e-mail | 29 ms | 35 ms |
   | the oldest, by number | 27 ms | 29 ms |
   | by both | 47 ms | 55 ms |
   | nobody | 43 ms | 51 ms |
   | nobody, an address of the most common words | 29 ms | 33 ms |
   | nobody, an address that the text of every one of the 100,000 leads holds | 1,978 ms | 2,072 ms |

   **The last row is over the 500 ms of the brief.** Every record whose text holds the address is read and compared; that takes about 20 ms for each 1,000 of them. An index would not help, so none was added and none is asked for. A search ends after 4 s with `lead_search` and is tried again.

   ```
   Limit (actual time=25.800..28.879 rows=1 loops=1)
     ->  Gather Merge (Workers Launched: 2)
           ->  Sort (Sort Key: record_id DESC)
                 ->  Result (One-Time Filter: current_setting('app.tenant_id') = the tenant)
                       ->  Parallel Seq Scan on search_index s (actual time=20.294..23.136 rows=0 loops=3)
                             Filter: record_id < … AND tenant_id = … AND type_id = … AND tsv @@ '''guest'' <-> ''0'' <-> ''many'' <-> ''example'' <-> ''test'''
                             Rows Removed by Filter: 66666
   Execution Time: 28.912 ms
   ```

   `@@` is a filter and not an index condition, as the brief expected for this role.
9. **A visitor erased in between** (`consent.test.ts`): consent taken back and the person erased, each after a, b and c, while d waits for the visitor's row, and while d holds it. With d using what part a read: 3 red (the erased person after b, after c, and while d waits); put back. The cases of a consent taken back stayed green under that change, because `recordSiteOutcome` and the guard of the table ask again themselves.
10. **Q45.807** (`mail.test.ts`): stored, suspect, done, refused, released, closed, erased and unbound: `sendEmail` never with the sender's address, no row in the mail log. **Q45.810** (`lead.test.ts`): a `restricted` tenant's entry is stored and its lead made. The form itself is S01b's; the test calls `storeEntry`.
11. **`tenant job sites.entry` and `tenant job sites.entries.resume`**: `packages/server/test/isolation/jobs.test.ts`, `Tests 90 passed (90)`.
12. The command of the brief ran in parts: `packages/server/test/sites` `Test Files 46 passed (46)`, `Tests 730 passed (730)`. Isolation jobs, settings-module, permissions, jobs, i18n, the setting card and site-entry-leads together: one red of 21,448, the case `sites.forget`, which counted the outcomes the new cases left in tenant A. The new cases now take theirs out again, and `jobs.test.ts` passes. `pnpm kpi:k1 --gate`: `K1: 0 leaks (5106 cases, 0 failed; tenant tables covered 172 of 172; tenant procedures covered 378 of 378; tenant jobs covered 87 of 87)`, exit 0. `pnpm kpi:k2 --gate`: `K2: 100% (26275 of 26275 …)`, exit 0. Both ran before the last change, which touched one test file alone. `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.

Also run: `node tools/verify.mjs --only typecheck`, `lint` and `check`: each `ok`. 244 test files that name the events, the schedules, the registration of the jobs or the isolation suite: `1 failed | 7585 passed | 4 skipped`. The one is `packages/server/test/print/outputs.test.ts`, "tries renderer_failed again": it expected the states `running, running, running` and got `running, running, failed`; alone it is `Tests 9 passed (9)`. It is not in the brief's list of tests that are red now and then. The settings screens, apps/site, shell and personal: two red in `settings-module.test.ts`, see "Deviations", green since. The whole `pnpm verify` was not run; it belongs to the track session.

## What was changed in the draft

- The look for a lead stopped at the newest 2,000 candidates. It now goes through all of them in pages of 200, with a limit on its time (`FIND_MS`, 4 s) that means "try again" and never "nobody has it". `lead.test.ts`, "finds the one that has it among many leads that only mention the address or the number": 4,600 such leads; red with the old limit. Looking first at the lead of a finished entry was not added: of several leads the one changed last is wanted, so all have to be read anyway.
- A statement ended by the database for its time (57014) is `lead_search` too, not only a transaction that ran out. Part b gives back the entry it wrote and no longer reads it again.
- Tests: the tenants had no feature `core`, so every job was skipped; the planted index text was not what the store writes; the key of a field cannot be renamed. New: the many leads, the search that runs out of time, and an erasure while the store stands between the entry and its record.
- The two long cases: 200 rounds 31 s, now 18 to 20 s; 1,000 entries 68 s, now 35 to 38 s. They run the jobs of this step without the other listeners, and a second process takes half of the 1,000. The number of rounds, entries and expectations is the same.

## Why `makeLead` cannot deadlock

It holds the entry and then writes the record; a deletion or an erasure takes the record and then the entries. The record being made is new: nobody else can hold it. Beside it the store may wait for the key of a unique field. That is held by a create, an update or a deletion, and none of these waits for an entry; an erasure takes the entries before it empties its record, so it holds no such key while it waits. `taken.test.ts` stops the store between the entry and the commit, lets an erasure hold its own record and wait for the entry, with and without the same unique e-mail, and both end. This is read from `create`, `remove` and `syncUniqueKeys` and tested for these two cases, not for every setting of a type.

Used: `createRecordStore`, `holdReadable`, `searchWords`, `GET_MANY_IDS_MAX` (@erp/records), `systemPolicy` (@erp/records/system); `restrictStore`, `resolveByKeys`, `staleKeysByKeys`, `withoutGoneOptionalByKeys`, `publishedSchema`, `freezeDeep` (server, binding/by-keys.ts); `resolveSetting`, `defineSetting` (@erp/settings-registry); `readTenantValues`; `normalizeEmailKey` (inbox), `phoneForms`, `personKeys` (S01a); `visitorNow`, `recordSiteOutcome`, `changeSiteOutcome`; `commitChange`, `writeEvent`; `defineJob`, `onEvent`, `defineSchedule`, `jobEvent`. No new package, no copied file. Nothing was searched on npm: the step is glue of the platform.

Deviations:
- No `entries/settings.ts`: the setting stands in `packages/server/src/sites/settings.ts`, which may import the registry alone.
- The setting is read from the workspace's own row, not through `createModuleSettingsReader`: no preset can hold it, and that reader answers a row that is no longer valid with the default, here "by the keys".
- `entryRecords` has a fourth function, `hasLead`: whether a record of the bound type, or of the type the entry names, is there. It answers yes or no. The frozen clause names it.
- An entry whose lead is there is finished also when nothing is bound any more; the brief says `no_binding`. Waiting would leave the company without its outcome.
- An entry that took over a lead that was made and deleted before the two were done ends `lead_gone`, as its maker does.
- `storeEntry` writes the job's event with `writeEvent`, as `enqueueJob` writes it, so that the website's process loads no queue library.
- All candidates in place of the newest 2,000, see above.
- Changed outside "Owns": `packages/server/test/procedures/settings-module.test.ts`. Two cases said that the module `sites` has nothing but a staff setting. With `binding` that is no longer so. They now say that the module is named with that one setting, and that the staff's setting beside it is answered exactly as a key that does not exist. One case was renamed, so `tools/test/count.mjs --compare` will name it. Also `packages/server/src/automations/exceptions.json` (the new schedule) and `packages/server/src/assistant/locales/en.json` (the words of the setting), each asked for by a check or a test.

Skipped: none. The step has no live check.

Refused: none.

Other tracks' files: `packages/server/src/sites/settings.ts` (TWS1): the setting `siteBinding`, its type, the head of the file, and `defineModule(SITES_MODULE, [unpaidWebsite, siteBinding])`. None of TWS7 or TWS18. The two cases in `settings-module.test.ts` above were written by TWS1.

For the chain session:
- Part b takes 2.1 s, over the 500 ms, for an address that the text of all 100,000 leads holds. Every other case is at 55 ms or less.
- S05 must take the entries before it empties its record (see "Why `makeLead` cannot deadlock"); its brief says so already.
- `packages/server/test/print/outputs.test.ts`, "tries renderer_failed again", was red once in a run of 244 files and green alone.
- The review file named in the three `- CONTRACT` lines has to be written under that name.
- One point for the track session, told in the final message.
