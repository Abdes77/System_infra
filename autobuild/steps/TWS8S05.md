# TWS8S05 · Erasing

## Outcome

What a person sent is gone when the person is erased, when the lead is deleted, and when its time is over; nothing that was erased comes back.

## Needs

S01a, S03. S04 comes after this step: accepting and discarding are not there yet; the same cases are tried again in S04.

## Read

- autobuild/SPEC.md Q45.809, Q45.804 (30 days); docs/design/part-45.md section 7
- packages/server/src/sites/{erase,jobs,outcomes,register}.ts; autobuild/reports/TWS1S05.review.md, "For the chain session"; docs/HOWTO.md, "Add a tenant table" point 1 (`keep` and erasure)
- packages/server/src/packs/schema.ts (`publishedSchemaIn`)
- packages/server/src/assistant/reactions.ts and its test (the names of what reacts to a record)

## Existing code first

`onSitePersonErased`, `registerRecordReaction`, `sites.forget` and `cleanSites` as the models of the two jobs; `personKeys` of S01a. TWS1's jobs are not changed: the entries have their own.

## Owns

- packages/server/src/sites/entries/{erase,clean-job}.ts and their tests; one line in packages/server/src/sites/register.ts (`onSitePersonErased('entries', …)`) and the expected key in register.test.ts; packages/server/src/jobs/index.ts (one line); the list of reactions' names if a test holds it; packages/server/test/isolation-jobs/site-entries.ts
- docs/DECISIONS.md (end). No migration: the indexes of 4510 serve the cleaning; if one is truly missing, stop and report it, for this step's gate does not run the tests of packages/db

## Do not change

Files of the other tracks, beyond the lines named under "Owns": TWS1 (packages/server/src/sites/*.ts and its tests, apps/site/server/*.ts, packages/api-contract/src/contract/sites.ts, packages/server/src/procedures/sites.ts), TWS7 (packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs), TWS18 (packages/server/src/sites/door/**, packages/server/src/images/**). A fault there, or a name that is missing, goes into the report under `For the chain session:` with a way to repeat it; it is never copied and never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/middleware/stage.ts, tools/checks/**, autobuild/plan.json, the briefs and reports of TWS1, TUI02 and TUI09. Nobody changes a check of its own step.

## Interfaces

1. **To empty an entry** is one function: `answers` null, `person_keys` empty, `visitor_id` and `landing` null, `consent` `denied`, `type_id`, `record_id`, `lead_command_id` null. **And it ends it:** one that was `held` or `received` becomes `failed` with the code `person_erased` or `lead_gone` (`endWithoutLead` of S01a), so that nothing tries it again; `done` stays `done`. What stays is a date, a page, a kind and a state, so that the numbers stay true.
2. **`eraseEntryPerson(tx, typeId, recordId)`** for `eraseSitePerson`, all through `tx`:
   - **Whose keys.** Those of the entries of this lead, **and those of the record itself**: when `typeId` is the bound type, its e-mail and phone as they stand (`publishedSchemaIn(tx)`, the store of S03's records.ts on this transaction), through `personKeys`. So a waiting entry of somebody whose lead staff typed by hand is found too. T12I must call `eraseSitePerson` **before** it empties the record: write it at the head of erase.ts of this track and in the report for the chain session. A record emptied before gives only the entries' keys.
   - **Which entries.** Those of the lead, and every other one of the tenant with one of the keys that is not `done`: suspect, waiting, refused, held, and one whose lead is only being made (S03 c then finds it ended and makes none). One that is `done` with **another** lead stays: that is another record's person until somebody merges them.
   - **The locks, in one pass.** Read the ids of the union without a lock; lock them all with one statement, `order by id for update`; read the union again; if there is one more, that one is locked only when its id is behind the last, else the change fails with a code the caller may repeat. Never two passes of locks, first the lead's and then the keys': against a withdrawal, which locks by id too, two passes deadlock.
   - Then empty them; a suspect one is deleted. A held one is ended too, and `releaseEntry` afterwards does nothing: its booking goes on, its outcome gets no lead.
   The caller holds the record; entries, then outcomes (the order of the list's keys: `entries` sorts before `outcomes`). Never the visitor's row from here: the withdrawal takes it first and the entries after it.
3. **A deleted record**: the job `sites.entries.forget` on `record.deleted { typeId, id }`, feature `core`, account `records`, `registerRecordReaction(…, async () => false)`; a tenant without such an entry costs one read. It empties the lead's entries. It may meet `sites.entry` part d: that one holds the record, so either it is done first and is found here, or it finds the record gone.
4. **What is over**: the job `sites.entries.clean`, daily, queue `bulk`, feature `core`, account `records`, one slice of 200 and `again`: suspect forms nobody accepted after 30 days, entries without a lead after 12 months (whatever their state but `held`), both deleted. Held ones follow their booking or order; one that is older than 12 months is reported in the log by its number, not removed. An entry with a lead stays as long as the lead.
5. **After a restore of the workspace** the table is `keep`: an erased entry stays erased. A lead that the restore took back leaves its entry `done` with the id of a record that is not there: reading shows it without a lead (S04). Test it and write it into docs/DECISIONS.md.

## Done when

- The tests pass: an erasure before, between the parts of and after `sites.entry`, over two connections in both orders, 200 rounds, no deadlock and no trace; the same against a withdrawal of consent, a deletion of the record and `releaseEntry`.
- **The keys of the record**: a lead typed by staff, with an address no `done` entry has, and a suspect and an unbound entry of that address: both are gone. The same after the record was emptied first: the test shows that they stay, and why T12I calls first.
- **An emptied entry is at rest**: erased while `received`, `held` and in each part of the job: `failed`, `person_erased`, and `sites.entries.resume` and the runner touch it no more; `releaseEntry` on it changes nothing and the booking stands.
- An erasure and a withdrawal over the same ten entries in opposite order, two connections, 200 rounds: no deadlock; the same with two passes of locks is red (shown once).
- **What an erasure leaves.** A marked value from each field: message, answers and landing address nowhere in the tenant's tables, the outbox, the audit, the mail log and the export; name, e-mail and phone only in the lead and in what the record store itself keeps of it (its history, its audit row, its search index), which is T12I's to empty. The test names these places one by one, so that a new one turns it red; a line in docs/DECISIONS.md says it.
- 30 days and 12 months to the day with a faked clock; the cleaning of 1,000 entries killed half-way goes on; another tenant's entries stay (`tenant job …` for both jobs).
- `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/site-entries.test.ts packages/server/test/jobs packages/server/test/assistant` passes; `pnpm kpi:k1 --gate` exits 0.

## For the reviewer

You did not see the work and try to break it. Look for what survives: the outbox payload, a notice's subject, the audit of the lead, the command log, a job that waits, a second entry with the phone alone, an entry stored in the same second as the erasure. Build the deadlock: withdrawal, erasure, job and deletion on the same person at once. Does the cleaning ever delete an entry whose lead is being made? Is there an entry of an erased person that anything still tries, or that is found by no key? Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. You never run a whole verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command. Your own experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`; nothing is sent to a real address, nothing goes online, nothing is bought, nobody is asked anything. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation and permission files.
- **Side by side** (4 CPUs, at most two heavy things at once): typecheck or lint beside a small group of server tests. A timed run, a browser run and the package tests run alone.
- **The package tests are in the gate** (order 1263), in 8 parts of about 8 minutes: `pnpm test packages/server apps/ tools/ --shard <n>/8`. You do not run them all yourself: run every test you wrote, every test that names a file you changed (`git grep -l <name> -- '*.test.ts*'`), and the parts in which something of yours is likely to be red. Never wait longer than ten minutes for one command: start it detached (`setsid nohup … > .tmp/TWS8S05-<n>.out 2>&1 &`) and read the file.
- Red now and then and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns", inbox/ai/kpi.test.ts KINB9 (name the line: 215 is time, 166 a missing answer). Run such a file alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S05: `. The report (autobuild/reports/TWS8S05.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:` (which existing code or installed package each thing rests on), `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` (each line you added in a file of TWS1, TWS7 or TWS18) and `For the chain session:`.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message, the report included: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.

## Out of scope

The erasure's own procedure (T12I calls the list), visits and visitors (TWS3), orders (TWS10).

## After the first build (rulings of the chain session, 1 January 2027; they stand above what is said before)

The step was built once and stopped, rightly, at two limits. Its work is saved: the track session names the files. Put it back, keep what is good, add what follows.

- **The check entry** for `packages/server/src/sites/entries/clean-job.ts` in tools/checks/assistant-actions.mjs is there: an independent reviewer read the job and added it in a commit of its own. Do not touch tools/checks. The job takes `record.deleted` only and writes nothing that reacts to a save; if you change what it takes or writes, say so in the report.
- **The fifth function of records.ts is allowed**: `leadKeys(tx, id)`, the hashes of the e-mail and phone of one lead of the bound type, in the caller's transaction, never the values; the list of importers unchanged. docs/contracts/permissions.md 6.2 says it, with its hash, the `- CONTRACT` line and the reason in docs/DECISIONS.md; the review of this step is its independent reading.
- **More tests for it**: the id of a record of another type, of another company's lead, and of a lead that is not there give nothing; the hashes are in no log line, no error and no answer of a procedure, and in no audit row or event.
- A waiting entry that shares only the phone with the erased person is erased, also with another e-mail. S04 narrows the matching by phone, not this.
- An entry that was only about to join a deleted lead is left to `sites.entry`; a held and suspect booking is ended and not deleted; the visit of the outcome of a released booking is emptied with the erasure. Accepted as built; the reviewer judges them again.
