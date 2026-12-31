# TWS8S03 · The lead

## Outcome

Every entry that nobody doubts becomes a lead, or is put to the lead there is, exactly once, whatever is killed in between; a lead that exists is never changed; the website's outcome knows its lead. With this step the skeleton stands: page, form, entry, lead.

## Needs

S01a, S01b.

## Read

- autobuild/SPEC.md Q45.804, Q45.805, Q45.807, Q45.810 and "Where the track starts"; autobuild/handoff/TWS8/DIFFERENCES.md
- packages/server/src/schedule/{records,binding}.ts, packages/server/src/binding/by-keys.ts; packages/server/src/inbox/binding.ts (the keys of `lead`)
- packages/server/src/inbox/ingest.ts: `ensureLead`, `createOnce`, `RecordGone` (the shape of "a record made once with its stored id and command"), inbox/leads-resolve.ts (`leadLockKeys`)
- packages/records/src/store/rights.ts (`holdReadable`), packages/server/src/comments/store.ts (its one caller); packages/records/src/store/search.ts (`SEARCH_FIELD_TYPES`)
- docs/contracts/permissions.md 6.1 and 6.2; docs/HOWTO.md: "Add a job", "React to an event", "Add a schedule", "Declare a module setting", "How to change a frozen contract"; packages/jobs/src/account.ts

## Existing code first

`createRecordStore`, `restrictStore`, `resolveByKeys`, `staleKeysByKeys`, `publishedSchema`, `freezeDeep`; `holdReadable`; `createModuleSettingsReader` with `platformApi().tenant_runtime`; `recordSiteOutcome`, `changeSiteOutcome`, `visitorNow`; `defineJob`, `enqueueJob`, `onEvent`, `defineSchedule`. `ensureLead` and `createOnce` are not exported and hold the inbox's tables: take their shape, not a copy of the file.

## Owns

- packages/server/src/sites/entries/{settings,binding,records,match,job}.ts, the place `afterStored` in store.ts; tests in packages/server/test/sites/entries/
- one setting in TWS1's packages/server/src/sites/settings.ts (`defineModule(SITES_MODULE, [unpaidWebsite, siteBinding])`), its words in packages/i18n/locales, docs/SETTINGS.md through `pnpm settings:docs`
- packages/server/src/jobs/index.ts (one line); packages/server/test/isolation-jobs/site-entries.ts (new)
- **a frozen contract:** docs/contracts/permissions.md 6.1 and 6.2, packages/permissions/test/contract/system-importers.allow.json and system-importers.test.ts, one path; tools/contract-frozen.json through `pnpm contract:record`; docs/DECISIONS.md (end)

## Do not change

Files of the other tracks, beyond the lines named under "Owns": TWS1 (packages/server/src/sites/*.ts and its tests, apps/site/server/*.ts, packages/api-contract/src/contract/sites.ts, packages/server/src/procedures/sites.ts), TWS7 (packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs), TWS18 (packages/server/src/sites/door/**, packages/server/src/images/**). A fault there, or a name that is missing, goes into the report under `For the chain session:` with a way to repeat it; it is never copied and never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/middleware/stage.ts, tools/checks/**, autobuild/plan.json, the briefs and reports of TWS1, TUI02 and TUI09. Nobody changes a check of its own step.
Also templates/crm: nothing there has to change (point 1).

## Interfaces

1. **The binding** (Q45.805). Setting `sites` / `binding` in the settings registry, default null, `tenantEditable`, tenant scope only: `{ lead: { typeId, name, email, phone, assignee } }`, `assignee` nullable. **Null means: found by the keys**, as every module of ours finds its types: the published record type `lead` with `name` (text), `email`, `phone` and, optional, `assignee` (user), through `resolveByKeys`. So the CRM template brings the binding by its keys, for the workspaces of today too, and the setting is for a workspace with a type of its own. `readEntryBinding(db, schema)` checks a set value against the published schema by type; stale or not found: `no_binding`. Nothing in the code names the template.
2. **`records.ts`**, the one file that imports `systemPolicy()`: `entryRecords(tenantId)` as `scheduleRecords`, restricted to the bound type **and to `list`, `get` and `create`**: the object it gives has no `update` and no `remove`, so a field of an existing lead cannot be changed by this module at all. `holdLead(tx, id)`, which is `holdReadable` with the same policy, is here too, so that the policy never leaves the file. This is a line of a frozen contract: the clause, the reason and the review go into docs/DECISIONS.md, and the report names each changed frozen file by its full path.
3. **The job `sites.entry`** (`{ entryId }`), queue `automation`, feature `core` (what was said to be "sent" is worked off also when `sites.forms` was switched off since; without that the event would be recorded as done and the entry forgotten), account `records` (in `restricted` forms go on, Q45.810). It is queued by `storeEntry` (kind `form`, not `suspect`, not held) and by `releaseEntry`. Each part can be killed and run again:
   - **a. Whose lead.** Read the entry; nothing to do for another state or a suspect form. No binding: `error_code = 'no_binding'`, the entry stays `received`. Look in the bound type: the same e-mail, else the same phone; of several the one changed last. One `list` with the filter on the normalized value, `search` with the same value beside it (both types are in the search index; `indexed` does nothing for them), sorted by the last change, limit 1. Compare again in code after normalizing, since the search finds words, not addresses. Measure it once at 100,000 leads and write the time into the report; `QUERY_TOO_SLOW` is `error_code = 'lead_search'` and the job tries again, never a second lead.
   - **b. Fixed.** One change: advisory locks for the `person_keys` in their order (as `leadLockKeys` does), then look for another entry of the tenant with one of these keys that is making a lead now (`lead_command_id` set, not done) and take that lead; else write `type_id`, `record_id` and, for a new one, `record_id = newId()` and `lead_command_id = newId()`. The look of part a is repeated inside the locks: two entries of one new person at once are one lead. The store reads on a connection of its own while this change is open: with a tenant's cap of one it would wait for itself, so give the store the open transaction to read in, or show by a test with the cap at 1 (`setDbLimits`) that it cannot happen.
   - **c. Made.** For a new lead `create(typeId, { id, commandId, values })` with name, e-mail and phone alone; there already: go on. A type that refuses the values (a required field of the workspace's own): `error_code = 'lead_refused'`, the entry stays. The values are never in the error.
   - **d. Done.** One change through `ctx.commit`, the locks in the order of store.ts: `visitorNow` (the visitor's row), `holdReadable(tx, …)` on the lead, the entry; then `state = 'done'`, and `recordSiteOutcome` for a form (`via: 'form'`, `sourceId`: the entry, `kind: 'lead'`, `at`: when it was sent) or `changeSiteOutcome(tx, outcomeId, { lead })` for a booking or an order; then `landing` is emptied. Should one change ever hold both, `recordSiteOutcome` goes first, and several outcomes in the order of their ids. The lead is gone: found by us → back to part a; made by this entry and deleted since → `failed`, `lead_gone`, answers and keys emptied: what a person deleted is not made again.
   - The entry changed between reading and locking: start again. The audit row and the event `site.entry.done { id }` hold ids alone.
4. **What waited.** `sites.entries.resume`, on `config.published`, on `settings.module.changed` of the module `sites`, and once a day: queues `sites.entry` again for entries that are `received`, not suspect and older than 10 minutes, 200 a slice, `again` when there are more. So nothing is lost with a job that gave up. A tenant without such an entry costs one read.
5. Nobody is written to (Q45.807), and the sender's words never decide which lead it is: an attached entry proves nothing and changes nothing.

## Done when

- The tests pass: e-mail before phone, letter case, two leads with one address (the last changed), a number without a country code (a new lead: admitted), a field renamed, removed, of another type; bound later; a type with a further required field; a booking and an order released, with their outcome; a suspect form left alone.
- **Killed at every seam** (after a, b, c, and in d before the commit) and run twice at the same time: one lead, one outcome. 50 entries of one new person at once: one lead. A lead deleted and a consent taken back between each two parts, and at the same time as d, over two connections in both orders, 200 rounds: no deadlock, no outcome with a gone record, nothing `granted`.
- Every value of every existing lead and its `version` are the same before and after; the audit of a lead that was found has no new row.
- `tenant job sites.entry` and `tenant job sites.entries.resume` in the isolation suite: another tenant's entry id does nothing.
- `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/settings-module packages/permissions packages/server/test/jobs` passes; `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0; `node tools/checks/frozen.mjs` exits 0.

## For the reviewer

You did not see the work and try to break it. This is a writer with every right that strangers start. **List every changed frozen file by its full path.** Can anything reach `update`, `remove`, another type or another tenant through `entryRecords`? Can a sender choose the lead, change it, make a thousand, or learn that one exists? Take the parts a to d and kill between any two statements. Read `restrictStore` and `holdReadable` yourself. What happens to an entry when the binding changes between b and c, and when the workspace is closed? Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. You never run a whole verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command. Your own experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`; nothing is sent to a real address, nothing goes online, nothing is bought, nobody is asked anything. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation and permission files.
- **Side by side** (4 CPUs, at most two heavy things at once): typecheck or lint beside a small group of server tests. A timed run, a browser run and the package tests run alone.
- **The package tests are in the gate** (order 1263), in 9 parts of about 8.5 minutes: `pnpm test packages/server packages/permissions packages/api-contract packages/config packages/i18n packages/runtime packages/builder packages/blocks packages/ui packages/site apps/ tools/ --shard <n>/9`. You do not run them all yourself: run every test you wrote, every test that names a file you changed (`git grep -l <name> -- '*.test.ts*'`), and the parts in which something of yours is likely to be red. Never wait longer than ten minutes for one command: start it detached (`setsid nohup … > .tmp/TWS8S03-<n>.out 2>&1 &`) and read the file.
- **This step ends with a whole verify** (about 65 to 85 minutes). First everything above is green. Then: `su postgres -c "psql -c 'drop database erp_test'"`, `pnpm db:setup`, `pnpm db:migrate`, `vacuum analyze` on erp_test, `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, apps/client/test/page-data-settings.test.tsx alone until green. Not across midnight UTC. Start it detached: `setsid nohup bash -c 'pnpm verify; echo VERIFY EXIT $?' > .tmp/verify-TWS8S03.out 2>&1 &`, write the report without the line, name the log, and END. The track session reads the log, or runs it itself, and adds `Verify: exit 0 in <seconds> s` at the start of a line, only when it is true on the final code. A red run is reported with the test and its output.
- Red now and then and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns", inbox/ai/kpi.test.ts KINB9 (name the line: 215 is time, 166 a missing answer). Run such a file alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S03: `. The report (autobuild/reports/TWS8S03.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:` (which existing code or installed package each thing rests on), `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` (each line you added in a file of TWS1, TWS7 or TWS18) and `For the chain session:`.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message, the report included: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.

## Out of scope

Reading and telling (S04), erasing (S05), merging leads and suggesting it (TINB4), a source of the lead (TWS3 follows the outcome).
